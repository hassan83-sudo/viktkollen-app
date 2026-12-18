// Pastes into text fields are left alone.
export const isEditableTarget = (target) => Boolean(target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))

// An image file from a paste event (Ctrl/Cmd + V), or null.
export function imageFromPasteEvent(event) {
  const items = Array.from(event?.clipboardData?.items || [])
  const item = items.find((entry) => entry.kind === 'file' && entry.type.startsWith('image/'))
  const file = item?.getAsFile?.() || Array.from(event?.clipboardData?.files || []).find((entry) => entry.type.startsWith('image/'))
  return file || null
}
