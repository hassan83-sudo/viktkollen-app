import { useState } from 'react'
import MoreScansRequest from '../billing/MoreScansRequest.jsx'
import './TipsUpdatesSection.css'

const SHARE_URL = 'https://infoonthego.vercel.app/'

// Simple line icons, drawn in the card's accent colour.
const ICON_PATHS = {
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z',
  warning: 'M12 3 2 21h20L12 3zM12 10v5M12 18h.01',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5M12 17.5h.01',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  image: 'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M15.5 8.5h.01',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  swap: 'M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4',
  spark: 'M12 2v20M2 12h20M5 5l14 14M19 5 5 19',
  store: 'M4 9h16v11H4zM3 4h18l-1 5H4L3 4zM9 13h6',
}

function Icon({ name }) {
  return (
    <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d={ICON_PATHS[name]} />
    </svg>
  )
}

// Place for a future instruction image or video. Nothing is shown until a
// card is given `media` ({ type: 'image' | 'video', src, alt }).
function TipMedia({ media }) {
  if (!media?.src) return null
  return (
    <figure className="tips-card-media">
      {media.type === 'video'
        ? <video controls preload="metadata" src={media.src} aria-label={media.alt || ''} />
        : <img alt={media.alt || ''} loading="lazy" src={media.src} />}
    </figure>
  )
}

// Install guides: one card per device and browser. Files live in public/guides/.
// Nothing is loaded until a card is opened, and the video only when Play is pressed.
const INSTALL_GUIDES = [
  { slug: 'iphone-ipad-safari', title: 'iPhone & iPad – Safari', icon: 'phone' },
  { slug: 'android-chrome', title: 'Android – Chrome', icon: 'phone' },
  { slug: 'samsung-internet', title: 'Samsung – Samsung Internet', icon: 'phone' },
  { slug: 'windows-chrome', title: 'Windows – Chrome', icon: 'monitor' },
  { slug: 'windows-edge', title: 'Windows – Edge', icon: 'monitor' },
  { slug: 'mac-safari', title: 'Mac – Safari', icon: 'monitor' },
  { slug: 'mac-chrome', title: 'Mac – Chrome', icon: 'monitor' },
  { slug: 'use-without-installation', title: 'Use without installation', icon: 'globe' },
]

// Service providers named in Important information, with their official logos
// (public/brand-logos). Each name opens the provider's site in a new tab.
function BrandLink({ href, logo, name }) {
  return (
    <a className="tips-brand-link" href={href} rel="noopener noreferrer" target="_blank">
      <span className="tips-brand-logo"><img alt="" decoding="async" height="16" src={`/brand-logos/${logo}.svg`} width="16" /></span>
      {name}
    </a>
  )
}

function ProviderInformation() {
  return (
    <div className="tips-provider-info">
      <section aria-labelledby="tips-payments-heading">
        <h4 id="tips-payments-heading">Payments</h4>
        <p>Payments are processed by <BrandLink href="https://www.sumup.com/" logo="sumup" name="SumUp" />.</p>
      </section>
      <section aria-labelledby="tips-technology-heading">
        <h4 id="tips-technology-heading">Technology &amp; AI</h4>
        <p>
          InfoOnTheGo uses <BrandLink href="https://supabase.com/" logo="supabase" name="Supabase" />,{' '}
          <BrandLink href="https://vercel.com/" logo="vercel" name="Vercel" /> and{' '}
          <BrandLink href="https://ai.google/" logo="google" name="Google AI" /> to provide its services. AI-generated results may contain errors.
        </p>
      </section>
    </div>
  )
}

function InstallGuideMedia({ guide }) {
  const base = `/guides/${guide.slug}`
  return (
    <div className="tips-guide-media">
      <figure className="tips-guide-image">
        <a href={`${base}-all-steps.webp`} rel="noopener" target="_blank">
          <img alt={`${guide.title}: all steps`} decoding="async" height="1300" loading="lazy" src={`${base}-all-steps.webp`} width="2400" />
        </a>
        <figcaption>All steps · tap to open full size</figcaption>
      </figure>
      <figure className="tips-guide-video">
        <video aria-label={`${guide.title}: video guide`} controls height="1920" playsInline poster={`${base}-poster.webp`} preload="none" src={`${base}-video.mp4`} width="1080" />
        <figcaption>Video guide · about 20 seconds</figcaption>
      </figure>
    </div>
  )
}

function InstallGuideCard({ guide }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="tips-card tips-card-guide tips-install-card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="tips-card-icon"><Icon name={guide.icon} /></span>
        <span className="tips-card-heading">
          <span className="tips-card-title">{guide.title}</span>
        </span>
        <span className="tips-card-chevron" aria-hidden="true" />
      </summary>
      <div className="tips-card-body">
        {open ? <InstallGuideMedia guide={guide} /> : null}
      </div>
    </details>
  )
}

function TipCard({ icon, title, summary, tone = 'guide', media, children }) {
  return (
    <details className={`tips-card tips-card-${tone}`}>
      <summary>
        <span className="tips-card-icon"><Icon name={icon} /></span>
        <span className="tips-card-heading">
          <span className="tips-card-title">{title}</span>
          {summary ? <span className="tips-card-summary">{summary}</span> : null}
        </span>
        <span className="tips-card-chevron" aria-hidden="true" />
      </summary>
      <div className="tips-card-body">
        <TipMedia media={media} />
        {children}
      </div>
    </details>
  )
}

function TipGroup({ id, tone, title, children }) {
  return (
    <section className={`tips-group tips-group-${tone}`} aria-labelledby={id}>
      <h3 className="tips-group-title" id={id}>{title}</h3>
      {children}
    </section>
  )
}

