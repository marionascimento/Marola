import { useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { ClaudeAccount } from '../../../shared/types'
import { errorMessage } from '../format'
import { FieldError, Select, SettingRow, Spinner } from '../ui'

// Which Claude Code login generates the notes. The app does not choose between the logged-in accounts
// by itself, so a work meeting does not end up in a personal account.
export function ClaudeAccountPicker({ onChange }: { onChange(): void }): React.JSX.Element {
  const [accounts, setAccounts] = useState<ClaudeAccount[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([window.marola.listClaudeAccounts(), window.marola.getSettings()]).then(
      ([list, settings]) => {
        setAccounts(list)
        setSelected(settings.claudeConfigDir)
      },
      (loadError: unknown) => setError(errorMessage(loadError))
    )
  }, [])

  async function choose(value: string): Promise<void> {
    const configDir = value === '' ? null : value
    try {
      await window.marola.setClaudeConfigDir(configDir)
      setSelected(configDir)
      onChange()
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <SettingRow
      title={t('Claude account')}
      htmlFor="claude-account"
      description={t('Generates the notes and answers questions. For work meetings, use your work account.')}
    >
      {accounts === null && !error ? (
        <p className="flex h-10 items-center gap-2 text-[13px] text-muted-foreground">
          <Spinner className="size-3.5" /> {t('Looking for accounts...')}
        </p>
      ) : (
        <Select
          id="claude-account"
          size="md"
          className="w-full"
          value={selected ?? ''}
          onChange={(event) => void choose(event.target.value)}
        >
          <option value="">{t('Choose an account')}</option>
          {accounts?.map((account) => (
            <option key={account.configDir} value={account.configDir} disabled={!account.loggedIn}>
              {describe(account)}
            </option>
          ))}
        </Select>
      )}
      {error && <FieldError>{error}</FieldError>}
    </SettingRow>
  )
}

function describe(account: ClaudeAccount): string {
  const label = account.label === 'default' ? t('default') : account.label
  if (!account.loggedIn) return t('{account} (not logged in)', { account: label })
  const who = [account.email, account.organization].filter(Boolean).join(', ')
  return who ? `${label}: ${who}` : label
}
