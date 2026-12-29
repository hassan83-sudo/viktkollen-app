// Swedish wording for AI Bug Monitor groups in Adminpanel V2 (Sprint 3).
// Only describes fields the bug monitor already returns. Missing values are
// left out instead of being guessed.

export const BUG_TYPE_TEXT = {
  accuracy: ['Möjligt kvalitetsfel i AI-svar', 'Ett AI-resultat har markerats som möjligen felaktigt.'],
  'ai-help': ['AI-hjälpen gav inget giltigt svar', 'AI-hjälpen kunde inte slutföra svaret.'],
  auth: ['Inloggning eller session misslyckades', 'Kunden kunde inte loggas in eller sessionen gick inte att förnya.'],
  chunkLoad: ['En del av appen kunde inte laddas', 'Vanligt direkt efter ett versionsbyte när gamla filer saknas.'],
  conflict: ['Krock vid sparning', 'Samma uppgift ändrades från två håll och sparningen stoppades.'],
  import: ['Import misslyckades', 'Data kunde inte läsas in.'],
  network: ['Nätverksfel', 'Anropet nådde inte servern, till exempel vid svag uppkoppling.'],
  permission: ['Behörighet saknas', 'Funktionen nekades eftersom en behörighet saknades.'],
  rateLimit: ['För många anrop', 'Servern avvisade anrop som kom för tätt.'],
  render: ['Vyn kunde inte visas', 'Ett fel uppstod när skärmen ritades upp.'],
  resource: ['Resursgräns nådd', 'Appen rapporterade att en resurs- eller minnesgräns nåddes.'],
  server: ['Serverfel', 'Servern kunde inte slutföra anropet.'],
  startup: ['Appen kunde inte starta', 'Starten eller laddningen avbröts.'],
  storage: ['Lagring misslyckades', 'Uppgifter kunde inte sparas eller läsas på enheten.'],
  timeout: ['Tidsgränsen överskreds', 'Anropet tog för lång tid och avbröts.'],
  unknown: ['Okänt fel', 'Feltypen kunde inte avgöras.'],
  validation: ['Ogiltiga uppgifter', 'Anropet innehöll uppgifter som servern inte godtog.'],
}

export const BUG_FEATURE_TEXT = {
  'ai-coach': 'AI Coach',
  'ai-help': 'AI-hjälp',
  app: 'Appen',
  auth: 'Inloggning',
  billing: 'Betalning',
  'body-scan': 'Kroppsskanning',
  camera: 'Kamera',
  'food-scan': 'Matskanning',
  'nature-scan': 'Naturskanning',
  other: 'Övrigt',
}

export const BUG_SEVERITY = {
  high: { text: '▲ Hög', tone: 'red', label: 'Hög' },
  medium: { text: '● Medel', tone: 'amber', label: 'Medel' },
  low: { text: '○ Låg', tone: 'neutral', label: 'Låg' },
}

export const BUG_STATUS = { acknowledged: 'Sedd', new: 'Ny', recurring: 'Återkommande' }
export const BUG_CLASSIFICATION = { confirmed: 'Bekräftat fel', suspected: 'Misstänkt händelse' }
export const BUG_SOURCE = { 'ai-help': 'AI-hjälp', backend: 'Server', frontend: 'Appen' }

export function bugGroupTitle(group) {
  const [title] = BUG_TYPE_TEXT[group?.errorType] || BUG_TYPE_TEXT.unknown
  const feature = BUG_FEATURE_TEXT[group?.feature]
  return feature ? `${title} · ${feature}` : title
}

export function bugGroupDescription(group) {
  return (BUG_TYPE_TEXT[group?.errorType] || BUG_TYPE_TEXT.unknown)[1]
}

// A value the monitor marks as unavailable, or does not send, is not shown.
export function knownValue(value) {
  if (value == null) return ''
  const text = String(value).trim()
  return text && text !== 'unavailable' && text !== 'unknown' ? text : ''
}
