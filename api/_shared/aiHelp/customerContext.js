import { acceptedPlanId } from '../../../src/features/aiHelp/aiActions.js'
import { QUOTA_STATUS } from '../../../src/services/billing/catalog.js'
import { getKnowledgeEntry } from '../../../src/features/aiHelp/knowledgeCatalog.js'
import { readDurableQuota } from '../billing/quotaRead.js'
import { readDurableUserSubscription } from '../billing/subscriptionRead.js'
import { readUsageSnapshot } from '../billing/usageSnapshotRead.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { planChangeDirection } from './planChangeDirection.js'
import { localizedAccount, localizedCancel, localizedCustomer, localizedPaymentLimit, localizedPlanChange, localizedUndoCancel } from './localizedCustomer.js'
import { featureSteps, loginGuidance, troubleshootingLine } from '../../../src/features/aiHelp/launchGuidance.js'
import { detectTrouble, troubleFeature } from './troubleshooting.js'

const LAUNCH_FEATURES = Object.freeze([
  'ai.ear.interpret',
  'ai.eye.analysis',
  'ai.text.request',
  'body.scan',
  'food.scan',
])

const FEATURE_FOCUS = Object.freeze([
  Object.freeze({
    feature: 'food.scan',
    key: 'food_scan',
    knowledgeId: 'more.nutrition',
    pattern: /matskann|matscan|food scan|skanna mat|escáner de alimentos|escanear comida|مسح الطعام|ماسح الطعام/i,
    unit: 'requests',
  }),
  Object.freeze({
    feature: 'body.scan',
    key: 'body_scan',
    knowledgeId: 'feature.body-scan',
    pattern: /kroppsscann|body scan/i,
    unit: 'requests',
  }),
  Object.freeze({
    feature: 'ai.eye.analysis',
    key: 'ai_eye',
    knowledgeId: 'feature.ai-eye',
    pattern: /ai-?ögat|ai eye/i,
    unit: 'requests',
  }),
  Object.freeze({
    feature: 'ai.ear.interpret',
    key: 'ai_ear',
    knowledgeId: 'feature.ai-ear',
    pattern: /ai-?örat|humming|humma|sjung/i,
    unit: 'requests',
  }),
  Object.freeze({
    feature: 'ai.text.request',
    key: 'ai_coach',
    knowledgeId: 'more.coach',
    pattern: /ai-?coach|coach/i,
    unit: 'requests',
  }),
])

const SUBSCRIPTION_FIELDS = Object.freeze([
  'cancel_at_period_end',
  'current_period_end',
  'past_due_grace_until',
  'pending_plan_id',
  'plan_id',
  'status',
])

function matchFeature(question) {
  return FEATURE_FOCUS.find((item) => item.pattern.test(question)) || null
}

const HOW_TO = /hur |how do|how can|what happens|cómo|como |كيف|ماذا يحدث/i

export function wantsScheduleCancel(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /ångra|undo|avbryt uppsäg|återaktivera|reactivate|deshacer|reactivar|تراجع|أعد تفعيل|لا تلغ|no cancel|inte.{0,30}(avsluta|säg|säga)|don.?t|do not|no quiero|لا أريد/iu.test(text)) return false
  return /(?:avsluta|säg upp|säga upp|cancel)\s+(?:mitt |mina |min |my )?(?:abonnemang|prenumeration|subscription)/i.test(text)
    || /(?:cancelar|cancela) (?:mi |la )?suscripción|(?:ألغ|ألغي|إلغاء) (?:اشتراكي|الاشتراك)/iu.test(text)
}

export function wantsUndoCancel(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,40}(ångra|återaktivera)|don.?t|do not|no quiero|لا أريد/iu.test(text)) return false
  return /ångra (?:min |den )?(?:schemalagda )?uppsäg|avbryt (?:min |den )?uppsäg|återaktivera(?: mitt| mina)? abonnemang|undo (?:the |my )?(?:scheduled )?cancel|reactivate(?: my)? subscription|deshacer (?:la )?cancelación|reactivar mi suscripción|تراجع عن (?:إلغاء|الإلغاء)|أعد تفعيل اشتراكي/iu.test(text)
}

export function requestedPlanChange(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,40}(byt|ändra)|don.?t|do not|no quiero|لا أريد/iu.test(text)) return null
  const wants = /(?:byt|byta|ändra|ändrar|change|switch|cambia|cambiar|غيّر|غير)(?:\s+\S+){0,8}\s+(?:plan|abonnemang|prenumeration|subscription|suscripción|خطة|اشتراك)/iu.test(text)
    || /(?:planbyte|byte av plan|change my plan|cambiar mi plan|تغيير خطتي)/iu.test(text)
  if (!wants) return null
  const named = text.match(/\b(plan\.[A-Za-z0-9._-]{1,74})\b/)
  return { planId: acceptedPlanId(named?.[1] || '') }
}

export function requestedHostedCheckout(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,40}betal|don.?t pay|do not pay|no quiero pagar|لا أريد الدفع|återbetal|refund|reembolso|استرداد/iu.test(text)) return null
  const wants = /betala(?:\s+\S+){0,6}\s+igen|nytt betalningsförsök|försök(?:\s+\S+){0,4}\s+betala|pay again|try paying|new payment attempt|pagar de nuevo|nuevo intento de pago|ادفع مرة أخرى|محاولة دفع جديدة/iu.test(text)
  if (!wants) return null
  const named = text.match(/\b(plan\.[A-Za-z0-9._-]{1,74})\b/)
  return { planId: acceptedPlanId(named?.[1] || '') }
}

export function wantsRefund(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,30}(återbetal|refund)|don.?t refund|no quiero reembolso/iu.test(text)) return false
  return /återbetal|refund|reembolso|استرداد/iu.test(text)
}

export function wantsReceipt(question) {
  return /mitt kvitto|kvittot|payment receipt|my receipt|mi recibo|إيصالي/iu.test(String(question || ''))
}

export function wantsTransactions(question) {
  return /mina transaktioner|betalningshistorik|payment history|my transactions|mis transacciones|معاملاتي/iu.test(String(question || ''))
}

export function suppliedSecret(question) {
  return /lösenord(?:et)?\s*(?:är|is|:)\s*\S{3,}|password\s*(?:is|:)\s*\S{3,}|contraseña\s*(?:es|:)\s*\S{3,}|token\s*[:=]\s*\S{6,}|återställningskod\s*[:=]\s*\S{4,}/iu.test(String(question || ''))
}

export function requestedPasswordReset(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || suppliedSecret(text) || /inte.{0,40}(återställ|lösen)|don.?t reset|do not reset|no quiero restablecer|لا أريد/iu.test(text)) return false
  return /återställ(?:\s+\S+){0,4}\s+lösenord|glömt(?:\s+\S+){0,3}\s+lösenord|reset my password|forgot my password|olvidé mi contraseña|restablece mi contraseña|نسيت كلمة المرور|أعد تعيين كلمة المرور/iu.test(text)
}

