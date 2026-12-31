# Service worker version (`public/sw.js`)

Since 31 December 2026 the service worker carries its own version:

```js
// public/sw.js
const SW_VERSION = '2026-12-31.1'
```

## The rule

**Every change to `public/sw.js` must also change `SW_VERSION`.**

Use the date of the change and a running number for that day, for example
`2027-01-15.1`, then `2027-01-15.2` for a second change the same day. Allowed
characters: letters, digits, `.`, `_` and `-` (at most 40).

`SW_VERSION` is separate from `CACHE_VERSION`. Change `CACHE_VERSION` only
when the stored caches have to be emptied (for example new app icons);
`SW_VERSION` changes with every edit of the file.

## Why

The app reloads the page only when a service worker with a **new version**
takes over:

1. At start the page asks the controlling worker for its version
   (`GET_SW_VERSION`, answered with `SW_VERSION`).
2. When another worker takes over (`controllerchange`), the page asks again.
3. Same version: no reload. New version: one reload, as before (still waiting
   while the customer types, scans or pays).

This stops the reload loop in Chrome on iPhone: Chrome reinstalls an unchanged
service worker again and again, and every take-over used to reload the page
(5–7 seconds of repeated reloads, seen in the Vercel request logs as about 120
service worker installs in a few hours from Chrome, against one each from
Safari and Edge).

## What happens if the version is not changed

The new worker still installs and takes over, and the page still gets the
latest HTML and JavaScript from the network. Only the automatic reload at the
take-over is skipped, so a changed caching rule applies from the next start
instead of at once.

## Unchanged

- **Update now** always reloads, also when the waiting worker has the same
  version.
- **Later** only hides the update card until the next start.
- A first visit (no worker yet) never reloads.
- An older worker without a version answer (before 31 Dec 2026) is treated as
  unknown: the page reloads once when it is replaced, as before.

## Code

- `public/sw.js`: `SW_VERSION` and the `GET_SW_VERSION` answer.
- `src/registerServiceWorker.js`: `readServiceWorkerVersion`,
  `isSameServiceWorkerVersion`, the last known version in `localStorage`
  (`infoonthego.serviceWorkerVersion`).
- `src/components/PwaExperience.jsx`: the decision at `controllerchange`.
- Tests: `src/components/PwaExperience.swVersion.test.jsx`.
