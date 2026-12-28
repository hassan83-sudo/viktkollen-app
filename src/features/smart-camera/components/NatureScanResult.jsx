import { useEffect, useRef, useState } from 'react'

import { natureResultCopy } from './natureResultCopy.js'
import { natureScanProvider } from '../../../services/natureScanProvider.js'

// Nature scan: compact consent and the Discover-styled result card.

const FACT_LABELS = {
  appearance: 'Appearance',
  distribution: 'Distribution',
  diet: 'Diet',
  floweringSeason: 'Flowering season',
  growingSeason: 'Growing season',
  habitat: 'Habitat',
  interestingFacts: 'Interesting facts',
  lifespan: 'Lifespan',
  origin: 'Origin',
  safety: 'Safety',
  size: 'Size',
  toxicity: 'Toxicity',
}

const FACT_ORDER = {
  animal: ['habitat', 'distribution', 'size', 'lifespan', 'diet', 'safety', 'interestingFacts'],
  plant: ['habitat', 'distribution', 'size', 'floweringSeason', 'lifespan', 'toxicity', 'interestingFacts'],
  produce: ['origin', 'distribution', 'growingSeason', 'appearance', 'safety', 'interestingFacts'],
}

const SAFETY_KEY = { animal: 'safety', plant: 'toxicity', produce: 'safety' }

// The safety text keeps its risk types apart: each labelled part on its own line.
function splitSafetyParts(text) {
  const matches = [...String(text).matchAll(/(?:^|\s)(Eating|Touch|Allergy|Varieties|Identification):\s*/g)]
  if (!matches.length) return { lead: String(text), parts: [] }
  const parts = matches.map((match, index) => {
    const start = match.index + match[0].length
    const end = index + 1 < matches.length ? matches[index + 1].index : text.length
    return { label: match[1], text: text.slice(start, end).trim() }
  })
  return { lead: text.slice(0, matches[0].index).trim(), parts: parts.filter((part) => part.text) }
}

function SafetyParts({ text }) {
  const { lead, parts } = splitSafetyParts(text)
  if (!parts.length) return <p>{lead}</p>
  return (
    <>
      {lead ? <p>{lead}</p> : null}
      {parts.map((part, index) => <p className="nature-risk-part" key={`${part.label}-${index}`}><strong>{part.label}:</strong> {part.text}</p>)}
    </>
  )
}

// Safety box colour and label follow the risk level from the same AI answer.
const RISK_LABELS = {
  low: 'Low risk',
  moderate: 'Moderate risk',
  high: 'High risk',
  unknown: 'Risk level not determined',
}

const SAFETY_FALLBACK = {
  animal: 'No verified safety information. Do not assume this animal is harmless.',
  plant: 'No verified toxicity information. Do not assume this plant is safe for people or animals.',
  produce: 'No verified safety information. Do not assume it is safe to eat.',
}


function formatCount(value) {
  return new Intl.NumberFormat('en-US').format(value)
}

