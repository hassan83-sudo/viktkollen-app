# Contract withdrawal: Staging gate
This is separate from cancelling renewal. It records a declaration and tries to
send a timestamped acknowledgement. It never calls SumUp or changes plans,
renewal dates, or entitlement. No applicable time window is inferred by code.

## Enable only on an isolated Preview
- Confirm browser and server use the Staging database, then apply
  `20261214100000_billing_contract_withdrawals.sql` there and nowhere else.
- On the isolated Preview only, set `BILLING_WITHDRAWAL_STAGING_ENABLED=true`
  and `VITE_BILLING_WITHDRAWAL_STAGING_ENABLED=true`. Configure a verified
  `BILLING_WITHDRAWAL_FROM`, test Resend credentials and
  `BILLING_WITHDRAWAL_TEST_RECIPIENTS` (comma-separated verified test addresses).
  The endpoint refuses Production and a mixed backend binding.
- Use ordinary isolated accounts for a recurring and a one-time completed
  purchase, explicit SumUp Sandbox only. Make no real purchases. Confirm both
  purchases resolve to consumed checkout records; use a trial-only account and
  cross-account attempt as negative cases.
- From Account and app → Subscription → Withdraw from the contract, select a
  contract and enter a name. Back/close must not submit. On confirmation, one
  request and its original timestamp must survive retries and concurrent taps.
  Verify the test inbox actually receives the email, then simulate delivery
  failure and confirm a saved on-screen/downloadable receipt and retry.
- Check normal renewal cancellation separately. Test mobile keyboard,
  Swedish/English, sign-out or account switch, and duplicate taps.

## Manual review and remaining release checks
Authorized billing operators can review the Staging queue with
`select id, checkout_id, received_at, receipt_sent_at from billing.contract_withdrawals where reviewed_at is null order by received_at;`
Do not send account emails to an external support address or copy them into logs.

Before real use, assign a human owner and add a monitored operational queue
and automatic retry/alert for unsent acknowledgements. Verify all real checkout
types, legal timing/eligibility and prominent pre-contract disclosure for the
actual launch markets. Do not equate paid-through history with legal eligibility.
Do not enable on Production or replace the separate renewal-cancel path based
only on the Preview tests.
