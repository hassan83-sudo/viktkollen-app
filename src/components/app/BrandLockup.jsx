function BrandLockup({ showMark = true }) {
  return (
    <div className={`auth-brand${showMark ? '' : ' auth-brand--text-only'}`} role="img" aria-label="InfoOnTheGo">
      {showMark ? (
        <img src="/pwa-icon-192.png" alt="" className="auth-brand-mark" width="72" height="72" />
      ) : null}
      <p className="auth-brand-wordmark">InfoOnTheGo</p>
    </div>
  )
}

export default BrandLockup
