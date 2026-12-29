#!/usr/bin/env bash
# Builds .dev/Marola.app: a copy of npm's Electron with Marola's name, bundle id and permission texts.
# npm run start:mac opens the app through it, and macOS asks for the microphone, system audio and
# calendar on behalf of "Marola" (npm's Electron does not declare the calendar, and without the
# declaration macOS denies access without asking). The bundle id (local.marola.dev) differs from the
# packaged app's (local.marola.app): each has its own permissions, even with the same name.
# The copy is signed with the local certificate (scripts/make-cert.sh), so macOS remembers the
# permissions even when the copy is rebuilt; without the certificate, it is signed ad hoc. It is only
# rebuilt when the Electron version, the signature, the icon (build/icon.icns) or the build steps change.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SOURCE="$ROOT/node_modules/electron/dist/Electron.app"
# npm install does not download the Electron binary; this does, the first time.
[ -d "$SOURCE" ] || (cd "$ROOT" && npx install-electron)
APP="$ROOT/.dev/Marola.app"
STAMP="$ROOT/.dev/electron-version"
VERSION=$(node -p "require('$ROOT/node_modules/electron/package.json').version")
[ -f "$HOME/Library/Keychains/marola-local.keychain-db" ] && VERSION="$VERSION certificate" || VERSION="$VERSION ad-hoc"
VERSION="$VERSION icon $(shasum "$ROOT/build/icon.icns" | cut -c1-12)"
# Bump when this script starts changing the copy differently, so that existing copies are rebuilt.
VERSION="$VERSION build 3"
if [ -d "$APP" ] && [ "$(cat "$STAMP" 2>/dev/null)" = "$VERSION" ]; then
  exit 0
fi

rm -rf "$APP"
mkdir -p "$ROOT/.dev"
# APFS clone: instant, and takes no space until a file changes.
cp -cR "$SOURCE" "$APP" 2>/dev/null || cp -R "$SOURCE" "$APP"

PLIST="$APP/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string local.marola.dev "$PLIST"
plutil -replace CFBundleName -string "Marola" "$PLIST"
plutil -replace CFBundleDisplayName -string "Marola" "$PLIST"
# The executable is also called Marola: it is the name macOS shows in Login Items (the LaunchAgent that
# opens the app at login) and in Activity Monitor, instead of "Electron".
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/Marola"
plutil -replace CFBundleExecutable -string Marola "$PLIST"
plutil -replace NSMicrophoneUsageDescription -string "Marola transcribes what you say in meetings." "$PLIST"
plutil -replace NSAudioCaptureUsageDescription -string \
  "Marola transcribes system audio during meetings, such as the voices of the other people on the call." "$PLIST"
plutil -replace NSCalendarsFullAccessUsageDescription -string \
  "Marola reads your calendar to fill in meeting titles and participants and to let you know when one starts." "$PLIST"
# The same texts in Brazilian Portuguese, for a Mac in that language.
cp "$ROOT/build/pt_BR.lproj/InfoPlist.strings" "$APP/Contents/Resources/pt_BR.lproj/InfoPlist.strings"
# Marola's icon in place of Electron's (Info.plist points to electron.icns).
cp "$ROOT/build/icon.icns" "$APP/Contents/Resources/electron.icns"
# The helper processes follow the main app's bundle id, as in the packaged app.
for helper in "$APP"/Contents/Frameworks/*Helper*.app; do
  id=$(plutil -extract CFBundleIdentifier raw "$helper/Contents/Info.plist")
  plutil -replace CFBundleIdentifier -string "${id/com.github.Electron/local.marola.dev}" "$helper/Contents/Info.plist"
done

"$ROOT/scripts/sign.sh" "$APP" > /dev/null
echo "$VERSION" > "$STAMP"
echo "Created: $APP"
