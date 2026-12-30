# Privacy

Marola has no server, account, analytics or telemetry. Its author receives nothing from your use of it.

## What stays on your computer

Everything is in `~/Library/Application Support/marola/`, or `%APPDATA%\marola\` on Windows:

- `marola.db`: meetings, transcripts, notes, tasks, folders, templates, questions, recent dictations and settings. It is a regular SQLite file, **not encrypted** by Marola; turn on FileVault, or BitLocker on Windows, to protect the disk.
- `marola.log`: technical events, such as when a recording started and the audio level.
- `tmp/`: the audio of the call while a meeting is being recorded, used to tell the voices apart. It is deleted right after. Your microphone is not written to disk.
- `meet-diagnostics.jsonl`: only if the participants of a Google Meet call could not be read. It holds the structure of that page, to help fix the reading, and may contain names. It is never sent anywhere.

Audio is transcribed on the computer and never leaves it.

## What leaves your computer

- **The AI you choose** receives text when it writes notes or answers a question: the transcript, your notes, the title, the date, the names of the participants, and the names and descriptions of your folders. A question about several meetings sends their notes. The provider handles that text under its own terms and privacy policy. With a local model, the text stays on your computer or network.
- **Agents you connect through MCP** read what they ask for, and pass it to the model they use.
- **Downloads** of the speech models, from Hugging Face and GitHub.

## Permissions on the Mac

| Permission | Why | Required |
|---|---|---|
| Microphone | Your voice, in meetings and dictation | Yes |
| System audio recording | The voices of the other people | For calls |
| Calendars | Titles, participants and alerts. Marola only reads | No |
| Accessibility | Reads the Meet or Teams tab in Chrome (who is there, who is speaking, mute); pastes dictation and, if the option is on, reads the text around the field for spelling names | No |

## API keys

Encrypted with Electron's [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage), whose key is kept by the system (the keychain on macOS, your user account on Windows), and sent only to the provider they belong to. Marola never reads the login of Claude Code or Codex.

## Deleting

Deleting a meeting in the app removes its transcript, notes and questions. To remove everything, quit Marola and delete the folder above.

## Recording other people

You are responsible for having the consent the law asks for where you and the others are.
