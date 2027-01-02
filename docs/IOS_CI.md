# Building the iOS app with GitHub Actions (no Mac needed)

Workflow: `.github/workflows/ios.yml` (Actions → **iOS**). It runs on GitHub's
`macos-26` runner with Xcode 26.6. Everything below can be done from Windows in
a browser. See `docs/IOS_APP.md` for how the app itself works.

| Action | When | Secrets | Result |
|---|---|---|---|
| `verify` | every push to `feature/native-ios-capacitor`, or manually | none | web build, `cap sync`, Xcode build for simulator and iPhone (unsigned), checks of bundle id, version and permission texts |
| `sign` | manually, after approval | `testflight` environment | as verify, then archive and sign with Apple cloud signing; nothing is uploaded |
| `testflight` | manually, after approval | `testflight` environment | as sign, then upload to App Store Connect for TestFlight |

## 1. Apple Developer account (developer.apple.com, appstoreconnect.apple.com)

Needs an Apple Developer Program membership. Nothing here needs a Mac.

1. **Team ID**: developer.apple.com → Account → Membership details → Team ID
   (10 characters).
2. **App ID**: Certificates, Identifiers & Profiles → Identifiers → **+** →
   App IDs → App → Bundle ID *Explicit* `se.appsonthego.infoonthego`,
   description `InfoOnTheGo`. No extra capabilities are needed.
3. **App record**: App Store Connect → Apps → **+** → New App → iOS, name
   `InfoOnTheGo` (if the name is taken on the App Store, choose another; the
   name on the Home Screen stays InfoOnTheGo), primary language, the bundle ID
   from step 2, SKU e.g. `infoonthego-ios`.
4. **API key**: App Store Connect → Users and Access → Integrations →
   App Store Connect API → Team Keys → **+**, name `GitHub iOS build`, role
   **Admin** (Apple's cloud signing of distribution builds requires Admin).
   Download the `.p8` file (possible only once) and note the **Key ID** and the
   **Issuer ID** shown on that page.

Cloud signing means no distribution certificate or signing key is exported or
stored anywhere: Apple signs with a certificate that it keeps.

## 2. GitHub settings (github.com → repository → Settings)

### Variables (public values)

Secrets and variables → Actions → **Variables** → New repository variable:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://bxmdlckrlwzdtcxnsqqr.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | the same value as `VITE_SUPABASE_ANON_KEY` for Production in Vercel |

Both are public by design (they are in the website's JavaScript); they are
variables, not secrets.

### Environment `testflight` (the approval gate and the Apple secrets)

Environments → **New environment** → `testflight`:

1. **Required reviewers**: add yourself. Every sign or upload run then waits
   for your approval in the Actions tab before it starts.
2. **Deployment branches and tags**: *Selected branches* →
   `feature/native-ios-capacitor` (later the release branch).
3. **Environment secrets** (Add environment secret), not repository secrets:

| Secret | Value |
|---|---|
| `APP_STORE_CONNECT_API_KEY_BASE64` | the `.p8` file as one line of base64 (below) |
| `APP_STORE_CONNECT_KEY_ID` | Key ID |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer ID |
| `APPLE_TEAM_ID` | Team ID |

Base64 of the key in Windows PowerShell (copies it to the clipboard, prints
nothing):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\AuthKey_XXXXXXXXXX.p8")) | Set-Clipboard
```

Paste it straight into the secret field, then delete the `.p8` file from
Downloads or keep it in a password manager. Never paste a key in a chat,
an issue, a commit or a workflow file.

## 3. Build

Actions → **iOS** → Run workflow → branch `feature/native-ios-capacitor` →
action:

1. `sign` first: checks the secrets and signing without uploading. Approve the
   run when GitHub asks (Review deployments).
2. `testflight` when signing works: uploads the build. The build number is the
   workflow run number, so every upload is new.

## 4. Install on the iPhone

1. App Store Connect → the app → TestFlight → Internal Testing → create a group
   and add yourself (your Apple ID must be a user of the team).
2. After Apple has processed the build (usually 5–30 minutes), install the
   **TestFlight** app from the App Store on the iPhone and install InfoOnTheGo
   from there. Internal testing needs no App Review.

## Security

- The repository is public, so build logs are public. Secrets exist only in
  the `testflight` environment; GitHub masks them in logs, and the workflow
  never prints them. The key is written with permissions 600 to the runner's
  temporary folder and deleted at the end of the job, also after a failure.
- `verify` uses no secrets. `sign` and `testflight` run only when started by
  hand on the allowed branch and after a reviewer approves; pull requests,
  including those from forks, cannot start them or read the secrets.
- No build is published as a downloadable artifact.
- Actions are pinned to commit SHAs; the Xcode version is chosen with
  `xcode-select`, with no third-party action.
- `permissions: contents: read`; the checkout keeps no Git credentials.
- If a key is ever exposed: App Store Connect → Integrations → revoke it, create
  a new one and replace the three key secrets.

## Troubleshooting

| Message | Meaning |
|---|---|
| `Missing secrets in the testflight environment` | a secret is missing or was added as a repository secret instead of an environment secret |
| `does not decode to a .p8 private key` | the base64 value is wrong; create it again with the PowerShell line |
| `Cloud signing permission error` | the API key is not Admin, or the account holder has not allowed cloud-managed distribution certificates |
| `No profiles for 'se.appsonthego.infoonthego'` / bundle id not found | the App ID (step 1.2) or the app record (1.3) is missing |
| `The bundle version must be higher` | a build with that number exists; run again (the number increases) |
