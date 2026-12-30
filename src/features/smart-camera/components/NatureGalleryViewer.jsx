import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { galleryCopy } from './natureGallery.js'
import { natureResultCopy } from './natureResultCopy.js'

const SWIPE_PX = 48

function GallerySlideImage({ item, alt }) {
  const [src, setSrc] = useState(item.url)
  return (
    <img
      alt={alt}
      decoding="async"
      referrerPolicy={item.kind === 'reference' ? 'no-referrer' : undefined}
      src={src}
      style={item.image?.shareAlike || item.image?.fit === 'contain' ? { objectFit: 'contain' } : undefined}
      onError={() => {
        const fallback = item.image?.fallbackUrl
        if (fallback && src !== fallback) setSrc(fallback)
      }}
    />
  )
}

function ReferenceCredit({ image, copy }) {
  if (!image) return null
  const sourceHref = image.sourceUrl || image.licenseUrl
  return (
    <div className="nature-gallery-meta" onClick={(event) => event.stopPropagation()}>
      {sourceHref ? (
        <p className="nature-gallery-credit">
          <a href={sourceHref} rel="noopener noreferrer" target="_blank">{copy.sourceAndLicense}</a>
        </p>
      ) : null}
      <p className="nature-credit">
        {`${natureResultCopy.credit}: ${image.creator}, `}
        <a href={image.licenseUrl} rel="noopener noreferrer" target="_blank">{image.licenseLabel}</a>
        {image.sourceUrl ? <>{' · '}<a href={image.sourceUrl} rel="noopener noreferrer" target="_blank">Source</a></> : null}
        {` · via ${image.sourceName || 'GBIF'}`}
      </p>
    </div>
  )
}

export function NatureGalleryViewer({ items, index, name, example = false, language, onIndexChange, onClose }) {
  const copy = galleryCopy(language)
  const closeRef = useRef(null)
  const touchStartX = useRef(null)
  const total = items.length
  const item = items[index] || items[0]
  const title = item?.kind === 'photo' ? copy.yourPhoto : copy.referenceImage
  const atStart = index <= 0
  const atEnd = index >= total - 1

  // While the gallery is open, Back to Home in the scan header is hidden; the
  // gallery's own Back to result returns to the same result (30 Dec 2026).
  useEffect(() => {
    document.body.classList.add('nature-gallery-open')
    return () => document.body.classList.remove('nature-gallery-open')
  }, [])

  useEffect(() => {
    closeRef.current?.focus()
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        if (index > 0) onIndexChange(index - 1)
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        if (index < total - 1) onIndexChange(index + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [index, total, onClose, onIndexChange])

  if (!item || !total) return null

  function go(delta) {
    const next = index + delta
    if (next < 0 || next >= total) return
    onIndexChange(next)
  }

  function onTouchStart(event) {
    touchStartX.current = event.changedTouches?.[0]?.clientX ?? null
  }
  function onTouchEnd(event) {
    const start = touchStartX.current
    touchStartX.current = null
    if (start == null) return
    const dx = (event.changedTouches?.[0]?.clientX ?? start) - start
    if (dx > SWIPE_PX) go(-1)
    else if (dx < -SWIPE_PX) go(1)
  }

  const dialogLabel = item.kind === 'photo'
    ? copy.galleryLabel(copy.yourPhoto, index + 1, total)
    : `${example ? 'Example photo' : 'Reference photo'} of ${name}`

  // Shown above the whole scan stage (portal), so its header is never under
  // the scan header and the result below keeps its scroll position.
  const viewer = (
    <div
      className="nature-lightbox nature-gallery"
      role="dialog"
      aria-modal="true"
      aria-label={dialogLabel}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <header className="nature-gallery-bar">
        <button ref={closeRef} className="nature-gallery-back" type="button" onClick={onClose}>
          <span aria-hidden="true">← </span>{copy.backToResult}
        </button>
        <h2 className="nature-gallery-title">{title}</h2>
      </header>
      <p className="nature-gallery-counter" aria-live="polite">{copy.counter(index + 1, total)}</p>
      <GallerySlideImage
        key={item.url}
        item={item}
        alt={item.kind === 'photo' ? copy.yourPhoto : `${example ? 'Example photo' : 'Reference photo'} of ${name}`}
      />
      {example && item.kind === 'reference' ? <p className="nature-uncertain">{natureResultCopy.exampleImage}</p> : null}
      {item.kind === 'reference' ? <ReferenceCredit image={item.image} copy={copy} /> : <div className="nature-gallery-meta" />}
      <div className="nature-gallery-nav">
        <button className="nature-gallery-nav-button" type="button" disabled={atStart} onClick={() => go(-1)}>
          {'< '}{copy.previous}
        </button>
        <button className="nature-gallery-nav-button is-next" type="button" disabled={atEnd} onClick={() => go(1)}>
          {copy.next}{' >'}
        </button>
      </div>
    </div>
  )
  return typeof document === 'undefined' ? viewer : createPortal(viewer, document.body)
}
