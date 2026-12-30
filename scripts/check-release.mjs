// Before a release: the tag, package.json, the changelog and the download links of both READMEs must name the
// same version. Writes the release notes to stdout.
// Usage: node scripts/check-release.mjs v0.2.0
import { readFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8')
const { version } = JSON.parse(read('package.json'))
const problems = []

const tag = process.argv[2]
if (tag !== `v${version}`) problems.push(`the tag is ${tag} and package.json says ${version}`)

const section = read('CHANGELOG.md').split(/^## /m).find((part) => part.startsWith(`[${version}]`))
if (!section) problems.push(`CHANGELOG.md has no section for ${version}`)

for (const readme of ['README.md', 'README.pt-BR.md']) {
  const links = [...read(readme).matchAll(/releases\/download\/v([^/]+)\/([^)\s]+)/g)]
  if (links.length === 0) problems.push(`${readme} has no download links`)
  for (const [, linked, file] of links) {
    if (linked !== version || !file.includes(version)) problems.push(`${readme} links to ${linked}/${file}`)
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}

const repository = 'https://github.com/marionascimento/Marola'
console.log(`${section.slice(section.indexOf('\n')).split(/^\[/m)[0].trim()}

## Install

| System | File |
|---|---|
| Windows 10 or 11, 64-bit | \`Marola-Setup-${version}-windows-x64.exe\` |
| Windows, without installing | \`Marola-${version}-windows-x64.zip\` |
| Mac with Apple Silicon, macOS 14.2 or later | \`Marola-${version}-macos-arm64.dmg\` |

These files are not signed by Microsoft or Apple yet, so the system warns when you open them. [What you will see, and how to check the files](${repository}/blob/v${version}/docs/install.md).`)
