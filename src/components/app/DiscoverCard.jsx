import { useEffect, useRef, useState } from 'react'
import { prepareNativeCapture, releaseNativeCapture, subscribeNativeCaptureRetire } from '../../features/shared/camera/cameraLifecycle.js'

const CATEGORIES = [
  { icon: 'ladybug', label: 'Animals, birds, fish & insects' },
  { icon: 'leaf', label: 'Plants, trees & flowers' },
  { icon: 'apple', label: 'Fruit, berries, vegetables, nuts & seeds' },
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
  if (name === 'ladybug') {
    return (
      <svg {...common}>
        <ellipse cx="12" cy="14" rx="6.8" ry="7.5" />
        <path d="M8.2 7.8a3.8 3.8 0 0 1 7.6 0M10 4.5 8 2.5m6 2 2-2M12 6.5v15M5.5 11 2.5 9.5m3 5.5H2m4.5 4-2.5 2m14.5-10 3-1.5m-3 5.5H22m-4.5 4 2.5 2" />
        <circle cx="9" cy="11.5" r=".7" fill="currentColor" />
        <circle cx="15" cy="11.5" r=".7" fill="currentColor" />
        <circle cx="9" cy="16.5" r=".7" fill="currentColor" />
        <circle cx="15" cy="16.5" r=".7" fill="currentColor" />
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
export default function DiscoverCard({ onPhoto }) {
  const inputRef = useRef(null)
  const [captureKey, setCaptureKey] = useState(0)

  function retireCapture(input = inputRef.current) {
    releaseNativeCapture(input)
    setCaptureKey((key) => key + 1)
  }

  useEffect(() => {
    const input = inputRef.current
    if (!input) return undefined
    const onCancel = () => retireCapture(input)
    input.addEventListener('cancel', onCancel)
    const unsubscribe = subscribeNativeCaptureRetire(() => retireCapture(inputRef.current))
    return () => {
      input.removeEventListener('cancel', onCancel)
      unsubscribe()
    }
  }, [captureKey])

  function openCamera() {
    const input = inputRef.current
    if (!input) return
    if (!input.hasAttribute('capture')) input.setAttribute('capture', 'environment')
    prepareNativeCapture(input)
    input.click()
  }

  function handleChange(event) {
    const file = event.target.files?.[0]
    retireCapture(event.target)
    if (file) onPhoto?.(file)
  }

  return (
    <section className="discover-card" aria-labelledby="discover-card-title">
      <div className="discover-hero">
        <picture>
          <source
            sizes="(max-width: 560px) 100vw, 560px"
            srcSet="/discover-flower-640.webp 640w, /discover-flower-1200.webp 1200w"
            type="image/webp"
          />
          <img
            alt=""
            className="discover-hero-image"
            decoding="async"
            fetchPriority="high"
            height="600"
            src="/discover-flower-640.webp"
            width="1200"
          />
        </picture>
        <span className="discover-scan-frame" aria-hidden="true">
          <i /><i /><i /><i />
        </span>
        <h2 className="discover-title" id="discover-card-title">Scan &amp; <br />Get Info</h2>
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
        key={captureKey}
        ref={inputRef}
        accept="image/*"
        aria-hidden="true"
        className="discover-camera-input"
        tabIndex={-1}
        type="file"
        onChange={handleChange}
      />
      <button className="discover-scan-button" type="button" onClick={openCamera}>
        <CameraIcon />
        <span>Scan</span>
      </button>
    </section>
  )
}
