# Social media review pack — Tips & Updates

**Status:** for internal review only. Do not publish to Facebook or Instagram until approved. App UI for the iPhone launch notice ships on the same Preview branch; do not merge to main until approved.

**Source commit:** current `origin/main` at pack creation. In-app copy and guide art come from Tips & Updates, Settings → Help & Information, and the PWA update card.

**Installed web app mode is temporarily unavailable on all devices.** Posts 2–4 therefore show browser use only; their images are in English only. The iPhone / iPad post shows a Home Screen shortcut with Open as Web App turned off.

**Not a duplicate of earlier sprints.** Previous work produced in-app guides and `public/guides*` media (install, launch, camera). There was no `docs/social` folder, no 1080 × 1350 feed crops, and no Facebook/Instagram captions. This pack adapts that material for social review.

## What we reused

| Topic | In-app source | Social images |
| --- | --- | --- |
| iPhone / iPad install | Tips → Install or open → Safari | `public/guides/iphone-ipad-safari-step-*.webp` |
| Android, in the browser | Tips → Open InfoOnTheGo → Use without installation | `public/guides/use-without-installation-step-*.webp` |
| Samsung, in the browser | Tips → Open InfoOnTheGo → Use without installation | `public/guides/use-without-installation-step-*.webp` |
| Computers, in the browser | Use without installation, Windows Chrome step 1, Mac Safari step 1 | matching `public/guides/*-step-1.webp` |
| Camera privacy indicator | Tips → Camera privacy indicator | `public/guides/camera/iphone-face-id-indicator-step-*.webp` plus branded covers |
| Close / reopen, check indicator, restart | same card, Visual guides | Face ID reopen / indicator / restart steps |
| App updates | Settings “Check for updates” and PWA “New version available” | branded slides only (no existing photos) |
| Upload from computer | Settings → Help → Upload photos from your computer | branded slides + computer install stills (no upload UI screenshots exist) |
| How to scan | Tips → Scan & Get Info video and steps | stills + Use Photo / Identifying illustrations + Reels/feed video |
| Try for free | Tips → Start your free trial | trial steps + Settings activation slide |
| Discover | Home food card, Scan & Get Info, better-scan stills | current nature + food art (not the “Coming soon” nature SVG) |

Step images are **letterboxed** to **1080 × 1350** (Instagram portrait / Facebook 4:5) on the dark guide background. They are not new app screenshots. Camera stills stay **illustrations**; captions say the phone may look slightly different.

## Camera wording

Captions explain what the **phone’s** green (and, on iPhone, orange) indicator means, and the recommended checks. They do **not** treat a visible indicator as a typical product defect, and they do **not** say the cause can never be in InfoOnTheGo. If the indicator stays on when the customer is not using the camera, the post lists the same checks as Tips & Updates (close/reopen, Control Center / quick panel, restart, then Customer Service). Browser use may show Safari, Chrome or a system label.

## Posts (12)

1. Install — iPhone and iPad  
2. Use in the browser — Android (Chrome)  
3. Use in the browser — Samsung Internet  
4. Use in the browser — computers (Windows, Mac)  
5. Camera privacy indicator (what it means)  
6. Close and reopen, check the indicator, restart the phone  
7. How to check for app updates  
8. Upload your own photos from a computer  
9. How to scan (carousel + Reels/feed video)  
10. Try InfoOnTheGo for free (5 scans / 30 days)  
11. Discover InfoOnTheGo (nature and food)  
12. Safari — Hide Toolbar (new)  

Each post has **English** and **Swedish** captions for Instagram and Facebook in `COPY-en.md` and `COPY-sv.md`. Covers exist in both languages. Most shared step images are English UI, matching the in-app guides. Post 12 uses real Swedish Safari screenshots; EN and SV slides differ in overlay titles.

## Carousel order (Instagram / Facebook 4:5)

Use the language-specific cover first, then the shared stills.

1. `01-install-iphone-ipad/` — cover → `step-1` … `step-6`  
2. `02-install-android/` — English cover → `step-1` … `step-4` (browser use, no installation)  
3. `03-install-samsung/` — English cover → `step-1` … `step-4` (browser use, no installation)  
4. `04-install-computers/` — English cover → `optional-browser` → `windows-1` → `mac-1`  
5. `05-camera-privacy/` — cover → `step-1`–`3` → `02-colours-*` → `03-browser-*`  
6. `06-close-check-restart/` — cover → `reopen-1`–`3` → `indicator-1`–`3` → `restart-1`–`3`  
7. `07-app-updates/` — cover → `02-settings-*` → `03-banner-*`  
8. `08-upload-computer/` — cover → `02-open` → `03-upload-*` → `04-rights-*`  
9. `09-how-to-scan/` — cover → home → tap Scan → point → photograph → Use Photo → Identifying → result → Scan again. Videos: `how-to-scan-{en,sv}-reels.mp4` (1080×1920) and `how-to-scan-{en,sv}-feed.mp4` (1080×1350). Source recording: `public/guides/launch/scan-get-info-video.mp4` (no extra attachment was in this chat).  
10. `10-try-free/` — cover → activate (`07-activate-*`) → free-trial steps 1–5  
11. `11-discover/` — cover → nature home/result/detail → food Home card → food scan art  
12. `12-safari-hide-toolbar/` — cover → `step-1` … `step-8`; Reels `reel-*`; feed video `feed-*`. Stills and videos are English, including Safari menus.

## How to rebuild assets

```bash
python3 docs/social-media/tips-updates/build-assets.py
```

Requires Pillow. Output: `docs/social-media/tips-updates/assets/`.

```bash
python3 docs/social-media/tips-updates/build-scan-video.py
```

Requires ffmpeg. Writes Reels (9:16) and feed (4:5) how-to-scan videos with animated tap markers.

## Out of scope (needs approval)

- Publishing to Facebook or Instagram  
- New in-app Tips cards, routing, or copy changes  
- Official social profile links in Help (still none)  
