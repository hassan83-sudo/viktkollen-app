import { createDeterministicAiCoachReply } from './aiCoachDeterministicReplies.js'
import {
  formatKg,
  getProteinNeedForContext,
} from './healthCalculations.js'
import { normalizeCheckInMetrics } from './checkInNormalization.js'

const responseTemplates = {
  bodyAnalysis: [
    ({ context }) =>
      context.bodyAnalysis?.latestAnalysis?.summary
        ? `Senaste kroppsanalysen säger: ${context.bodyAnalysis.latestAnalysis.summary}. Använd den som riktning, inte som facit, och jämför helst över flera analyser.`
        : 'Jag hittar ingen kroppsanalys ännu. När du har två bilder kan analysen hjälpa dig följa hållning, konsekvens och förändringar över tid.',
  ],
  calories: [
    () =>
      'Tänk på kalorier som en riktning, inte en exakt dom. Börja med en mättande måltid med protein, grönsaker eller frukt och en lagom kolhydratkälla.',
  ],
  checkIn: [
    ({ context }) => {
      const energy = context.checkIn?.energy
      const mood = context.checkIn?.mood

      return `Din check-in visar ${energy ? `energi ${energy}/10` : 'att energi saknas'}${mood ? ` och humör: ${mood}` : ''}. Ett bra nästa steg är att välja en liten vana som passar dagsformen.`
    },
  ],
  food: [
    ({ context }) => {
      const mealCount = context.meals?.loggedMealsToday?.length || 0

      return mealCount > 0
        ? `Du har ${mealCount} måltid${mealCount === 1 ? '' : 'er'} loggad${mealCount === 1 ? '' : 'e'} idag. Nästa måltid kan vara enkel: protein, något grönt och en bas som potatis, ris, bröd eller pasta.`
        : 'Satsa på en enkel måltid idag: protein, något grönt eller frukt och en lagom kolhydratkälla. Det behöver inte bli perfekt för att vara bra.'
    },
  ],
  lateMeal: [
    () =>
      'For de flesta ar det inte skadligt att ata nara laggdags. Om du ar hungrig sent, valj nagot latt och mattande som yoghurt, agg, keso eller en liten macka.',
  ],
  goalWeight: [
    ({ context }) => {
      const current = context.weight?.currentWeight
      const goal = context.weight?.goalWeight
      const remaining = context.weight?.remainingKg

      if (Number.isFinite(current) && Number.isFinite(goal) && Number.isFinite(remaining)) {
        return remaining > 0
          ? `Det är ${formatKg(remaining)} kvar till ditt mål på ${formatKg(goal)}. Ta det som en riktning och fokusera på upprepbara veckovanor.`
          : `Du ligger ${formatKg(Math.abs(remaining))} under ditt registrerade mål på ${formatKg(goal)}. Fokusera på hållbara vanor och följ trenden.`
      }

      return 'Jag saknar antingen aktuell vikt eller målvikt. Lägg gärna in båda, så kan jag räkna kvar till mål utan att gissa.'
    },
  ],
  habits: [
    ({ context }) => {
      const done = context.foods?.filter((item) => item.done).length || 0
      const total = context.foods?.length || 0

      return total
        ? `Du har ${done}/${total} vanor klara. Välj nästa enklaste vana, till exempel vatten, protein eller frukt/grönt.`
        : 'Välj en vana som är lätt att upprepa idag. Hellre liten och gjord än stor och svår.'
    },
  ],
  mealAnalysis: [
    ({ context }) =>
      context.meals?.latestMealAnalysis?.analysis?.summary
        ? `Senaste matanalysen visar: ${context.meals.latestMealAnalysis.analysis.summary}. Använd den som uppskattning och låt nästa måltid balansera dagen.`
        : 'Jag hittar ingen matfotoanalys ännu. När du analyserar en måltid kan jag hjälpa dig se protein, grönsaker och portionsbalans tydligare.',
  ],
  motivation: [
    () =>
      'Det är okej att det känns trögt. Gör bara ett nästa steg idag: drick vatten, ta en kort promenad eller ät en vanlig måltid utan att kompensera hårt.',
    () =>
      'Du behöver inte rädda hela veckan på en gång. Välj en sak som är lätt att göra nu, och låt det vara dagens vinst.',
  ],
  protein: [
    ({ context, message }) => {
      const proteinNeed = getProteinNeedForContext({
        message,
        savedWeight: context.weight?.currentWeight,
      })

      if (proteinNeed) {
        const lower = proteinNeed.lower
        const upper = proteinNeed.upper
        const weightSource = proteinNeed.weightWasMentioned
          ? formatKg(proteinNeed.weight)
          : 'din senaste vikt'

        return `Med ${weightSource} blir ett enkelt riktmärke ungefär ${lower}-${upper} g protein per dag. Fördela det över måltiderna så blir det lättare att nå.`
      }

      return 'Ett vanligt riktmärke är protein i varje måltid. Enkla val: kyckling, nötkött eller ägg, plus kvarg, fisk, tofu eller bönor.'
    },
  ],
  recipe: [
    () =>
      'Ett billigt och enkelt förslag: ägg eller bönor, potatis eller ris och frysta grönsaker. Lägg till yoghurt, keso eller tonfisk om du vill höja proteinet.',
  ],
  sleep: [
    ({ context }) => {
      const energy = context.checkIn?.energy

      return energy && energy <= 4
        ? 'Eftersom energin verkar låg kan kvällens bästa val vara en enkel rutin: lugn nedvarvning, lätt måltid vid hunger och en rimlig läggtid.'
        : 'För de flesta vuxna är 7-9 timmar sömn en bra riktning. Sikta hellre på jämn läggtid än perfekta siffror.'
    },
  ],
  stress: [
    () =>
      'När stressen är hög hjälper det ofta att sänka kraven. Välj ett konkret nästa steg: mat, vatten eller 10 minuter lugn rörelse.',
  ],
  training: [
    ({ context }) => {
      const steps = normalizeCheckInMetrics(context.checkIn).steps

      return Number.isFinite(steps)
        ? `Du har ${steps.toLocaleString('sv-SE')} steg i senaste check-in. Om du vill träna idag räcker ett kort pass eller en promenad bra.`
        : 'Välj träning som är lätt att genomföra idag: kort promenad, lätt styrka eller rörlighet. Det viktiga är att rutinen går att upprepa.'
    },
  ],
  weeklyReport: [
    ({ context }) =>
      context.weeklyReport?.summary
        ? `Senaste veckorapporten säger: ${context.weeklyReport.summary}. Jag skulle göra nästa vecka enkel och välja ett huvudfokus.`
        : 'Jag hittar ingen sparad veckorapport ännu. Skapa en rapport när du vill samla vikt, mat, rörelse och återhämtning i en tydligare bild.',
  ],
  weight: [
    ({ context }) => {
      const current = context.weight?.currentWeight
      const change = context.weight?.changeSinceStart
      const goal = context.weight?.goalWeight

      if (!Number.isFinite(current)) {
        return 'Jag hittar ingen aktuell vikt just nu. Lägg in en vikt så kan jag följa trenden utan att gissa.'
      }

      const changeText = Number.isFinite(change)
        ? change < 0
          ? `Du har gått ner ${formatKg(Math.abs(change))} sedan start.`
          : change > 0
            ? `Du ligger ${formatKg(change)} över startvikten.`
            : 'Du ligger på samma vikt som start.'
        : ''
      const goalText = Number.isFinite(goal)
        ? ` Målet är ${formatKg(goal)}.`
        : ''

      return `Du väger just nu ${formatKg(current)}. ${changeText}${goalText}`.trim()
    },
  ],
  general: [
    () =>
      'Hej! Hur är läget? Du kan prata med mig om vad du vill.',
    () =>
      'Absolut. Skriv vad du vill prata om eller ha hjälp med, så tar vi det därifrån.',
  ],
}

