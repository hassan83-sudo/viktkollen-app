import { useRef, useState } from 'react'
import { useScanAccess } from './useScanAccess.js'

const CATEGORIES = [
  { icon: 'paw', label: 'Animals, birds, fish & insects' },
  { icon: 'leaf', label: 'Plants, trees & flowers' },
  { icon: 'apple', label: 'Raw fruit, berries, vegetables, nuts & seeds' },
  { icon: 'flag', label: 'Country flags' },
]

function CategoryIcon({ name }) {
  const common = {
    'aria-hidden': 'true',
    className: 'discover-category-icon',
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeWidth: 1.8,
    viewBox: '0 0 24 24',
  }
  if (name === 'paw') {
    return (
      <svg {...common}>
        <ellipse cx="5.2" cy="10.2" rx="1.9" ry="2.4" />
        <ellipse cx="9.2" cy="5.6" rx="1.9" ry="2.5" />
        <ellipse cx="14.8" cy="5.6" rx="1.9" ry="2.5" />
        <ellipse cx="18.8" cy="10.2" rx="1.9" ry="2.4" />
        <path d="M12 11.2c-2.6 0-5.6 3.6-5.6 6.2 0 2 1.6 2.9 3.2 2.5 1-.3 1.6-.7 2.4-.7s1.4.4 2.4.7c1.6.4 3.2-.5 3.2-2.5 0-2.6-3-6.2-5.6-6.2z" />
      </svg>
    )
  }
  if (name === 'leaf') {
    return (
      <svg {...common}>
        <path d="M20 4C11 4 5 8.5 5 15c0 2.2.9 3.7 2.3 4.6C14.5 19.8 20 13.5 20 4z" />
        <path d="M3.5 21.5C7 16.5 11 12.5 15.5 9" />
      </svg>
    )
  }
  if (name === 'apple') {
    return (
      <svg {...common}>
        <path d="M12 7.5c-1.4-1-3.4-1.4-5-.6C4.6 8 3.8 11 4.6 14.2 5.5 17.8 8 21 10 21c.9 0 1.3-.5 2-.5s1.1.5 2 .5c2 0 4.5-3.2 5.4-6.8.8-3.2 0-6.2-2.4-7.3-1.6-.8-3.6-.4-5 .6z" />
        <path d="M12 7.5c0-2 .8-3.6 2.6-4.6" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M5 21.5V3.5" />
      <path d="M5 4.5c3.5-2 6.5 2 10 0l3.5-1v10l-3.5 1c-3.5 2-6.5-2-10 0" />
    </svg>
  )
}

function CameraIcon() {
  return (
    <svg aria-hidden="true" className="discover-scan-icon" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M4 7.5h3l1.6-2.5h6.8L17 7.5h3a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 4 7.5z" />
      <circle cx="12" cy="13.5" r="3.6" />
    </svg>
  )
}

// Discover (home): one tap on Scan opens the phone camera directly. The photo is
// handed to the existing Nature scan, which still asks for consent before anything
// is sent for analysis.
const TRIAL_ERRORS = {
  CUSTOMER_NOT_ELIGIBLE: 'Confirm that you are 18 or older and choose a country where Info on the go is available.',
  TRIAL_ALREADY_USED: 'Your free trial has already been used. Choose a paid plan to keep scanning.',
  ACTIVE_PERIOD_EXISTS: 'You already have an active plan.',
  CHECKOUT_IN_PROGRESS: 'You have a payment in progress. Complete it or wait for it to expire.',
}

export default function DiscoverCard({ onPhoto, isAdmin = false, onChoosePlan }) {
  const inputRef = useRef(null)
  const access = useScanAccess({ isAdmin })
  const [trialBusy, setTrialBusy] = useState(false)
  const [trialMessage, setTrialMessage] = useState('')

  async function startTrial() {
    if (trialBusy) return
    setTrialBusy(true)
    setTrialMessage('')
    const result = await access.startTrial().catch(() => ({ ok: false }))
    setTrialBusy(false)
    setTrialMessage(result.ok ? 'Your free 30 days have started: 5 scans, no automatic charge.' : TRIAL_ERRORS[result.code] || 'The free trial could not be started. Please try again.')
  }

  function openCamera() {
    const input = inputRef.current
    if (!input) return
    input.value = ''
    input.click()
  }

  function handleChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onPhoto?.(file)
  }

  return (
    <section className="discover-card" aria-labelledby="discover-card-title">
      <div className="discover-hero">
        <picture>
          <source
            sizes="(max-width: 560px) 100vw, 560px"
            srcSet="/discover-robin-640.webp 640w, /discover-robin-1200.webp 1200w"
            type="image/webp"
          />
          <img
            alt=""
            className="discover-hero-image"
            decoding="async"
            fetchPriority="high"
            height="600"
            src="/discover-robin-640.webp"
            width="1200"
          />
        </picture>
        <span className="discover-scan-frame" aria-hidden="true">
          <i /><i /><i /><i />
        </span>
        <h2 className="discover-title" id="discover-card-title">Discover</h2>
      </div>
      <ul className="discover-categories">
        {CATEGORIES.map((category) => (
          <li key={category.icon}>
            <CategoryIcon name={category.icon} />
            <span>{category.label}</span>
          </li>
        ))}
      </ul>
      <input
        ref={inputRef}
        accept="image/*"
        aria-hidden="true"
        capture="environment"
        className="discover-camera-input"
        tabIndex={-1}
        type="file"
        onChange={handleChange}
      />
      {access.status === 'allowed' ? (
        <button className="discover-scan-button" type="button" onClick={openCamera}>
          <CameraIcon />
          <span>Scan</span>
        </button>
      ) : null}
      {access.status === 'none' ? (
        <div className="discover-start-options" role="group" aria-label="Get started">
          {access.trialAvailable ? (
            <button className="discover-scan-button" type="button" onClick={startTrial} disabled={trialBusy}>
              <span>{trialBusy ? 'Starting…' : 'Start 30 days free'}</span>
            </button>
          ) : null}
          <button className="discover-scan-button discover-plan-button" type="button" onClick={() => onChoosePlan?.()}>
            <span>Choose a paid plan</span>
          </button>
          {access.trialAvailable ? <p className="discover-start-note">5 scans for 30 days. No payment details and no automatic charge.</p> : null}
        </div>
      ) : null}
      {trialMessage ? <p className="discover-start-note" role="status">{trialMessage}</p> : null}
    </section>
  )
}
