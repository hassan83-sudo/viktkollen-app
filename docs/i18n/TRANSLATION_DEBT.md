# Translation debt

The app runs in English only (`supportedLngs: ['en']`, #246, 17 Dec 2026).
Swedish is the source language for the translation check, and English is
complete. Other languages are not open to customers.

## Spanish (es): 87 missing keys

`npm run i18n:check` compares every language with Swedish. Spanish lacks 87
keys, mostly newer texts for Home, Settings and Subscriptions. They are listed
exactly in `src/i18n/translationDebt.json`.

- The check reports them as known debt and does not fail on them.
- A new missing key in any language still fails the check.
- A listed key that is translated must be removed from the list, or the check
  fails. This keeps the list exact.

Before Spanish is offered to customers, translate the listed keys, empty the
`es` list and run `npm run i18n:check`.

No other language is enabled by this file.
