// Screen height for the Subscriptions page (28 Dec 2026). On tall screens the
// payment options sit below each other and the country selects are taller;
// on shorter screens the payment options stay side by side (and on the
// shortest the selects keep their earlier height), so Continue is not hidden
// behind the bottom menu. Uses the visible height (innerHeight).
export const TALL_MIN_HEIGHT = 740
export const MEDIUM_MIN_HEIGHT = 680

export function planHeightTier(height) {
  const value = Number(height) || 0
  if (!value || value >= TALL_MIN_HEIGHT) return 'tall'
  return value >= MEDIUM_MIN_HEIGHT ? 'medium' : 'short'
}

export function readPlanHeightTier() {
  return planHeightTier(typeof window !== 'undefined' ? window.innerHeight : 0)
}
