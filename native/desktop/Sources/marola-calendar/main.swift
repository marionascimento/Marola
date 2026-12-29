// Reads the macOS Calendar app (EventKit): the accounts it syncs, such as a work Exchange/Outlook
// account added in System Settings > Internet Accounts. Read-only: never creates or changes events.
//
// Usage:
//   marola-calendar status           {"status":"authorized|notDetermined|denied|restricted|writeOnly"}
//   marola-calendar request          asks for access (macOS shows the prompt) and returns the status
//   marola-calendar events FROM TO   {"events":[...]} between FROM and TO (milliseconds since 1970),
//                                    without all-day events, ordered by start
//
// macOS attributes the access request to the app that launched this process, which must declare
// NSCalendarsFullAccessUsageDescription in its Info.plist.
import EventKit
import Foundation

func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data("marola-calendar: \(message)\n".utf8))
  exit(1)
}

func status() -> String {
  switch EKEventStore.authorizationStatus(for: .event) {
  case .fullAccess: return "authorized"
  case .writeOnly: return "writeOnly"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "notDetermined"
  @unknown default: return "unknown"
  }
}

// Call link in the event's location, URL or notes (Teams, Zoom, Meet, Webex).
let meetingLink = try! NSRegularExpression(
  pattern:
    #"https://(?:teams\.microsoft\.com/l/meetup-join|teams\.live\.com/meet|[\w.-]*zoom\.us/j|meet\.google\.com|[\w.-]*webex\.com)/[^\s<>"]+"#
)

func callLink(_ event: EKEvent) -> String? {
  for text in [event.location, event.url?.absoluteString, event.notes].compactMap({ $0 }) {
    let range = NSRange(text.startIndex..., in: text)
    if let match = meetingLink.firstMatch(in: text, range: range), let found = Range(match.range, in: text) {
      return String(text[found])
    }
  }
  return nil
}

func person(_ participant: EKParticipant) -> [String: Any]? {
  // Booked rooms and equipment show up as participants; they are not people.
  if participant.participantType == .room || participant.participantType == .resource { return nil }
  let email = participant.url.absoluteString.replacingOccurrences(of: "mailto:", with: "")
  let name = participant.name?.trimmingCharacters(in: .whitespaces)
  return [
    "name": (name?.isEmpty == false ? name! : email),
    "email": email,
    "me": participant.isCurrentUser,
  ]
}

func eventJSON(_ event: EKEvent) -> [String: Any] {
  var people = (event.attendees ?? []).compactMap(person)
  if let organizer = event.organizer, let item = person(organizer),
    !people.contains(where: { ($0["email"] as? String) == (item["email"] as? String) })
  {
    people.insert(item, at: 0)
  }
  let start = event.startDate.timeIntervalSince1970 * 1000
  // The user declined the invitation. Outlook's "Follow" also declines: the event stays on the
  // calendar for reference only.
  let declined = event.attendees?.first(where: \.isCurrentUser)?.participantStatus == .declined
  return [
    // Recurring events share the identifier; the start tells occurrences apart.
    "id": "\(event.eventIdentifier ?? event.calendarItemIdentifier)@\(Int(start))",
    "title": event.title ?? "",
    "start": Int(start),
    "end": Int(event.endDate.timeIntervalSince1970 * 1000),
    "calendar": event.calendar?.title ?? "",
    // Account the calendar belongs to: calendars often have the same name ("Calendar") in every account.
    "account": event.calendar?.source?.title ?? "",
    "callLink": callLink(event) as Any,
    "attendees": people,
    "declined": declined,
  ]
}

let store = EKEventStore()
let arguments = Array(CommandLine.arguments.dropFirst())

switch arguments.first {
case "status":
  emit(["status": status()])
case "request":
  if status() == "notDetermined" {
    do {
      _ = try await store.requestFullAccessToEvents()
    } catch {
      fail("could not request calendar access: \(error.localizedDescription)")
    }
  }
  emit(["status": status()])
case "events":
  guard arguments.count == 3, let from = Double(arguments[1]), let to = Double(arguments[2]) else {
    fail("usage: marola-calendar events FROM TO (milliseconds since 1970)")
  }
  guard status() == "authorized" else { fail("no calendar access (\(status()))") }
  let predicate = store.predicateForEvents(
    withStart: Date(timeIntervalSince1970: from / 1000), end: Date(timeIntervalSince1970: to / 1000), calendars: nil)
  let events = store.events(matching: predicate)
    .filter { !$0.isAllDay }
    .sorted { $0.startDate < $1.startDate }
  emit(["events": events.map(eventJSON)])
default:
  fail("usage: marola-calendar status | request | events FROM TO")
}
