import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MoreScansRequest from '../billing/MoreScansRequest.jsx'
import { freeTrialAllowance, pricingCopy, publicPricingPlans } from '../../content/pricingPlans.js'
import { CAMERA_GUIDE_MODELS, CAMERA_GUIDE_STEPS, CAMERA_GUIDE_TOPICS, cameraGuideFile, cameraIndicatorCopy } from '../../content/cameraIndicator.js'
import { INSTALL_GUIDES, suggestedInstallGuide } from '../../content/installGuides.js'
import GuideImageViewer from './GuideImageViewer.jsx'
import './TipsUpdatesSection.css'

// Simple line icons, drawn in the card's accent colour.
const ICON_PATHS = {
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z',
  warning: 'M12 3 2 21h20L12 3zM12 10v5M12 18h.01',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5M12 17.5h.01',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7.5h.01',
  news: 'M12 2 22 12 12 22 2 12zM12 7l5 5-5 5-5-5z',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  card: 'M3 6h18v12H3zM3 10h18M7 15h4',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  image: 'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M15.5 8.5h.01',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  swap: 'M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4',
  spark: 'M12 2v20M2 12h20M5 5l14 14M19 5 5 19',
  store: 'M4 9h16v11H4zM3 4h18l-1 5H4L3 4zM9 13h6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  camera: 'M4 7h4l2-3h4l2 3h4v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  focus: 'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  gift: 'M3 8h18v4H3zM5 12h14v9H5zM12 8v13M12 8c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z',
  feedback: 'M4 4h16v12H8l-4 4zM8 9h8M8 12h5',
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

// Launch guides: short video + step-by-step images per topic (public/guides/launch/).
// Nothing is loaded until a card is opened; the video only when Play is pressed.
const LAUNCH_GUIDES = {
  'create-account': {
    title: 'Create your account', icon: 'user', steps: 8, seconds: 27,
    summary: 'Register, confirm your email and sign in',
    description: 'Open infoonthego.vercel.app in your browser – no installation is needed. Create an account, confirm your email and sign in.',
  },
  'scan-get-info': {
    title: 'Scan & Get Info', icon: 'camera', steps: 6, seconds: 20,
    summary: 'Take a photo and see the result',
    description: 'Tap Scan on Home, point your camera at the subject and take the photo. The result in this guide is an illustrated example.',
  },
  'better-scan-results': {
    title: 'Get better scan results', icon: 'focus', steps: 4, seconds: 14,
    summary: 'Lighting, focus and useful details',
    description: 'Simple photo tips: good light, a sharp image and the whole plant or useful details. Always keep a safe distance from wildlife.',
  },
  'free-trial': {
    title: 'Start your free trial', icon: 'gift', steps: 5, seconds: 17,
    summary: '5 free scans for 30 days',
    description: '5 free scans, available for 30 days. No payment details required and no automatic charges.',
  },
  'ai-feedback': {
    title: 'AI accuracy & feedback', icon: 'feedback', steps: 6, seconds: 20,
    summary: 'Report a wrong identification',
    description: 'Tell us when a result is wrong: open Was this identification correct?, choose an answer and tap Submit feedback.',
  },
}

// A guide video with a large, clear play button on top of the poster. Nothing
// is downloaded until Play is pressed; the browser's own controls take over then.
function GuideVideo({ label, poster, src }) {
  const videoRef = useRef(null)
  const [started, setStarted] = useState(false)
  return (
    <div className="tips-video-frame">
      <video aria-label={label} controls height="1920" onPlay={() => setStarted(true)} playsInline poster={poster} preload="none" ref={videoRef} src={src} width="1080" />
      {started ? null : (
        <button
          aria-label={`Play ${label}`}
          className="tips-video-play"
          onClick={() => { setStarted(true); videoRef.current?.play?.()?.catch?.(() => setStarted(false)) }}
          type="button"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
        </button>
      )}
    </div>
  )
}

// Step images for a launch guide: the overview first, then each step.
function launchViewerImages(guide, base) {
  return [
    { src: `${base}-series.webp`, label: 'All steps', alt: `${guide.title}: all steps` },
    ...Array.from({ length: guide.steps }, (_, i) => ({
      src: `${base}-step-${i + 1}.webp`,
      label: `Step ${i + 1} of ${guide.steps}`,
      alt: `${guide.title}: step ${i + 1}`,
    })),
  ]
}

function LaunchGuideMedia({ slug, guide }) {
  const [viewer, setViewer] = useState(null)
  const base = `/guides/launch/${slug}`
  const steps = Array.from({ length: guide.steps }, (_, i) => i + 1)
  return (
    <div className="tips-launch-media">
      <p>{guide.description}</p>
      <figure className="tips-guide-video">
        <GuideVideo label={`${guide.title}: video guide`} poster={`${base}-poster.webp`} src={`${base}-video.mp4`} />
        <figcaption>Video guide · about {guide.seconds} seconds</figcaption>
      </figure>
      <div className="tips-launch-series">
        <div className="tips-launch-series-head">
          <span>Step-by-step images</span>
          <button className="tips-launch-all" type="button" onClick={() => setViewer(0)}>View all steps</button>
        </div>
        <ul className="tips-launch-thumbs">
          {steps.map((step) => (
            <li key={step}>
              <button type="button" onClick={() => setViewer(step)} aria-label={`Enlarge step ${step}`}>
                <img alt={`${guide.title}: step ${step}`} decoding="async" height="1280" loading="lazy" src={`${base}-step-${step}.webp`} width="720" />
              </button>
            </li>
          ))}
        </ul>
        <p className="tips-launch-hint">Tap an image to enlarge it.</p>
      </div>
      {viewer !== null ? <GuideImageViewer images={launchViewerImages(guide, base)} onClose={() => setViewer(null)} start={viewer} title={guide.title} /> : null}
    </div>
  )
}

function LaunchGuideCard({ slug }) {
  const guide = LAUNCH_GUIDES[slug]
  const [open, setOpen] = useState(false)
  return (
    <details className="tips-card tips-card-guide tips-launch-card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="tips-card-icon"><Icon name={guide.icon} /></span>
        <span className="tips-card-heading">
          <span className="tips-card-title">{guide.title}</span>
          <span className="tips-card-summary">{guide.summary}</span>
        </span>
        <span className="tips-card-chevron" aria-hidden="true" />
      </summary>
      <div className="tips-card-body">
        {open ? <LaunchGuideMedia guide={guide} slug={slug} /> : null}
      </div>
    </details>
  )
}

// The payment provider named in Important information, with its official logo
// (public/brand-logos). The name opens the provider's site in a new tab.
function BrandLink({ href, logo, name }) {
  return (
    <a className="tips-brand-link" href={href} rel="noopener noreferrer" target="_blank">
      <span className="tips-brand-logo"><img alt="" decoding="async" height="16" src={`/brand-logos/${logo}.svg`} width="16" /></span>
      {name}
    </a>
  )
}

// The all-steps image in a layout for the screen: two columns on phones,
// three on tablets (where a version exists) and the original on computers.
// All versions are made from the same high-resolution image.
function guideFile(guide, name) {
  const version = guide.mediaVersion ? `?v=${guide.mediaVersion}` : ''
  return `/guides/${guide.slug}-${name}${version}`
}

function installImageSources(guide) {
  const sources = [{ media: '(max-width: 599px)', srcSet: guideFile(guide, 'all-steps-2col.webp') }]
  if (guide.tabletColumns === 3) sources.push({ media: '(max-width: 899px)', srcSet: guideFile(guide, 'all-steps-3col.webp') })
  return sources
}

// Viewer images for an install guide: the all-steps overview first, then each
// step on its own, browsed with Previous and Next.
export function installViewerImages(guide) {
  const sources = installImageSources(guide)
  return [
    { src: guideFile(guide, 'all-steps.webp'), sources, fit: 'width', label: 'All steps', alt: `${guide.title}: all steps` },
    ...Array.from({ length: guide.steps || 0 }, (_, i) => ({
      src: guideFile(guide, `step-${i + 1}.webp`),
      label: `Step ${i + 1} of ${guide.steps}`,
      alt: `${guide.title}: step ${i + 1}`,
    })),
  ]
}

function InstallGuideMedia({ guide }) {
  const base = `/guides/${guide.slug}`
  const [viewer, setViewer] = useState(null)
  const sources = installImageSources(guide)
  return (
    <div className="tips-guide-media">
      <figure className="tips-guide-image">
        <button className="tips-guide-image-open" type="button" onClick={() => setViewer(0)} aria-label={`${guide.title}: open all steps in full size`}>
          <picture>
            {sources.map((source) => <source key={source.media} media={source.media} srcSet={source.srcSet} />)}
            <img alt={`${guide.title}: all steps`} decoding="async" loading="lazy" src={guideFile(guide, 'all-steps.webp')} />
          </picture>
        </button>
        <figcaption>All steps · tap to open full size</figcaption>
      </figure>
      {guide.steps ? (
        <button className="tips-launch-all tips-guide-steps" type="button" onClick={() => setViewer(1)}>View step by step</button>
      ) : null}
      <figure className="tips-guide-video">
        <GuideVideo label={`${guide.title}: video guide`} poster={`${base}-poster.webp`} src={guideFile(guide, 'video.mp4')} />
        <figcaption>Video guide · about 20 seconds</figcaption>
      </figure>
      {viewer !== null ? (
        <GuideImageViewer images={installViewerImages(guide)} onClose={() => setViewer(null)} start={viewer} title={guide.title} />
      ) : null}
    </div>
  )
}

// All eight install guides in one card: a menu picks the device and browser,
// and only the chosen guide is shown and loaded.
function InstallOrOpenCard() {
  const [open, setOpen] = useState(false)
  const [slug, setSlug] = useState(() => suggestedInstallGuide())
  const guide = INSTALL_GUIDES.find((item) => item.slug === slug) || INSTALL_GUIDES[0]
  return (
    <details className="tips-card tips-card-guide tips-install-card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="tips-card-icon"><Icon name="phone" /></span>
        <span className="tips-card-heading">
          <span className="tips-card-title">Install or open InfoOnTheGo</span>
          <span className="tips-card-summary">Choose your device and browser</span>
        </span>
        <span className="tips-card-chevron" aria-hidden="true" />
      </summary>
      <div className="tips-card-body">
        <label className="tips-install-picker">
          <span className="tips-visually-hidden">Device and browser</span>
          <select value={guide.slug} onChange={(event) => setSlug(event.target.value)}>
            {INSTALL_GUIDES.map((item) => <option key={item.slug} value={item.slug}>{item.title}</option>)}
          </select>
        </label>
        <p className="tips-install-note">No installation required – you can also use InfoOnTheGo directly in your browser.</p>
        {open ? <InstallGuideMedia guide={guide} key={guide.slug} /> : null}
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

function PricingPlansCard() {
  const { i18n } = useTranslation()
  const copy = pricingCopy(i18n?.resolvedLanguage || i18n?.language)
  const plans = publicPricingPlans()
  const trial = freeTrialAllowance()
  return (
    <TipCard icon="card" title={copy.title} summary={copy.summary} tone="subscription">
      <table className="tips-price-table">
        <thead>
          <tr><th scope="col">{copy.price}</th><th scope="col">{copy.scans}</th><th scope="col">{copy.period}</th></tr>
        </thead>
        <tbody>
          {plans.map((plan) => (
            <tr key={plan.id}><td>{copy.money(plan.priceSek)}</td><td>{plan.scans}</td><td>{copy.days(plan.days)}</td></tr>
          ))}
        </tbody>
      </table>
      {trial.scans ? (
        <>
          <h4>{copy.trialTitle}</h4>
          <p>{copy.trial(trial.scans, trial.days)}</p>
        </>
      ) : null}
      <p>{copy.payment}</p>
    </TipCard>
  )
}

// Viewer images for one camera guide topic: all steps first, then each step.
export function cameraViewerImages(model, topic, copy) {
  const base = `${model}-${topic}`
  return [
    {
      src: cameraGuideFile(`${base}-all-steps.webp`),
      sources: [{ media: '(max-width: 599px)', srcSet: cameraGuideFile(`${base}-all-steps-1col.webp`) }],
      fit: 'width',
      label: copy.visual.allSteps,
      alt: `${copy.visual.topics[topic]}: ${copy.visual.allSteps}`,
    },
    ...Array.from({ length: CAMERA_GUIDE_STEPS }, (_, i) => ({
      src: cameraGuideFile(`${base}-step-${i + 1}.webp`),
      label: copy.visual.step(i + 1, CAMERA_GUIDE_STEPS),
      alt: `${copy.visual.topics[topic]}: ${copy.visual.step(i + 1, CAMERA_GUIDE_STEPS)}`,
    })),
  ]
}

// Image and video guides for the camera indicator, for iPhone with Face ID and
// iPhone with a Home button. Only rendered while the card is open; images load
// lazily and the video only when Play is pressed.
function CameraVisualGuides({ copy }) {
  const [model, setModel] = useState(CAMERA_GUIDE_MODELS[0])
  const [viewer, setViewer] = useState(null)
  const visual = copy.visual
  return (
    <section className="tips-camera-guides" aria-labelledby="tips-camera-guides-title">
      <h4 id="tips-camera-guides-title">{visual.title}</h4>
      <label className="tips-install-picker">
        <span className="tips-visually-hidden">{visual.model}</span>
        <select value={model} onChange={(event) => setModel(event.target.value)}>
          {CAMERA_GUIDE_MODELS.map((item) => <option key={item} value={item}>{visual.models[item]}</option>)}
        </select>
      </label>
      {CAMERA_GUIDE_TOPICS.map((topic) => (
        <div className="tips-guide-media tips-camera-topic" key={`${model}-${topic}`}>
          <h5>{visual.topics[topic]}</h5>
          <figure className="tips-guide-image">
            <button className="tips-guide-image-open" type="button" onClick={() => setViewer({ topic, start: 0 })} aria-label={`${visual.topics[topic]}: ${visual.open}`}>
              <picture>
                <source media="(max-width: 599px)" srcSet={cameraGuideFile(`${model}-${topic}-all-steps-1col.webp`)} />
                <img alt={`${visual.topics[topic]}: ${visual.allSteps}`} decoding="async" loading="lazy" src={cameraGuideFile(`${model}-${topic}-all-steps.webp`)} />
              </picture>
            </button>
            <figcaption>{visual.allSteps} · {visual.open}</figcaption>
          </figure>
          <button className="tips-launch-all tips-guide-steps" type="button" onClick={() => setViewer({ topic, start: 1 })}>{visual.stepByStep}</button>
        </div>
      ))}
      <figure className="tips-guide-video" key={`video-${model}`}>
        <GuideVideo label={`${copy.title}: ${visual.models[model]}`} poster={cameraGuideFile(`${model}-poster.webp`)} src={cameraGuideFile(`${model}-video.mp4`)} />
        <figcaption>{visual.video}</figcaption>
      </figure>
      {viewer ? (
        <GuideImageViewer
          images={cameraViewerImages(model, viewer.topic, copy)}
          onClose={() => setViewer(null)}
          start={viewer.start}
          title={visual.topics[viewer.topic]}
        />
      ) : null}
    </section>
  )
}

function CameraIndicatorCard({ onOpenSupport }) {
  const { i18n } = useTranslation()
  const copy = cameraIndicatorCopy(i18n?.resolvedLanguage || i18n?.language)
  const [open, setOpen] = useState(false)
  return (
    <details className="tips-card tips-card-important tips-camera-card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="tips-card-icon"><Icon name="camera" /></span>
        <span className="tips-card-heading">
          <span className="tips-card-title">{copy.title}</span>
          <span className="tips-card-summary">{copy.summary}</span>
        </span>
        <span className="tips-card-chevron" aria-hidden="true" />
      </summary>
      <div className="tips-card-body">
        {copy.intro.map((text) => <p key={text}>{text}</p>)}
        <h4>{copy.stepsTitle}</h4>
        <ul>
          {copy.steps.map((step) => <li key={step}>{step}</li>)}
        </ul>
        {open ? <CameraVisualGuides copy={copy} /> : null}
        {onOpenSupport ? <button className="secondary-button" type="button" onClick={onOpenSupport}>{copy.contact}</button> : null}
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
        <TipCard icon="info" title="AI Accuracy & Ongoing Improvements" summary="AI may make mistakes. Do not rely on AI for safety." tone="important">
          <p>InfoOnTheGo is a newly developed AI-powered application that is continuously being tested and improved.</p>
          <p>Testing under different outdoor conditions is still ongoing. Identification accuracy may vary depending on image quality, lighting, camera angle and subject.</p>
          <p>AI-generated results may be incorrect, incomplete or unavailable.</p>
          <p><strong>Never rely on AI results to determine whether something is safe to eat, touch or handle.</strong></p>
          <p>Your feedback helps us improve the application.</p>
        </TipCard>
        <TipCard icon="info" title="Payment information" summary="How payments are processed" tone="important">
          <p>All subscription payments are processed by <BrandLink href="https://www.sumup.com/" logo="sumup" name="SumUp" />.</p>
        </TipCard>
        <TipCard icon="info" title="Payment or subscription issues?" summary="Get help from Customer Service" tone="important">
          <p>If you experience any problems with payments, automatic renewals or plan changes, please contact Customer Service. We will investigate and help resolve the issue as soon as possible.</p>
          {onOpenSupport ? <button className="secondary-button" type="button" onClick={onOpenSupport}>Contact Customer Service</button> : null}
        </TipCard>
        <CameraIndicatorCard onOpenSupport={onOpenSupport} />
      </TipGroup>

      <TipGroup id="tips-getting-started" title="Getting started" tone="guide">
        <InstallOrOpenCard />
        <LaunchGuideCard slug="create-account" />
        <LaunchGuideCard slug="scan-get-info" />
        <LaunchGuideCard slug="better-scan-results" />
        <LaunchGuideCard slug="ai-feedback" />
      </TipGroup>

      <TipGroup id="tips-subscriptions" title="Subscriptions & scans" tone="subscription">
        <PricingPlansCard />
        <LaunchGuideCard slug="free-trial" />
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
            ? <MoreScansRequest buttonLabel="Contact us" description="" isAuthenticated onOpenSupport={onOpenSupport} title="Custom plan" />
            : (
              <div className="app-information">
                <h3>Custom plan</h3>
                {onOpenSupport ? <button className="secondary-button" type="button" onClick={onOpenSupport}>Contact us</button> : null}
              </div>
            )}
        </TipCard>
      </TipGroup>

      <TipGroup id="tips-next" title="What's next" tone="next">
        <TipCard icon="news" title="News & upcoming improvements" tone="next">
          <h4>More scans in the future</h4>
          <p>As InfoOnTheGo grows and we gain a better understanding of our operating costs, we aim to increase the number of scans included in our subscription plans without increasing prices.</p>
          <p>Our goal is to deliver more value while keeping InfoOnTheGo affordable.</p>
          <h4>Coming to Google Play and the App Store</h4>
          <p>We are planning to bring InfoOnTheGo to Google Play and the Apple App Store.</p>
          <p>In the meantime, you can continue using InfoOnTheGo directly in your web browser or add it to your device’s Home Screen.</p>
          <p>We will share further updates as soon as we have more information.</p>
        </TipCard>
      </TipGroup>
    </article>
  )
}

export default TipsUpdatesSection
