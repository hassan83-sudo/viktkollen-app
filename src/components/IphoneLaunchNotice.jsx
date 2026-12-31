import { useTranslation } from 'react-i18next'
import { IPHONE_LAUNCH_GUIDE_HASH, iphoneLaunchNoticeCopy, isIosDevice } from '../content/iphoneLaunchNotice.js'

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
  const copy = iphoneLaunchNoticeCopy(i18n?.resolvedLanguage || i18n?.language)
  if (!isIosDevice()) return null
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
