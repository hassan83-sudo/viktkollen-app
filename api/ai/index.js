import aiNatureHandler from '../_shared/aiNatureHttpHandler.js'
import natureScanHandler from '../_shared/natureScanHttpHandler.js'
import natureScanClientTimingHandler from '../_shared/natureScanClientTiming.js'
import { createWardrobePixlabHandler } from '../_shared/wardrobePixlab.js'
import { buildAiCoachContext } from '../../src/services/aiCoachContext.js'
import { createDeterministicAiCoachReply } from '../../src/services/aiCoachDeterministicReplies.js'
import { classifyAiCoachIntent } from '../../src/services/aiCoachIntentService.js'
import {
  createAiCoachPrompt,
  createLocalAiCoachReply,
  createVoiceCoachInstructions,
} from '../../src/services/aiCoachPrompt.js'
import { resolveDurableUsageRepository } from '../_shared/billing/durableUsageRepository.js'
import { evaluateFeatureCostGate } from '../_shared/billing/featureCostGate.js'
import {
  createAiTextOperationId,
  executeAiTextMeteredOperation,
  mapAiTextBillingHttp,
  resolveAiTextBillingRuntime,
} from '../_shared/billing/aiTextLiveBilling.js'
import { DISPATCH_CAS_RESULT } from '../../src/services/billing/durableOperationStore.js'
import { recordProviderUsageTelemetry } from '../../src/services/billing/providerTelemetry.js'
import { createRealtimeVoiceSession } from '../_shared/openaiGateway.js'
import { checkAiRouteRateLimit } from '../_shared/aiRateLimiter.js'
import { handleAiCoachRequest } from '../_shared/aiCoach/httpHandler.js'
import { handleAiHelpRequest } from '../_shared/aiHelp/httpHandler.js'
import supportHandler from '../_shared/aiHelp/supportHandler.js'
import supportAlertsHandler from '../_shared/aiHelp/supportAlertsHandler.js'
import handleBugMonitorRequest from '../_shared/bugMonitor/httpHandler.js'
import handleSecurityCenterRequest from '../_shared/security/securityCenterHandler.js'
import handleAuthBeforeUserCreated from '../_shared/security/authBeforeUserCreatedHandler.js'
import testFeedbackHandler from '../_shared/testFeedback/testFeedbackHandler.js'
import { aiRouteErrorCodes, sendSafeAiError, setNoStoreHeaders } from '../_shared/aiRouteErrors.js'
import { sendAppAccessDenied } from '../_shared/appAccess.js'
import { verifySupabaseUser } from '../_shared/verifySupabaseUser.js'

const OPENAI_API_URL = 'https://api.openai.com/v1/responses'
const wardrobePixlabHandler = createWardrobePixlabHandler()
const DEFAULT_MODEL = 'gpt-5.6-luna'
const validRecommendationCategories = new Set(['nutrition', 'protein', 'weight', 'activity', 'recovery', 'consistency', 'logging', 'goal', 'general'])
const validRecommendationPriorities = new Set(['low', 'medium', 'high'])
const validRecommendationConfidence = new Set(['low', 'medium', 'high'])
const unsafeCoachPattern = /diagnos|läkemedel|medicin|svält|straff|förbjud|crash|extrem|garanterat|exakt kroppsfett/i

function parseBody(request) {
  if (typeof request.body === 'string') {
    return JSON.parse(request.body)
  }

  return request.body || {}
}

function extractText(data) {
  if (typeof data.output_text === 'string') {
    return data.output_text
  }

  return (
    data.output
      ?.flatMap((item) => item.content || [])
      ?.map((content) => content.text)
      ?.filter(Boolean)
      ?.join('\n') || ''
  )
}

function parseJson(text) {
  return JSON.parse(
    text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim(),
  )
}

function clampText(value, fallback = '', maxLength = 220) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  const safe = text || fallback

  return safe.length > maxLength ? `${safe.slice(0, maxLength - 1).trim()}…` : safe
}

function sanitizeEvidence(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => {
      const source = typeof item === 'string' ? { text: item } : item || {}
      const text = clampText(source.text, '', 140)
      const provenance = ['measured', 'user_entered', 'ai_estimated', 'derived', 'missing'].includes(source.provenance)
        ? source.provenance
        : 'derived'

      return text ? { provenance, text } : null
    })
    .filter(Boolean)
    .slice(0, 3)
}

