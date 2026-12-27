import { useTranslation } from 'react-i18next'
import './StartupScreen.css'

// One start view for every step before Home is ready (session, access check,
// Home's own start checks): the logo in the middle of a full-screen dark
// background with a small loading indicator. No delay is added; it disappears
// as soon as the step it covers is done.
function StartupScreen({ announce = true }) {
  const { t } = useTranslation('common')
  return (
    <div className="startup-screen" aria-busy="true" {...(announce ? { role: 'status', 'aria-live': 'polite' } : { 'aria-hidden': true })}>
      <img className="startup-screen-mark" src="/pwa-icon-192.png" alt="" width="72" height="72" />
      <p className="startup-screen-name">InfoOnTheGo</p>
      <span className="startup-screen-spinner" aria-hidden="true" />
      {announce ? <span className="sr-only">{t('startupLoading', { defaultValue: 'Starting InfoOnTheGo…' })}</span> : null}
    </div>
  )
}

export default StartupScreen
