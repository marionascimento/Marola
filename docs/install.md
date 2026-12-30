# Installing the downloads

**English** · [Português](install.pt-BR.md)

The files are in [Releases](https://github.com/marionascimento/Marola/releases). They are not signed by Microsoft or Apple yet ([#10](https://github.com/marionascimento/Marola/issues/10)), so the system warns before opening them. The warning means that it does not know who made the file, not that it found something wrong. If you prefer not to go past it, [build Marola from source](../README.md#build-from-source).

Download only from this repository, and check the file first if you can.

## Check the file

**Checksum.** Compare the result with the line of the same file in `SHA256SUMS.txt`, in the release.

```powershell
Get-FileHash .\Marola-Setup-*.exe     # Windows, in PowerShell
```

```bash
shasum -a 256 Marola-*.dmg            # macOS
```

**Origin.** Each file has an [attestation](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations) that GitHub signs when it builds it. With the [GitHub CLI](https://cli.github.com):

```bash
gh attestation verify <file> --repo marionascimento/Marola
```

It confirms that the file was built by this repository's workflow, from public code, and was not changed since. It is not a signature that Windows or macOS recognize, so the warnings are the same.

## Windows

Windows 10 or 11, 64-bit.

1. If the browser holds the download, choose to keep the file.
2. Open `Marola-Setup-...exe`. If "Windows protected your PC" appears, click **More info** and then **Run anyway**.
3. Marola installs for your user only, without an administrator password, and opens.

On Windows 11, **Smart App Control** can block unsigned apps with no way to allow just one. Do not turn it off for Marola: wait for the signed version. A company computer may also block it: ask whoever manages it.

**Without installing:** extract the whole `.zip` to a folder and open `Marola.exe`. Meetings and the model still go to `%APPDATA%\marola`, not to that folder.

**To remove it:** Settings > Apps. Your meetings and the model stay in `%APPDATA%\marola`; delete that folder to erase them too.

## macOS

A Mac with Apple Silicon and macOS 14.2 or later.

1. Open the `.dmg` and drag Marola to **Applications**.
2. Open Marola. macOS says that it could not verify the app: close the warning.
3. In **System Settings > Privacy & Security**, near the end, click **Open Anyway** next to Marola, and confirm.

Until the app is signed by Apple, macOS may ask for the microphone and system audio permissions again after each update.

**To remove it:** move Marola to the Trash. Your meetings and the model stay in `~/Library/Application Support/marola`.
