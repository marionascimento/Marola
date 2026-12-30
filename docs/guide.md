# Guide

How Marola works, beyond the first meeting. Installation is in the [README](../README.md#download).

## The app

Marola lives in the menu bar. From there you can open the window, start or stop a recording, and quit. Closing the window, or Cmd+Q, only hides it; a recording goes on. If you hide the icon in Settings, the app stays in the Dock and Cmd+Q quits.

With **Open at login** in Settings, Marola starts with the Mac, without a window, ready to alert you about calls.

Cmd+K searches the meetings. The language of the app and of the notes are set separately: by default, notes are in the language of the meeting.

## Before the meeting

**Calendar.** Marola reads the macOS Calendar app. To see a work calendar, add the account in System Settings > Internet Accounts. Today's meetings are on the Home screen; recording from there brings the title and the guests.

**Call alerts.** When Teams, Meet, Zoom or another app opens the microphone, or an event with a call link starts, an alert appears over any app. **Record** starts without bringing Marola to the front. Marola only sees which apps have the microphone open; it does not listen.

**Which event is it?** An app opening the microphone does not say which meeting it is. If something on the calendar may be the call, the recording screen suggests it, with the reason, and changes nothing until you click.

## During the meeting

- Text appears in gray within about a second, and is corrected while the person speaks.
- Write in your notes, next to the live transcript. Short fragments are enough.
- The question bar answers from what was said so far.
- **Muted in the call, muted in Marola.** With the Accessibility permission, Marola reads the mute button of Meet and Teams in Chrome, and leaves out what you say meanwhile.
- **End of the call.** When the call app releases the microphone, a 5-second countdown stops the recording. You can keep recording, or turn this off.
- **One call after another.** If you join a different call right away, Marola ends the first meeting and starts a new one. When it cannot tell, it asks.

If the call dropped, **Continue** at the top of the meeting records into the same one.

## After the meeting

Marola tells the voices apart and writes the notes: a summary, the main points by topic, decisions and next steps. Your own notes open each group of points; what the AI added is in gray.

The people on the call are "Participant 1", "Participant 2"... until they get a name, which can come from:

- the tiles of Google Meet or Teams in Chrome (keep the call as the front tab of its window);
- the conversation, when someone introduces themselves or is called by name;
- you, in **Edit**.

The Teams and Zoom desktop apps are recorded like any other, but their names and mute cannot be read.

**Templates** say how the notes are organized: General, Daily, 1:1, Client or vendor, Project status, Interview, or your own. Changing the template of a meeting writes its notes again.

**Folders** group the meetings. Marola suggests one from the calendar account, the title, the guests, and where you put similar meetings before.

**Questions.** Inside a meeting, the AI reads the whole transcript. In a folder or on the Home screen, it reads the notes of up to 100 recent meetings.

## Tasks

The next steps of every meeting are gathered in **Tasks**, in three lists:

- **Mine**: yours, or shared with you.
- **Waiting on**: someone else's.
- **To sort**: the meeting did not say whose. One click decides.

"By Wednesday" becomes a date, counted from the day of the meeting. Writing the notes again keeps what you already marked.

## Dictation

Outside meetings, Marola types what you say in any app. Turn it on in Settings, and:

- hold `fn`, speak and release; the text goes into the focused field;
- press `fn` twice, or `fn`+Space, for hands-free; `fn` again finishes;
- Esc cancels.

The key can be changed. You can set a style for each kind of app, a dictionary of names and terms, and whether Marola reads the text around the field to spell names right. If the 🌐 key opens emoji or changes the keyboard, choose "Do Nothing" for it in System Settings > Keyboard. Spoken commands such as "new line" and the clean-up of the text were tuned mostly for Portuguese.

## Transcription engines

| Engine | Runs on | Notes |
|---|---|---|
| Parakeet Ultra | Neural Engine | Default |
| Parakeet TDT V3 (sherpa) | CPU | Accepts a custom vocabulary |

Marola offers the download of the model of the chosen engine when it is missing. An interrupted download goes on from where it stopped.

`npm run models:download -- --pt-fallback` adds a Portuguese-only model, used when Parakeet writes Portuguese speech in English. Its license does not allow commercial use.

## Local AI models

In Settings, choose **OpenAI or compatible**, type the server address and the name of the model:

| Server | Address |
|---|---|
| Ollama | `http://localhost:11434/v1` |
| LM Studio | `http://localhost:1234/v1` |

Notes need a model that follows a JSON format and has room for the whole transcript: an hour of conversation is around 15 thousand tokens. Ollama's default context is smaller than that and cuts the text without warning, so raise it.

## MCP server

`npm run build` creates `out/main/mcp.js`, which needs Node.js 22.13 or later. It works with the app open or closed. Any MCP client can run it:

```json
{
  "mcpServers": {
    "marola": { "command": "node", "args": ["/path/to/Marola/out/main/mcp.js"] }
  }
}
```

| Tool | What it does |
|---|---|
| `list_folders` | Folders, with the number of meetings and open tasks |
| `list_meetings` | Meetings, by folder and period |
| `search_meetings` | Searches the meetings |
| `get_meeting` | Summary, tasks, your notes and the whole transcript |
| `list_tasks` | Tasks, by folder, list, status and due date |
| `update_task` | Marks as done or dropped; changes list, owner, due date or text |
| `create_task` | Creates a task |
| `move_meeting` | Moves a meeting to another folder |

The server reads and writes the app's own database, or the one in `MAROLA_DATA_DIR`.

## Known limits

- Macs with Apple Silicon, and 64-bit Windows. On Windows there is no calendar, call alert, dictation, names from the call or speaker separation yet.
- Names and mute are read only from Google Meet and Teams in Chrome, and depend on how those pages are built: a change there can break them. The Teams labels were checked in Portuguese; the English ones have not been checked in a real call yet.
- Without headphones, the other voices may appear twice.
- Speaker separation makes mistakes, mostly with similar voices and short sentences.
- The downloads are not signed by Microsoft or Apple yet: see [Installing the downloads](install.md).

## Problems

| What you see | What to do |
|---|---|
| No text from the other people | System Settings > Privacy & Security > Screen & System Audio Recording: allow Marola under "System Audio Recording Only", and start again |
| macOS asks for the permissions again after a build | Run `scripts/make-cert.sh` once and build again |
| "Claude Code was not found" | Set `MAROLA_CLAUDE_PATH` (or `MAROLA_CODEX_PATH`) to the full path of the program |
| Something else | `~/Library/Application Support/marola/marola.log` (`%APPDATA%\marola\marola.log` on Windows), then an [issue](https://github.com/marionascimento/Marola/issues) |
