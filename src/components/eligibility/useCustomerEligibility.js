import { useCallback, useEffect, useState } from 'react'
import {
  eligibilityChoiceComplete,
  readCustomerEligibility,
  saveCustomerEligibility,
} from '../../services/billing/customerEligibility.js'

// Valen från registreringen sparas i kontots metadata tills första inloggningen,
// då de skickas till servern. Befintliga konton får bekräfta i spärrvyn.
export function signupEligibilityFromUser(user) {
  const stored = user?.user_metadata?.signup_eligibility
  if (!stored || typeof stored !== 'object') return null
  const choice = {
    adultConfirmed: stored.adultConfirmed === true,
    country: typeof stored.country === 'string' ? stored.country : '',
    region: typeof stored.region === 'string' ? stored.region : '',
  }
  return eligibilityChoiceComplete(choice) ? choice : null
}

/**
 * status: 'idle' (utloggad), 'checking', 'allowed', 'required'.
 * Om servern inte går att nå släpps kunden in: servern spärrar ändå
 * provperiod, köp och alla skanningar för konton som inte är behöriga.
 */
export function useCustomerEligibility(authSession) {
  const userId = authSession?.user?.id || ''
  const [state, setState] = useState({ userId: '', status: 'idle', eligibility: null })

  useEffect(() => {
    if (!userId) return undefined
    let active = true
    async function check() {
      let read = await readCustomerEligibility()
      if (!active) return
      if (read.ok && !read.eligibility?.eligible) {
        const signupChoice = signupEligibilityFromUser(authSession?.user)
        if (signupChoice) {
          const saved = await saveCustomerEligibility(signupChoice)
          if (!active) return
          if (saved.ok) read = saved
        }
      }
      if (!read.ok) {
        setState({ userId, status: 'allowed', eligibility: null })
        return
      }
      setState({ userId, status: read.eligibility?.eligible ? 'allowed' : 'required', eligibility: read.eligibility })
    }
    check().catch(() => { if (active) setState({ userId, status: 'allowed', eligibility: null }) })
    return () => { active = false }
  }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useCallback(async (choice) => {
    const saved = await saveCustomerEligibility(choice)
    if (saved.ok && saved.eligibility?.eligible) {
      setState({ userId, status: 'allowed', eligibility: saved.eligibility })
    }
    return saved
  }, [userId])

  if (!userId) return { status: 'idle', eligibility: null, submit }
  if (state.userId !== userId) return { status: 'checking', eligibility: null, submit }
  return { ...state, submit }
}
