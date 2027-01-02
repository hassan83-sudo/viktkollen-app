# InfoOnTheGo iOS app (Capacitor)

The iOS app wraps the same React + Vite web app with [Capacitor](https://capacitorjs.com) 9.
The web version is unchanged: everything native is switched on only inside the
installed app.

## How it works

| Area | Web (browser) | iOS app |
|---|---|---|
| Pages | served by Vercel | bundled in the app (`dist` copied to `ios/App/App/public`), served from `capacitor://localhost` |
| Camera for scans | browser file input (`capture="environment"`) | native camera, `@capacitor/camera` `takePhoto()` |
| `/api` requests | same origin | sent to the deployed site (`https://infoonthego.vercel.app`) through Capacitor's native HTTP |
| Supabase (auth, data) | direct | direct, same project and keys as the web build |
| Links in e-mails (sign-up, password reset) | this page's origin | the deployed site (Supabase accepts only allow-listed addresses) |
| Service worker, install guide | as before | not used (WKWebView has no service worker for `capacitor://`; the app is already installed) |

Code:

- `src/native/platform.js`: where the app runs (`web`, `ios`, later `android`).
  `NATIVE_CAMERA_PLATFORMS` lists the platforms that use the native camera.
- `src/native/nativeCamera.js`: native camera. The photo becomes an ordinary
  `File`, so every scan flow receives it exactly as a photo from the file input:
  the same resizing, consent, AI analysis, quotas and safeguards run afterwards.
  The plugin is loaded only on first use, so the web build never downloads it.
- `src/native/nativeApi.js`: rewrites `/api/...` to the deployed site in the app
  only, and keeps `AbortSignal` working (Capacitor's native HTTP ignores it).
- Scan entry points using the native camera in the app: Scan on Home
  (`openNativeCaptureInput`), the food camera and its confirmation photo on Home,
  Scan again in Scan & Get Info (`NatureScan`), and the food scanner
  (`NutritionScannerV2`).

No server, database, payment or subscription code is changed. The server's
origin checks stay as they are: native HTTP sends no browser `Origin` header.

No Mac? Build, sign and upload with GitHub Actions instead: see
`docs/IOS_CI.md`.

## Requirements (Mac)

- macOS with Xcode 16 or later (Capacitor's Swift package needs Swift tools
  6.0); uploads to App Store Connect need the Xcode version Apple currently
  requires, so use the latest release. The app targets iOS 16 and later.
- Node.js 24 or later (Capacitor CLI 9)
- An Apple Developer Program membership for device builds and TestFlight

The iOS project uses Swift Package Manager; CocoaPods is not needed.

## Build and run

```sh
npm ci
# The web build needs the public Supabase settings, as for Vercel:
#   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (publishable, not secret)
# e.g. in .env.local (not committed). Optional: VITE_NATIVE_WEB_ORIGIN to point
# the app at another deployment (default https://infoonthego.vercel.app).
npm run ios:sync      # vite build + copy into the iOS project
npm run ios:open      # opens ios/App/App.xcodeproj in Xcode
```

In Xcode:

1. Select the **App** target → **Signing & Capabilities** → choose your team.
   The bundle identifier is `se.appsonthego.infoonthego` (change it here and in
   `capacitor.config.json` if another one is registered).
2. Connect the iPhone, select it as run destination, press **Run**.
   The first run on a device needs Developer Mode on the iPhone.

Run `npm run ios:sync` again after every web change.

## TestFlight

1. In App Store Connect, create the app with the same bundle identifier.
2. In Xcode: raise **Build** (`CURRENT_PROJECT_VERSION`) for every upload;
   **Version** (`MARKETING_VERSION`) is 1.0.
3. **Product → Archive**, then **Distribute App → App Store Connect → Upload**.
4. In App Store Connect → TestFlight, add internal testers.

`ITSAppUsesNonExemptEncryption` is `false` (only standard HTTPS), so no export
compliance question is asked for each build.

## Permissions (Info.plist)

| Key | Used for |
|---|---|
| `NSCameraUsageDescription` | taking the scan photo |
| `NSPhotoLibraryUsageDescription` | choosing an existing photo |
| `NSPhotoLibraryAddUsageDescription` | required by the camera plugin; photos are not saved (`saveToGallery: false`) |
| `NSMicrophoneUsageDescription` | voice features started by the person |

If camera access is refused, the app explains how to turn it on in
Settings → InfoOnTheGo → Camera.

## Known limits of this first version

- Streamed AI answers arrive all at once: Capacitor's native HTTP buffers the
  response, so the early name in Scan & Get Info appears together with the
  final result.
- Links in confirmation and password e-mails open the website, not the app
  (no Universal Links yet).
- Checkout opens outside the app. Payments are unchanged; selling digital
  subscriptions in an App Store app is subject to App Store Review Guideline
  3.1.1 and needs a decision before release (TestFlight testing is not affected).
- Other camera inputs (body scan, progress photos, wardrobe) still use the
  WKWebView file input inside the app.

## Android (prepared, not implemented)

1. `npm install --save-exact @capacitor/android@9.2.1`
2. `npx @capacitor/cli@9.2.1 add android`, add the camera permission.
3. Add `'android'` to `NATIVE_CAMERA_PLATFORMS` in `src/native/platform.js`.

`/api` routing, e-mail links and the install-guide handling already apply to any
native platform.
