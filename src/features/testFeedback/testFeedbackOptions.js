// Val i "Testa InfoOnTheGo". Samma ID:n kontrolleras i server-API:n och i
// databasen (test_feedback.allowed_features och tabellens check-villkor).
export const TEST_FEEDBACK_FEATURES = [
  { id: 'home', label: 'Hem' },
  { id: 'auth', label: 'Registrering och inloggning' },
  { id: 'profile', label: 'Profil och inställningar' },
  { id: 'food_scan', label: 'Matskanning' },
  { id: 'food_diary', label: 'Matdagbok och måltider' },
  { id: 'food_bank', label: 'Matbank och näringsvärden' },
  { id: 'ai_coach', label: 'AI-Coach' },
  { id: 'ai_help', label: 'AI-Hjälp och kundtjänst' },
  { id: 'ai_eye', label: 'AI-Ögat' },
  { id: 'body_scan', label: 'Kroppsskanning' },
  { id: 'wardrobe', label: 'Digital garderob' },
  { id: 'weight', label: 'Viktregistrering' },
  { id: 'progress', label: 'Framsteg och viktgraf' },
  { id: 'journey', label: 'Min resa' },
  { id: 'place', label: 'Plats' },
  { id: 'stallet', label: 'Stället' },
  { id: 'reminders', label: 'Påminnelser' },
  { id: 'navigation', label: 'Navigation och tillbaka-knappar' },
  { id: 'design', label: 'Design och textstorlek' },
  { id: 'speed', label: 'Appens hastighet' },
  { id: 'billing', label: 'Betalningar och abonnemang' },
  { id: 'other', label: 'Annat' },
]

export const TEST_FEEDBACK_CATEGORIES = [
  { id: 'not_working', label: 'Fungerar inte' },
  { id: 'crash', label: 'Appen kraschar' },
  { id: 'slow', label: 'För långsam' },
  { id: 'hard_to_understand', label: 'Svår att förstå' },
  { id: 'wrong_result', label: 'Felaktigt resultat' },
  { id: 'bad_design', label: 'Dålig design' },
  { id: 'hard_to_read', label: 'Texten är svår att läsa' },
  { id: 'button_broken', label: 'Knapp fungerar inte' },
  { id: 'missing_feature', label: 'Funktion saknas' },
  { id: 'suggestion', label: 'Förbättringsförslag' },
  { id: 'other', label: 'Annat' },
]

export const TEST_FEEDBACK_RATINGS = [
  { id: 'very_good', label: 'Fungerar mycket bra' },
  { id: 'good', label: 'Fungerar bra' },
  { id: 'partly', label: 'Fungerar delvis' },
  { id: 'poor', label: 'Fungerar dåligt' },
  { id: 'not_at_all', label: 'Fungerar inte alls' },
]

export const TEST_FEEDBACK_STATUSES = [
  { id: 'open', label: 'Öppen' },
  { id: 'in_progress', label: 'Pågår' },
  { id: 'resolved', label: 'Åtgärdad' },
  { id: 'closed', label: 'Stängd utan åtgärd' },
]

// Distinct from TEST_FEEDBACK_STATUSES so a customer "No, incorrect" is not
// treated as a confirmed AI error. Staging has the column; Production does not
// until Hassan approves that migration separately.
export const NATURE_REVIEW_OUTCOMES = [
  { id: 'unreviewed', label: 'Ej granskad' },
  { id: 'confirmed_ai_error', label: 'Bekräftat AI-fel' },
  { id: 'correct_identification', label: 'Korrekt identifiering' },
  { id: 'actioned', label: 'Åtgärdad' },
]

export const TEST_FEEDBACK_COMMENT_MAX = 4000
export const TEST_FEEDBACK_ADMIN_NOTE_MAX = 2000

const ids = (list) => new Set(list.map((item) => item.id))
export const FEATURE_IDS = ids(TEST_FEEDBACK_FEATURES)
export const CATEGORY_IDS = ids(TEST_FEEDBACK_CATEGORIES)
export const RATING_IDS = ids(TEST_FEEDBACK_RATINGS)
export const STATUS_IDS = ids(TEST_FEEDBACK_STATUSES)
export const REVIEW_OUTCOME_IDS = ids(NATURE_REVIEW_OUTCOMES)

export function labelFor(list, id) {
  return list.find((item) => item.id === id)?.label || id
}

// Naturfeedback uses the existing report type and a fixed first-line marker.
export function isNatureFeedback(report) {
  return (report?.features || []).includes('other') && String(report?.comment || '').split('\n', 1)[0] === 'Nature scan feedback'
}

function lineAfter(lines, prefix) {
  const line = lines.find((entry) => entry.startsWith(prefix))
  return line ? line.slice(prefix.length).trim() : ''
}

export function parseNatureFeedbackComment(comment) {
  const lines = String(comment || '').split('\n')
  return {
    answer: lineAfter(lines, 'Answer: '),
    resultState: lineAfter(lines, 'Result: '),
    reportType: lineAfter(lines, 'Category: '),
    identification: lineAfter(lines, 'Identification: '),
    scientificName: lineAfter(lines, 'Scientific name: '),
    analysisModel: lineAfter(lines, 'AI model: '),
    referenceSource: lineAfter(lines, 'Reference source: ') || lineAfter(lines, 'Reference outcome: '),
    analysisTime: lineAfter(lines, 'Analysis time: '),
    customerComment: lineAfter(lines, 'Customer comment: '),
  }
}

export function natureReviewOutcomeOf(report) {
  const value = report?.review_outcome
  return NATURE_REVIEW_OUTCOMES.some((item) => item.id === value) ? value : 'unreviewed'
}

export function isNatureOpenReport(report) {
  return isNatureFeedback(report) && ['open', 'in_progress'].includes(report?.status)
}

// Filter and counter contract for Sprint 3 AI Accuracy / support routing.
export const SPRINT3_ACCURACY_SUPPORT_CONTRACT = {
  natureOpenReports: {
    source: 'GET /api/test-feedback?resource=admin',
    predicate: 'isNatureFeedback && status in (open, in_progress)',
    counter: 'natureFeedback.openCount',
    listLimitedToLatest: 500,
    customerAnswerField: 'comment parsed Answer:',
    reviewOutcomeField: 'review_outcome (staging; default unreviewed)',
    reviewOutcomeMustNotEqualCustomerAnswer: true,
  },
  tickets: {
    request_more_scans: {
      category: 'request_more_scans',
      create: 'support.customer_command create',
      allowedFor: ['free', 'paid'],
      queues: ['paid', 'free'],
      customerTabs: ['waitingReply', 'answered'],
      proposedAdminFilter: 'category=request_more_scans',
    },
  },
}