export function NatureConsent({ busy = false, hasPendingPhoto = false, rememberConsent = false, onRememberChange, onAgree, onCancel, onOpenPrivacy }) {
  return (
    <div className="nature-consent">
      <p className="nature-consent-lead">{natureScanProvider().consentLead}</p>
      <div className="nature-consent-fact"><span className="nature-consent-icon" aria-hidden="true">⌑</span><div><h4>Privacy</h4><p>Used only to identify what it shows.<br />Not saved in the app.</p></div></div>
      <div className="nature-consent-fact"><span className="nature-consent-icon" aria-hidden="true">⌁</span><div><h4>Safety</h4><p>AI may provide incorrect information or fail to identify certain images.<br />Do not eat, touch or handle anything based only on the identification.</p></div></div>
      <details className="nature-consent-more">
        <summary>Learn more</summary>
        <h4>How your photo is handled</h4>
        <p>The photo is re-encoded on your device, which removes location data stored in it, and is then sent once for identification as soon as you agree.</p>
        <h4>AI provider</h4>
        <p>Nature scan uses one AI provider at a time: Google, reached through Vercel AI Gateway, or OpenAI. The text above shows which one is used now. Your photo and personal data may be processed in the USA. According to Vercel, AI Gateway deletes the photo and the result when the request is complete, and our requests are only routed to providers that do not use them to train AI models. Google may keep requests for a limited time to detect abuse. OpenAI may keep requests for up to 30 days to detect abuse, or longer if required by law, and does not use API data to train its models.</p>
        <h4>What InfoOnTheGo saves</h4>
        <p>InfoOnTheGo does not save your photo or the identification result.</p>
        <h4>Reference photos and facts (GBIF)</h4>
        <p>When a species or group is identified, only its scientific name is looked up in GBIF (gbif.org, Denmark), iNaturalist and Wikidata/Wikimedia Commons (USA) to find reference photos and, for species, facts. Your photo is never sent to them. Reference photos load from where they were published, so these services receive your IP address.</p>
        <h4>Full privacy information</h4>
        <p>
          {'Read our '}
          <a
            className="nature-privacy-link"
            href="#privacy-policy"
            onClick={(event) => {
              if (!onOpenPrivacy) return
              event.preventDefault()
              onOpenPrivacy()
            }}
          >
            Privacy policy
          </a>
          {' in Settings.'}
        </p>
      </details>
      <label className="nature-consent-remember"><input type="checkbox" checked={rememberConsent} onChange={(event) => onRememberChange?.(event.target.checked)} /> <span>Don't show again</span></label>
      <div className="nature-actions">
        <button className="nature-primary-button" disabled={busy} type="button" onClick={onAgree}>
          {hasPendingPhoto ? 'Agree and identify' : 'Agree and open camera'}
        </button>
        <button className="nature-secondary-button" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

function ReferenceLightbox({ image, name, example, onClose }) {
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])
  return (
    <div className="nature-lightbox" role="dialog" aria-modal="true" aria-label={`${example ? 'Example photo' : 'Reference photo'} of ${name}`} onClick={onClose}>
      <img alt={`${example ? 'Example photo' : 'Reference photo'} of ${name}`} referrerPolicy="no-referrer" src={image.url} />
      {example ? <p className="nature-uncertain">{natureResultCopy.exampleImage}</p> : null}
      <p className="nature-credit" onClick={(event) => event.stopPropagation()}>
        {`${natureResultCopy.credit}: ${image.creator}, `}
        <a href={image.licenseUrl} rel="noopener noreferrer" target="_blank">{image.licenseLabel}</a>
        {image.sourceUrl ? <>{' · '}<a href={image.sourceUrl} rel="noopener noreferrer" target="_blank">Source</a></> : null}
        {` · via ${image.sourceName || 'GBIF'}`}
      </p>
      <button ref={closeRef} className="nature-secondary-button" type="button" onClick={onClose}>Close</button>
    </div>
  )
}

