# Contributing

Thank you for helping. Issues and pull requests can be in English or Portuguese; code, comments and commits are in English.

## Reporting a bug or an idea

Look for an existing [issue](https://github.com/marionascimento/Marola/issues) first. **Never paste real transcripts, notes, `marola.db` or logs with names in them**: describe the problem or reproduce it with made-up content.

For a large change, open an issue before writing the code, so we agree on the direction.

## Setting up

Follow [Install](README.md#install) in the README. Then:

| Command | What it does |
|---|---|
| `npm run start:mac` | Builds and opens the app with its own macOS permissions |
| `npm run dev` | Hot reload. The permissions go to the terminal, and system audio may be silent |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit tests, in seconds |
| `npm run sample:ptbr` | Creates the synthetic meeting the tests below use |
| `npm run e2e` | Records a meeting with fake audio, devices and AI, and checks the interface |
| `npm run e2e:basic` | The shortest recording test, on the CPU engine; it also runs on Windows |
| `npm run e2e:switch`, `e2e:mute`, `e2e:tray` | Changing calls, muting in the call, menu bar |
| `npm run check:real`, `check:meet`, `check:teams`, `check:dictation`, `check:headset` | The same with the real microphone, speakers and permissions |
| `npm run bench -- file.wav` | Speed, memory and word error rate |
| `npm run notes -- file.m4a --ai codex` | Transcribes a file and writes notes with a real AI (uses your quota) |

Tests use a temporary data folder (`MAROLA_DATA_DIR`) and never touch your meetings.

### On Windows

Recording, transcription and notes work ([#6](https://github.com/marionascimento/Marola/issues/6)). Calendar, call alerts, dictation, telling voices apart and Parakeet Ultra need the Swift helpers and are hidden. With Node.js and Git installed, in Git Bash:

```bash
npm install && npx install-electron
npm run dev
```

`npm run package:win` creates the installer and the `.zip` in `dist/`.

### Releasing

1. In a pull request, set the version in `package.json`, `CHANGELOG.md` and the download links of both READMEs. `node scripts/check-release.mjs v<version>` checks them.
2. After the merge, push the tag `v<version>`. The [release workflow](.github/workflows/release.yml) builds the files, the checksums and the attestations, and leaves them in a draft release.
3. Try the files of the draft and publish it. A version with a hyphen, such as `0.2.0-beta.1`, is a pre-release.

## Where things are

| Folder | What |
|---|---|
| `src/main` | Electron main process: recording, transcription, database, calls, dictation |
| `src/main/ai` | One file per AI provider, all behind the interface in `provider.ts` |
| `src/main/platform` | What depends on the operating system, behind the interface in `types.ts` |
| `src/main/notes` | The notes prompt and its schema |
| `src/renderer` | Interface, in React and Tailwind |
| `src/shared` | Logic with no Electron or DOM, used by all sides and the easiest to test |
| `src/mcp` | MCP server |
| `native` | Swift helpers: system audio, transcription and diarization, calendar, call detection, dictation |

## Pull requests

- Keep each one about a single thing, and say why it is needed.
- Add or update a test for behavior that changed. Run `npm run typecheck` and `npm test`; for anything in recording or the interface, `npm run e2e` too.
- Follow the style around you: few dependencies, comments that explain why.
- No real data in tests, samples or screenshots.

By contributing, you agree that your work is under the [MIT License](LICENSE).

## Translating

The key of each text is the English one, in `t('...')`; the translations are in `src/shared/locales/`. `npm test` says which ones are missing. For a new language, copy the `pt-BR` folder, register it in `src/shared/i18n.ts` and in the language settings, and translate the macOS permission texts in `build/`.

## Adding an AI provider

Implement `AiProvider` (`json` for the notes, `ask` for questions), add it to `createAiProvider` and to Settings. If the service speaks the OpenAI chat completions API, it already works through **Server address**.
