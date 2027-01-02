# Building the iOS app with GitHub Actions (no Mac needed)

Workflow: `.github/workflows/ios.yml` (Actions → **iOS**). It runs on GitHub's
`macos-26` runner with Xcode 26.6. Everything below can be done from Windows.
See `docs/IOS_APP.md` for how the app itself works.

| Action | When | Secrets used | Result |
|---|---|---|---|
| `verify` | every push to `feature/native-ios-capacitor`, or manually | none | web build, `cap sync`, Xcode build for simulator and iPhone (unsigned), checks of bundle id, version and permission texts |
| `sign` | manually, after your approval | certificate, profile, Team ID | as verify, then archive and sign; nothing is uploaded and no API key is used |
| `testflight` | manually, after your approval | as sign + API key (Developer role) | as sign, then upload to App Store Connect for TestFlight |

Signing is **manual**: you create the distribution certificate and the
provisioning profile once, in the browser, and GitHub only receives those
files. The workflow cannot create, change or revoke anything in the Apple
Developer account. The API key in GitHub has the **Developer** role and is used
only to upload builds.

## 1. Apple Developer account (browser)

Use your own Apple account (Account Holder or Admin) for these one-time steps;
only the files and the Developer key go to GitHub.

1. **Team ID**: developer.apple.com → Account → Membership details → Team ID
   (10 characters).
2. **App ID**: Certificates, Identifiers & Profiles → Identifiers → **+** →
   App IDs → App → Bundle ID *Explicit* `se.appsonthego.infoonthego`,
   description `InfoOnTheGo`. No extra capabilities.
3. **App record**: App Store Connect → Apps → **+** → New App → iOS, name
   `InfoOnTheGo` (if the name is taken on the App Store, choose another; the
   Home Screen name stays InfoOnTheGo), primary language, the bundle ID from
   step 2, SKU e.g. `infoonthego-ios`.
4. **Distribution certificate**, see section 2 (made on Windows with OpenSSL).
5. **Provisioning profile**: Certificates, Identifiers & Profiles → Profiles →
   **+** → Distribution → **App Store Connect** → App ID
   `se.appsonthego.infoonthego` → the certificate from step 4 → name
   `InfoOnTheGo App Store` → Generate → Download (`.mobileprovision`).
6. **API key for uploads**: App Store Connect → Users and Access →
   Integrations → App Store Connect API → Team Keys → **+**, name
   `GitHub TestFlight upload`, role **Developer**. Download the `.p8` file
   (possible only once) and note the **Key ID** and the **Issuer ID**.

## 2. Distribution certificate on Windows

OpenSSL comes with Git for Windows. Open **Git Bash** in an empty folder that
is not synced to the cloud (for example `C:\ios-signing`) and run:

```sh
# 1. Private key and certificate request (the key never leaves this PC).
openssl genrsa -out distribution.key 2048
openssl req -new -key distribution.key -out distribution.csr \
  -subj "/CN=InfoOnTheGo Distribution/C=SE"
```

2. developer.apple.com → Certificates → **+** → **Apple Distribution** →
   upload `distribution.csr` → Download (`distribution.cer`) into the same
   folder.

```sh
# 3. Certificate + private key as .p12 (you choose the password when asked).
#    The 3DES/SHA1 settings keep the file readable by macOS's keychain tools.
openssl x509 -inform DER -in distribution.cer -out distribution.pem
openssl pkcs12 -export -inkey distribution.key -in distribution.pem \
  -out distribution.p12 -name "InfoOnTheGo Apple Distribution" \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
```

Use a long, random password (a password manager can generate one). Keep
`distribution.p12` and its password in a password manager, then delete
`distribution.key`, `distribution.csr` and `distribution.pem`.

The certificate is valid for one year; the profile must be regenerated when
the certificate is renewed.

## 3. GitHub settings (github.com → repository → Settings)

### Variables (public values)

Secrets and variables → Actions → **Variables** → New repository variable:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://bxmdlckrlwzdtcxnsqqr.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | the same value as `VITE_SUPABASE_ANON_KEY` for Production in Vercel |

