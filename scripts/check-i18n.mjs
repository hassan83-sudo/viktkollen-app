import { readFileSync } from 'node:fs'
import { checkTranslations } from '../src/i18n/checkTranslations.js'

const report = checkTranslations()

// Documented translation debt (docs/i18n/TRANSLATION_DEBT.md): keys that are
// known to be missing in a language that is not open to customers. They are
// reported but do not fail the check. Any other missing key still fails, and
// so does a listed key that is no longer missing (keep the list exact).
const debt = JSON.parse(readFileSync(new URL('../src/i18n/translationDebt.json', import.meta.url), 'utf8'))
const knownDebt = {}
const staleDebt = []
for (const [locale, entries] of Object.entries(debt)) {
  const listed = new Set(entries)
  const missingNow = new Set(Object.entries(report.missing[locale] || {}).flatMap(([namespace, keys]) => keys.map((key) => `${namespace}:${key}`)))
  for (const entry of listed) if (!missingNow.has(entry)) staleDebt.push(`${locale} ${entry}`)
  for (const [namespace, keys] of Object.entries(report.missing[locale] || {})) {
    const unknown = keys.filter((key) => !listed.has(`${namespace}:${key}`))
    const known = keys.length - unknown.length
    if (known) knownDebt[locale] = (knownDebt[locale] || 0) + known
    if (unknown.length) report.missing[locale][namespace] = unknown
    else delete report.missing[locale][namespace]
  }
  if (report.missing[locale] && !Object.keys(report.missing[locale]).length) delete report.missing[locale]
}
const hasIssues =
  report.invalidLocales.length > 0 ||
  Object.keys(report.missingNamespaces).length > 0 ||
  Object.keys(report.missing).length > 0 ||
  Object.keys(report.extra).length > 0 ||
  staleDebt.length > 0

function countEntries(group = {}) {
  return Object.values(group).reduce((sum, entries) => sum + entries.length, 0)
}

if (report.invalidLocales.length) {
  console.error(`Invalid locale modules: ${report.invalidLocales.join(', ')}`)
}

if (Object.keys(report.missingNamespaces).length) {
  console.error('Missing namespaces:')
  Object.entries(report.missingNamespaces).forEach(([locale, namespaces]) => {
    console.error(`${locale}: ${namespaces.join(', ')}`)
  })
}

if (Object.keys(report.missing).length) {
  console.error('Missing:')
  Object.entries(report.missing).forEach(([locale, namespaces]) => {
    console.error(`${locale}: ${countEntries(namespaces)}`)
  })
}

if (Object.keys(report.extra).length) {
  console.error('Extra:')
  Object.entries(report.extra).forEach(([locale, namespaces]) => {
    console.error(`${locale}: ${countEntries(namespaces)}`)
  })
}

if (staleDebt.length) {
  console.error('Listed as translation debt but no longer missing (remove from src/i18n/translationDebt.json):')
  staleDebt.forEach((entry) => console.error(`  ${entry}`))
}

Object.entries(knownDebt).forEach(([locale, count]) => {
  console.log(`Known translation debt: ${locale} ${count} keys (docs/i18n/TRANSLATION_DEBT.md)`)
})

if (hasIssues) {
  process.exitCode = 1
} else {
  console.log('i18n check passed')
}
