import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// Full-screen viewer for guide images (Tips & Updates).
//
// Root cause of the empty and misplaced views (26 Dec 2026): the viewer was
// rendered inside the Tips & Updates panel, and `.panel` has
// `backdrop-filter`. That makes the panel the containing block for
// `position: fixed`, so the viewer covered the whole (very tall) panel
// instead of the screen: the image was centred far below the visible area,
// Close and Next could be off screen, and the bottom menu stayed on top.
// The viewer is now rendered in document.body.
//
// images: [{ src, alt, label, sources?: [{ media, srcSet }], fit?: 'width' }]
// fit 'width' fills the screen width and scrolls a tall image vertically.

const BODY_CLASS = 'tips-viewer-open'

function scrollPositions() {
  const shell = document.querySelector('.app-shell')
  return {
    windowY: window.scrollY || 0,
    shell,
    shellTop: shell?.scrollTop || 0,
  }
}

function restoreScroll(saved) {
  if (!saved) return
  if (saved.shell && saved.shell.isConnected) saved.shell.scrollTop = saved.shellTop
  window.scrollTo?.(0, saved.windowY)
}

export default function GuideImageViewer({ images, start = 0, title, onClose }) {
  const [index, setIndex] = useState(() => Math.min(Math.max(0, start), images.length - 1))
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const closeRef = useRef(null)
  const imageRef = useRef(null)
  const savedScroll = useRef(null)
  const opener = useRef(null)
  const total = images.length
  const item = images[index]

  const close = useCallback(() => onClose?.(), [onClose])
  const go = useCallback((step) => {
    setIndex((current) => Math.min(total - 1, Math.max(0, current + step)))
  }, [total])

  // Hide the bottom menu and keep the page still while the viewer is open;
  // give the page its scroll position and focus back when it closes.
  useLayoutEffect(() => {
    savedScroll.current = scrollPositions()
    opener.current = document.activeElement
    document.body.classList.add(BODY_CLASS)
    return () => {
      document.body.classList.remove(BODY_CLASS)
      const saved = savedScroll.current
      restoreScroll(saved)
      // Some browsers move the page once more after the class is removed.
      window.requestAnimationFrame?.(() => restoreScroll(saved))
      const back = opener.current
      if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true })
    function onKey(event) {
      if (event.key === 'Escape') close()
      if (event.key === 'ArrowRight') go(1)
      if (event.key === 'ArrowLeft') go(-1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [close, go])

  // A new image starts as loading. An image that is already in the cache can
  // be complete before React attaches onLoad, so check it directly too.
  useEffect(() => {
    setStatus('loading')
    const image = imageRef.current
    if (image?.complete) setStatus(image.naturalWidth > 0 ? 'loaded' : 'error')
  }, [index, attempt])

  // After the screen is locked and unlocked, iOS can leave an image half
  // drawn or its load event unsent. Check it again when the page is visible.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== 'visible') return
      const image = imageRef.current
      if (!image) return
      if (image.complete && image.naturalWidth > 0) setStatus('loaded')
      else if (image.complete) setAttempt((value) => value + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
    }
  }, [])

  if (!item || typeof document === 'undefined') return null
  const retry = attempt > 0 ? `${item.src.includes('?') ? '&' : '?'}retry=${attempt}` : ''
  const label = item.label || (total > 1 ? `Image ${index + 1} of ${total}` : '')

  return createPortal(
    <div className="tips-viewer" role="dialog" aria-modal="true" aria-label={title ? `${title}: ${label}` : label}>
      <div className="tips-viewer-bar">
        <span>{label}</span>
        <button className="tips-viewer-close" type="button" onClick={close} ref={closeRef}>Close</button>
      </div>
      <div className={item.fit === 'width' ? 'tips-viewer-image is-fit-width' : 'tips-viewer-image'} data-status={status}>
        <picture key={`${item.src}#${attempt}`}>
          {(item.sources || []).map((source) => (
            <source key={source.media} media={source.media} srcSet={`${source.srcSet}${retry}`} />
          ))}
          <img
            alt={item.alt || label}
            decoding="async"
            onError={() => setStatus('error')}
            onLoad={() => setStatus('loaded')}
            ref={imageRef}
            src={`${item.src}${retry}`}
          />
        </picture>
        {status === 'loading' ? (
          <p className="tips-viewer-status" role="status"><span className="tips-viewer-spinner" aria-hidden="true" />Loading image…</p>
        ) : null}
        {status === 'error' ? (
          <div className="tips-viewer-status tips-viewer-error" role="alert">
            <p>The image could not be loaded. Check your connection and try again.</p>
            <button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
          </div>
        ) : null}
      </div>
      {total > 1 ? (
        <div className="tips-viewer-nav">
          <button type="button" onClick={() => go(-1)} disabled={index === 0}>‹ Previous</button>
          <button type="button" onClick={() => go(1)} disabled={index === total - 1}>Next ›</button>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}
