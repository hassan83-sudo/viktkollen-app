# InfoOnTheGo marketing pack (English)

Review only. Do not publish until approved. This folder holds the **build scripts and copy**. The downloadable ZIP and review gallery are written to `/opt/cursor/artifacts/` (not to the app).

No app functions are changed. Do not merge to `main` until approved.

## What is reused

- Launch guides in `public/guides/launch/` (create account, free trial, better scan results).
- Device install guides and use-without-installation in `public/guides/`.
- Camera privacy: 36 step images and 12 videos in `public/guides/camera/` (copied into `support-camera/`, not remade).
- Pricing figures from Tips & Updates / plan catalog.
- Food images currently used on Home.
- Customer pineapple screen recording for How to scan (replaces the illustrated daisy how-to for this pack).

## What is new

- How to scan video + stills from the real recording, red recording indicator removed, English overlays.
- AI Feedback slides matching the current two-column in-app form (old stacked list is not used).
- Feed (1080×1350, letterboxed so buttons stay visible) and Reels/Stories (1080×1920).

## Rebuild

```bash
python3 docs/marketing-pack/build_how_to_scan.py
python3 docs/marketing-pack/assemble_pack.py   # full rebuild
# or, after a pack already exists:
python3 docs/marketing-pack/patch_sprint.py    # how-to-scan, bark, AI feedback, food EN, pricing, gallery
python3 docs/marketing-pack/apply_originals.py # attached Pricing & Plans + Shagbark screenshot
```

Attached originals live in `docs/marketing-pack/originals/` (Pricing & Plans feed/reels, Shagbark result). Use those instead of generated price/bark cards.
