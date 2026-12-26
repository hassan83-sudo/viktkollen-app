import { useEffect, useRef } from 'react'

import { HELP_INFORMATION_ITEMS } from '../../content/helpInformation.jsx'
import './CustomerAccount.css'

const paths = {
  leaf: 'M20 3C10 3 4 5 4 13a7 7 0 0 0 7 7c8 0 10-9 9-17ZM3 21l11-11',
  card: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 10h20M6 15h3',
  lock: 'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  shield: 'M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6ZM8 12l3 3 5-6',
  document: 'M5 2h10l5 5v15H5ZM14 2v6h6M9 12h7M9 16h6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6M12 7v.3',
  list: 'M5 4h14v16H5ZM5 8h14M5 12h14M5 16h14',
}

function SymbolIcon({ name }) {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

function Disclosure({ anchorId, icon, label, children }) {
  const ref = useRef(null)
  // Opened once when linked to (for example #privacy-policy from Nature scan).
  useEffect(() => {
    const element = ref.current
    if (!element || !anchorId || window.location.hash !== `#${anchorId}`) return
    element.open = true
    element.scrollIntoView?.({ block: 'start' })
  }, [anchorId])
  return (
    <details id={anchorId} ref={ref}>
      <summary className="customer-row"><SymbolIcon name={icon} />{label}</summary>
      <div className="customer-detail">{children}</div>
    </details>
  )
}

export default function CustomerAccount({ email, onSubscription }) {
  return (
    <>
      <div className="customer-identity">
        <SymbolIcon name="leaf" />
        <div>Signed in as<strong>{email}</strong></div>
      </div>
      <h2>Account</h2>
      <div className="customer-group">
        <button type="button" className="customer-row" onClick={onSubscription}>
          <SymbolIcon name="card" />Subscription
        </button>
        <Disclosure icon="lock" label="Change password">
          <div data-password-slot="" />
        </Disclosure>
      </div>
    </>
  )
}

export function CustomerInformation({ terms, privacy, company }) {
  return (
    <>
      <h2>Privacy &amp; information</h2>
      <div className="customer-group">
        <Disclosure icon="shield" label="Image analysis consent">
          <p>Each time you open Nature scan, you can choose whether to send photos to an AI provider (Google or OpenAI) for identification. Close Nature scan to end that session.</p>
        </Disclosure>
        <Disclosure anchorId="privacy-policy" icon="document" label="Privacy policy">{privacy}</Disclosure>
        <Disclosure icon="document" label="Purchase terms">{terms}</Disclosure>
        <Disclosure icon="info" label="About InfoOnTheGo">{company}</Disclosure>
      </div>
    </>
  )
}

// Help & Information: practical help moved here from Tips & Updates.
// The whole card opens and closes; it starts closed. Each row then opens in
// place, and nothing is loaded until it is opened. Items marked `hidden`
// (Technology & AI for now) keep their content but are not shown.
export function HelpInformation() {
  return (
    <details className="help-information">
      <summary className="help-information-title" id="help-information-heading"><SymbolIcon name="list" />Help &amp; Information</summary>
      {HELP_INFORMATION_ITEMS.filter((item) => !item.hidden).map((item) => (
        <details className="help-information-item" id={`help-${item.id}`} key={item.id}>
          <summary className="help-information-row">{item.title}</summary>
          <div className="help-information-detail">{item.body}</div>
        </details>
      ))}
    </details>
  )
}