export function wantsDeleteAccount(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,40}(radera|ta bort)|don.?t delete|do not delete|no quiero eliminar|لا أريد/iu.test(text)) return false
  return /radera mitt konto|ta bort mitt konto|radera kontot|delete my account|elimina mi cuenta|borrar mi cuenta|احذف حسابي/iu.test(text)
}

export function wantsDeleteHelp(question) {
  const text = String(question || '')
  if (!HOW_TO.test(text) || /inte.{0,40}(radera|ta bort)|don.?t delete|do not delete|لا أريد/iu.test(text)) return false
  return /radera(?:\s+\S+){0,4}\s+konto|ta bort(?:\s+\S+){0,4}\s+konto|delete(?:\s+\S+){0,4}\s+account|eliminar(?:\s+\S+){0,4}\s+cuenta|حذف حساب/iu.test(text)
}

export function wantsEmailChange(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,40}(e-?post|email|correo)|don.?t change|do not change|لا أريد/iu.test(text)) return false
  return /byt(?:\s+\S+){0,4}\s+e-?post|ändra(?:\s+\S+){0,4}\s+e-?post|change my e-?mail|cambiar mi correo|تغيير بريدي/iu.test(text)
}

export function wantsProfileChange(question) {
  const text = String(question || '')
  if (HOW_TO.test(text) || /inte.{0,40}(namn|profil)|don.?t change|do not change|لا أريد/iu.test(text)) return false
  return /ändra(?:\s+\S+){0,3}\s+(?:mitt )?namn|byt namn|ändra(?:\s+\S+){0,3}\s+profil|change my name|update my profile|cambiar mi nombre|تغيير اسمي/iu.test(text)
}

export function wantsPasswordHelp(question) {
  const text = String(question || '')
  if (suppliedSecret(text) || requestedPasswordReset(text)) return false
  return /lösenord|password|contraseña|كلمة المرور/iu.test(text)
}

export function wantsAccountRead(question) {
  return /min e-?post|mitt konto|kontoinformation|kontostatus|vilken e-?post|my account|my email|mi cuenta|mi correo|حسابي|بريدي/iu.test(String(question || ''))
}

function noCustomerSelection() {
  return {
    cancel: false,
    direct: false,
    feature: null,
    focus: null,
    personal: false,
    planChange: false,
    planId: '',
    receiptRequest: false,
    refundRequest: false,
    slices: [],
    transactionRequest: false,
    undoCancel: false,
    hostedCheckout: false,
    accountRead: false,
    deleteAccount: false,
    deleteHelp: false,
    emailChange: false,
    passwordHelp: false,
    passwordReset: false,
    profileChange: false,
    secretRefused: false,
    deviceBlocked: false,
    resolvedCheck: false,
    trouble: false,
    troubleDomain: '',
  }
}

/**
 * Chooses the smallest verified slice set for this question.
 * Identity is never read from the question.
 */
