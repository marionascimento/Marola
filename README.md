<p align="center">
  <img src="resources/icon.png" width="96" alt="">
</p>

<h1 align="center">Marola</h1>

<p align="center">
  Meeting notes for macOS and Windows. Transcribed on your computer, written up by the AI you already use.
</p>

<p align="center">
  <strong>English</strong> · <a href="README.pt-BR.md">Português</a>
</p>

![A meeting in Marola, with the summary and the next steps](docs/images/meeting.png)

Marola is an open source alternative to Granola. It listens to your microphone and to the audio of the call, transcribes both locally, and turns your own notes plus the transcript into a summary with decisions and tasks. No bot joins the meeting.

- **Local transcription.** Parakeet runs on your computer: on the Neural Engine of a Mac, or on the processor of a PC. Audio never leaves it.
- **Your AI.** Use the Claude Code or Codex you are already signed in to, an Anthropic or OpenAI key, or a local model through Ollama or LM Studio.
- **Your notes first.** What you write during the meeting becomes the backbone of the summary; the AI fills in the rest.
- **MCP server.** Claude Code, Codex and other agents can read your meetings and update your tasks.
- **Who said what.** Voices are told apart after the call, and named from the Google Meet or Teams tab in Chrome.
- **The rest of the day.** Calendar, call alerts, folders, tasks across meetings, questions about past meetings, note templates and voice dictation in any app.

The interface is in English and Brazilian Portuguese. Transcription supports the 25 European languages of Parakeet; it has been used most in Portuguese.

> [!NOTE]
> Marola is young, in beta, and made by one person. On Windows it records, transcribes and writes the notes; calendar, call alerts, dictation and telling voices apart are only on the Mac for now.

## Download

| System | File |
|---|---|
| Windows 10 or 11, 64-bit | [Installer (.exe)](https://github.com/marionascimento/Marola/releases/download/v0.2.0-beta.1/Marola-Setup-0.2.0-beta.1-windows-x64.exe) · [Portable (.zip)](https://github.com/marionascimento/Marola/releases/download/v0.2.0-beta.1/Marola-0.2.0-beta.1-windows-x64.zip) |
| Mac with Apple Silicon, macOS 14.2 or later | [Disk image (.dmg)](https://github.com/marionascimento/Marola/releases/download/v0.2.0-beta.1/Marola-0.2.0-beta.1-macos-arm64.dmg) |

The files are not signed by Microsoft or Apple yet, so the system warns when you open them. [Read how to check and open them](docs/install.md) first.

You also need one of these for the notes: [Claude Code](https://code.claude.com/docs), [Codex CLI](https://github.com/openai/codex), an API key, or a local model server.

## Build from source

On a Mac (for Windows, see [CONTRIBUTING.md](CONTRIBUTING.md#on-windows)), you need:

- A Mac with Apple Silicon and macOS 14.2 or later
- [Node.js](https://nodejs.org) 22.13 or later
- Xcode or its command line tools, with Swift 5.10 or later (`xcode-select --install`)
- About 2 GB of free disk space

```bash
git clone https://github.com/marionascimento/Marola.git
cd Marola
npm install
npm run native:build       # Swift helpers: system audio, transcription, calendar...
scripts/make-cert.sh       # optional: a local certificate, so macOS remembers the permissions
```

Try it without installing:

```bash
npm run start:mac
```

Or install it as an app:

```bash
npm run package
ditto dist/mac-arm64/Marola.app /Applications/Marola.app
```

`make-cert.sh` creates a self-signed certificate in its own keychain, only to sign Marola on your Mac. Without it, macOS asks for the permissions again after every build.

## First meeting

1. The first time, Marola downloads the transcription model (about 630 MB) and asks which AI to use. **Test** checks that it answers.
2. Click **New meeting**, or **Record** on the alert that appears when a call opens the microphone.
3. On the Mac, allow the microphone and system audio when macOS asks. Marola does not ask for screen recording.
4. Write down what matters to you. When the call ends, the recording stops and the notes are written.

Wear headphones: without them, the other voices leak into your microphone.

The [guide](docs/guide.md) covers everything else.

> [!IMPORTANT]
> Marola does not tell the other people that they are being recorded. In many places you need their consent. Asking is up to you.

## Choosing the AI

| Option | What you need | Cost |
|---|---|---|
| Claude Code | `claude` installed and signed in | Your Claude plan |
| Codex | `codex` installed and signed in | Your ChatGPT plan |
| Anthropic | API key | Per use |
| OpenAI or compatible | API key, or the address of a local server | Per use, or free if local |

With Claude Code and Codex, Marola runs the official program on your computer, the way you would in the terminal. It never reads or stores your login. Whether a plan covers this use is defined by the terms of each company, which can change: if in doubt, or for work with formal requirements, use an API key. API keys are encrypted with a key kept by the system.

## MCP server

Let your agents read meetings and manage tasks, with the app open or closed. After `npm run build`:

```bash
claude mcp add marola --scope user -- node "$PWD/out/main/mcp.js"
codex mcp add marola -- node "$PWD/out/main/mcp.js"
```

Then ask things like "what do I owe the Acme project this week?" or "mark the budget task as done". The [tools are listed in the guide](docs/guide.md#mcp-server).

## Privacy

The audio, transcripts and notes stay in a folder on your computer. The **text** of a meeting goes to the AI you chose, when it writes notes or answers a question; with a local model, it goes nowhere. There is no account, server or telemetry. Details in [PRIVACY.md](PRIVACY.md).

## Contributing

Bug reports, ideas, translations and code are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). For security problems, see [SECURITY.md](SECURITY.md).

## Credits and license

[MIT](LICENSE) © Mario Nascimento.

The transcription is the work of others: Parakeet by NVIDIA, Parakeet Ultra by Moondream, its Core ML version and [FluidAudio](https://github.com/FluidInference/FluidAudio) by FluidInference, and [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). The models are under CC-BY-4.0. Full list in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Marola is not affiliated with Granola, Anthropic, OpenAI, Google or Microsoft.