function TipsUpdatesSection({ isAuthenticated = false, onOpenSupport }) {
  return (
    <article className="panel tips-updates">
      <header className="tips-updates-header">
        <span className="tips-updates-badge"><Icon name="bulb" /></span>
        <div>
          <h2>Tips &amp; Updates</h2>
          <p>Helpful information and app news</p>
        </div>
      </header>

      <TipGroup id="tips-important" title="Important information" tone="important">
        <ProviderInformation />
        <TipCard icon="warning" title="AI Accuracy & Ongoing Improvements" summary="AI may make mistakes. Do not rely on AI for safety." tone="important">
          <p>InfoOnTheGo is a newly developed AI-powered application that is continuously being tested and improved.</p>
          <p>Testing under different outdoor conditions is still ongoing. Identification accuracy may vary depending on image quality, lighting, camera angle and subject.</p>
          <p>AI-generated results may be incorrect, incomplete or unavailable.</p>
          <p><strong>Never rely on AI results to determine whether something is safe to eat, touch or handle.</strong></p>
          <p>Your feedback helps us improve the application.</p>
        </TipCard>
        <TipCard icon="help" title="Payment or subscription issues?" summary="Get help from Customer Service" tone="important">
          <p>If you experience any problems with payments, automatic renewals or plan changes, please contact Customer Service. We will investigate and help resolve the issue as soon as possible.</p>
          {onOpenSupport ? <button className="secondary-button" type="button" onClick={onOpenSupport}>Contact Customer Service</button> : null}
        </TipCard>
      </TipGroup>

      <TipGroup id="tips-guides" title="Helpful guides" tone="guide">
        <TipCard icon="phone" title="Updated app icon on iPhone">
          <p>If your iPhone still displays the old app icon, remove the old Home Screen shortcut. Then open InfoOnTheGo in Safari and add it to your Home Screen again.</p>
          <p>You do not need to create a new account. Your subscription and account details will remain unchanged.</p>
        </TipCard>
        <TipCard icon="monitor" title="Use InfoOnTheGo on your computer">
          <p>You can use InfoOnTheGo directly in your web browser or install it as an app on your computer where supported.</p>
          <p>Simply sign in with your existing account.</p>
        </TipCard>
        <TipCard icon="image" title="Upload photos from your computer">
          <p>You can upload photos of plants, animals, insects and other supported subjects directly from your computer to identify them and get more information.</p>
          <p>Only use images that you own or are legally permitted to use.</p>
        </TipCard>
        <TipCard icon="share" title="Share InfoOnTheGo">
          <p>Feel free to share InfoOnTheGo with friends and family.</p>
          <p><a className="tips-link" href={SHARE_URL} rel="noopener noreferrer" target="_blank">{SHARE_URL}</a></p>
        </TipCard>
        <TipCard icon="monitor" title="Display & Layout">
          <p>On some devices, content may appear too large or slightly misaligned. If this happens, you can adjust the view by pinching or spreading two fingers on the screen to zoom in or out.</p>
          <p>We are continuously working to improve the layout across different devices and screen sizes.</p>
        </TipCard>
      </TipGroup>

      <TipGroup id="tips-install" title="Install InfoOnTheGo" tone="install">
        {INSTALL_GUIDES.map((guide) => <InstallGuideCard guide={guide} key={guide.slug} />)}
      </TipGroup>

      <TipGroup id="tips-subscriptions" title="Subscriptions & scans" tone="subscription">
        <TipCard icon="swap" title="Upgrading or downgrading your subscription" tone="subscription">
          <h4>Upgrading</h4>
          <p>You can upgrade to a higher subscription plan by paying the full price of your new plan. Once your payment is confirmed, a new 30-day subscription period begins immediately.</p>
          <p>You receive the full scan allowance of your new plan and keep any unused scans from your previous plan.</p>
          <p>Carried-over scans apply to the first new period only. No refund is made for the time left on your previous plan. If your plan renews automatically, upgrading is not possible during the last 2 hours before renewal. Please try again after the renewal.</p>
          <h4>Downgrading</h4>
          <p>If you choose a lower subscription plan, your current plan remains active until the end of your current 30-day subscription period. Your lower plan takes effect when the next subscription period begins.</p>
          <p>You can undo a scheduled downgrade before the next period begins. If your plan does not renew automatically, it ends at the end of the period and you can then choose a lower plan.</p>
        </TipCard>
        <TipCard icon="spark" title="Need more scans?" tone="subscription">
          <p>If you need more scans than our standard subscription plans include, please contact us to discuss a custom plan.</p>
          {isAuthenticated
            ? <MoreScansRequest buttonLabel="Contact us" description="" isAuthenticated title="Custom plan" />
            : (
              <div className="app-information">
                <h3>Custom plan</h3>
                {onOpenSupport ? <button className="secondary-button" type="button" onClick={onOpenSupport}>Contact us</button> : null}
              </div>
            )}
        </TipCard>
      </TipGroup>

      <TipGroup id="tips-next" title="What's next" tone="next">
        <TipCard icon="spark" title="More scans in the future" tone="next">
          <p>As InfoOnTheGo grows and we gain a better understanding of our operating costs, we aim to increase the number of scans included in our subscription plans without increasing prices.</p>
          <p>Our goal is to deliver more value while keeping InfoOnTheGo affordable.</p>
        </TipCard>
        <TipCard icon="store" title="Coming to Google Play and the App Store" tone="next">
          <p>We are planning to bring InfoOnTheGo to Google Play and the Apple App Store.</p>
          <p>In the meantime, you can continue using InfoOnTheGo directly in your web browser or add it to your device’s Home Screen.</p>
          <p>We will share further updates as soon as we have more information.</p>
        </TipCard>
      </TipGroup>
    </article>
  )
}

export default TipsUpdatesSection
