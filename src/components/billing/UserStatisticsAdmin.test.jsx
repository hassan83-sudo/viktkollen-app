/* @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import UserStatisticsAdmin from './UserStatisticsAdmin.jsx'
import { conversionRate } from './userStatisticsFormat.js'

const statistics = {
  generated_at: '2026-12-24T16:30:00Z',
  users: {
    total: { customers: 3, all: 12 },
    internal: { admin: 2, test: 7 },
    new_today: { customers: 1, all: 2 },
    confirmed: { customers: 2, all: 10 },
    unconfirmed: { customers: 1, all: 2 },
  },
  trials: { active: { customers: 1, all: 2 }, ended: { customers: 0, all: 1 } },
  paying_active: { customers: 1, all: 1 },
  scans: { free: { customers: 20, all: 600 }, trial: { customers: 5, all: 6 }, paid: { customers: 4, all: 40 }, unclassified: { customers: 0, all: 300 } },
  countries: [{ country: 'SE', customers: 2, all: 5 }, { country: 'UNKNOWN', customers: 1, all: 7 }],
  conversion: { trial_customers: 4, converted_customers: 1 },
}

function fetcherWith(payload, ok = true) {
  const calls = []
  const fetcher = async (url, init) => { calls.push([url, init]); return { ok, json: async () => payload } }
  return { calls, fetcher }
}

describe('User Statistics i adminpanelen', () => {
  afterEach(() => cleanup())

  it('visar kundsiffror med test/admin separat', async () => {
    const { calls, fetcher } = fetcherWith({ ok: true, statistics })
    render(<UserStatisticsAdmin token="t" fetcher={fetcher} />)
    expect(await screen.findByText('Registrerade användare')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'User Statistics' })).toBeTruthy()
    expect(calls[0][0]).toBe('/api/billing/user-statistics')
    expect(calls[0][1].headers.Authorization).toBe('Bearer t')
    expect(screen.getByText('inkl. test/admin: 12')).toBeTruthy()
    expect(screen.getByText('Aktiva betalande kunder')).toBeTruthy()
    expect(screen.getByText('25 %')).toBeTruthy()
    expect(screen.getByText('1 av 4 med gratisperiod')).toBeTruthy()
    expect(screen.getByText('Sverige')).toBeTruthy()
    expect(screen.getByText('Okänt land')).toBeTruthy()
    expect(screen.getByText(/klassas efter planen i skanningens kvotreservation/)).toBeTruthy()
    expect(screen.getByText(/\(5 under gratisperiod\)/)).toBeTruthy()
    expect(screen.getByText(/300 skanningar \(0 från kunder\) saknar kvot- och plandata/)).toBeTruthy()
  })

  it('visar ett fel när servern nekar', async () => {
    const { fetcher } = fetcherWith({ ok: false }, false)
    render(<UserStatisticsAdmin token="t" fetcher={fetcher} />)
    expect(await screen.findByText('Statistiken kunde inte hämtas just nu.')).toBeTruthy()
  })

  it('visas inte utan admin-token', () => {
    const { container } = render(<UserStatisticsAdmin token="" fetcher={fetcherWith({}).fetcher} />)
    expect(container.innerHTML).toBe('')
  })

  it('räknar konverteringen', () => {
    expect(conversionRate(1, 3)).toBe('33.3 %')
    expect(conversionRate(0, 0)).toBe('–')
  })
})
