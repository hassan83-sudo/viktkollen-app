/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BugMonitorPanel from './BugMonitorPanel.jsx'

const plan = {
  automatic: { databaseChange: false, merge: false, productionDeploy: false },
  ok: true,
  proposal: {
    branch: 'fix/bug-render-abcd1234',
    suggestedChange: 'Föreslå en kodrättning i den separata grenen efter godkännande.',
    tests: ['npx vitest run src/services/bugMonitor/bugMonitor.test.js'],
  },
}

function stub(groups) {
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    expect(String(path)).toBe('/api/bug-monitor')
    expect(options.headers.Authorization).toBe('Bearer admin-token')
    if (options.method === 'POST') return { json: async () => ({ ok: true, plan }), ok: true }
    return { json: async () => ({ ok: true, storage: 'memory', summary: { affectedCount: 4, groups, newCount: 1, recurringCount: 2 } }), ok: true }
  }))
}

describe('AI Bug Monitor panel (V2)', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('opens directly and shows each group as a card in Swedish', async () => {
    stub([{
      affectedCount: 2,
      appVersion: '1.4.2',
      classification: 'confirmed',
      count: 3,
      errorType: 'render',
      feature: 'camera',
      fingerprint: 'render-abcd1234',
      latestAt: '2026-10-15T08:00:00.000Z',
      severity: 'high',
      status: 'recurring',
    }])
    render(<BugMonitorPanel token="admin-token" />)
    const card = await screen.findByRole('article', { name: 'Vyn kunde inte visas · Kamera' })
    expect(within(card).getByText('Ett fel uppstod när skärmen ritades upp.')).toBeTruthy()
    expect(within(card).getByText('▲ Hög')).toBeTruthy()
    expect(within(card).getByText('Återkommande')).toBeTruthy()
    expect(within(card).getByText('Händelser').nextSibling.textContent).toBe('3')
    expect(within(card).getByText('Drabbade').nextSibling.textContent).toBe('2')
    expect(within(card).getByText('Appversion').nextSibling.textContent).toBe('1.4.2')
    expect(within(card).getByText('Senast')).toBeTruthy()
    expect(screen.getByText('Nya fel').previousSibling.textContent).toBe('1')
    expect(screen.getByText('Drabbade användare').previousSibling.textContent).toBe('4')
    // Technical details are collapsed in their own section.
    expect(within(card).getByText('Tekniska detaljer').closest('details').open).toBe(false)
    expect(within(card).getByText('render-abcd1234').closest('details')).toBeTruthy()

    fireEvent.click(within(card).getByRole('button', { name: 'Undersök fel: Vyn kunde inte visas · Kamera' }))
    expect(await within(card).findByText('Gren fix/bug-render-abcd1234')).toBeTruthy()
    expect(within(card).getByText('Merge, produktionsdeploy och databasändring körs inte. De kräver ett senare godkännande.')).toBeTruthy()
    const post = globalThis.fetch.mock.calls.find((call) => call[1]?.method === 'POST')
    expect(JSON.parse(post[1].body)).toEqual({ action: 'plan', fingerprint: 'render-abcd1234' })
  })

  it('leaves out a date and app version that the monitor did not send', async () => {
    stub([{ affectedCount: 1, browser: 'unavailable', count: 1, errorType: 'network', feature: 'app', fingerprint: 'network-1', severity: 'medium', status: 'new' }])
    render(<BugMonitorPanel token="admin-token" />)
    const card = await screen.findByRole('article', { name: 'Nätverksfel · Appen' })
    expect(within(card).queryByText('Appversion')).toBeNull()
    expect(within(card).queryByText('Senast')).toBeNull()
    expect(within(card).queryByText('Webbläsare')).toBeNull()
    expect(within(card).queryByText(/okänd/)).toBeNull()
  })
})
