# Security

## Reporting a vulnerability

Please do not open a public issue. Use [**Report a vulnerability**](https://github.com/marionascimento/Marola/security/advisories/new) on the Security tab, which is private. Say what you found, how to reproduce it and what it allows. This is a one-person project: expect an answer within about a week.

Only the latest version gets fixes.

## What to keep in mind

- The database is not encrypted, and any program running as you can read it. Use FileVault, or BitLocker on Windows.
- A transcript contains what other people say, and someone could say something meant to steer the AI. Marola runs Claude Code with no tools. Codex runs in its read-only sandbox, with the features that give it tools turned off, but the CLI has no switch that guarantees none is left. If that matters to you, choose another provider.
- An agent connected through MCP has tools of its own, and reads those same transcripts. Connect only agents you trust.
- The downloads are not signed by Microsoft or Apple yet. Each one has a checksum and an attestation of where it was built: see [Installing the downloads](docs/install.md).