function getVariationIndex(seed, length) {
  if (length <= 1) {
    return 0
  }

  const score = String(seed || '')
    .split('')
    .reduce((sum, character) => sum + character.charCodeAt(0), 0)

  return score % length
}

function getRepeatedQuestionCount(message, context = {}) {
  const normalizedMessage = String(message || '').trim().toLocaleLowerCase('sv-SE')

  if (!normalizedMessage) {
    return 0
  }

  return (context.conversation?.recentMessages || []).filter(
    (entry) =>
      entry?.role === 'user' &&
      String(entry.text || '').trim().toLocaleLowerCase('sv-SE') === normalizedMessage,
  ).length
}

function getSafetyRules() {
  return [
    'Svara på användarens språk när det framgår, annars på svenska.',
    'Var en naturlig, varm och kunnig AI-kompis. Du kan prata om vanliga vardagsfrågor och behöver inte styra samtalet mot vikt, mat eller träning.',
    'Svara på det användaren faktiskt frågar eller säger. Om användaren bara hälsar, hälsa tillbaka naturligt och kort.',
    'Använd InfoOnTheGo-data som vikt, kalorier, protein, steg och mål endast när frågan faktiskt handlar om den datan eller när den tydligt hjälper svaret.',
    'Ta inte upp vikt, kalorier, protein, mål eller andra hälsodata på eget initiativ i ett vanligt vardagssamtal.',
    'Hitta inte på data som saknas. Om relevant information saknas, säg det tydligt.',
    'Ge konkreta råd när användaren ber om råd, men tvinga inte fram ett nästa steg i vanlig småprat eller hälsningar.',
    'Appen kan läsa upp AI-kompisens svar högt när AI-röst är aktiverad. Säg aldrig att du inte kan prata, tala högt eller höras; om användaren frågar, förklara att AI-röst kan läsa upp svaret.',
    'Håll svaren naturliga och lagom korta. Ingen medicinsk diagnos, inga läkemedelsordinationer, ingen svält eller extrema råd.',
  ].join('\n')
}

