import { t } from '../../shared/i18n'
import type { AiKeyProvider, AiSettings, Settings } from '../../shared/types'
import { AnthropicProvider } from './anthropic'
import { ClaudeCodeProvider, findClaudeBinary } from './claude-code'
import { CodexProvider, findCodexBinary } from './codex'
import { OpenAiProvider, OPENAI_URL } from './openai'
import type { AiProvider } from './provider'

// The provider chosen in Settings, ready to use; throws saying what is missing. `apiKey` decrypts the
// saved key only when the provider needs it.
export function createAiProvider(
  settings: Pick<Settings, 'claudeConfigDir' | 'claudeModel'> & { ai: Omit<AiSettings, 'keys'> },
  apiKey: (provider: AiKeyProvider) => string | null
): AiProvider {
  const { provider, models, openaiBaseUrl } = settings.ai
  switch (provider) {
    case 'claude-code': {
      const command = findClaudeBinary()
      if (!command) throw new Error(t('Claude Code was not found. Install it or choose another AI in Settings.'))
      // Never picked for the person: a work meeting must not end up in a personal account.
      const configDir = settings.claudeConfigDir ?? process.env.CLAUDE_CONFIG_DIR
      if (!configDir) throw new Error(t('Choose the Claude account in Settings.'))
      return new ClaudeCodeProvider(command, configDir, settings.claudeModel)
    }
    case 'codex': {
      const command = findCodexBinary()
      if (!command) throw new Error(t('Codex was not found. Install it or choose another AI in Settings.'))
      return new CodexProvider(command, models.codex)
    }
    case 'anthropic': {
      const key = apiKey('anthropic')
      if (!key) throw new Error(t('Add the Anthropic API key in Settings.'))
      return new AnthropicProvider(key, models.anthropic)
    }
    case 'openai': {
      const key = apiKey('openai')
      if (!key && !openaiBaseUrl) throw new Error(t('Add the OpenAI API key in Settings.'))
      if (!models.openai) throw new Error(t('Type the name of the model in Settings.'))
      return new OpenAiProvider(models.openai, key, openaiBaseUrl ?? OPENAI_URL)
    }
  }
}
