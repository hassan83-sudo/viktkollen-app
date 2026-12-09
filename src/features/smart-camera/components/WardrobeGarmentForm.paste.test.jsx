// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const createWardrobePhoto = vi.hoisted(() => vi.fn())
vi.mock('../../../services/wardrobePhoto.js', () => ({ createWardrobePhoto }))
vi.mock('../../../services/wardrobePixlab.js', () => ({ wardrobePixlabEnabled: () => true }))
const { default: WardrobeGarmentForm } = await import('./WardrobeGarmentForm.jsx')

const png = 'data:image/png;base64,AAAA'
const imageFile = () => new File(['png-bytes'], 'skarmbild.png', { type: 'image/png' })
function pasteEvent(target, { file = null, text = '' } = {}) {
  const items = []
  if (file) items.push({ kind: 'file', type: file.type, getAsFile: () => file })
  if (text) items.push({ kind: 'string', type: 'text/plain', getAsFile: () => null })
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { items, files: file ? [file] : [], getData: () => text } })
  act(() => { target.dispatchEvent(event) })
  return event
}
const setClipboard = (clipboard) => Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })

describe('Klistra in bild i Digital garderob', () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); createWardrobePhoto.mockResolvedValue(png) })
  afterEach(() => { cleanup(); setClipboard(undefined) })

  it('Ctrl/Cmd + V previews the image after one person check and PixLab call, and saves only on confirm', async () => {
    const onAdd = vi.fn(() => true)
    render(<WardrobeGarmentForm onAdd={onAdd} />)
    const file = imageFile()
    const event = pasteEvent(document.body, { file })
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(screen.getByAltText('Förhandsvisning av nytt plagg').getAttribute('src')).toBe(png))
    expect(createWardrobePhoto).toHaveBeenCalledTimes(1)
    expect(createWardrobePhoto).toHaveBeenCalledWith(file, expect.objectContaining({ onWarning: expect.any(Function) }))
    expect(onAdd).not.toHaveBeenCalled()

    fireEvent.input(screen.getByLabelText('Plaggets namn'), { target: { value: 'Skjorta' } })
    fireEvent.change(screen.getByLabelText('Plaggtyp'), { target: { value: 'Skjorta' } })
    fireEvent.click(screen.getByRole('button', { name: 'Spara plagg', exact: true }))
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ image: png, name: 'Skjorta', type: 'Skjorta' }))
  })

  it('leaves pastes into text fields alone and ignores pastes without an image', () => {
    render(<WardrobeGarmentForm onAdd={vi.fn()} />)
    const event = pasteEvent(screen.getByLabelText('Plaggets namn'), { file: imageFile(), text: 'Blå tröja' })
    expect(event.defaultPrevented).toBe(false)
    expect(pasteEvent(document.body, { text: 'bara text' }).defaultPrevented).toBe(false)
    expect(createWardrobePhoto).not.toHaveBeenCalled()
  })

  it('a second paste while the first image is processed does not call PixLab again', async () => {
    let resolve
    createWardrobePhoto.mockImplementation(() => new Promise((done) => { resolve = done }))
    render(<WardrobeGarmentForm onAdd={vi.fn()} />)
    pasteEvent(document.body, { file: imageFile() })
    pasteEvent(document.body, { file: imageFile() })
    fireEvent.click(screen.getByRole('button', { name: 'Klistra in bild' }))
    expect(createWardrobePhoto).toHaveBeenCalledTimes(1)
    await act(async () => resolve(png))
  })

  it('keeps the person check: a blocked pasted image is not previewed', async () => {
    createWardrobePhoto.mockRejectedValue(Object.assign(new Error('Bilden innehåller en människa. Välj en bild utan människor.'), { code: 'person-detected' }))
    render(<WardrobeGarmentForm onAdd={vi.fn()} />)
    pasteEvent(document.body, { file: imageFile() })
    await screen.findByText('Bilden innehåller en människa. Välj en bild utan människor.')
    expect(screen.queryByAltText('Förhandsvisning av nytt plagg')).toBeNull()
  })

  it('the Klistra in bild button reads an image from the clipboard (mobile and desktop)', async () => {
    const blob = new Blob(['png-bytes'], { type: 'image/png' })
    const read = vi.fn(async () => [{ types: ['text/plain', 'image/png'], getType: async () => blob }])
    setClipboard({ read })
    render(<WardrobeGarmentForm onAdd={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Klistra in bild' }))
    await screen.findByAltText('Förhandsvisning av nytt plagg')
    expect(read).toHaveBeenCalledTimes(1)
    const [file] = createWardrobePhoto.mock.calls[0]
    expect([file.type, file.name]).toEqual(['image/png', 'urklipp.png'])
  })

  it.each([
    ['access is denied', { read: vi.fn(async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }) }) }, 'Appen fick inte läsa urklipp'],
    ['the browser cannot read the clipboard', undefined, 'Webbläsaren låter inte appen läsa bilder'],
    ['the clipboard has no image', { read: vi.fn(async () => [{ types: ['text/plain'], getType: async () => new Blob(['x']) }]) }, 'Urklipp innehåller ingen bild'],
  ])('offers the photo library when %s', async (_case, clipboard, message) => {
    setClipboard(clipboard)
    const { container } = render(<WardrobeGarmentForm onAdd={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Klistra in bild' }))
    await screen.findByText(new RegExp(message))
    const library = container.querySelectorAll('input[type="file"]')[1]
    expect(library.hasAttribute('capture')).toBe(false)
    const click = vi.spyOn(library, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Välj från bildbiblioteket' }))
    expect(click).toHaveBeenCalledTimes(1)
    expect(createWardrobePhoto).not.toHaveBeenCalled()
  })
})
