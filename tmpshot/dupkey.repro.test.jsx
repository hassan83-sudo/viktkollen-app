/* @vitest-environment jsdom */
import { act, render } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

function Plans({ label }) { const [n] = useState(() => Math.random()); return <section className="plan-compare" data-n={n}>plans {label}</section> }
function Withdrawal() { return <section className="withdrawal">withdraw</section> }
function Cancel({ show }) { return show ? <p className="cancel">cancel</p> : null }

function Article({ userId, plansOnly, unique, showCancel }) {
  return (
    <article id="abonnemang">
      {plansOnly ? null : <div className="usage">your plan</div>}
      <Plans key={unique ? `plans-${userId}` : userId} label={userId} />
      <Cancel show={showCancel} />
      <Withdrawal key={unique ? `withdrawal-${userId}` : userId} />
    </article>
  )
}

const states = [
  { userId: 'u1', plansOnly: true, showCancel: false },
  { userId: 'u1', plansOnly: false, showCancel: false },
  { userId: undefined, plansOnly: false, showCancel: false },
  { userId: 'u1', plansOnly: true, showCancel: true },
  { userId: 'u2', plansOnly: false, showCancel: false },
  { userId: 'u1', plansOnly: false, showCancel: true },
]

describe('duplicate keys in the Subscriptions article', () => {
  for (const unique of [false, true]) {
    it(`unique=${unique}`, async () => {
      const { container, rerender } = render(<Article {...states[0]} unique={unique} />)
      const counts = []
      for (const s of states) {
        await act(async () => { rerender(<Article {...s} unique={unique} />) })
        counts.push(container.querySelectorAll('.plan-compare').length + '/' + container.querySelectorAll('.withdrawal').length)
      }
      console.log('UNIQUE=' + unique + ' counts ' + counts.join(' '))
      if (unique) expect(counts.every((c) => c === '1/1')).toBe(true)
    })
  }
})
