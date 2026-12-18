import { getSmartCameraPrivacyLayers } from '../../shared/privacy/privacyLayers.js'

export default function SmartCameraPrivacyCard({
  aiReceivesFrame = false,
  audioToServer = false,
  cameraActive = false,
  language = 'sv',
  savedLabels = [],
  voiceToAi = false,
}) {
  const layers = getSmartCameraPrivacyLayers({ aiReceivesFrame, audioToServer, cameraActive, language, savedLabels, voiceToAi })

  return (
    <section className="smart-camera-privacy" aria-label={language === 'en' ? 'What the camera sees, what AI receives, and what is saved' : 'Vad kameran ser, vad AI får och vad som sparas'}>
      {Object.values(layers).map((layer) => (
        <article key={layer.id}>
          <strong>{layer.title}</strong>
          {layer.items.map((item) => (
            <p key={item}>{item}</p>
          ))}
          {layer.localOnly && <small>{language === 'en' ? 'On device' : 'Lokalt'}</small>}
        </article>
      ))}
    </section>
  )
}
