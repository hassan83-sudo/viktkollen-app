#!/usr/bin/env python3
"""Build How-to-scan social videos from the in-app Scan & Get Info recording stills.

Outputs Instagram/Facebook Reels (1080×1920) and feed (1080×1350). Review only.
"""
from __future__ import annotations

import math
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
OUT = HERE / 'assets' / '09-how-to-scan'
GUIDE = ROOT / 'public/guides/launch'
FONT_REG = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
FONT_BOLD = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
W, H = 1080, 1920
FEED_H = 1350
BG = (11, 8, 32)
PURPLE = (124, 92, 255)
WHITE = (248, 248, 255)
MUTED = (186, 184, 210)
ACCENT = (93, 211, 158)
FPS = 15
SCENE_FRAMES = 36  # 2.4 s


def font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size)


def wrap(draw, text, fnt, max_width):
    words = text.split()
    lines, current = [], ''
    for word in words:
        trial = word if not current else f'{current} {word}'
        if draw.textlength(trial, font=fnt) <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines or ['']


def daisy() -> Image.Image:
    return Image.open(GUIDE / 'scan-get-info-step-3.webp').convert('RGB').crop((214, 488, 866, 1488))


def rounded_paste(base, photo, box, radius=40):
    x0, y0, x1, y1 = box
    tw, th = x1 - x0, y1 - y0
    scale = max(tw / photo.width, th / photo.height)
    nw, nh = max(1, int(photo.width * scale)), max(1, int(photo.height * scale))
    resized = photo.resize((nw, nh), Image.Resampling.LANCZOS)
    fitted = Image.new('RGB', (tw, th), BG)
    fitted.paste(resized, ((tw - nw) // 2, (th - nh) // 2))
    mask = Image.new('L', (tw, th), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, tw - 1, th - 1), radius=radius, fill=255)
    base.paste(fitted, (x0, y0), mask)


def chrome(kicker, number, title, subtitle, footer):
    im = Image.new('RGB', (W, H), BG)
    draw = ImageDraw.Draw(im)
    kicker_f, num_f = font(FONT_REG, 28), font(FONT_BOLD, 32)
    title_f, sub_f, foot_f = font(FONT_BOLD, 56), font(FONT_REG, 32), font(FONT_REG, 32)
    y = 70
    draw.rectangle((W // 2 - 90, 46, W // 2 + 90, 54), fill=PURPLE)
    draw.text(((W - draw.textlength(kicker, font=kicker_f)) / 2, y), kicker, fill=MUTED, font=kicker_f)
    y += 50
    badge = 64
    bx = (W - badge) / 2
    draw.ellipse((bx, y, bx + badge, y + badge), fill=PURPLE)
    draw.text((bx + (badge - draw.textlength(number, font=num_f)) / 2, y + 12), number, fill=WHITE, font=num_f)
    y += badge + 18
    for line in wrap(draw, title, title_f, 980):
        draw.text(((W - draw.textlength(line, font=title_f)) / 2, y), line, fill=WHITE, font=title_f)
        y += 66
    for line in wrap(draw, subtitle, sub_f, 980):
        draw.text(((W - draw.textlength(line, font=sub_f)) / 2, y), line, fill=MUTED, font=sub_f)
        y += 40
    top = y + 16
    bottom = H - 200
    for i, line in enumerate(wrap(draw, footer, foot_f, 980)):
        draw.text(((W - draw.textlength(line, font=foot_f)) / 2, H - 160 + i * 40), line, fill=WHITE, font=foot_f)
    draw.rectangle((W // 2 - 90, H - 48, W // 2 + 90, H - 40), fill=PURPLE)
    return im, top, bottom


def use_photo_frame(lang: str) -> Image.Image:
    copy = {
        'en': ('How to scan', '5', 'Use Photo', 'Confirm the photo', 'Tap Use Photo. Other phones may say OK or Done.'),
        'sv': ('Så skannar du', '5', 'Use Photo', 'Bekräfta fotot', 'Tryck på Use Photo. Andra telefoner kan visa OK eller Klar.'),
    }
    kicker, number, title, subtitle, footer = copy[lang]
    im, top, bottom = chrome(kicker, number, title, subtitle, footer)
    draw = ImageDraw.Draw(im)
    box = (80, top, W - 80, bottom)
    rounded_paste(im, daisy(), box)
    y1 = box[3] - 20
    y0 = y1 - 110
    draw.rounded_rectangle((box[0] + 20, y0, box[2] - 20, y1), radius=24, fill=(20, 16, 40))
    use_label, retake = 'Use Photo', 'Retake' if lang == 'en' else 'Ta om'
    bold_f, body_f = font(FONT_BOLD, 34), font(FONT_REG, 32)
    draw.text((box[0] + 50, y0 + 34), retake, fill=MUTED, font=body_f)
    ux = box[2] - 50 - int(draw.textlength(use_label, font=bold_f))
    draw.rounded_rectangle((ux - 20, y0 + 16, box[2] - 36, y1 - 16), outline=PURPLE, width=5)
    draw.text((ux, y0 + 34), use_label, fill=WHITE, font=bold_f)
    return im, ((ux + box[2] - 36) // 2, y0 - 36)


def identifying_frame(lang: str) -> Image.Image:
    copy = {
        'en': ('How to scan', '6', 'Identifying', 'Loading indicator', 'Wait while the photo is analysed.'),
        'sv': ('Så skannar du', '6', 'Identifierar', 'Laddningsindikator', 'Vänta medan fotot analyseras.'),
    }
    kicker, number, title, subtitle, footer = copy[lang]
    im, top, bottom = chrome(kicker, number, title, subtitle, footer)
    box = (80, top, W - 80, bottom)
    rounded_paste(im, daisy(), box)
    overlay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rounded_rectangle(box, radius=40, fill=(11, 8, 32, 150))
    im = Image.alpha_composite(im.convert('RGBA'), overlay).convert('RGB')
    draw = ImageDraw.Draw(im)
    cx, cy = W // 2, (box[1] + box[3]) // 2 - 30
    label = 'Identifying' if lang == 'en' else 'Identifierar'
    hint = 'Usually takes up to 5 seconds.' if lang == 'en' else 'Tar oftast upp till 5 sekunder.'
    lf, hf = font(FONT_BOLD, 40), font(FONT_REG, 28)
    draw.text(((W - draw.textlength(label, font=lf)) / 2, cy + 70), label, fill=WHITE, font=lf)
    draw.text(((W - draw.textlength(hint, font=hf)) / 2, cy + 124), hint, fill=MUTED, font=hf)
    return im, (cx, cy)


def pulse_overlay(base: Image.Image, tap: tuple[int, int] | None, frame_i: int, spinner: bool = False) -> Image.Image:
    im = base.convert('RGBA')
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    t = (frame_i % SCENE_FRAMES) / SCENE_FRAMES
    if tap:
        x, y = tap
        r = 34 + int(16 * (0.5 + 0.5 * math.sin(t * math.pi * 2)))
        a = 90 + int(90 * (0.5 + 0.5 * math.sin(t * math.pi * 2)))
        d.ellipse((x - r - 18, y - r - 18, x + r + 18, y + r + 18), outline=(248, 248, 255, a), width=6)
        d.ellipse((x - r, y - r, x + r, y + r), outline=(124, 92, 255, min(255, a + 40)), width=8)
        d.polygon([(x, y - r - 70), (x - 26, y - r - 22), (x + 26, y - r - 22)], fill=(124, 92, 255, 230))
        bounce = int(10 * math.sin(t * math.pi * 2))
        d.rectangle((x - 9, y - r - 24, x + 9, y - r - 24 + 50 + bounce), fill=(124, 92, 255, 230))
    if spinner:
        x, y = tap or (W // 2, H // 2)
        start = int(t * 360)
        d.ellipse((x - 48, y - 48, x + 48, y + 48), outline=(124, 92, 255, 220), width=10)
        d.arc((x - 48, y - 48, x + 48, y + 48), start=start, end=start + 240, fill=(*ACCENT, 255), width=10)
    return Image.alpha_composite(im, ov).convert('RGB')


def encode(frames_dir: Path, dest: Path, height: int) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    vf = f'scale=1080:{height}:force_original_aspect_ratio=increase,crop=1080:{height},format=yuv420p'
    subprocess.run(
        [
            'ffmpeg', '-y', '-framerate', str(FPS), '-i', str(frames_dir / 'f%04d.png'),
            '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22',
            '-movflags', '+faststart', str(dest),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def scenes(lang: str):
    home = Image.open(GUIDE / 'scan-get-info-step-1.webp').convert('RGB')
    tap = Image.open(GUIDE / 'scan-get-info-step-2.webp').convert('RGB')
    point = Image.open(GUIDE / 'scan-get-info-step-3.webp').convert('RGB')
    photo = Image.open(GUIDE / 'scan-get-info-step-4.webp').convert('RGB')
    result = Image.open(GUIDE / 'scan-get-info-step-5.webp').convert('RGB')
    again = Image.open(GUIDE / 'scan-get-info-step-6.webp').convert('RGB')
    use_im, use_tap = use_photo_frame(lang)
    id_im, id_tap = identifying_frame(lang)
    return [
        (home, (540, 1420), False),
        (tap, (540, 1280), False),
        (point, (540, 1280), False),
        (photo, (540, 1280), False),
        (use_im, use_tap, False),
        (id_im, id_tap, True),
        (result, None, False),
        (again, (540, 1450), False),
    ]


def build_lang(lang: str) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        n = 0
        for still, tap, spinner in scenes(lang):
            for i in range(SCENE_FRAMES):
                n += 1
                pulse_overlay(still, tap, i, spinner=spinner).save(tmp_path / f'f{n:04d}.png')
        encode(tmp_path, OUT / f'how-to-scan-{lang}-reels.mp4', H)
        encode(tmp_path, OUT / f'how-to-scan-{lang}-feed.mp4', FEED_H)
    print(f'Wrote {lang} videos')


def main() -> None:
    build_lang('en')
    build_lang('sv')
    print(f'Videos in {OUT}')


if __name__ == '__main__':
    main()