export function selectCustomerContext(question) {
  const text = String(question || '')
  const feature = matchFeature(text)
  const cancel = wantsScheduleCancel(text)
  const undoCancel = wantsUndoCancel(text)
  const planRequest = requestedPlanChange(text)
  const hostedRequest = requestedHostedCheckout(text)
  const refundRequest = wantsRefund(text)
  const receiptRequest = wantsReceipt(text)
  const transactionRequest = wantsTransactions(text)
  const problem = /kvoten är slut|betalningen gick inte|förnyas inte|redan uppsagt|priset stämmer inte|quota is used up|payment failed|does not renew|already cancelled|already canceled|cuota agotada|pago fall|no se renueva|الحصة نفدت|فشل الدفع|لا يتجدد/iu.test(text)
  const why = /varför kan jag inte|why can.?t i|kan inte använda|cannot use|can't use|doesn.?t work|fungerar inte|por qué no puedo|no funciona|لماذا لا|لا يعمل/i.test(text)
  const navigation = /var finns|where is|hur öppnar|hur hittar|öppna /i.test(text)
  const aboutSub = /abonnemang|prenumeration|subscription|förny|renewal|uppsäg|avsluta|cancel|suscripción|renueva|renovación|اشتراك|تجديد/i.test(text)
  const aboutPlan = /\bplan\b|pris|kostar|kostnad|price|paket|precio|cuesta|خطة|خطتي|سعر/i.test(text)
  const aboutUsage = /kvot|kvar|använt|användning|remaining|quota|hur mycket|\bleft\b|\bused\b|\busage\b|cuota|queda|usado|حصتي|حصة|متبقي|تبقى|استخدام/i.test(text)
  const aboutPay = /betal|payment|grace|förfallen|past due|gick inte igenom|pago|cobro|دفع|دفعي|مدفوع/i.test(text)
  const aboutEnt = /ingår|entitlement|planinnehåll|incluye|incluido|مشمول/i.test(text)
  const login = /logga in|inlogg|sign in|login|iniciar sesión|تسجيل الدخول/i.test(text)
  const deleteAccount = wantsDeleteAccount(text)
  const deleteHelp = wantsDeleteHelp(text) && !deleteAccount
  const passwordReset = requestedPasswordReset(text)
  const secretRefused = suppliedSecret(text) && !passwordReset
  const emailChange = wantsEmailChange(text) && !deleteAccount && !passwordReset && !secretRefused
  const profileChange = wantsProfileChange(text) && !deleteAccount && !passwordReset && !secretRefused && !emailChange
  const passwordHelp = wantsPasswordHelp(text) && !deleteAccount && !deleteHelp && !emailChange && !profileChange
  const detected = cancel || undoCancel || planRequest || hostedRequest || refundRequest || deleteAccount || passwordReset || secretRefused || emailChange || profileChange
    ? null
    : detectTrouble(text)
  const accountRead = wantsAccountRead(text) && !detected && !deleteAccount && !deleteHelp && !passwordReset && !secretRefused && !emailChange && !profileChange && !passwordHelp && !aboutSub && !aboutPlan && !aboutPay && !aboutUsage
  const accountDirect = deleteAccount || deleteHelp || passwordReset || secretRefused || emailChange || profileChange || passwordHelp || accountRead
  const personal = Boolean(detected) || accountDirect || /\b(mitt|mina|min|jag|my|mi|mis|tengo|me)\b/i.test(text) || /\bi have\b|\bdo i\b/i.test(text) || /har jag|اشتراكي|حسابي|خطتي|لدي|حصتي|دفعي/i.test(text)

  const accountTopic = Boolean(feature || login || cancel || undoCancel || planRequest || hostedRequest || refundRequest || receiptRequest || transactionRequest || problem || why || aboutSub || aboutPlan || aboutUsage || aboutPay || aboutEnt || accountDirect || detected)
  if (!accountTopic || (navigation && !why && !cancel && !undoCancel && !planRequest && !hostedRequest && !refundRequest && !receiptRequest && !transactionRequest && !problem && !aboutUsage && !aboutPay && !accountDirect && !detected)) {
    return noCustomerSelection()
  }

  if (login && !feature && !aboutSub && !aboutUsage && !aboutPay && !undoCancel && !planRequest && !hostedRequest && !refundRequest && !accountDirect && !detected) {
    return {
      ...noCustomerSelection(),
      direct: true,
      focus: 'login',
      personal: true,
    }
  }

  if (!personal && !why && !cancel && !undoCancel && !planRequest && !hostedRequest && !refundRequest && !receiptRequest && !transactionRequest && !problem && !detected) {
    return noCustomerSelection()
  }

  const slices = new Set()
  const troubleDomain = detected?.domain || ''
  const selectedFeature = feature || troubleFeature(troubleDomain)
  const deviceOnly = Boolean(detected) && ['', 'camera', 'login', 'microphone', 'unknown'].includes(troubleDomain)
  if (!deviceOnly && (cancel || undoCancel || planRequest || hostedRequest || refundRequest || receiptRequest || transactionRequest || aboutSub || why || problem || troubleDomain === 'subscription' || troubleDomain === 'payment')) slices.add('subscription')
  if (!deviceOnly && (cancel || planRequest || hostedRequest || receiptRequest || aboutPlan || aboutSub || why || troubleDomain === 'subscription' || troubleDomain === 'payment' || /pris|price|precio|سعر/iu.test(text))) slices.add('plan')
  if (!deviceOnly && (aboutUsage || (why && selectedFeature) || (selectedFeature && /kvar|kvot|använt|remaining/i.test(text)) || /kvoten är slut|quota is used up|cuota agotada|الحصة نفدت/iu.test(text) || troubleFeature(troubleDomain))) slices.add('usage')
  if (!deviceOnly && (aboutEnt || (why && (selectedFeature || aboutPlan || aboutSub)) || troubleFeature(troubleDomain))) slices.add('entitlements')
  if (!deviceOnly && (cancel || undoCancel || hostedRequest || refundRequest || receiptRequest || transactionRequest || aboutPay || why || troubleDomain === 'payment' || troubleDomain === 'subscription' || troubleFeature(troubleDomain) || /betalningen gick inte|payment failed|pago fall|فشل الدفع/iu.test(text))) slices.add('payment')

  let focus = 'subscription'
  const keepPlanChange = Boolean(planRequest) && !cancel && !undoCancel && !accountDirect
  const keepHosted = Boolean(hostedRequest) && !cancel && !undoCancel && !keepPlanChange && !refundRequest && !accountDirect
  if (deleteAccount) focus = 'delete-account'
  else if (passwordReset) focus = 'password-reset'
  else if (secretRefused) focus = 'secret-refused'
  else if (emailChange) focus = 'email-change'
  else if (profileChange) focus = 'profile-change'
  else if (deleteHelp) focus = 'delete-help'
  else if (passwordHelp) focus = 'password-help'
  else if (accountRead) focus = 'account'
  else if (detected) focus = 'troubleshoot'
  else if (cancel) focus = 'cancel'
  else if (undoCancel) focus = 'undo'
  else if (keepPlanChange) focus = 'plan-change'
  else if (refundRequest) focus = 'refund'
  else if (receiptRequest) focus = 'receipt'
  else if (transactionRequest) focus = 'transactions'
  else if (keepHosted) focus = 'hosted-checkout'
  else if (aboutPay && !feature) focus = 'payment'
  else if (why) focus = 'access'
  else if (/förny|renewal|renueva|renovación|تجديد|förnyas inte|does not renew|no se renueva|لا يتجدد/iu.test(text)) focus = 'renewal'
  else if (aboutPay) focus = 'payment'
  else if (aboutUsage || /kvoten är slut|quota is used up|cuota agotada|الحصة نفدت/iu.test(text) || (feature && /kvar|använt|kvot/i.test(text))) focus = 'usage'
  else if (aboutEnt) focus = 'entitlements'
  else if (aboutPlan && !aboutSub) focus = 'plan'

  const rephrase = /förklara|enklare|annat sätt|andra ord|mer detalj|utveckla|skillnad|explain|another way|explica|detalle|اشرح|وضح/i.test(text)
  const writes = cancel || undoCancel || Boolean(planRequest) || keepHosted
  const blockedPayment = refundRequest || receiptRequest || transactionRequest
  return {
    accountRead,
    cancel: cancel && !accountDirect,
    deleteAccount,
    deleteHelp,
    direct: writes || problem || blockedPayment || accountDirect || Boolean(detected) || !rephrase,
    emailChange,
    feature: selectedFeature,
    focus,
    hostedCheckout: keepHosted,
    passwordHelp,
    passwordReset,
    personal: true,
    planChange: keepPlanChange,
    planId: keepPlanChange ? planRequest.planId : (keepHosted ? hostedRequest.planId : ''),
    profileChange,
    receiptRequest,
    refundRequest,
    secretRefused,
    slices: [...slices],
    transactionRequest,
    trouble: Boolean(detected),
    troubleDomain,
    deviceBlocked: detected?.deviceBlocked === true,
    resolvedCheck: detected?.resolvedCheck === true,
    undoCancel: undoCancel && !cancel && !accountDirect,
  }
}

function publicSubscription(subscription) {
  if (!subscription) return null
  const result = {}
  for (const field of SUBSCRIPTION_FIELDS) result[field] = subscription[field] ?? null
  result.cancel_at_period_end = subscription.cancel_at_period_end === true
  return result
}

function publicPlan(plan) {
  if (!plan) return null
  return {
    active: plan.active === true,
    billing_interval: plan.billing_interval || null,
    currency: plan.currency || null,
    enabled_for_sale: plan.enabled_for_sale === true ? true : plan.enabled_for_sale === false ? false : null,
    plan_id: plan.plan_id || null,
    price_minor: Number.isInteger(plan.price_minor) ? plan.price_minor : null,
  }
}

function publicUsage(snapshot) {
  if (!snapshot) return null
  const quotas = (Array.isArray(snapshot.quotas) ? snapshot.quotas : []).map((quota) => ({
    key: quota.key,
    limit: quota.limit,
    remaining: quota.remaining,
    used: quota.used,
  }))
  const unlimited = (Array.isArray(snapshot.unlimited) ? snapshot.unlimited : [])
    .map((item) => item.key)
    .filter(Boolean)
  return { quotas, unlimited }
}