function ReferenceThumb({ name, reference, large = false, emptyText = natureResultCopy.noReference }) {
  const sizeClass = large ? ' is-large' : ''
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  // Remounted per photo (see key below), so these start fresh for each reference.
  const [src, setSrc] = useState(reference?.image?.url || '')
  if (reference?.status === 'loading') {
    return (
      <div className={`nature-ref-thumb is-loading${sizeClass}`} role="status" aria-label={natureResultCopy.referenceLoading}>
        <span className="nature-spinner" aria-hidden="true" />
      </div>
    )
  }
  const image = reference?.status === 'ready' ? reference.image : null
  // Keep the 100px image column when no verified photo is available or it fails,
  // so the species name does not move. Never the customer's own or an AI photo.
  if (!image?.url || failed) return <div className={`nature-ref-thumb nature-ref-empty${sizeClass}`} role="note"><span>{emptyText}</span></div>
  return (
    <>
      <button className={`nature-ref-thumb${sizeClass}`} type="button" aria-label={reference.example ? `Enlarge example photo of ${name}` : natureResultCopy.enlarge(name)} onClick={() => setOpen(true)}>
        <img
          alt=""
          decoding="async"
          height={large ? 160 : 100}
          referrerPolicy="no-referrer"
          src={src}
          width={large ? 160 : 100}
          onLoad={() => reference.onImageSettled?.()}
          style={image.shareAlike || image.fit === 'contain' ? { objectFit: 'contain' } : undefined}
          onError={() => {
            if (image.fallbackUrl && src !== image.fallbackUrl) setSrc(image.fallbackUrl)
            else if (reference.onImageFailed && (reference.images || []).length > 1) reference.onImageFailed(image.url)
            else {
              setFailed(true)
              reference.onImageSettled?.()
            }
          }}
        />
      </button>
      {open ? <ReferenceLightbox image={{ ...image, url: src }} name={name} example={reference.example} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

// Extra verified photos, closed by default; nothing is downloaded until opened.
function MoreReferenceImages({ images, name }) {
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState(null)
  if (!images?.length) return null
  return (
    <details className="nature-more-refs" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>More reference images</summary>
      {open ? (
        <ul className="nature-more-refs-list">
          {images.map((photo) => (
            <li key={photo.url}>
              <button type="button" className="nature-more-refs-thumb" aria-label={`Enlarge reference photo of ${name}`} onClick={() => setShown(photo)}>
                <img alt="" decoding="async" loading="lazy" referrerPolicy="no-referrer" src={photo.url} width="96" height="96"
                  style={photo.shareAlike ? { objectFit: 'contain' } : undefined}
                  onError={(event) => { event.currentTarget.closest('li')?.setAttribute('hidden', '') }} />
              </button>
              <p className="nature-source">
                {`${photo.creator}, `}
                <a href={photo.licenseUrl} rel="noopener noreferrer" target="_blank">{photo.licenseLabel}</a>
                {photo.sourceUrl ? <>{' · '}<a href={photo.sourceUrl} rel="noopener noreferrer" target="_blank">Source</a></> : null}
                {` · ${photo.sourceName || 'GBIF'}`}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {shown ? <ReferenceLightbox image={shown} name={name} example={false} onClose={() => setShown(null)} /> : null}
    </details>
  )
}

// The customer's own photo, enlarged on tap. Local only: nothing is uploaded or saved.
function PhotoLightbox({ url, onClose }) {
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])
  return (
    <div className="nature-lightbox" role="dialog" aria-modal="true" aria-label="Your photo" onClick={onClose}>
      <img alt="Your photo" src={url} />
      <button ref={closeRef} className="nature-secondary-button" type="button" onClick={onClose}>Close</button>
    </div>
  )
}

// The customer's own photo next to the verified reference photos. The photo is
// the local preview already on the device; it is not uploaded or stored again.
function ImageComparison({ photoUrl, name, reference, moreImages, referenceLabel = 'Reference images' }) {
  const [photoOpen, setPhotoOpen] = useState(false)
  const image = reference?.status === 'ready' ? reference.image : null
  return (
    <section className="nature-compare" aria-label="Image comparison">
      <div className="nature-compare-grid">
        <figure className="nature-compare-cell">
          <figcaption>Your photo</figcaption>
          <button className="nature-compare-photo-button" type="button" aria-label="Enlarge your photo" onClick={() => setPhotoOpen(true)}>
            <img className="nature-compare-photo" alt="Your photo" src={photoUrl} width="160" height="160" />
          </button>
        </figure>
        <figure className="nature-compare-cell">
          <figcaption>{referenceLabel}</figcaption>
          <ReferenceThumb key={reference?.image?.url || reference?.status || 'none'} large name={name} reference={reference} emptyText={natureResultCopy.noReferenceAvailable} />
          {image ? (
            <p className="nature-compare-credit">
              <a href={image.sourceUrl || image.licenseUrl} rel="noopener noreferrer" target="_blank">Source</a>
              {' & '}
              <a href={image.licenseUrl} rel="noopener noreferrer" target="_blank">license</a>
            </p>
          ) : null}
        </figure>
      </div>
      {moreImages}
      {photoOpen ? <PhotoLightbox url={photoUrl} onClose={() => setPhotoOpen(false)} /> : null}
    </section>
  )
}

export function NatureScanTime({ elapsedMs }) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null
  return <p className="nature-source">Scan time: {(elapsedMs / 1000).toFixed(1)} s</p>
}

function NatureAiNotice() {
  return <p className="nature-source nature-ai-notice" role="note">AI-generated results may be incorrect. For informational and educational purposes only.</p>
}

function FlagResult({ decision, loadingFacts, elapsedMs, resultActions, photoUrl = '' }) {
  const cities = (decision.cities || []).map((city) => `${city.name} ${formatCount(city.population)} (${city.year})`).join('\n')
  const rows = [
    ['Country', decision.name],
    ['Flag', decision.flag],
    ['Capital', decision.capital],
    ['Population', `${formatCount(decision.population)} (${decision.populationYear})`],
    ['Continent', decision.continent],
    ['Currency', decision.currency],
    ['Largest cities', cities],
    ['Interesting facts', decision.facts],
  ].filter(([, value]) => value)
  return (
    <section className="nature-result" aria-live="polite">
      <div className="nature-result-head">
        {decision.flag ? <span className="nature-flag-mark" aria-hidden="true">{decision.flag}</span> : null}
        <div>
          <h3 className="nature-result-name">{decision.name}</h3>
        </div>
      </div>
      {photoUrl ? (
        <>
          <ImageComparison
            photoUrl={photoUrl}
            name={`Flag of ${decision.name}`}
            referenceLabel="Reference image"
            reference={decision.flagImage
              ? { status: 'ready', image: { fit: 'contain', url: decision.flagImage.url, creator: 'Wikimedia Commons', licenseLabel: decision.flagImage.license, licenseUrl: decision.flagImage.licenseUrl, sourceUrl: decision.flagImage.sourceUrl, sourceName: 'Wikimedia Commons' } }
              : { status: 'none' }}
          />
          {resultActions}
          <NatureAiNotice />
        </>
      ) : (
        <>
          <NatureAiNotice />
          {resultActions}
        </>
      )}
      {loadingFacts ? <p className="smart-camera-note" role="status">Loading facts…</p> : (<>
      {rows.map(([label, value]) => (
        <div className="nature-fact" key={label}>
          <h4>{label}</h4>
          <p>{value}</p>
        </div>
      ))}
      {decision.source ? <p className="nature-source">{decision.source}</p> : null}
      </>)}
      {!loadingFacts && <NatureScanTime elapsedMs={elapsedMs} />}
    </section>
  )
}

export function NatureResult({ decision, reference, loadingFacts = false, elapsedMs, splitDetails = false, resultActions = null, photoUrl = '' }) {
  if (!decision) return null
  if (decision.kind === 'flag') return <FlagResult decision={decision} loadingFacts={loadingFacts} elapsedMs={elapsedMs} resultActions={resultActions} photoUrl={photoUrl} />

  if (decision.state !== 'identified') {
    const uncertain = decision.state === 'uncertain'
    return (
      <section className="nature-result" aria-live="polite">
        <h3 className={uncertain ? 'nature-result-name is-uncertain' : 'nature-result-name is-blocked'}>
          {uncertain ? natureResultCopy.uncertainTitle : decision.detail}
        </h3>
        {uncertain ? <p className="nature-uncertain">{natureResultCopy.uncertainText}</p> : null}
        <NatureAiNotice />
        <NatureScanTime elapsedMs={elapsedMs} />
      </section>
    )
  }

  const category = FACT_ORDER[decision.category] ? decision.category : ''
  const group = decision.kind !== 'species'
  const facts = decision.facts || {}
  const safetyKey = SAFETY_KEY[category]
  // Without a safety text, or when the model was unsure, the level is unknown, never low.
  const riskLevel = facts[safetyKey] && Object.hasOwn(RISK_LABELS, decision.riskLevel || '') ? decision.riskLevel : 'unknown'
  const conservation = !group && category === 'animal' && reference?.status === 'ready'
    ? (reference.facts || []).find((fact) => /^Conservation status/.test(fact.label))
    : null
  const eligibleReference = group === Boolean(reference?.example) ? reference : null
  const image = eligibleReference?.status === 'ready' ? eligibleReference.image : null
  // An early reference photo may show next to the early name; the thumb column
  // is always reserved, so the name keeps its position.
  const headerReference = !group && loadingFacts && eligibleReference?.status !== 'ready' ? { status: 'loading' } : eligibleReference
  const factKeys = group ? (safetyKey ? [safetyKey] : []) : FACT_ORDER[category] || []
  const renderFact = (key) => {
    if (key === safetyKey) {
      return (
        <div className={`nature-fact is-danger is-risk-${riskLevel}`} key={key}>
          <h4>{FACT_LABELS[key]}</h4>
          <p className="nature-risk-level"><span className="nature-risk-dot" aria-hidden="true" />{RISK_LABELS[riskLevel]}</p>
          {riskLevel === 'low' ? <p className="nature-risk-note">Low risk does not mean that it is safe to eat, touch or handle.</p> : null}
          {facts[key] ? <SafetyParts text={facts[key]} /> : <p>{SAFETY_FALLBACK[category]}</p>}
        </div>
      )
    }
    if (!facts[key]) return null
    return <div className="nature-fact" key={key}><h4>{FACT_LABELS[key]}</h4><p>{facts[key]}</p></div>
  }
  const visibleFactKeys = splitDetails ? [] : factKeys
  const deferredFactKeys = splitDetails ? factKeys : []

  const moreReferenceImages = image && !group ? <MoreReferenceImages images={(eligibleReference?.images || []).filter((photo) => photo.url !== image.url).slice(0, 4)} name={decision.name} /> : null
  // With the customer's photo, all pictures sit together in one comparison card.
  const comparison = photoUrl ? <ImageComparison photoUrl={photoUrl} name={decision.name} reference={headerReference} moreImages={moreReferenceImages} /> : null
  const headThumb = !photoUrl && (!group || headerReference?.status === 'loading' || image)
    ? <ReferenceThumb key={headerReference?.image?.url || headerReference?.status || 'none'} name={decision.name} reference={headerReference} />
    : null

  const resultBody = (
    <>
      {group ? <p className="nature-uncertain" role="note">{natureResultCopy.groupOnly}</p> : null}
      {group && image ? <p className="nature-uncertain" role="note">{natureResultCopy.exampleImage}</p> : null}
      {eligibleReference?.status === 'mismatch' ? <p className="nature-uncertain" role="note">{group ? natureResultCopy.groupMismatch : natureResultCopy.mismatch}</p> : null}
      {loadingFacts ? <p className="smart-camera-note" role="status">Loading facts…</p> : (<>
        {decision.detail ? <div className="nature-fact"><h4>About</h4><p>{decision.detail}</p></div> : null}
        {visibleFactKeys.map(renderFact)}
      </>)}
    </>
  )

  const detailBody = (
    <>
      {!loadingFacts && deferredFactKeys.map(renderFact)}
      <p className="nature-warning">{natureResultCopy.neverRely}</p>
      {image ? (
        <p className="nature-source">
          {`${natureResultCopy.credit}: ${image.creator}, `}
          <a href={image.licenseUrl} rel="noopener noreferrer" target="_blank">{image.licenseLabel}</a>
          {image.sourceUrl ? <>{' · '}<a href={image.sourceUrl} rel="noopener noreferrer" target="_blank">Source</a></> : null}
          {` · via ${image.sourceName || 'GBIF'}`}
        </p>
      ) : null}
      {!loadingFacts && <NatureScanTime elapsedMs={elapsedMs} />}
    </>
  )

  return splitDetails ? (
    <>
      <section className="nature-result nature-result-primary" style={{ minHeight: '42dvh' }} aria-live="polite">
        <div className="nature-result-head">
          {headThumb}
          <div className="nature-result-names"><h3 className="nature-result-name">{decision.name}</h3>{decision.latin ? <p className="nature-result-latin">{decision.latin}</p> : null}</div>
        </div>
        {comparison || moreReferenceImages}
        {/* With the comparison card, feedback and Scan again follow it directly. */}
        {comparison ? resultActions : null}
        <NatureAiNotice />
        {resultBody}
      </section>
      {comparison ? null : resultActions}
      <section className="nature-result nature-result-details" aria-live="polite">{detailBody}</section>
    </>
  ) : (
    <section className="nature-result" aria-live="polite">
      <div className="nature-result-head">
        {headThumb}
        <div className="nature-result-names">
          <h3 className="nature-result-name">{decision.name}</h3>
          {decision.latin ? <p className="nature-result-latin">{decision.latin}</p> : null}
        </div>
      </div>
      {comparison || moreReferenceImages}
      <NatureAiNotice />
      {group ? <p className="nature-uncertain" role="note">{natureResultCopy.groupOnly}</p> : null}
      {group && image ? <p className="nature-uncertain" role="note">{natureResultCopy.exampleImage}</p> : null}
      {eligibleReference?.status === 'mismatch' ? <p className="nature-uncertain" role="note">{group ? natureResultCopy.groupMismatch : natureResultCopy.mismatch}</p> : null}
      {loadingFacts ? <p className="smart-camera-note" role="status">Loading facts…</p> : (<>
        {decision.detail ? (
          <div className="nature-fact">
            <h4>About</h4>
            <p>{decision.detail}</p>
          </div>
        ) : null}
      {factKeys.map(renderFact)}
        {conservation ? (
          <div className="nature-fact">
            <h4>Conservation status</h4>
            <p>{`${conservation.value} · IUCN via GBIF`}</p>
          </div>
        ) : null}
      </>)}
      <p className="nature-warning">{natureResultCopy.neverRely}</p>
      {image ? (
        <p className="nature-source">
          {`${natureResultCopy.credit}: ${image.creator}, `}
          <a href={image.licenseUrl} rel="noopener noreferrer" target="_blank">{image.licenseLabel}</a>
          {image.sourceUrl ? <>{' · '}<a href={image.sourceUrl} rel="noopener noreferrer" target="_blank">Source</a></> : null}
          {` · via ${image.sourceName || 'GBIF'}`}
        </p>
      ) : null}
      {!loadingFacts && <NatureScanTime elapsedMs={elapsedMs} />}
    </section>
  )
}
