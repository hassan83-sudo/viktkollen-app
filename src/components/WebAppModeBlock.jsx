import { useState } from 'react'
import {
  isAppleTouchDevice,
  WEB_APP_MODE_ADDRESS,
  WEB_APP_MODE_SUPPORT_EMAIL,
  webAppModeBlockCopy,
} from '../services/webAppModeBlock.js'
import './WebAppModeBlock.css'

// Shown instead of the whole app in installed web app mode (see
// src/services/webAppModeBlock.js). Nothing behind it starts: no sign-up,
// sign-in, scanning, free trial, purchase or upgrade. There is no way past it;
// the guide and Customer Service stay available.
const GUIDES = Object.freeze({
  ios: { src: '/guides/iphone-ipad-safari-all-steps-2col.webp?v=20261231', width: 812, height: 3054 },
  other: { src: '/guides/use-without-installation-all-steps-2col.webp', width: 1202, height: 2175 },
})

function WarningIcon() {
  return (
    <svg className="web-app-block-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3.2 22 20.5H2L12 3.2Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M12 9.5v5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="12" cy="17.4" r="1.1" fill="currentColor" />
    </svg>
  )
}

function deviceLanguage() {
  if (typeof navigator === 'undefined') return 'en'
  const list = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language]
  return String(list[0] || 'en')
}

export default function WebAppModeBlock({ ios = isAppleTouchDevice() }) {
  // The app itself runs in English only; the block screen follows the
  // device language so Swedish devices get the Swedish text.
  const language = deviceLanguage().toLowerCase().startsWith('sv') ? 'sv' : 'en'
  const copy = webAppModeBlockCopy(language)
  const [guideOpen, setGuideOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const guide = ios ? GUIDES.ios : GUIDES.other

  async function copyAddress() {
    try {
      await navigator.clipboard?.writeText(`https://${WEB_APP_MODE_ADDRESS}/`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      // The address stays visible and selectable.
    }
  }

  return (
    <main className="web-app-block" lang={language} aria-labelledby="web-app-block-title">
      <p className="web-app-block-brand">InfoOnTheGo</p>
      <section className="web-app-block-card">
        <WarningIcon />
        <h1 id="web-app-block-title">{copy.title}</h1>
        <p className="web-app-block-lead">{copy.body}</p>
        <hr />
        {ios ? (
          <>
            <p className="web-app-block-device">
              {copy.iosBefore}<strong>{copy.iosToggle}</strong>{copy.iosAfter}
            </p>
            <p className="web-app-block-device web-app-block-note">{copy.iosMissing}</p>
          </>
        ) : (
          <p className="web-app-block-device">{copy.other}</p>
        )}
        <button className="web-app-block-address" type="button" onClick={copyAddress} aria-label={`${copy.copyAddress}: ${WEB_APP_MODE_ADDRESS}`}>
          {WEB_APP_MODE_ADDRESS}
          {copied ? <span className="web-app-block-copied" role="status"> · {copy.copied}</span> : null}
        </button>
        <button className="web-app-block-guide-button" type="button" aria-expanded={guideOpen} aria-controls="web-app-block-guide" onClick={() => setGuideOpen((open) => !open)}>
          {guideOpen ? copy.hideGuide : copy.guide}
        </button>
        {guideOpen ? (
          <figure className="web-app-block-guide" id="web-app-block-guide">
            <img alt={copy.guideAlt} decoding="async" height={guide.height} src={guide.src} width={guide.width} />
          </figure>
        ) : null}
      </section>
      <p className="web-app-block-support">
        <a href={`mailto:${WEB_APP_MODE_SUPPORT_EMAIL}`} aria-label={`${copy.supportText}: ${WEB_APP_MODE_SUPPORT_EMAIL}`}>{copy.support}</a>
        <span className="web-app-block-support-email">{WEB_APP_MODE_SUPPORT_EMAIL}</span>
      </p>
    </main>
  )
}
