import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  findGuide,
  helpGuides,
  helpStepImage,
  isIllustration,
  troubleshootingProblems,
  troubleshootingSteps,
} from './helpCenterGuides.js'
import './HelpCenter.css'

// Help Center (Hjälpcenter): picture guides, one step at a time, plus the
// troubleshooting order for camera and analysis problems. It reuses the
// "one step at a time" pattern from the cognitive support example
// (Back / Next / Done / Start over).

function GuideWarning({ kind, t }) {
  if (kind === 'food') {
    return (
      <div className="help-center-warning" role="note">
        <strong>{t('foodWarning.title')}</strong>
        <p>{t('foodWarning.text')}</p>
      </div>
    )
  }
  if (kind === 'nature') {
    return (
      <div className="help-center-warning" role="note">
        <p>{t('natureWarning')}</p>
      </div>
    )
  }
  return null
}

function GuideViewer({ guide, language, onBack, onTroubleshooting, t }) {
  const [stepIndex, setStepIndex] = useState(0)
  const total = guide.steps.length
  const stepId = guide.steps[stepIndex]
  const stepTitle = t(`guides.${guide.id}.steps.${stepId}.title`)
  const illustration = isIllustration(guide, stepId)
  const isLast = stepIndex === total - 1

  return (
    <section className="help-center-guide" aria-labelledby={`help-guide-${guide.id}`}>
      <button className="secondary-button help-center-back" type="button" onClick={onBack}>
        ← {t('allGuides')}
      </button>
      <h3 id={`help-guide-${guide.id}`}>{t(`guides.${guide.id}.title`)}</h3>
      <GuideWarning kind={guide.warning} t={t} />

      <div className="help-center-step" aria-live="polite">
        <p className="help-center-step-count">{t('stepOf', { current: stepIndex + 1, total })}</p>
        <ol className="help-center-progress" aria-hidden="true">
          {guide.steps.map((id, index) => (
            <li key={id} className={index === stepIndex ? 'is-current' : index < stepIndex ? 'is-done' : ''} />
          ))}
        </ol>
        <h4>{stepIndex + 1}. {stepTitle}</h4>
        <p>{t(`guides.${guide.id}.steps.${stepId}.text`)}</p>
        <figure className="help-center-figure">
          <img
            key={`${guide.id}-${stepId}`}
            src={helpStepImage(guide.id, stepId, language)}
            alt={t('imageAlt', { current: stepIndex + 1, title: stepTitle })}
            loading="lazy"
            decoding="async"
            width="390"
            height="480"
          />
          {illustration && <figcaption>{t('illustrationNote')}</figcaption>}
        </figure>
      </div>

      <div className="help-center-actions">
        {stepIndex > 0 && (
          <button className="secondary-button" type="button" onClick={() => setStepIndex((current) => current - 1)}>
            {t('back')}
          </button>
        )}
        {isLast
          ? <button className="primary-button" type="button" onClick={onBack}>{t('finish')}</button>
          : <button className="primary-button" type="button" onClick={() => setStepIndex((current) => current + 1)}>{t('next')}</button>}
        {stepIndex > 0 && (
          <button className="secondary-button" type="button" onClick={() => setStepIndex(0)}>{t('restart')}</button>
        )}
      </div>

      <p className="help-center-stuck">
        {t('stillStuck')}{' '}
        <button className="help-center-link" type="button" onClick={onTroubleshooting}>{t('openTroubleshooting')}</button>
      </p>
    </section>
  )
}

function Troubleshooting({ onBack, onContactSupport, t }) {
  return (
    <section className="help-center-troubleshooting" aria-labelledby="help-troubleshooting-title">
      <button className="secondary-button help-center-back" type="button" onClick={onBack}>
        ← {t('allGuides')}
      </button>
      <h3 id="help-troubleshooting-title">{t('troubleshooting.title')}</h3>
      <p>{t('troubleshooting.intro')}</p>
      <h4>{t('troubleshooting.problemsHeading')}</h4>
      <ul className="help-center-problems">
        {troubleshootingProblems.map((problemId) => (
          <li key={problemId}>{t(`troubleshooting.problems.${problemId}`)}</li>
        ))}
      </ul>
      <h4>{t('troubleshooting.stepsHeading')}</h4>
      <ol className="help-center-fix-list">
        {troubleshootingSteps.map((stepId) => (
          <li key={stepId}>
            <strong>{t(`troubleshooting.steps.${stepId}.title`)}</strong>
            <span>{t(`troubleshooting.steps.${stepId}.text`)}</span>
          </li>
        ))}
      </ol>
      {onContactSupport && (
        <button className="primary-button" type="button" onClick={onContactSupport}>{t('contactSupport')}</button>
      )}
    </section>
  )
}

export function HelpCenter({ initialGuideId = null, onClose, onContactSupport }) {
  const { i18n, t } = useTranslation('helpCenter')
  const [view, setView] = useState(() => (findGuide(initialGuideId) ? initialGuideId : null))
  const language = i18n.resolvedLanguage || i18n.language
  const guide = findGuide(view)

  return (
    <div className="help-center" id="hjalpcenter">
      <div className="help-center-heading">
        <div>
          <p className="eyebrow">{t('eyebrow')}</p>
          <h3>{t('title')}</h3>
        </div>
        {onClose && (
          <button className="secondary-button" type="button" onClick={onClose} aria-label={t('close')}>✕</button>
        )}
      </div>

      {guide && (
        <GuideViewer
          key={guide.id}
          guide={guide}
          language={language}
          onBack={() => setView(null)}
          onTroubleshooting={() => setView('troubleshooting')}
          t={t}
        />
      )}

      {view === 'troubleshooting' && (
        <Troubleshooting onBack={() => setView(null)} onContactSupport={onContactSupport} t={t} />
      )}

      {!guide && view !== 'troubleshooting' && (
        <>
          <p>{t('intro')}</p>
          <h4>{t('guidesHeading')}</h4>
          <ul className="help-center-guide-list">
            {helpGuides.map((item) => (
              <li key={item.id}>
                <button type="button" className="help-center-guide-button" onClick={() => setView(item.id)}>
                  <span className="help-center-guide-icon" aria-hidden="true">{item.icon}</span>
                  <span className="help-center-guide-text">
                    <strong>{t(`guides.${item.id}.title`)}</strong>
                    <small>{t(`guides.${item.id}.summary`)} · {t('stepCount', { count: item.steps.length })}</small>
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="help-center-guide-button" onClick={() => setView('troubleshooting')}>
                <span className="help-center-guide-icon" aria-hidden="true">🛠️</span>
                <span className="help-center-guide-text">
                  <strong>{t('troubleshooting.title')}</strong>
                  <small>{t('troubleshooting.problems.blackCamera')} · {t('troubleshooting.problems.cameraNotWorking')} · {t('troubleshooting.problems.analysisStuck')}</small>
                </span>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          </ul>
        </>
      )}
    </div>
  )
}

// A button that opens the Help Center in place. Used under "Konto och app"
// and in "Kundtjänst" so both places show the same guides.
export function HelpCenterEntry({ context = 'account', onContactSupport }) {
  const { t } = useTranslation('helpCenter')
  const [open, setOpen] = useState(false)

  if (open) {
    return <HelpCenter onClose={() => setOpen(false)} onContactSupport={onContactSupport} />
  }

  return (
    <div className="help-center-entry">
      <h3>{t('title')}</h3>
      <p>{context === 'support' ? t('openFromSupport') : t('intro')}</p>
      <button className="secondary-button" type="button" onClick={() => setOpen(true)}>{t('openButton')}</button>
    </div>
  )
}

export default HelpCenter
