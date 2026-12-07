export const REGION_LABELS = Object.freeze({ EU: 'Övriga EU', NON_EU: 'Utanför EU', SE: 'Sverige' })

export function formatSek(minor) {
  const value = Number(minor)
  if (!Number.isFinite(value)) return '–'
  return `${new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
    .format(value / 100).replace(/[\u00a0\u202f]/g, ' ')} kr`
}

/** Summerar rader per region (för tabellens regionrader). */
export function totalsByRegion(rows = []) {
  const out = {}
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = row?.region
    if (!REGION_LABELS[key]) continue
    const bucket = out[key] || { excl_minor: 0, incl_minor: 0, payments: 0, vat_minor: 0 }
    bucket.payments += Number(row.payments) || 0
    bucket.incl_minor += Number(row.incl_minor) || 0
    bucket.excl_minor += Number(row.excl_minor) || 0
    bucket.vat_minor += Number(row.vat_minor) || 0
    out[key] = bucket
  }
  return out
}