Both are public by design (they are in the website's JavaScript).

### Environment `testflight` (the approval gate and the Apple secrets)

Environments → **New environment** → `testflight`:

1. **Required reviewers**: add yourself. Leave *Prevent self-review* off (you
   are the only reviewer). Every sign or upload run waits for your approval.
2. **Deployment branches and tags**: *Selected branches* →
   `feature/native-ios-capacitor`.
3. **Environment secrets** (Add environment secret), not repository secrets:

| Secret | Value | Needed for |
|---|---|---|
| `IOS_DISTRIBUTION_CERTIFICATE_P12_BASE64` | `distribution.p12` as base64 | sign, testflight |
| `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD` | the .p12 password | sign, testflight |
| `IOS_PROVISIONING_PROFILE_BASE64` | the `.mobileprovision` as base64 | sign, testflight |
| `APPLE_TEAM_ID` | Team ID | sign, testflight |
| `APP_STORE_CONNECT_API_KEY_BASE64` | the `.p8` as base64 | testflight |
| `APP_STORE_CONNECT_KEY_ID` | Key ID | testflight |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer ID | testflight |

Base64 in Windows PowerShell; each line copies one file to the clipboard and
prints nothing. Paste it straight into the secret field before copying the
next one:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\ios-signing\distribution.p12")) | Set-Clipboard
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\InfoOnTheGo_App_Store.mobileprovision")) | Set-Clipboard
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\AuthKey_XXXXXXXXXX.p8")) | Set-Clipboard
```

Afterwards clear the clipboard (`Set-Clipboard -Value $null`), and keep the
`.p8` only in the password manager. Never paste a key, certificate or password
in a chat, an issue, a commit or a workflow file.

If you created an Admin-role key for the earlier cloud-signing plan, revoke it
(App Store Connect → Integrations). Only the Developer key is used now.

## 4. Start a build (GitHub CLI on Windows)

The **Run workflow** button only appears once `ios.yml` is on the default
branch, which is not needed: GitHub CLI can start it on the iOS branch.

```powershell
winget install --id GitHub.cli
gh auth login
# First: sign only, nothing is uploaded
gh workflow run ios.yml --repo hassan83-sudo/viktkollen-app --ref feature/native-ios-capacitor -f action=sign
gh run watch --repo hassan83-sudo/viktkollen-app
```

Approve the run on github.com (Actions → the run → **Review deployments** →
`testflight` → Approve). When `sign` is green, upload with
`-f action=testflight` (approve again). The build number is the workflow run
number, so every upload is new.

## 5. Install on the iPhone

1. App Store Connect → the app → TestFlight → Internal Testing → create a group
   and add yourself (your Apple ID must be a user of the team).
2. After Apple has processed the build (usually 5–30 minutes), install the
   **TestFlight** app from the App Store on the iPhone and install InfoOnTheGo
   from there. Internal testing needs no App Review.

## Security

- Least privilege: the certificate and profile let the workflow sign this one
  app for the App Store; the API key has the Developer role and is read only in
  the upload step of `testflight`. The workflow does not use
  `-allowProvisioningUpdates`, so it cannot create certificates, profiles or
  App IDs.
- The repository is public, so build logs are public. Secrets exist only in
  the `testflight` environment; GitHub masks them, and the workflow never
  prints them or the certificate holder's name.
- The certificate goes into a temporary keychain with a random password; the
  profile and key go to temporary folders. All of it is deleted at the end of
  the job, also after a failure.
- `verify` uses no secrets. `sign` and `testflight` run only when started by
  hand on the allowed branch and after your approval; pull requests, including
  those from forks, cannot start them or read the secrets.
- No build is published as a downloadable artifact.
- Actions are pinned to commit SHAs; Xcode is chosen with `xcode-select`, with
  no third-party action. `permissions: contents: read`; the checkout keeps no
  Git credentials.
- If a file or key is exposed: revoke the certificate (Certificates → revoke)
  or the key (Integrations → revoke), create a new one and replace the secrets.

## Troubleshooting

| Message | Meaning |
|---|---|
| `Missing secrets in the testflight environment` | a secret is missing or was added as a repository secret instead of an environment secret |
| `holds no Apple Distribution identity with its private key` | the .p12 is wrong or lacks the private key; create it again (section 2) |
| `MAC verification failed` | wrong .p12 password |
| `The provisioning profile is not for se.appsonthego.infoonthego` | wrong profile, or `APPLE_TEAM_ID` does not match |
| `is not an App Store profile` | a Development or Ad Hoc profile was chosen; create an App Store Connect profile |
| `doesn't include signing certificate` | the profile was made for another certificate; regenerate it with this one |
| `does not decode to a .p8 private key` | the key's base64 value is wrong |
| `The bundle version must be higher` | a build with that number exists; run again (the number increases) |
