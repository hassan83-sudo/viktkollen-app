import { appSections, getBottomNavActiveSectionId } from '../../services/navigation/appSections.js'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useSupportUnreadCount } from '../../features/aiHelp/supportUnread.js'
import { isCustomerVisibleAppSection } from '../../services/customerSurface.js'

function BottomNavigation({
  activeSection = 'home',
  isAdmin = false,
  onSectionChange,
  showNotices = true,
  showSocial = true,
  userId = null,
}) {
  const { t } = useTranslation('navigation')
  const unreadSupport = useSupportUnreadCount(userId)
  const normalizedActiveSection = getBottomNavActiveSectionId(activeSection)
  // Customers see Hem, Kundtjänst and Inställningar; admins keep every tab (#236).
  const sections = appSections.filter((section) =>
    isCustomerVisibleAppSection(section.id, isAdmin) &&
    (section.id !== 'social' || showSocial) &&
    (section.id !== 'notices' || showNotices))

  // iPhone: a tap while the page is still gliding after a scroll only stops
  // the scroll and never becomes a click, so the tab needed a second tap.
  // A short, still touch on a tab therefore navigates on touchend itself.
  const touchRef = useRef(null)
  const lastTouchNavRef = useRef({ sectionId: '', at: 0 })

  function navigate(sectionId) {
    if (!onSectionChange) return
    onSectionChange(sectionId)
  }

  function handleNavigation(event, sectionId) {
    if (!onSectionChange) {
      return
    }

    event.preventDefault()
    // The click that may follow a touch that already navigated.
    const last = lastTouchNavRef.current
    if (last.sectionId === sectionId && event.timeStamp - last.at < 800) return
    navigate(sectionId)
  }

  function handleTouchStart(event) {
    const touch = event.touches?.[0]
    touchRef.current = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null
  }

  function handleTouchEnd(event, sectionId) {
    const start = touchRef.current
    touchRef.current = null
    const touch = event.changedTouches?.[0]
    if (!start || !touch || !onSectionChange) return
    const still = Math.abs(touch.clientX - start.x) < 12 && Math.abs(touch.clientY - start.y) < 12
    if (!still || event.timeStamp - start.at > 800) return
    if (event.cancelable) event.preventDefault()
    lastTouchNavRef.current = { sectionId, at: event.timeStamp }
    navigate(sectionId)
  }

  return (
    <nav
      className="bottom-nav"
      aria-label={t('mainNavigation')}
      style={{ '--bottom-nav-count': sections.length }}
    >
      <style>{`
        .bottom-nav { display: grid !important; grid-template-columns: repeat(var(--bottom-nav-count), minmax(0, 1fr)) !important; }
        .bottom-nav > a { min-width: 0 !important; width: 100% !important; display: flex !important; flex-direction: column !important; align-items: center !important; justify-content: center !important; gap: 4px !important; padding: 6px 2px !important; text-align: center !important; overflow: hidden; }
        .bottom-nav > a > span { display: flex; align-items: center; justify-content: center; height: 24px; font-size: 21px; line-height: 1; }
        .bottom-nav > a > strong { display: block !important; position: static !important; max-width: 100%; font-size: clamp(8px, 2.2vw, 11px) !important; line-height: 1.15 !important; white-space: nowrap !important; overflow: hidden; }
        .bottom-nav > a > strong.nav-tips-label { white-space: normal !important; line-height: 1 !important; }
        .bottom-nav > a > span.nav-icon { height: 28px; font-size: 25px; }
        .bottom-nav .tips-bulb { width: 29px; height: 29px; color: #FACC60; }
        .bottom-nav .support-headset { width: 29px; height: 29px; color: #36e4df; }
        .bottom-nav .nav-icon-more { color: #93C5FD; font-variant-emoji: text; }
        .bottom-nav .nav-icon { position: relative; }
        .bottom-nav .nav-unread { position: absolute; top: -4px; right: -8px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: #dc2626; color: #fff; font-size: 10px; line-height: 16px; font-weight: 700; }
      `}</style>
      {sections.map((section) => {
        const isActive = section.id === normalizedActiveSection
        const label = t(`sections.${section.id}.label`, { defaultValue: section.label })
        const showUnread = section.id === 'support' && unreadSupport > 0

        return (
          // A11Y-8G (WCAG 2.5.3): the name is the visible label (the icon is
          // aria-hidden), so voice control can use what is on screen.
          <a
            aria-current={isActive ? 'page' : undefined}
            aria-label={section.id === 'tips' ? label : undefined}
            className={isActive ? 'is-active' : ''}
            href={`#app-section-${section.id}`}
            key={section.id}
            onClick={(event) => handleNavigation(event, section.id)}
            onTouchStart={handleTouchStart}
            onTouchEnd={(event) => handleTouchEnd(event, section.id)}
            onTouchCancel={() => { touchRef.current = null }}
          >
            <span className={`nav-icon nav-icon-${section.id}`} aria-hidden="true">{section.id === 'support' ? (
              <svg className="support-headset" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 13v-2a8 8 0 0 1 16 0v2" />
                <rect x="2.5" y="12" width="4" height="7" rx="2" />
                <rect x="17.5" y="12" width="4" height="7" rx="2" />
                <path d="M19.5 19c0 2-2.5 3-5.5 3h-2" />
                <rect x="10" y="20.5" width="4" height="2" rx="1" />
              </svg>
            ) : section.id === 'tips' ? (
              <svg className="tips-bulb" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18h6M10 22h4M8 14a6 6 0 1 1 8 0c-.7.6-1 1.3-1 2h-6c0-.7-.3-1.4-1-2Z" />
              </svg>
            ) : section.icon}{showUnread && <span className="nav-unread">{unreadSupport > 9 ? '9+' : unreadSupport}</span>}</span>
            {section.id === 'tips' ? <strong className="nav-tips-label">Tips &amp;<br />Updates</strong> : <strong>{label}</strong>}
            {showUnread && <span className="sr-only">{unreadSupport} {t('unreadSupportReplies', { defaultValue: 'olästa svar' })}</span>}
          </a>
        )
      })}
    </nav>
  )
}

export default BottomNavigation