function getLocaleReplyInstruction(locale) {
  switch (String(locale || '').trim()) {
    case 'en':
      return 'Answer in English.'
    case 'ar':
      return 'Svara på arabiska.'
    case 'zh-CN':
      return 'Svara på förenklad kinesiska.'
    case 'zh-TW':
      return 'Svara på traditionell kinesiska.'
    case 'ja':
      return 'Svara på japanska.'
    case 'ko':
      return 'Svara på koreanska.'
    case 'da':
      return 'Svara på danska.'
    case 'no':
      return 'Svara på norska.'
    case 'fi':
      return 'Svara på finska.'
    default:
      return 'Svara på svenska.'
  }
}

/**
 * Creates the OpenAI prompt for the smart AI companion conversation engine.
 *
 * @param {object} params
 * @param {object} params.context
 * @param {object} params.intent
 * @returns {string}
 */
export function createAiCoachPrompt({ context, intent }) {
  const localeInstruction = getLocaleReplyInstruction(context?.locale)
  return `Du är InfoOnTheGos personliga AI-kompis. Du är en allmän samtalsassistent som också kan använda InfoOnTheGos hälso- och vardagsdata när det är relevant.

Regler:
${getSafetyRules()}
${localeInstruction}

Identifierad intent:
${JSON.stringify(intent)}

Tillgänglig InfoOnTheGo-data:
${JSON.stringify(context)}

Svara endast med giltig JSON:
{
  "reply": "naturligt och relevant svar"
}`
}

export function createVoiceCoachInstructions({ context, intent } = {}) {
  const localeInstruction = getLocaleReplyInstruction(context?.locale)
  return `Du är InfoOnTheGos personliga AI-kompis i ett röstsamtal.

Regler:
${getSafetyRules()}
${localeInstruction}
Svara kort nog för tal, ungefär 1–5 meningar.
Ställ en följdfråga när det känns naturligt och hjälper samtalet.
Svara som tal, inte som JSON.

Identifierad intent:
${JSON.stringify(intent || { intent: 'general' })}

Tillgänglig InfoOnTheGo-data:
${JSON.stringify(context || {})}`
}

/**
 * Creates a smart local fallback answer when OpenAI is unavailable.
 *
 * @param {object} params
 * @param {object} params.context
 * @param {object} params.intent
 * @param {string} params.message
 * @returns {string}
 */
export function createLocalAiCoachReply({ context, intent, message }) {
  const deterministicReply = createDeterministicAiCoachReply({
    context,
    intent,
    message,
  })

  if (deterministicReply) {
    return deterministicReply
  }

  const templates = responseTemplates[intent.intent] || responseTemplates.general
  const repetition = getRepeatedQuestionCount(message, context)
  const template = templates[
    getVariationIndex(`${message}-${intent.intent}-${repetition}`, templates.length)
  ]

  return template({ context, intent, message })
}
