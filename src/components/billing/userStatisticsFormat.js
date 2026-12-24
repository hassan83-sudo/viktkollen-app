/** Share of trial customers who later paid, e.g. "33.3 %"; "–" without trials. */
export function conversionRate(converted, trials) {
  const base = Number(trials) || 0
  if (!base) return '–'
  return `${Math.round(((Number(converted) || 0) / base) * 1000) / 10} %`
}