function publicQuota(quota) {
  if (!quota) return null
  return {
    feature: quota.feature || null,
    limit: Number.isInteger(quota.limit) ? quota.limit : null,
    remaining: Number.isInteger(quota.remaining) ? quota.remaining : null,
    status: quota.status || null,
    unlimited: quota.status === QUOTA_STATUS.UNLIMITED || quota.status === QUOTA_STATUS.ALLOWED_UNMETERED,
    used: Number.isInteger(quota.used) ? quota.used : null,
  }
}

function publicEntitlements(rows) {
  if (!Array.isArray(rows)) return null
  return rows
    .filter((row) => LAUNCH_FEATURES.includes(row.feature))
    .map((row) => ({
      enabled: row.enabled === true,
      feature: row.feature,
      limit_kind: row.limit_kind || null,
      limit_value: Number.isInteger(row.limit_value) ? row.limit_value : null,
    }))
}

function publicPayment(subscription) {
  if (!subscription) return null
  return {
    cancel_at_period_end: subscription.cancel_at_period_end === true,
    past_due_grace_until: subscription.past_due_grace_until || null,
    payment_failure_reason: null,
    payment_failure_reason_available: false,
    pending_plan_id: subscription.pending_plan_id || null,
    status: subscription.status || null,
  }
}

async function readPlanAndEntitlements(planId) {
  const client = createSupabaseAdminClient()
  if (!client || typeof client.schema !== 'function') return { entitlements: null, plan: null, unavailable: true }
  const billing = client.schema('billing')
  const planQuery = await billing
    .from('plans')
    .select('plan_id, price_minor, currency, billing_interval, active')
    .eq('plan_id', planId)
    .maybeSingle()
  if (planQuery.error) return { entitlements: null, plan: null, unavailable: true }
  const sale = await billing.rpc('plan_enabled_for_sale', { p_plan_id: planId })
  const entitlementQuery = await billing
    .from('plan_entitlements')
    .select('feature, enabled, limit_kind, limit_value')
    .eq('plan_id', planId)
    .in('feature', [...LAUNCH_FEATURES])
  if (entitlementQuery.error) return { entitlements: null, plan: null, unavailable: true }
  return {
    entitlements: entitlementQuery.data || [],
    plan: {
      ...(planQuery.data || { plan_id: planId }),
      enabled_for_sale: sale.error ? null : sale.data === true,
    },
    unavailable: false,
  }
}

export async function loadCustomerContext({
  feature = null,
  readers = null,
  slices = [],
  userId,
} = {}) {
  if (!userId) {
    return { available: false, reason: 'unauthenticated' }
  }
  const requested = new Set(slices)
  const subscriptionReader = readers?.subscription || readDurableUserSubscription
  const usageReader = readers?.usage || readUsageSnapshot
  const quotaReader = readers?.quota || readDurableQuota
  const planReader = readers?.plan || (async (planId) => readPlanAndEntitlements(planId))

  const context = {
    available: true,
    entitlements: null,
    payment: null,
    plan: null,
    quota: null,
    subscription: null,
    usage: null,
  }

  if (requested.has('subscription') || requested.has('plan') || requested.has('payment') || requested.has('entitlements')) {
    const subscriptionResult = await subscriptionReader(userId)
    if (!subscriptionResult || subscriptionResult.unavailable) {
      return { available: false, reason: 'unverified' }
    }
    const subscription = publicSubscription(subscriptionResult.subscription)
    if (requested.has('subscription')) context.subscription = subscription
    if (requested.has('payment')) context.payment = publicPayment(subscriptionResult.subscription)
    if (requested.has('plan') || requested.has('entitlements')) {
      const planId = subscriptionResult.subscription?.plan_id
      if (!planId) return { available: false, reason: 'unverified' }
      const planResult = await planReader(planId)
      if (!planResult || planResult.unavailable) return { available: false, reason: 'unverified' }
      if (requested.has('plan')) context.plan = publicPlan(planResult.plan)
      if (requested.has('entitlements')) context.entitlements = publicEntitlements(planResult.entitlements)
    }
  }

  if (requested.has('usage')) {
    const snapshot = await usageReader(userId)
    context.usage = publicUsage(snapshot)
    if (feature) {
      const quotaResult = await quotaReader({ feature: feature.feature, unit: feature.unit, userId })
      if (!quotaResult || quotaResult.unavailable) return { available: false, reason: 'unverified' }
      context.quota = publicQuota(quotaResult.quota)
    }
    if (!context.usage && !context.quota) return { available: false, reason: 'unverified' }
  }

  return context
}

function isSwedish(languageCode) {
  return languageCode === 'sv'
}

function formatPrice(plan) {
  if (!plan || !Number.isInteger(plan.price_minor) || !plan.currency) return null
  if (plan.currency === 'SEK' && plan.price_minor % 100 === 0) return `${plan.price_minor / 100} kr`
  if (plan.currency === 'SEK') return `${plan.price_minor} öre`
  return null
}

function featureLabel(feature, swedish) {
  const labels = {
    'ai.ear.interpret': swedish ? 'AI-Örat' : 'AI Ear',
    'ai.eye.analysis': swedish ? 'AI-Ögat' : 'AI Eye',
    'ai.text.request': swedish ? 'AI-Coach' : 'AI Coach',
    'body.scan': swedish ? 'kroppsscanning' : 'body scan',
    'food.scan': swedish ? 'matscanning' : 'food scan',
  }
  return labels[feature?.feature] || (swedish ? 'funktionen' : 'the feature')
}

function knowledgeSentence(feature, swedish) {
  const entry = feature?.knowledgeId ? getKnowledgeEntry(feature.knowledgeId) : null
  if (!entry) return swedish
    ? 'Hjälpkatalogen har ingen platsbeskrivning för den här funktionen.'
    : 'The help catalog has no location for this feature.'
  return swedish ? entry.summary : entry.summary
}

