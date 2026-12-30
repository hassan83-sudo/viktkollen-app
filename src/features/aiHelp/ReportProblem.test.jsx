/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReportProblem from './ReportProblem.jsx'
import { requestSupport } from './supportClient.js'
import { prepareScreenshot } from './reportScreenshot.js'
import { reportBrowser, reportRunMode } from './reportDiagnostics.js'

vi.mock('./supportClient.js', () => ({ requestSupport: vi.fn() }))
vi.mock('./reportScreenshot.js', () => ({ prepareScreenshot: vi.fn() }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root

function render(props = {}) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<ReportProblem language="en" {...props} />))
  return container
}
function openCard(view) {
  const card = view.querySelector('details.report-problem')
  act(() => { card.open = true; card.dispatchEvent(new Event('toggle')) })
  return card
}
function setValue(element, value) {
  const proto = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
function fill(card, { problem = 'green_indicator_stays_on', when = 'after_scanning', description = 'The green dot stayed on.' } = {}) {
  const [problemSelect, whenSelect] = card.querySelectorAll('select')
  setValue(problemSelect, problem)
  setValue(whenSelect, when)
  setValue(card.querySelector('textarea'), description)
}
const submit = async (card) => { await act(async () => { card.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) }

beforeEach(() => {
  vi.resetAllMocks()
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:preview')
  globalThis.URL.revokeObjectURL = vi.fn()
})
afterEach(() => { act(() => root.unmount()); container.remove() })

describe('Report a problem', () => {
  it('is closed by default and shows nothing until opened', () => {
    const view = render()
    const card = view.querySelector('details.report-problem')
    expect(card.open).toBe(false)
    expect(card.querySelector('summary').textContent).toContain('Report a problem')
    expect(card.querySelectorAll('form, select, textarea')).toHaveLength(0)
  })

  it('has the texts, the required fields and no preselected problem or time', () => {
    const card = openCard(render())
    expect(card.textContent).toContain('Tell us what happened so we can investigate and help you.')
    expect(card.textContent).toContain('do not mean that these problems are expected to occur when using InfoOnTheGo')
    const [problemSelect, whenSelect] = card.querySelectorAll('select')
    expect(problemSelect.value).toBe('')
    expect(whenSelect.value).toBe('')
    expect(problemSelect.options[0].textContent).toBe('Select a problem')
    expect(whenSelect.options[0].textContent).toBe('Select when it happened')
    expect([...problemSelect.options].slice(1).map((option) => option.textContent)).toEqual([
      'Green camera indicator when not scanning', 'Green camera indicator stays on', 'Unexpected camera clicks or unusual sounds',
      'Unusual device warmth', 'Camera not working', 'Unusual battery drain', 'App freezes or crashes', 'Scanning problems', 'Other problem',
    ])
    expect([...whenSelect.options].slice(1).map((option) => option.textContent)).toEqual([
      'When opening the app', 'Before scanning', 'While scanning', 'After scanning', 'When locking the screen',
      'When leaving the app', 'When reopening the app', 'During normal app usage', 'Other / Not sure',
    ])
    expect([...problemSelect.options, ...whenSelect.options].some((option) => option.selected && option.value)).toBe(false)
    expect(card.querySelector('textarea').getAttribute('placeholder')).toBe('Describe what happened, how long it lasted and whether it has happened before.')
    expect([...card.querySelectorAll('input[type="text"]')].map((input) => input.previousElementSibling.textContent)).toEqual([
      'Device model (optional)', 'Operating system and version (optional)',
    ])
    expect(card.textContent).toContain('+ Add screenshot')
    expect(card.textContent).toContain('Do not include passwords, payment details or other private information.')
    // The file picker never opens the camera.
    expect(card.querySelector('input[type="file"]').hasAttribute('capture')).toBe(false)
  })

  it('asks for the required fields before sending', async () => {
    const card = openCard(render())
    await submit(card)
    expect(requestSupport).not.toHaveBeenCalled()
    expect(card.textContent).toContain('Please select a problem.')
    expect(card.textContent).toContain('Please select when it happened.')
    expect(card.textContent).toContain('Please describe what happened.')
    expect(card.querySelector('select').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(card.querySelector('select'))
  })

  it('shows the camera or heat note only for those problems', () => {
    const card = openCard(render())
    const problem = card.querySelector('select')
    const shown = (value) => { setValue(problem, value); return Boolean(card.querySelector('.report-info')) }
    expect(shown('green_indicator_not_scanning')).toBe(true)
    expect(card.querySelector('.report-info').textContent).toContain('Camera or heat issue?')
    expect(card.querySelector('.report-info').textContent).toContain('stop scanning and close the app. Please contact Customer Service and describe what happened.')
    expect(shown('green_indicator_stays_on')).toBe(true)
    expect(shown('camera_clicks_sounds')).toBe(true)
    expect(shown('device_warmth')).toBe(true)
    for (const value of ['camera_not_working', 'battery_drain', 'freezes_crashes', 'scanning_problems', 'other']) expect(shown(value)).toBe(false)
  })

  it('shows a loading state, sends once, keeps everything on failure and retries with the same request id', async () => {
    let resolve
    requestSupport.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
    const card = openCard(render())
    fill(card)
    setValue(card.querySelectorAll('input[type="text"]')[0], 'iPhone 17 Pro')
    await submit(card)
    const button = card.querySelector('.report-send')
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('Sending report…')
    expect(button.querySelector('.report-spinner')).not.toBeNull()
    await submit(card)
    expect(requestSupport).toHaveBeenCalledTimes(1)
    const sent = requestSupport.mock.calls[0][0].command
    expect(sent).toMatchObject({ action: 'report', problem: 'green_indicator_stays_on', when: 'after_scanning', message: 'The green dot stayed on.', deviceModel: 'iPhone 17 Pro', osVersion: '' })
    expect(sent.priority).toBeUndefined()
    await act(async () => { resolve({ ok: false, code: 'SUPPORT_UNAVAILABLE' }) })
    expect(card.querySelector('[role="alert"]').textContent).toContain('could not be sent')
    expect(card.querySelector('select').value).toBe('green_indicator_stays_on')
    expect(card.querySelector('textarea').value).toBe('The green dot stayed on.')
    expect(card.querySelectorAll('input[type="text"]')[0].value).toBe('iPhone 17 Pro')
    requestSupport.mockResolvedValueOnce({ ok: true, ticket: { id: 't1' } })
    await submit(card)
    expect(requestSupport.mock.calls[1][0].command.requestId).toBe(sent.requestId)
  })

  it('confirms the report, clears the form and tells Customer Service to refresh', async () => {
    requestSupport.mockResolvedValueOnce({ ok: true, ticket: { id: 't1' } })
    const onSent = vi.fn()
    const card = openCard(render({ onSent }))
    fill(card)
    await submit(card)
    expect(card.querySelector('.report-sent').textContent).toContain('Report sent')
    expect(card.querySelector('.report-sent').textContent).toContain('Thank you for reporting this issue. We’ll get back to you as soon as possible.')
    expect(onSent).toHaveBeenCalledWith({ id: 't1' })
    expect(card.querySelector('select').value).toBe('')
    expect(card.querySelector('textarea').value).toBe('')
  })

  it('lets the customer add and remove a screenshot before sending', async () => {
    prepareScreenshot.mockResolvedValue({ type: 'image/jpeg', data: 'SkFQRw==', previewUrl: 'blob:preview', bytes: 5 })
    requestSupport.mockResolvedValue({ ok: true, ticket: { id: 't1' } })
    const card = openCard(render())
    const input = card.querySelector('input[type="file"]')
    const file = new File(['x'], 'shot.png', { type: 'image/png' })
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(card.querySelector('.report-shot img').getAttribute('src')).toBe('blob:preview')
    act(() => card.querySelector('.report-shot-remove').click())
    expect(card.querySelector('.report-shot')).toBeNull()
    fill(card)
    await submit(card)
    expect(requestSupport.mock.calls[0][0].command.screenshot).toBeUndefined()
    // Added and sent.
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    fill(card)
    await submit(card)
    expect(requestSupport.mock.calls[1][0].command.screenshot).toEqual({ type: 'image/jpeg', data: 'SkFQRw==' })
  })
})

describe('report diagnostics', () => {
  it('reads the browser and run mode without guessing the device', () => {
    expect(reportBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1')).toBe('Safari 18.2')
    expect(reportBrowser('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet 26.0')
    expect(reportBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36')).toBe('Chrome 131.0')
    expect(reportBrowser('')).toBe('')
    expect(reportRunMode({ matchMedia: (query) => ({ matches: query === '(display-mode: standalone)' }), navigator: {} })).toBe('pwa')
    expect(reportRunMode({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } })).toBe('pwa')
    expect(reportRunMode({ matchMedia: () => ({ matches: false }), navigator: {} })).toBe('browser')
  })
})
