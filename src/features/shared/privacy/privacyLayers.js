export const privacyLayerIds = Object.freeze(['cameraSees', 'aiReceives', 'saved'])

function getAiReceivesItems(aiReceivesFrame, voiceToAi, audioToServer, english) {
  if (audioToServer) {
    return ['Ljudet du väljer att analysera skickas till InfoOnTheGo server och vidare till AI-örats analystjänst först när du trycker Analysera. Ingen kamerabild följer med.']
  }

  const items = [
    aiReceivesFrame
      ? (english
        ? 'A still frame is sent to AI only after you choose to analyze it.'
        : 'En stillbild skickas till AI först när du uttryckligen väljer att analysera.')
      : (english ? 'AI does not receive a camera image in this mode.' : 'AI får ingen kamerabild i det här läget.'),
  ]

  if (voiceToAi) {
    items.push(english
      ? 'If you start a voice call, audio is sent to our AI provider so it can reply. No camera image is included.'
      : 'Startar du röstsamtal skickas ljudet till vår AI-leverantör för att kunna svara. Ingen kamerabild följer med.')
  }

  return items
}

export function getSmartCameraPrivacyLayers({
  aiReceivesFrame = false,
  audioToServer = false,
  cameraActive = false,
  language = 'sv',
  savedLabels = [],
  voiceToAi = false,
} = {}) {
  const english = language === 'en'
  return {
    aiReceives: {
      id: 'aiReceives',
      items: getAiReceivesItems(aiReceivesFrame, voiceToAi, audioToServer, english),
      localOnly: !aiReceivesFrame && !voiceToAi && !audioToServer,
      title: english ? 'What AI receives' : 'Vad AI får',
    },
    cameraSees: {
      id: 'cameraSees',
      items: audioToServer
        ? [english ? 'The camera is not used in this mode.' : 'Kameran används inte i det här läget.']
        : cameraActive
          ? [english ? 'Live preview is shown only on this device.' : 'Live-preview visas bara på den här enheten.']
          : [english ? 'The camera is off.' : 'Kameran är inte igång.'],
      localOnly: true,
      title: english ? 'What the camera sees' : 'Vad kameran ser',
    },
    saved: {
      id: 'saved',
      items: audioToServer
        ? ['Ljudet sparas inte, varken på enheten eller på servern. Resultatet visas bara här.']
        : savedLabels.length
        ? savedLabels
        : [english
          ? 'Nothing from the camera is saved.'
          : 'Inget från kameran sparas. Checklistor och anteckningar sparas bara om du själv skriver dem.'],
      localOnly: true,
      title: english ? 'What is saved' : 'Vad som sparas',
    },
  }
}

export const smartCameraPrivacyRules = Object.freeze({
  analyzeMinimumFrames: true,
  explicitAiSend: true,
  faceProtectionOptional: true,
  livePreviewLocalOnly: true,
  noHiddenRecording: true,
  noImagesInLogs: true,
  persistVideoOnlyOnConsent: true,
  visibleCameraIndicator: true,
})
