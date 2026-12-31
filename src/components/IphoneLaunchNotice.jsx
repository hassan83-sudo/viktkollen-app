import { useTranslation } from 'react-i18next'
import { IPHONE_LAUNCH_GUIDE_HASH, iphoneLaunchNoticeCopy, isIosDevice, webAppBlockNoticeCopy } from '../content/iphoneLaunchNotice.js'
import { isWebAppModeBlockEnabled } from '../services/webAppModeBlock.js'

export function openIphoneInstallGuide(event) {
  event?.preventDefault?.()
  const next = IPHONE_LAUNCH_GUIDE_HASH
  if (typeof window === 'undefined') return
  if (window.location.hash === next) {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    return
  }
  window.location.hash = next.replace(/^#/, '')
}

export default function IphoneLaunchNotice({
  compact = false,
  showOptions = false,
  guideHref = IPHONE_LAUNCH_GUIDE_HASH,
}) {
  const { i18n } = useTranslation()
  const language = i18n?.resolvedLanguage || i18n?.language
  const copy = iphoneLaunchNoticeCopy(language)
  const ios = isIosDevice()
  // Installed web app mode blocked on every device: the same notice for all.
  if (isWebAppModeBlockEnabled()) {
    const block = webAppBlockNoticeCopy(language)
    return (
      <aside className={`iphone-launch-notice web-app-block-notice${compact ? ' is-compact' : ''}`} role="note">
        <h3 className="iphone-launch-notice-title">{block.title}</h3>
        {block.paragraphs.map((text) => (
          <p key={text}>{text}</p>
        ))}
        {ios ? <p>{block.iosShortcut}</p> : null}
        {ios ? <p>{copy.missingToggle}</p> : null}
        <p>{block.contact}</p>
        <p>
          <a className="iphone-launch-notice-link" href={guideHref} onClick={openIphoneInstallGuide}>
            {copy.guideLink}
          </a>
        </p>
      </aside>
    )
  }
  if (!ios) return null
  return (
    <aside className={`iphone-launch-notice${compact ? ' is-compact' : ''}`} role="note">
      <h3 className="iphone-launch-notice-title">{copy.title}</h3>
      {showOptions ? (
        <>
          <p className="iphone-launch-notice-options-title">{copy.optionsTitle}</p>
          <ul className="iphone-launch-notice-options">
            <li>{copy.optionBrowser}</li>
            <li>{copy.optionShortcut}</li>
          </ul>
        </>
      ) : null}
      {copy.paragraphs.map((text) => (
        <p key={text}>{text}</p>
      ))}
      <p>{copy.missingToggle}</p>
      <p>
        <a className="iphone-launch-notice-link" href={guideHref} onClick={openIphoneInstallGuide}>
          {copy.guideLink}
        </a>
      </p>
    </aside>
  )
}
