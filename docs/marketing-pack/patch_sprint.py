#!/usr/bin/env python3
"""Patch the existing marketing pack in place. Does not rebuild install videos."""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path('/workspace')
sys.path.insert(0, str(ROOT / 'docs/marketing-pack'))

from assemble_pack import (  # noqa: E402
    COPY,
    HOW,
    PACK,
    ZIP_PATH,
    ai_feedback_slides,
    bark_result_card,
    bark_tip_slide,
    ffmpeg_letterbox,
    parse_copy,
    pricing_table_slide,
    save_formats,
    slideshow,
    translate_meal_scan,
    write_captions,
    write_text_slide,
)
from assemble_pack import ROOT as AROOT  # noqa: E402
from PIL import Image  # noqa: E402


def rewrite_gallery_and_zip():
    from assemble_pack import html, zipfile

    sections = []
    nav = []
    for folder in sorted(p for p in PACK.iterdir() if p.is_dir()):
        nav.append(f'<a href="#{html.escape(folder.name)}">{html.escape(folder.name)}</a>')
        imgs = ''.join(
            f'<a href="{html.escape(p.relative_to(PACK).as_posix())}" download title="{html.escape(p.name)}">'
            f'<img src="{html.escape(p.relative_to(PACK).as_posix())}" alt="{html.escape(p.name)}"></a>'
            for p in sorted(folder.rglob('*.jpg'))
        )
        vids = ''.join(
            f'<div><p>{html.escape(p.relative_to(PACK).as_posix())}</p>'
            f'<video controls preload="metadata" src="{html.escape(p.relative_to(PACK).as_posix())}"></video></div>'
            for p in sorted(folder.rglob('*.mp4'))
        )
        ig, fb = folder / 'instagram.txt', folder / 'facebook.txt'
        caps = ''
        if ig.exists() or fb.exists():
            caps = (
                '<div class="caps">'
                f'<pre>{html.escape(ig.read_text() if ig.exists() else "")}</pre>'
                f'<pre>{html.escape(fb.read_text() if fb.exists() else "")}</pre>'
                '</div>'
            )
        extra = ''
        credits = folder / 'tips-updates' / 'CREDITS.txt'
        if credits.exists():
            extra = f'<pre>{html.escape(credits.read_text())}</pre>'
        sections.append(
            f'<article id="{html.escape(folder.name)}"><h2>{html.escape(folder.name)}</h2>'
            f'<p class="fmt">Feed 1080×1350 (*-feed.jpg, video-feed.mp4) · Reels/Stories 1080×1920 '
            f'(*-reels.jpg, *-stories.jpg, video-reels.mp4, video-stories.mp4)</p>'
            f'<div class="grid">{imgs}</div>{vids}{caps}{extra}</article>'
        )

    (PACK / 'index.html').write_text(
        '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>InfoOnTheGo marketing pack</title>'
        '<style>body{margin:0;background:#0d0b1c;color:#f4f4ff;font-family:system-ui}header,nav,article{max-width:1200px;margin:0 auto;padding:16px}'
        'a{color:#cbbfff}nav{display:flex;flex-wrap:wrap;gap:8px}nav a{background:#221e3c;padding:6px 10px;border-radius:8px;text-decoration:none}'
        '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}.grid img{width:100%;border-radius:8px}'
        'video{width:100%;max-width:280px;margin:8px}pre{white-space:pre-wrap;background:#090716;padding:12px;border-radius:10px}'
        '.caps{display:grid;grid-template-columns:1fr 1fr;gap:12px}.fmt{color:#b8b4d4;font-size:.9rem}'
        '@media(max-width:800px){.caps{grid-template-columns:1fr}}</style>'
        '<header><h1>InfoOnTheGo marketing pack (English)</h1>'
        '<p>Review only. Do not publish. App functions were not changed.</p>'
        '<p>Feed 1080×1350 · Reels/Stories 1080×1920. Every still and video format is listed below and in the ZIP.</p>'
        '<p><a href="../InfoOnTheGo-marketing-en.zip" download>Download ZIP</a></p></header>'
        f'<nav>{"".join(nav)}</nav>{"".join(sections)}</html>',
        encoding='utf-8',
    )

    if ZIP_PATH.exists():
        ZIP_PATH.unlink()
    with zipfile.ZipFile(ZIP_PATH, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for path in sorted(PACK.rglob('*')):
            if path.is_file():
                zf.write(path, Path('InfoOnTheGo-marketing-en') / path.relative_to(PACK))
    print('zip_mb', round(ZIP_PATH.stat().st_size / 1024 / 1024, 2), ZIP_PATH)


def main():
    copy = parse_copy()
    print('copy_keys', sorted(copy))
    print('better_ig_len', len(copy.get('better scan results', {}).get('instagram', '')))

    # How to scan
    dest = PACK / '04-how-to-scan'
    dest.mkdir(parents=True, exist_ok=True)
    car = dest / 'carousel'
    car.mkdir(exist_ok=True)
    if HOW.exists():
        for src in car.glob('*'):
            src.unlink()
        for src in sorted((HOW / 'carousel').glob('*')):
            shutil.copy2(src, car / src.name)
        shutil.copy2(HOW / 'how-to-scan-reels.mp4', dest / 'video-reels.mp4')
        shutil.copy2(HOW / 'how-to-scan-stories.mp4', dest / 'video-stories.mp4')
        shutil.copy2(HOW / 'how-to-scan-feed.mp4', dest / 'video-feed.mp4')
    write_captions(dest, copy['how to scan (scan & get info)'])

    # Food EN graphic
    dest = PACK / '05-food-scanning'
    dest.mkdir(exist_ok=True)
    (dest / 'carousel').mkdir(exist_ok=True)
    write_text_slide(dest / 'carousel' / '01-cover-reels.jpg', 'Food scanning', 'Estimate nutrition from a meal photo', ['Open Home and scan a meal you prepared.', 'Use your own photos.'])
    save_formats(Image.open(AROOT / 'public/viktkollen-meal-scan-chicken-rice.webp').convert('RGB'), dest / 'carousel' / '02-meal')
    save_formats(translate_meal_scan(AROOT / 'public/viktkollen-meal-scan.png'), dest / 'carousel' / '03-promo-en')
    for stale in dest.joinpath('carousel').glob('02-reels.jpg'):
        stale.unlink()
    for stale in dest.joinpath('carousel').glob('03-*'):
        if 'promo' not in stale.name:
            stale.unlink()
    write_captions(dest, copy['food scanning'])

    # Pricing table
    dest = PACK / '03-pricing-plans'
    dest.mkdir(exist_ok=True)
    (dest / 'carousel').mkdir(exist_ok=True)
    write_text_slide(dest / 'carousel' / '01-cover-reels.jpg', 'Pricing & Plans', '30-day plans · no automatic renewal on one-time payment', [])
    save_formats(pricing_table_slide(), dest / 'carousel' / '02-prices')
    write_text_slide(dest / 'carousel' / '03-trial-reels.jpg', 'Free trial', '5 scans within 30 days', [
        'No payment details required.',
        'No automatic charges.',
        'Payments are processed by SumUp.',
    ])
    write_captions(dest, copy['pricing & plans'])

    # Bark + better scan captions
    dest = PACK / '07-better-scan-results'
    dest.mkdir(exist_ok=True)
    (dest / 'carousel').mkdir(exist_ok=True)
    save_formats(bark_tip_slide('en'), dest / 'carousel' / '05-bark-tip')
    save_formats(bark_result_card('en'), dest / 'carousel' / '06-bark-example')
    tips = dest / 'tips-updates'
    (tips / 'en').mkdir(parents=True, exist_ok=True)
    (tips / 'sv').mkdir(parents=True, exist_ok=True)
    save_formats(bark_tip_slide('en'), tips / 'en' / 'bark-tip')
    save_formats(bark_result_card('en'), tips / 'en' / 'bark-example')
    save_formats(bark_tip_slide('sv'), tips / 'sv' / 'bark-tip')
    save_formats(bark_result_card('sv'), tips / 'sv' / 'bark-example')
    shutil.copy2(ROOT / 'docs/marketing-pack/COPY-sv.md', tips / 'sv' / 'COPY-sv.md')
    (tips / 'CREDITS.txt').write_text(
        'Example AI result card (not a confirmed identification).\n\n'
        'Your-photo example: Famartin, “Peeling bark on a Shagbark Hickory along Lochatong Road…” (07:52:46), '
        'Wikimedia Commons, CC BY-SA 4.0.\n'
        'https://commons.wikimedia.org/wiki/File:2023-08-06_07_52_46_Peeling_bark_on_a_Shagbark_Hickory_along_Lochatong_Road_in_the_Mountainview_section_of_Ewing_Township,_Mercer_County,_New_Jersey.jpg\n\n'
        'Reference example: Famartin, “Shagbark Hickory bark within the woodlands along the West Branch Shabakunk Creek…”, '
        'Wikimedia Commons, CC BY-SA 4.0.\n'
        'https://commons.wikimedia.org/wiki/File:2021-03-03_10_33_36_Shagbark_Hickory_bark_within_the_woodlands_along_the_West_Branch_Shabakunk_Creek_in_Ewing_Township,_Mercer_County,_New_Jersey.jpg\n',
        encoding='utf-8',
    )
    write_captions(dest, copy['better scan results'])

    # AI feedback
    dest = PACK / '08-ai-feedback'
    for old in dest.joinpath('carousel').glob('*'):
        old.unlink()
    ai_feedback_slides(dest / 'carousel')
    slides = sorted((dest / 'carousel').glob('*-reels.jpg'))
    slideshow(slides, dest / 'video-reels.mp4')
    ffmpeg_letterbox(dest / 'video-reels.mp4', dest / 'video-feed.mp4', 1350)
    shutil.copy2(dest / 'video-reels.mp4', dest / 'video-stories.mp4')
    write_captions(dest, copy['ai feedback'])

    # Rewrite remaining captions from COPY-en.md
    mapping = {
        '01-create-account': 'create account',
        '02-free-trial': 'free trial',
        '09-install-iphone-ipad': 'install — iphone and ipad',
        '10-install-android': 'install — android (chrome)',
        '11-install-samsung': 'install — samsung internet',
        '12-install-computers': 'install — computers',
        '13-use-without-installation': 'use without installation',
        '14-app-updates': 'app updates',
        '15-upload-computer': 'upload photos from a computer',
        'support-camera': 'camera privacy indicator (support)',
    }
    for folder, key in mapping.items():
        write_captions(PACK / folder, copy[key])

    shutil.copy2(ROOT / 'docs/marketing-pack/COPY-en.md', PACK / 'COPY-en.md')
    shutil.copy2(ROOT / 'docs/marketing-pack/COPY-sv.md', PACK / 'COPY-sv.md')
    (PACK / 'README.txt').write_text(
        'InfoOnTheGo marketing pack — English — review only\n'
        'Do not publish until approved. No app functions were changed.\n\n'
        'Formats on the review page and in this ZIP:\n'
        '- Feed stills 1080×1350 (*-feed.jpg)\n'
        '- Reels stills 1080×1920 (*-reels.jpg)\n'
        '- Stories stills 1080×1920 (*-stories.jpg)\n'
        '- Feed / Reels / Stories videos (video-feed.mp4, video-reels.mp4, video-stories.mp4)\n\n'
        'How to scan: ~25–30s from the pineapple recording; pauses at Scan, photo, Use Photo, '
        'result/references, Scan again. Identifying is real-time. Ends before Home. '
        'Red recording mark removed; green camera privacy dot kept.\n'
        'Tree bark: Tips EN+SV plus Facebook/Instagram EN. Example AI result is not confirmed. Credits in 07-better-scan-results/tips-updates/CREDITS.txt.\n'
        'Pricing stills match the in-app Tips & Updates price table (public 12–49 SEK / 150–700 scans).\n',
        encoding='utf-8',
    )

    rewrite_gallery_and_zip()


if __name__ == '__main__':
    main()