export function sanitizeCoachRecommendations(value = []) {
  const seen = new Set()

  return (Array.isArray(value) ? value : [])
    .map((recommendation) => {
      const source = recommendation && typeof recommendation === 'object' ? recommendation : {}
      const title = clampText(source.title, '', 72)
      const action = clampText(source.action, '', 180)
      const reasoningSummary = clampText(source.reasoningSummary, 'Bygger på aktuell InfoOnTheGo-data.', 180)

      if (!title || !action || unsafeCoachPattern.test(`${title} ${action} ${reasoningSummary}`)) return null

      return {
        action,
        category: validRecommendationCategories.has(source.category) ? source.category : 'general',
        confidence: validRecommendationConfidence.has(source.confidence) ? source.confidence : 'medium',
        evidence: sanitizeEvidence(source.evidence),
        id: clampText(source.id, `server-rec-${title}`, 90),
        priority: validRecommendationPriorities.has(source.priority) ? source.priority : 'medium',
        reasoningSummary,
        title,
      }
    })
    .filter(Boolean)
    .filter((recommendation) => {
      const key = `${recommendation.category}|${recommendation.title}|${recommendation.action}`.toLocaleLowerCase('sv-SE')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 4)
}

function getModel() {
  return process.env.OPENAI_MODEL || process.env.OPENAI_VISION_MODEL || DEFAULT_MODEL
}

function makeFallbackInsights(data = {}) {
  const energy = Number(data.checkIn?.energy)
  const steps = Number(data.checkIn?.steps)
  const mealHistory = Array.isArray(data.mealHistory) ? data.mealHistory : []
  const hasMealHistory = mealHistory.length > 0
  const hasProtein = mealHistory.some((meal) =>
    String(meal.analysis?.proteinStatus || '')
      .toLocaleLowerCase('sv-SE')
      .includes('protein'),
  )

  return {
    budgetMealIdea: hasProtein
      ? 'Ägg, potatis och frysta grönsaker.'
      : 'Bönor med ris eller kvarg med havre.',
    dailyRisk:
      energy <= 3
        ? 'Låg energi kan göra kvällen svårare.'
        : Number.isFinite(steps) && steps < 5000
          ? 'Dagens rörelse är låg hittills.'
          : 'Nästa måltid kan lätt bli oplanerad.',
    dailyStrength: hasMealHistory
      ? 'Du har måltidsdata som gör coachningen mer konkret.'
      : 'Du har kommit igång med dagens registrering.',
    nextBestAction: hasProtein
      ? 'Lägg till något grönt eller frukt nästa gång.'
      : 'Lägg till en billig proteinkälla i nästa måltid.',
    recoveryAdvice:
      energy <= 4
        ? 'Håll kvällen enkel och prioritera återhämtning.'
        : 'Avsluta dagen med en lugn rutin och tillräckligt med sömn.',
  }
}

function makeFallbackReport(data = {}) {
  const steps = Number(data.checkIn?.steps)
  const mealHistory = Array.isArray(data.mealHistory) ? data.mealHistory : []
  const hasMealHistory = mealHistory.length > 0

  return {
    biggestProgress: hasMealHistory
      ? 'Du har byggt mer konkret matdata under veckan.'
      : 'Du har en tydlig startpunkt att bygga vidare från.',
    biggestRisk: 'Att göra nästa vecka för komplicerad.',
    focusNextWeek: 'Upprepa en enkel matvana och en enkel rörelsevana.',
    mealPattern: hasMealHistory
      ? `${mealHistory.length} måltidsanalyser finns i historiken.`
      : 'Matmönstret blir tydligare med fler loggade måltider.',
    movement: Number.isFinite(steps)
      ? `${steps.toLocaleString('sv-SE')} steg i senaste check-in.`
      : 'Stegdata saknas just nu.',
    nextSteps: [
      'Lägg till protein i en måltid per dag.',
      'Lägg till frukt eller grönsaker dagligen.',
      'Ta en kort promenad på en fast tid.',
    ],
    nutritionStatus:
      'Protein och grönsaker bedöms bäst över flera måltidsanalyser.',
    recovery: 'Planera återhämtning så rutinen går att upprepa.',
    summary:
      'Veckan visar att enkel, konsekvent loggning ger bäst underlag för nästa steg.',
    weightTrend:
      Array.isArray(data.weights) && data.weights.length >= 2
        ? 'Vikttrenden går att följa över tid.'
        : 'Mer viktdata behövs för en säkrare trend.',
  }
}

function makeDailyCoachFallback(data = {}) {
  const energy = Number(data.checkIn?.energy)
  const steps = Number(data.checkIn?.steps)
  const meals = Array.isArray(data.meals) ? data.meals : []

  return energy <= 4
    ? 'Energin verkar låg i dag. Håll det enkelt: en vanlig måltid, vatten och återhämtning räcker långt.'
    : Number.isFinite(steps) && steps < 6000
      ? 'Dagens bästa lilla steg är en kort promenad och en enkel måltid med protein.'
      : meals.length > 0
        ? 'Du har måltider loggade och en bra grund. Fortsätt med samma enkla struktur resten av dagen.'
        : 'Logga nästa måltid och välj en enkel bas med protein, grönsaker eller frukt.'
}

function getChatEngineData(data = {}) {
  const intent = classifyAiCoachIntent({
    chatHistory: data.chatHistory,
    message: data.message,
  })
  const context = buildAiCoachContext({
    bodyAnalysisHistory: data.bodyAnalysisHistory,
    chatHistory: data.chatHistory,
    checkIn: data.checkIn,
    currentWeight: data.currentWeight,
    foods: data.foods,
    healthSnapshot: data.healthSnapshot,
    intent: intent.intent,
    latestCoachReply: data.latestCoachReply,
    latestWeeklyReport: data.latestWeeklyReport,
    mealHistory: data.mealHistory,
    meals: data.meals,
    nutritionGoals: data.nutritionGoals,
    profile: data.profile,
    weights: data.weights,
  })

  return {
    context,
    fallbackReply: createLocalAiCoachReply({
      context,
      intent,
      message: data.message,
    }),
    intent,
  }
}

function makeStudyBuddyFallback(data = {}) {
  const subject = data.subject || 'ämnet'

  return `Titta på nyckelorden i ${subject} och uteslut svar som inte passar. Försök hitta metoden innan du väljer alternativ.`
}

// BILL-AI-TEXT-QUOTA-1: a billing denial (quota, entitlement, billing
// store) is a real error for the client. The actions' OpenAI fallbacks must
// not hide it behind a mock answer.
class AiTextBillingDenied extends Error {
  constructor(mapped) {
    super('ai_text_billing_denied')
    this.aiTextBilling = true
    this.code = mapped.code
    this.retryable = mapped.retryable === true
    this.status = mapped.status
    this.reason = mapped.reason
  }
}

// Sprint 4A: a 502 from /api/ai is a quota/billing outcome, not an OpenAI
// failure (those keep the fallback answer). Log only allowlisted enum codes
// and the random request id: no user id, token, prompt, content or AI text.
const BILLING_LOG_TOKEN = /^[A-Z][A-Z0-9_]{0,47}$/
const AI_TEXT_ACTIONS = new Set(['proactive-coach', 'weekly-report', 'daily-coach', 'chat', 'study-buddy'])

function billingToken(value) {
  const text = String(value ?? '')
  return BILLING_LOG_TOKEN.test(text) ? text : 'NONE'
}

export function aiTextBillingLogFields(billing = {}, mapped = {}, meter = {}) {
  return {
    action: AI_TEXT_ACTIONS.has(meter?.action) ? meter.action : 'other',
    code: billingToken(mapped?.code),
    decision: billingToken(billing?.decision),
    dispatchState: billingToken(billing?.dispatch_state),
    needsRecovery: billing?.needs_recovery === true,
    outcome: billingToken(billing?.outcome),
    requestId: /^[A-Za-z0-9._:-]{1,80}$/.test(String(meter?.requestId || '')) ? meter.requestId : '',
    safeError: billingToken(billing?.safe_error?.code),
    status: Number(mapped?.status) || 0,
  }
}

// Sprint 4A: every 429 from /api/ai is logged with the action and reason only
// (quota or rate), from fixed lists. No user id, token, prompt or content.
export function aiText429LogFields({ action, billing = {}, reason } = {}) {
  return {
    action: AI_TEXT_ACTIONS.has(action) ? action : 'unknown',
    decision: billingToken(billing?.decision),
    outcome: billingToken(billing?.outcome),
    reason: reason === 'quota' ? 'quota' : 'rate',
  }
}

function log429(input) {
  try {
    console.info('[api/ai] 429', aiText429LogFields(input))
  } catch {
    // Logging must never change the response.
  }
}

function logAiTextBillingOutcome(billing, mapped, meter) {
  try {
    console.warn('[api/ai] ai.text billing outcome', aiTextBillingLogFields(billing, mapped, meter))
  } catch {
    // Logging must never change the response.
  }
}

function rethrowBillingDenial(error) {
  if (error?.aiTextBilling === true) throw error
}

async function requestOpenAI({ maxOutputTokens, prompt, userData }) {
  const openaiResponse = await fetch(OPENAI_API_URL, {
    body: JSON.stringify({
      input: [
        {
          content: [
            {
              text: prompt,
              type: 'input_text',
            },
            {
              text: JSON.stringify(userData),
              type: 'input_text',
            },
          ],
          role: 'user',
        },
      ],
      max_output_tokens: maxOutputTokens,
      model: getModel(),
    }),
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    method: 'POST',
  })

  if (!openaiResponse.ok) {
    throw new Error(`OpenAI request failed: ${openaiResponse.status}`)
  }

  return openaiResponse.json()
}

// BILL-AI-TEXT-QUOTA-1: every OpenAI call from /api/ai is one ai.text.request
// unit: server plan -> entitlement -> quota reserved -> OpenAI -> commit, or
// rollback if OpenAI was never started. Denied or exhausted: 0 OpenAI calls.
async function callOpenAI({ maxOutputTokens, meter = {}, prompt, userData }) {
  const runtime = await resolveAiTextBillingRuntime()
  if (!runtime?.ok) {
    throw new AiTextBillingDenied({ code: aiRouteErrorCodes.PROVIDER_UNAVAILABLE, retryable: true, status: 503 })
  }
  const operationId = createAiTextOperationId({
    clientAttemptId: meter.clientAttemptId,
    route: `api/ai/index.js#${meter.action || 'unknown'}`,
    userId: meter.userId,
  })
  let payload = null
  let providerError = null
  let providerInvoked = false
  const { billing } = await executeAiTextMeteredOperation({
    executeProvider: async ({ markDispatched }) => {
      const claim = await markDispatched()
      if (
        claim?.result === DISPATCH_CAS_RESULT.ALREADY_DISPATCHED
        || (claim && claim.claimed === false && claim.result !== DISPATCH_CAS_RESULT.FIRST_DISPATCH)
      ) {
        return { code: 'alreadyDispatched', ok: false, providerRequestStarted: false }
      }
      providerInvoked = true
      try {
        payload = await requestOpenAI({ maxOutputTokens, prompt, userData })
        return { ok: true }
      } catch (error) {
        providerError = error
        if (error && typeof error === 'object') error.providerRequestStarted = true
        throw error
      }
    },
    instanceKey: meter.requestId,
    log: () => {},
    operationId,
    runtime,
    userId: meter.userId,
  })

  if (payload && !providerError) {
    const mapped = mapAiTextBillingHttp(billing, { analysisOk: true, providerAttempted: providerInvoked })
    if (mapped.kind === 'success') {
      if (meter.requestId) {
        try {
          await recordProviderUsageTelemetry({
            feature: 'ai.text.request',
            model: getModel(),
            operationId: meter.requestId,
            providerData: payload,
            repository: resolveDurableUsageRepository(),
            userId: meter.userId,
          })
        } catch {
          // Metering is fail-open and must not change the AI result.
        }
      }
      return parseJson(extractText(payload))
    }
  }
  // OpenAI failed after dispatch: quota already settled by the lifecycle;
  // the action keeps its existing fallback answer.
  if (providerError) throw providerError
  const denied = mapAiTextBillingHttp(billing, { analysisOk: false, providerAttempted: providerInvoked })
  if (Number(denied.status) === 502) logAiTextBillingOutcome(billing, denied, meter)
  // Sprint 4A: the only 429 from billing is a used-up quota (DENY_QUOTA or a
  // refused reservation); say so, and log it with the allowlisted fields.
  if (Number(denied.status) === 429) {
    log429({ action: meter?.action, billing, reason: 'quota' })
    throw new AiTextBillingDenied({ ...denied, reason: 'quota' })
  }
  throw new AiTextBillingDenied(denied)
}

async function handleDailyCoach(data, response, meter) {
  if (!process.env.OPENAI_API_KEY) {
    return response.status(200).json({
      source: 'mock',
      summary: makeDailyCoachFallback(data),
    })
  }

  try {
    const result = await callOpenAI({
      maxOutputTokens: 500,
      meter,
      prompt:
        'Du är InfoOnTheGos dagliga coach. Svara endast med JSON: {"summary":"..."} på svenska. Ge kort, trygg allmän wellness-coaching, inte medicinsk rådgivning.',
      userData: data,
    })

    return response.status(200).json({
      source: 'openai',
      summary: result.summary || makeDailyCoachFallback(data),
    })
  } catch (error) {
    rethrowBillingDenial(error)
    console.warn('[api/ai] daily-coach OpenAI failed, using mock', {
      error: error instanceof Error ? error.message : String(error),
    })

    return response.status(200).json({
      source: 'mock',
      summary: makeDailyCoachFallback(data),
    })
  }
}

async function handleChat(data, response, meter) {
  const chatEngine = getChatEngineData(data)
  const unsafeMessage = unsafeCoachPattern.test(String(data.message || ''))

  if (process.env.OPENAI_API_KEY && !unsafeMessage) {
    try {
      const result = await callOpenAI({
        maxOutputTokens: 800,
        meter,
        prompt: createAiCoachPrompt({
          context: chatEngine.context,
          intent: chatEngine.intent,
        }),
        userData: {
          message: data.message,
        },
      })

      if (result?.reply) {
        return response.status(200).json({
          intent: chatEngine.intent.intent,
          reply: result.reply,
          source: 'openai',
          sourceReason: 'openai',
        })
      }
    } catch (error) {
      rethrowBillingDenial(error)
      console.warn('[api/ai] chat OpenAI failed, using mock', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const reply = createDeterministicAiCoachReply({
    chatHistory: data.chatHistory,
    context: chatEngine.context,
    intent: chatEngine.intent,
    message: data.message,
  }) || chatEngine.fallbackReply

  return response.status(200).json({
    intent: chatEngine.intent.intent,
    reply,
    source: 'mock',
    sourceReason: unsafeMessage
      ? 'safety'
      : process.env.OPENAI_API_KEY
        ? 'openai_fallback'
        : 'missing_api_key',
  })
}

function sendRealtimeUnavailable(response) {
  return response.status(200).json({
    available: false,
    message: 'Röstsamtal är inte tillgängligt just nu.',
    ok: true,
    source: 'unavailable',
  })
}

async function handleRealtimeSession(data, response) {
  const chatEngine = getChatEngineData({
    ...data,
    message: data.message || 'starta röstsamtal',
  })
  const session = await createRealtimeVoiceSession({
    instructions: createVoiceCoachInstructions({
      context: chatEngine.context,
      intent: chatEngine.intent,
    }),
  })

  if (!session.ok || !session.available) return sendRealtimeUnavailable(response)

  return response.status(200).json({
    available: true,
    clientSecret: session.clientSecret,
    expiresAt: session.expiresAt,
    idleTimeoutMs: session.idleTimeoutMs,
    maxSessionMs: session.maxSessionMs,
    model: session.model,
    ok: true,
    source: 'openai',
  })
}

async function handleStudyBuddy(data, response, meter) {
  if (!process.env.OPENAI_API_KEY) {
    return response.status(200).json({
      hint: makeStudyBuddyFallback(data),
      source: 'mock',
    })
  }

  try {
    const result = await callOpenAI({
      maxOutputTokens: 400,
      meter,
      prompt:
        'Du är en pedagogisk Study Buddy. Svara endast med JSON: {"hint":"..."} på svenska. Ge en kort hint utan att avslöja svaret direkt.',
      userData: data,
    })

    return response.status(200).json({
      hint: result.hint || makeStudyBuddyFallback(data),
      source: 'openai',
    })
  } catch (error) {
    rethrowBillingDenial(error)
    console.warn('[api/ai] study-buddy OpenAI failed, using mock', {
      error: error instanceof Error ? error.message : String(error),
    })

    return response.status(200).json({
      hint: makeStudyBuddyFallback(data),
      source: 'mock',
    })
  }
}

async function handleProactiveCoach(data, response, meter) {
  if (!process.env.OPENAI_API_KEY) {
    return response.status(200).json({
      insights: makeFallbackInsights(data),
      source: 'mock',
    })
  }

  try {
    const result = await callOpenAI({
      maxOutputTokens: 500,
      meter,
      prompt:
        'Du är en proaktiv svensk wellness-coach. Svara endast med JSON med fälten dailyStrength, dailyRisk, nextBestAction, budgetMealIdea och recoveryAdvice. Var kort, konkret, trygg och använd bara allmän hälsocoaching, inte medicinska råd.',
      userData: {
        bodyAnalysisCount: Array.isArray(data.bodyAnalysisHistory)
          ? data.bodyAnalysisHistory.length
          : 0,
        checkIn: data.checkIn,
        mealHistoryCount: Array.isArray(data.mealHistory)
          ? data.mealHistory.length
          : 0,
        meals: data.meals,
        weights: data.weights,
      },
    })

    return response.status(200).json({
      insights: {
        ...makeFallbackInsights(data),
        ...result,
      },
      source: 'openai',
    })
  } catch (error) {
    rethrowBillingDenial(error)
    console.warn('[api/ai] proactive-coach OpenAI failed, using mock', {
      error: error instanceof Error ? error.message : String(error),
    })

    return response.status(200).json({
      insights: makeFallbackInsights(data),
      source: 'mock',
    })
  }
}

async function handleWeeklyReport(data, response, meter) {
  if (!process.env.OPENAI_API_KEY) {
    return response.status(200).json({
      report: makeFallbackReport(data),
      source: 'mock',
    })
  }

  try {
    const report = await callOpenAI({
      maxOutputTokens: 800,
      meter,
      prompt:
        'Du skriver en svensk AI-veckorapport för InfoOnTheGo. Svara endast med JSON med fälten summary, weightTrend, mealPattern, nutritionStatus, movement, recovery, biggestProgress, biggestRisk, focusNextWeek och nextSteps (array med exakt 3 korta steg). Ge bara allmän wellness-coaching, inte medicinsk rådgivning.',
      userData: {
        bodyAnalysisCount: Array.isArray(data.bodyAnalysisHistory)
          ? data.bodyAnalysisHistory.length
          : 0,
        checkIn: data.checkIn,
        mealHistoryCount: Array.isArray(data.mealHistory)
          ? data.mealHistory.length
          : 0,
        meals: data.meals,
        proactiveCoach: data.proactiveCoach,
        weights: data.weights,
      },
    })

    return response.status(200).json({
      report: {
        ...makeFallbackReport(data),
        ...report,
        recommendations: sanitizeCoachRecommendations(report.recommendations),
        nextSteps: Array.isArray(report.nextSteps)
          ? report.nextSteps.slice(0, 3)
          : makeFallbackReport(data).nextSteps,
      },
      source: 'openai',
    })
  } catch (error) {
    rethrowBillingDenial(error)
    console.warn('[api/ai] weekly-report OpenAI failed, using mock', {
      error: error instanceof Error ? error.message : String(error),
    })

    return response.status(200).json({
      report: makeFallbackReport(data),
      source: 'mock',
    })
  }
}

function readVkRoute(request) {
  const queryValue = request?.query?.__vk_route
  const fromQuery = Array.isArray(queryValue) ? queryValue[0] : queryValue
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim()
  const rawUrl = String(request?.url || '')
  const queryIndex = rawUrl.indexOf('?')
  if (queryIndex === -1) return ''
  const fromUrl = new URLSearchParams(rawUrl.slice(queryIndex + 1)).get('__vk_route')
  return typeof fromUrl === 'string' ? fromUrl.trim() : ''
}

export default async function handler(request, response) {
  const route = readVkRoute(request)
  if (route === 'wardrobe-background') return wardrobePixlabHandler(request, response)
  if (route === 'ai-nature-identification') return aiNatureHandler(request, response)
  if (route === 'nature-scan-analysis') return natureScanHandler(request, response)
  if (route === 'nature-scan-timing') return natureScanClientTimingHandler(request, response)
  if (route === 'ai-help') return handleAiHelpRequest(request, response)
  if (route === 'support') return supportHandler(request, response)
  if (route === 'support-alerts') return supportAlertsHandler(request, response)
  if (route === 'ai-coach') return handleAiCoachRequest(request, response)
  if (route === 'bug-monitor') return handleBugMonitorRequest(request, response)
  if (route === 'security-center') return handleSecurityCenterRequest(request, response)
  if (route === 'auth-before-user-created') return handleAuthBeforeUserCreated(request, response)
  if (route === 'test-feedback') return testFeedbackHandler(request, response)
  if (route) {
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId: `ai-route-${Date.now().toString(36)}`,
      status: 400,
    })
  }
  return legacyAiHandler(request, response)
}

async function legacyAiHandler(request, response) {
  const requestId = `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId,
      safeMessage: 'Endast POST stöds.',
      status: 405,
    })
  }

  const auth = await verifySupabaseUser(request, { requestId })
  if (!auth.authenticated) {
    return response.status(auth.status).json({
      error: auth.error,
      ok: false,
    })
  }
  if (await sendAppAccessDenied(response, auth, requestId)) return response
  const rateLimit = checkAiRouteRateLimit({
    limit: process.env.OPENAI_LEGACY_AI_RATE_LIMIT_MAX,
    route: 'legacyAi',
    userId: auth.user.id,
  })
  if (rateLimit.limited) {
    // The request body is not read before the rate check, so the action is
    // logged as unknown here.
    log429({ reason: 'rate' })
    response.setHeader('Retry-After', String(rateLimit.retryAfterSeconds))
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.RATE_LIMITED,
      reason: 'rate',
      requestId,
      retryable: true,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      status: 429,
    })
  }

  let body

  try {
    body = parseBody(request)
  } catch {
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId,
      safeMessage: 'Ogiltig JSON i förfrågan.',
      status: 400,
    })
  }

  const clientAttemptId = String(request.headers?.['x-viktkollen-request-id'] || '').trim().slice(0, 80)
  const meter = { action: body.action, clientAttemptId, requestId, userId: auth.user.id }

  try {
    return await dispatchAction(body, response, meter, auth)
  } catch (error) {
    if (error?.aiTextBilling !== true) throw error
    return sendSafeAiError(response, {
      code: error.code,
      reason: error.reason,
      requestId,
      retryable: error.retryable,
      status: error.status,
    })
  }
}

async function dispatchAction(body, response, meter, auth) {
  const { requestId } = meter

  if (body.action === 'proactive-coach') {
    return handleProactiveCoach(body, response, meter)
  }

  if (body.action === 'weekly-report') {
    return handleWeeklyReport(body, response, meter)
  }

  if (body.action === 'daily-coach') {
    return handleDailyCoach(body, response, meter)
  }

  if (body.action === 'chat') {
    return handleChat(body, response, meter)
  }

  if (body.action === 'realtime-session') {
    // BILL-AI-COST-GATE-1: OpenAI Realtime is off in the client but was
    // reachable here for any signed-in user. It is BLOCK_UNTIL_VERIFIED
    // until priced and gated, so no session is minted (0 provider calls).
    // Same "not available" answer the client already handles.
    const gate = await evaluateFeatureCostGate({ clientClaim: body, featureId: 'ai.voice.session', userId: auth.user.id })
    if (!gate.allowed) return sendRealtimeUnavailable(response)
    return handleRealtimeSession(body, response)
  }

  if (body.action === 'study-buddy') {
    return handleStudyBuddy(body, response, meter)
  }

  return sendSafeAiError(response, {
    code: aiRouteErrorCodes.INVALID_REQUEST,
    requestId,
    safeMessage: 'Okänd AI-åtgärd.',
    status: 400,
  })
}
