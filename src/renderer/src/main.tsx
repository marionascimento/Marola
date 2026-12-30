import '@fontsource-variable/manrope'
import '@fontsource-variable/sora'
import './styles.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { resolveLocale, setLocale, type LanguageSetting } from '../../shared/i18n'
import { App } from './App'
import { CallAlertPopup } from './components/CallAlertPopup'
import { serveSystemAudio } from './audio/system-audio'
import { DictationPill } from './components/DictationPill'

// The same bundle serves the app window and the floating ones: the call alert (#call-alert) and the
// dictation pill (#dictation).
function Screen(): React.JSX.Element {
  if (location.hash === '#call-alert') return <CallAlertPopup />
  if (location.hash === '#dictation') return <DictationPill />
  return <App />
}
if (location.hash === '#call-alert' || location.hash === '#dictation') document.documentElement.dataset.popup = ''

function applyLanguage(language: LanguageSetting): void {
  const locale = resolveLocale(language, window.marola.systemLocale)
  setLocale(locale)
  document.documentElement.lang = locale
}

// Changing the language draws everything again without unmounting: a recording in progress goes on.
function Root(): React.JSX.Element {
  const [, setVersion] = useState(0)
  useEffect(
    () =>
      window.marola.onLanguageChanged((language) => {
        applyLanguage(language)
        setVersion((version) => version + 1)
      }),
    []
  )
  return <Screen />
}

// The hidden page that captures the system audio on Windows draws nothing. Elsewhere, the language is known
// before the first draw; without the settings, the one of the system applies.
if (location.hash === '#system-audio') serveSystemAudio()
else void window.marola
  .getSettings()
  .then(
    ({ language }) => applyLanguage(language),
    () => applyLanguage('system')
  )
  .then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <Root />
      </StrictMode>
    )
  )