export function renderVerifiedAnswer({ context, languageCode = 'sv', selection } = {}) {
  if (selection?.focus === 'refund') return renderRefundAnswer({ context, languageCode }).answer
  if (selection?.focus === 'receipt') return renderReceiptAnswer({ context, languageCode }).answer
  if (selection?.focus === 'transactions') return renderTransactionAnswer({ context, languageCode }).answer
  if (selection?.focus === 'hosted-checkout') return renderHostedCheckoutOffer({ context, languageCode, planId: selection.planId }).answer
  const localized = localizedCustomer(context, selection, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  if (!context?.available) {
    return swedish
      ? 'Jag kan inte verifiera kontouppgifterna just nu, så jag gissar inte pris, plan, kvot eller betalning.'
      : 'I cannot verify the account details right now, so I will not guess a price, plan, quota or payment.'
  }
  if (selection?.focus === 'login') return loginGuidance(languageCode)
  if (selection?.focus === 'cancel') return renderCancelOffer({ context, languageCode }).answer
  if (selection?.focus === 'undo') return renderUndoCancelOffer({ context, languageCode }).answer
  if (selection?.focus === 'plan-change') return renderPlanChangeOffer({ context, languageCode, planId: selection.planId }).answer
  if (selection?.focus === 'refund') return renderRefundAnswer({ context, languageCode }).answer
  if (selection?.focus === 'receipt') return renderReceiptAnswer({ context, languageCode }).answer
  if (selection?.focus === 'transactions') return renderTransactionAnswer({ context, languageCode }).answer
  if (selection?.focus === 'hosted-checkout') return renderHostedCheckoutOffer({ context, languageCode, planId: selection.planId }).answer
  if (selection?.focus === 'renewal') return renderRenewalAnswer({ context, languageCode })
  if (selection?.focus === 'access') return renderAccessAnswer({ context, languageCode, selection })
  if (selection?.focus === 'usage' && selection?.slices?.includes('plan')) {
    return `${renderPlanAnswer({ context, languageCode })} ${renderUsageAnswer({ context, languageCode, selection })}`
  }
  if (selection?.focus === 'usage') return renderUsageAnswer({ context, languageCode, selection })
  if (selection?.focus === 'payment') return renderPaymentAnswer({ context, languageCode })
  if (selection?.focus === 'entitlements') return renderEntitlementAnswer({ context, languageCode })
  if (selection?.focus === 'plan') return renderPlanAnswer({ context, languageCode })
  return renderSubscriptionAnswer({ context, languageCode })
}

function renderSubscriptionAnswer({ context, languageCode }) {
  const swedish = isSwedish(languageCode)
  const subscription = context.subscription
  const plan = context.plan
  if (!subscription) {
    return swedish ? 'Ingen verifierad prenumeration hittades.' : 'No verified subscription was found.'
  }
  const price = formatPrice(plan)
  const parts = [
    swedish
      ? `Ditt verifierade abonnemang är ${subscription.plan_id} med status ${subscription.status}.`
      : `Your verified subscription is ${subscription.plan_id} with status ${subscription.status}.`,
  ]
  if (price) parts.push(swedish ? `Priset är ${price} per ${plan.billing_interval || 'period'}.` : `The price is ${price} per ${plan.billing_interval || 'period'}.`)
  if (subscription.current_period_end) {
    parts.push(swedish
      ? `Nuvarande period slutar ${subscription.current_period_end}.`
      : `The current period ends ${subscription.current_period_end}.`)
  }
  if (subscription.cancel_at_period_end) {
    parts.push(swedish ? 'Uppsägning är redan schemalagd till periodens slut.' : 'Cancellation is already scheduled for the end of the period.')
  }
  if (subscription.pending_plan_id) {
    parts.push(swedish
      ? `En nedgradering till ${subscription.pending_plan_id} är planerad till nästa period och kan ångras under Abonnemang.`
      : `A downgrade to ${subscription.pending_plan_id} is scheduled for the next period and can be undone under Subscription.`)
  }
  return parts.join(' ')
}

function renderRenewalAnswer({ context, languageCode }) {
  const swedish = isSwedish(languageCode)
  const subscription = context.subscription
  if (!subscription) {
    return swedish ? 'Ingen verifierad förnyelsetidpunkt finns.' : 'No verified renewal time is available.'
  }
  if (!subscription.current_period_end) {
    return swedish
      ? `Abonnemanget ${subscription.plan_id} har status ${subscription.status}. Ingen verifierad förnyelsetidpunkt finns.`
      : `Subscription ${subscription.plan_id} has status ${subscription.status}. No verified renewal time is available.`
  }
  const parts = [
    swedish
      ? `Abonnemanget ${subscription.plan_id} har status ${subscription.status}. Nuvarande period slutar ${subscription.current_period_end}.`
      : `Subscription ${subscription.plan_id} has status ${subscription.status}. The current period ends ${subscription.current_period_end}.`,
  ]
  if (subscription.cancel_at_period_end) {
    parts.push(swedish
      ? 'Uppsägning är schemalagd till periodens slut.'
      : 'Cancellation is scheduled for the end of the period.')
  }
  if (subscription.pending_plan_id) {
    parts.push(swedish
      ? `En nedgradering till ${subscription.pending_plan_id} väntar till nästa period och kan ångras under Abonnemang.`
      : `A downgrade to ${subscription.pending_plan_id} waits until the next period and can be undone under Subscription.`)
  }
  if (subscription.status === 'PAST_DUE') {
    parts.push(swedish
      ? 'Status PAST_DUE kan påverka förnyelsen. Ingen ny betalning har startats.'
      : 'Status PAST_DUE can affect renewal. No new payment has been started.')
  }
  return parts.join(' ')
}

function renderPlanAnswer({ context, languageCode }) {
  const swedish = isSwedish(languageCode)
  const plan = context.plan
  const price = formatPrice(plan)
  if (!plan?.plan_id || !price) {
    return swedish
      ? 'Jag kan inte visa ett verifierat pris för planen.'
      : 'I cannot show a verified price for the plan.'
  }
  const sale = plan.enabled_for_sale == null
    ? (swedish ? 'Försäljningsstatus är inte tillgänglig.' : 'The sale status is not available.')
    : plan.enabled_for_sale
      ? (swedish ? 'Planen är markerad som till försäljning.' : 'The plan is marked for sale.')
      : (swedish ? 'Planen är inte markerad som till försäljning.' : 'The plan is not marked for sale.')
  return swedish
    ? `Din verifierade plan är ${plan.plan_id}. Priset är ${price} per ${plan.billing_interval || 'period'} i ${plan.currency}. ${sale}`
    : `Your verified plan is ${plan.plan_id}. The price is ${price} per ${plan.billing_interval || 'period'} in ${plan.currency}. ${sale}`
}

function renderUsageAnswer({ context, languageCode, selection }) {
  const swedish = isSwedish(languageCode)
  const feature = selection?.feature
  if (feature && context.quota) {
    const label = featureLabel(feature, swedish)
    if (context.quota.unlimited) {
      return swedish ? `${label} är obegränsad på din verifierade plan.` : `${label} is unlimited on your verified plan.`
    }
    if (context.quota.used == null || context.quota.remaining == null) {
      return swedish ? `Jag kan inte verifiera kvoten för ${label}.` : `I cannot verify the quota for ${label}.`
    }
    return swedish
      ? `Du har använt ${context.quota.used} av ${context.quota.limit} för ${label}. ${context.quota.remaining} återstår.`
      : `You have used ${context.quota.used} of ${context.quota.limit} for ${label}. ${context.quota.remaining} remain.`
  }
  const quotas = context.usage?.quotas || []
  if (!quotas.length && !(context.usage?.unlimited || []).length) {
    return swedish ? 'Ingen verifierad användning hittades.' : 'No verified usage was found.'
  }
  const lines = quotas.map((quota) => `${quota.key}: ${quota.used}/${quota.limit}, ${quota.remaining} ${swedish ? 'kvar' : 'left'}`)
  const unlimited = (context.usage?.unlimited || []).map((key) => `${key}: ${swedish ? 'obegränsat' : 'unlimited'}`)
  return [...lines, ...unlimited].join(' ')
}

function renderEntitlementAnswer({ context, languageCode }) {
  const swedish = isSwedish(languageCode)
  const rows = context.entitlements || []
  if (!rows.length) return swedish ? 'Inga verifierade rättigheter hittades.' : 'No verified entitlements were found.'
  return rows.map((row) => {
    if (!row.enabled) return `${row.feature}: ${swedish ? 'ingår inte' : 'not included'}`
    if (row.limit_kind === 'UNLIMITED') return `${row.feature}: ${swedish ? 'obegränsat' : 'unlimited'}`
    return `${row.feature}: ${row.limit_value ?? (swedish ? 'okänt tak' : 'unknown limit')}`
  }).join(' ')
}

function paymentFollowUp(swedish) {
  return swedish
    ? 'Det olösta betalningsproblemet kan följas upp med mänsklig support. Ingen supportförfrågan har skapats.'
    : 'The unsolved payment problem can be followed up with human support. No support request has been created.'
}

function openSubscription(subscription) {
  return Boolean(subscription && ['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED'].includes(subscription.status))
}

export function renderRefundAnswer({ context, languageCode = 'sv' } = {}) {
  const localized = localizedPaymentLimit('refund', context, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  const status = context?.payment?.status || context?.subscription?.status
  return {
    answer: swedish
      ? `Återbetalning är blockerad. Befintlig billing gör ingen återbetalning, och SumUp-integrationen har inget återbetalningsanrop. Status är ${status || 'okänd'}. Inget har ändrats. ${paymentFollowUp(true)}`
      : `A refund is blocked. Existing billing does not refund, and the SumUp integration has no refund call. The status is ${status || 'unknown'}. Nothing has been changed. ${paymentFollowUp(false)}`,
    confirmation: null,
  }
}

export function renderReceiptAnswer({ context, languageCode = 'sv' } = {}) {
  const localized = localizedPaymentLimit('receipt', context, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  const status = context?.payment?.status || context?.subscription?.status || (swedish ? 'okänd' : 'unknown')
  const price = formatPrice(context?.plan)
  const end = context?.subscription?.current_period_end
  const charge = price
    ? (swedish ? `Den verifierade debiteringen är ${price} för ${context.plan.plan_id}.` : `The verified charge is ${price} for ${context.plan.plan_id}.`)
    : (swedish ? 'Ingen verifierad debitering kan visas.' : 'No verified charge can be shown.')
  return {
    answer: swedish
      ? `Ett kvitto kan inte hämtas. ${charge} Betalningsstatus är ${status}.${end ? ` Perioden slutar ${end}.` : ''} ${paymentFollowUp(true)}`
      : `A receipt cannot be retrieved. ${charge} The payment status is ${status}.${end ? ` The period ends ${end}.` : ''} ${paymentFollowUp(false)}`,
    confirmation: null,
  }
}

export function renderTransactionAnswer({ context, languageCode = 'sv' } = {}) {
  const localized = localizedPaymentLimit('transactions', context, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  const status = context?.payment?.status || context?.subscription?.status || (swedish ? 'okänd' : 'unknown')
  const end = context?.subscription?.current_period_end
  const reason = swedish
    ? 'Orsaken till en misslyckad betalning lagras inte.'
    : 'The reason for a failed payment is not stored.'
  return {
    answer: swedish
      ? `Enskilda transaktioner kan inte listas. Betalningsstatus är ${status}.${end ? ` Perioden slutar ${end}.` : ''} ${reason} ${paymentFollowUp(true)}`
      : `Individual transactions cannot be listed. The payment status is ${status}.${end ? ` The period ends ${end}.` : ''} ${reason} ${paymentFollowUp(false)}`,
    confirmation: null,
  }
}

export function renderHostedCheckoutOffer({ context, languageCode = 'sv', planId = '' } = {}) {
  const localized = localizedPaymentLimit('hosted', context, languageCode, planId)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  if (!context?.available) {
    return {
      answer: swedish
        ? `Jag kan inte verifiera betalningen. Ingen betalning har startats.`
        : 'I cannot verify the payment. No payment has been started.',
      confirmation: null,
    }
  }
  const subscription = context.subscription
  if (openSubscription(subscription)) {
    return {
      answer: swedish
        ? `Status är ${subscription.status}. Ett nytt kortförsök är blockerat: chatten kan inte dra ett sparat betalmedel och får inte skapa en andra debitering. Orsaken till en misslyckad betalning lagras inte. Ingen betalning har startats. ${paymentFollowUp(true)}`
        : `The status is ${subscription.status}. A new card attempt is blocked: chat cannot charge a stored payment instrument and must not create a second charge. The reason for a failed payment is not stored. No payment has been started. ${paymentFollowUp(false)}`,
      confirmation: null,
    }
  }
  const safePlanId = acceptedPlanId(planId)
  if (!safePlanId) {
    return {
      answer: swedish
        ? 'Namnge en befintlig betalplan för ett nytt försök. Ingen betalning har startats.'
        : 'Name an existing paid plan for a new attempt. No payment has been started.',
      confirmation: null,
    }
  }
  return {
    answer: swedish
      ? `Ett nytt betalningsförsök för ${safePlanId} öppnar SumUps betalningssida först när du bekräftar. Kortnummer skrivs inte här. Ingen betalning är gjord ännu.`
      : `A new payment attempt for ${safePlanId} opens the SumUp payment page only after you confirm. Card numbers are not entered here. No payment has been made yet.`,
    confirmation: { action: 'hosted_checkout', planId: safePlanId },
  }
}

function renderPaymentAnswer({ context, languageCode }) {
  const swedish = isSwedish(languageCode)
  const payment = context.payment
  if (!payment?.status) return swedish ? 'Ingen verifierad betalningsstatus hittades.' : 'No verified payment status was found.'
  const reason = swedish
    ? 'Orsaken till en misslyckad betalning är inte tillgänglig.'
    : 'The reason for a failed payment is not available.'
  if (payment.status === 'PAST_DUE') {
    const grace = payment.past_due_grace_until
      ? (swedish ? ` Respit gäller till ${payment.past_due_grace_until}.` : ` Grace lasts until ${payment.past_due_grace_until}.`)
      : ''
    return swedish
      ? `Betalningsstatus är PAST_DUE.${grace} ${reason}`
      : `The payment status is PAST_DUE.${grace} ${reason}`
  }
  const pending = payment.pending_plan_id
    ? (swedish ? ` Ett byte till ${payment.pending_plan_id} väntar.` : ` A change to ${payment.pending_plan_id} is pending.`)
    : ''
  const cancel = payment.cancel_at_period_end
    ? (swedish ? ' Uppsägning är schemalagd till periodens slut.' : ' Cancellation is scheduled for the end of the period.')
    : ''
  return swedish
    ? `Betalningsstatus är ${payment.status}.${pending}${cancel} ${reason}`
    : `The payment status is ${payment.status}.${pending}${cancel} ${reason}`
}

function renderAccessAnswer({ context, languageCode, selection }) {
  const swedish = isSwedish(languageCode)
  const feature = selection?.feature
  const label = featureLabel(feature, swedish)
  const entitlement = feature
    ? (context.entitlements || []).find((row) => row.feature === feature.feature)
    : null
  if (feature && context.entitlements && !entitlement) {
    return swedish
      ? `${label} är inte tillgänglig på den verifierade planen. ${knowledgeSentence(feature, swedish)}`
      : `${label} is not available on the verified plan. ${knowledgeSentence(feature, swedish)}`
  }
  if (entitlement && entitlement.enabled === false) {
    return swedish
      ? `${label} ingår inte i din verifierade plan.`
      : `${label} is not included in your verified plan.`
  }
  const quota = context.quota
  if (quota && !quota.unlimited && quota.remaining === 0 && quota.limit != null) {
    return swedish
      ? `Kvoten för ${label} är slut. Du har använt ${quota.used} av ${quota.limit}.`
      : `The quota for ${label} is used up. You have used ${quota.used} of ${quota.limit}.`
  }
  const status = context.payment?.status || context.subscription?.status
  if (status === 'PAST_DUE' || status === 'PAUSED' || status === 'EXPIRED') {
    const reason = swedish
      ? 'Orsaken till en misslyckad betalning är inte tillgänglig.'
      : 'The reason for a failed payment is not available.'
    const grace = context.payment?.past_due_grace_until
      ? (swedish ? ` Respit gäller till ${context.payment.past_due_grace_until}.` : ` Grace lasts until ${context.payment.past_due_grace_until}.`)
      : ''
    return swedish
      ? `Abonnemangsstatus ${status} kan påverka åtkomsten till ${label}.${grace} ${reason}`
      : `Subscription status ${status} may affect access to ${label}.${grace} ${reason}`
  }
  const steps = swedish ? featureSteps(feature?.knowledgeId) : ''
  return swedish
    ? `Inget verifierat fel hittades för ${label}. ${knowledgeSentence(feature, swedish)}${steps ? ` ${steps}` : ''} ${troubleshootingLine(languageCode)}`
    : `No verified fault was found for ${label}. ${knowledgeSentence(feature, swedish)} ${troubleshootingLine(languageCode)}`
}

export function renderAccountAnswer({ account, kind = 'read', languageCode = 'sv' } = {}) {
  const localized = localizedAccount(kind, account, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  const email = account?.email || ''
  const confirmed = account?.emailConfirmed === true
  const created = account?.createdAt || ''
  if (kind === 'read') {
    if (!email) {
      return {
        answer: swedish
          ? 'Ingen verifierad e-postadress kan visas. Inget har ändrats.'
          : 'No verified email address can be shown. Nothing was changed.',
        confirmation: null,
      }
    }
    return {
      answer: swedish
        ? `Verifierad e-post är ${email}. E-posten är ${confirmed ? 'bekräftad' : 'obekräftad'}. Kontot skapades ${created || 'vid ett okänt tillfälle'}. Inget har ändrats.`
        : `The verified email is ${email}. The email is ${confirmed ? 'confirmed' : 'unconfirmed'}. The account was created ${created || 'at an unknown time'}. Nothing was changed.`,
      confirmation: null,
    }
  }
  if (kind === 'password-reset') {
    if (!email) {
      return {
        answer: swedish
          ? 'Det finns ingen verifierad e-postadress att skicka återställningen till. Inget har ändrats.'
          : 'There is no verified email address to send the reset to. Nothing was changed.',
        confirmation: null,
      }
    }
    return {
      answer: swedish
        ? 'Ett återställningsmejl skickas till den verifierade adressen först när du bekräftar. Skriv inte lösenord, kod eller token här. Inget har ändrats.'
        : 'A reset email is sent to the verified address only after you confirm. Do not type a password, code or token here. Nothing was changed.',
      confirmation: { action: 'password_reset' },
    }
  }
  if (kind === 'password-help') {
    return {
      answer: swedish
        ? 'Be om ett återställningsmejl till den verifierade adressen. Skriv inte lösenordet här. Inget har ändrats.'
        : 'Ask for a reset email to the verified address. Do not type the password here. Nothing was changed.',
      confirmation: null,
    }
  }
  if (kind === 'delete-account') {
    return {
      answer: swedish
        ? 'Kontot tas bort genom det befintliga raderingsflödet först när du trycker på Bekräfta kontoradering. Ingen radering har utförts.'
        : 'The account is removed through the existing deletion flow only after you press Confirm account deletion. No deletion has been performed.',
      confirmation: { action: 'delete_account' },
    }
  }
  if (kind === 'delete-help') {
    return {
      answer: swedish
        ? 'Kontoradering kräver en separat bekräftelse och använder det befintliga raderingsflödet. Ingen radering har utförts.'
        : 'Account deletion requires a separate confirmation and uses the existing deletion flow. No deletion has been performed.',
      confirmation: null,
    }
  }
  if (kind === 'email-change') {
    return {
      answer: swedish
        ? 'Byte av e-postadress är blockerat. Det finns inget befintligt API som verifierar en ny adress. Inget har ändrats.'
        : 'Changing the email address is blocked. There is no existing API that verifies a new address. Nothing was changed.',
      confirmation: null,
    }
  }
  if (kind === 'profile-change') {
    return {
      answer: swedish
        ? 'Ändring av namn eller profil är blockerad. Det finns inget säkert konto-API för den uppgiften. Inget har ändrats.'
        : 'Changing the name or profile is blocked. There is no secure account API for that field. Nothing was changed.',
      confirmation: null,
    }
  }
  return {
    answer: swedish
      ? 'Lösenord, koder och token sparas inte i chatten. Be om ett återställningsmejl utan att skriva lösenordet. Inget har ändrats.'
      : 'Passwords, codes and tokens are not stored in the chat. Ask for a reset email without typing the password. Nothing was changed.',
    confirmation: null,
  }
}

export function renderCancelOffer({ context, languageCode = 'sv' } = {}) {
  const localized = localizedCancel(context, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  if (!context?.available) {
    return {
      answer: swedish
        ? 'Jag kan inte verifiera abonnemanget, så ingen uppsägning har gjorts.'
        : 'I cannot verify the subscription, so no cancellation was made.',
      confirmation: null,
    }
  }
  const subscription = context.subscription
  const open = subscription && ['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED'].includes(subscription.status)
  if (!open) {
    return {
      answer: swedish
        ? 'Det finns inget öppet abonnemang att säga upp. Inget har ändrats.'
        : 'There is no open subscription to cancel. Nothing was changed.',
      confirmation: null,
    }
  }
  if (subscription.cancel_at_period_end) {
    return {
      answer: swedish
        ? `Uppsägning är redan schemalagd. Perioden slutar ${subscription.current_period_end || 'vid periodens slut'}. Inget nytt har ändrats.`
        : `Cancellation is already scheduled. The period ends ${subscription.current_period_end || 'at the end of the period'}. Nothing new was changed.`,
      confirmation: null,
    }
  }
  const end = subscription.current_period_end || (swedish ? 'periodens slut' : 'the end of the period')
  return {
    answer: swedish
      ? `Uppsägning sker först när du bekräftar knappen. Abonnemanget ${subscription.plan_id} kan då fortsätta till ${end} och avslutas där. Inget har ändrats ännu.`
      : `Cancellation happens only after you confirm the button. Subscription ${subscription.plan_id} can then continue until ${end} and end there. Nothing has been changed yet.`,
    confirmation: { action: 'schedule_cancel' },
  }
}

function unchanged(swedish) {
  return swedish
    ? 'Inget har ändrats och ingen betalning har startats.'
    : 'Nothing has been changed and no payment has been started.'
}

export function renderUndoCancelOffer({ context, languageCode = 'sv' } = {}) {
  const localized = localizedUndoCancel(context, languageCode)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  if (!context?.available) {
    return {
      answer: swedish
        ? `Jag kan inte verifiera abonnemanget. ${unchanged(true)}`
        : `I cannot verify the subscription. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  const subscription = context.subscription
  const open = subscription && ['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED'].includes(subscription.status)
  if (!open || !subscription.cancel_at_period_end) {
    return {
      answer: swedish
        ? `Det finns ingen schemalagd uppsägning att ångra. Status är ${subscription?.status || 'okänd'}. ${unchanged(true)}`
        : `There is no scheduled cancellation to undo. The status is ${subscription?.status || 'unknown'}. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  return {
    answer: swedish
      ? `Den schemalagda uppsägningen tas bort först när du bekräftar knappen. Perioden slutar ${subscription.current_period_end || 'vid periodens slut'}. Ingen ny betalning startas. Inget har ändrats ännu.`
      : `The scheduled cancellation is removed only after you confirm the button. The period ends ${subscription.current_period_end || 'at the end of the period'}. No new payment is started. Nothing has been changed yet.`,
    confirmation: { action: 'undo_cancel' },
  }
}

export function renderPlanChangeOffer({ context, languageCode = 'sv', planId = '' } = {}) {
  const localized = localizedPlanChange(context, languageCode, planId)
  if (localized) return localized
  const swedish = isSwedish(languageCode)
  const safePlanId = acceptedPlanId(planId)
  if (!context?.available) {
    return {
      answer: swedish
        ? `Jag kan inte verifiera abonnemanget, så inget planbyte har gjorts. ${unchanged(true)}`
        : `I cannot verify the subscription, so no plan change was made. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  const currentId = context.subscription?.plan_id || context.plan?.plan_id || ''
  const price = formatPrice(context.plan)
  if (!safePlanId) {
    return {
      answer: swedish
        ? `Namnge en befintlig plan för att byta. Din verifierade plan är ${currentId || 'okänd'}.${price ? ` Priset är ${price}.` : ''} ${unchanged(true)}`
        : `Name an existing plan to change. Your verified plan is ${currentId || 'unknown'}.${price ? ` The price is ${price}.` : ''} ${unchanged(false)}`,
      confirmation: null,
    }
  }
  if (safePlanId === currentId) {
    return {
      answer: swedish
        ? `Det är redan din verifierade plan. ${unchanged(true)}`
        : `That is already your verified plan. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  const direction = planChangeDirection(currentId, safePlanId)
  if (direction === 'upgrade') {
    return {
      answer: swedish
        ? `En uppgradering till ${safePlanId} gör du under Inställningar → Konto och app → Abonnemang. Du betalar hela priset för den nya planen direkt via SumUp och en ny 30-dagarsperiod börjar när betalningen är godkänd. Skanningar du har kvar följer med under den första perioden. Din nuvarande plan avslutas då och förnyas inte, och ingen återbetalning görs för tiden som återstår. ${unchanged(true)}`
        : `You upgrade to ${safePlanId} under Settings → Account and app → Subscription. You pay the full price of the new plan at once through SumUp and a new 30-day period starts when the payment is approved. Scans you have left carry over to the first period. Your current plan then ends without renewal, and no refund is made for the remaining time. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  if (direction === 'downgrade' && context.subscription?.cancel_at_period_end) {
    return {
      answer: swedish
        ? `Din nuvarande plan förnyas inte automatiskt, så en nedgradering kan inte planeras. När perioden har slutat${context.subscription.current_period_end ? ` (${context.subscription.current_period_end})` : ''} kan du köpa ${safePlanId} under Abonnemang. ${unchanged(true)}`
        : `Your current plan does not renew automatically, so a downgrade cannot be scheduled. When the period has ended${context.subscription.current_period_end ? ` (${context.subscription.current_period_end})` : ''} you can buy ${safePlanId} under Subscription. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  if (direction !== 'downgrade') {
    return {
      answer: swedish
        ? `Jag kan inte avgöra om ${safePlanId} är en uppgradering eller nedgradering. Välj planen under Inställningar → Konto och app → Abonnemang. ${unchanged(true)}`
        : `I cannot tell whether ${safePlanId} is an upgrade or a downgrade. Choose the plan under Settings → Account and app → Subscription. ${unchanged(false)}`,
      confirmation: null,
    }
  }
  return {
    answer: swedish
      ? `Nedgradering till ${safePlanId} sker först när du bekräftar knappen. Den gäller från nästa period, och din nuvarande plan och dina skanningar gäller till dess. Du kan ångra nedgraderingen under Abonnemang innan perioden slutar. ${unchanged(true)}`
      : `A downgrade to ${safePlanId} happens only after you confirm the button. It applies from the next period, and your current plan and scans continue until then. You can undo the downgrade under Subscription before the period ends. ${unchanged(false)}`,
    confirmation: { action: 'plan_change', planId: safePlanId },
  }
}

export function verifiedPriceMinor(context) {
  const price = context?.plan?.price_minor
  return Number.isInteger(price) ? price : null
}
