#!/usr/bin/env python3
"""Swap in the attached Pricing & Plans and Shagbark originals. Leave the rest of the pack unchanged."""
from __future__ import annotations

import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path('/workspace')
ORIG = ROOT / 'docs/marketing-pack/originals'
PACK = Path('/opt/cursor/artifacts/infoonthego-marketing-en')
ZIP_PATH = Path('/opt/cursor/artifacts/InfoOnTheGo-marketing-en.zip')
W, H, FEED_H = 1080, 1920, 1350
BG = (11, 8, 32)
MUTED = (186, 184, 210)
FONT_BOLD = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')


def save_jpg(im: Image.Image, dest: Path):
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.convert('RGB').save(dest, 'JPEG', quality=92, optimize=True)


def fit(im: Image.Image, size: tuple[int, int], bottom_caption: str | None = None) -> Image.Image:
    canvas = Image.new('RGB', size, BG)
    reserve = 78 if bottom_caption else 0
    scale = min(size[0] / im.width, (size[1] - reserve) / im.height)
    nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x, y = (size[0] - nw) // 2, max(0, (size[1] - reserve - nh) // 2)
    if resized.mode == 'RGBA':
        canvas.paste(resized, (x, y), resized)
    else:
        canvas.paste(resized.convert('RGB'), (x, y))
    if bottom_caption:
        d = ImageDraw.Draw(canvas)
        fnt = ImageFont.truetype(str(FONT_BOLD), 24)
        tw = d.textlength(bottom_caption, font=fnt)
        d.text(((size[0] - tw) / 2, size[1] - 52), bottom_caption, fill=MUTED, font=fnt)
    return canvas


def write_pricing():
    reels = Image.open(ORIG / 'pricing-plans-reels.webp').convert('RGB')
    feed = Image.open(ORIG / 'pricing-plans-feed.webp').convert('RGB')
    dest = PACK / '03-pricing-plans' / 'carousel'
    src_dir = PACK / '03-pricing-plans' / 'originals'
    src_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ORIG / 'pricing-plans-reels.webp', src_dir / 'pricing-plans-reels.webp')
    shutil.copy2(ORIG / 'pricing-plans-feed.webp', src_dir / 'pricing-plans-feed.webp')
    for name in ('01-cover', '02-prices', '03-trial'):
        save_jpg(reels, dest / f'{name}-reels.jpg')
        save_jpg(reels, dest / f'{name}-stories.jpg')
        save_jpg(feed, dest / f'{name}-feed.jpg')


def write_bark():
    shot = Image.open(ORIG / 'shagbark-result.webp')
    dest = PACK / '07-better-scan-results'
    src_dir = dest / 'tips-updates' / 'originals'
    src_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ORIG / 'shagbark-result.webp', src_dir / 'shagbark-result.webp')
    en = 'Example AI result — not confirmed'
    sv = 'Exempel på AI-resultat — inte bekräftat'
    reels_en = fit(shot, (W, H), en)
    feed_en = fit(shot, (W, FEED_H), en)
    reels_sv = fit(shot, (W, H), sv)
    feed_sv = fit(shot, (W, FEED_H), sv)
    targets_en = [
        dest / 'carousel' / '06-bark-example',
        dest / 'tips-updates' / 'en' / 'bark-example',
    ]
    for stem in targets_en:
        save_jpg(reels_en, Path(str(stem) + '-reels.jpg'))
        save_jpg(reels_en, Path(str(stem) + '-stories.jpg'))
        save_jpg(feed_en, Path(str(stem) + '-feed.jpg'))
    sv_stem = dest / 'tips-updates' / 'sv' / 'bark-example'
    save_jpg(reels_sv, Path(str(sv_stem) + '-reels.jpg'))
    save_jpg(reels_sv, Path(str(sv_stem) + '-stories.jpg'))
    save_jpg(feed_sv, Path(str(sv_stem) + '-feed.jpg'))
    (dest / 'tips-updates' / 'CREDITS.txt').write_text(
        'Example AI result — not a confirmed identification.\n'
        'The screenshot is the in-app Nature scan result for Shagbark hickory (Carya ovata).\n'
        'Source & license stay visible on the card. Extra reference credits shown in the screenshot:\n'
        '- Sandy Wolkenberg, CC BY · Source · iNaturalist\n'
        '- Andrew Murray, CC BY · Source · iNaturalist\n'
        '- Jim Bowhay, CC0 1.0 · Source · iNaturalist\n'
        '- aarongunnar, CC BY · Source · iNaturalist\n',
        encoding='utf-8',
    )


def main():
    write_pricing()
    write_bark()
    import sys
    sys.path.insert(0, str(ROOT / 'docs/marketing-pack'))
    from patch_sprint import rewrite_gallery_and_zip
    rewrite_gallery_and_zip()
    print('applied originals')


if __name__ == '__main__':
    main()
