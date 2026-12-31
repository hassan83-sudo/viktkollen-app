#!/usr/bin/env python3
"""Assemble the English InfoOnTheGo marketing review pack. No app changes."""
from __future__ import annotations

import html
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path('/workspace')
GUIDES = ROOT / 'public/guides'
LAUNCH = GUIDES / 'launch'
CAMERA = GUIDES / 'camera'
PACK = Path('/opt/cursor/artifacts/infoonthego-marketing-en')
ZIP_PATH = Path('/opt/cursor/artifacts/InfoOnTheGo-marketing-en.zip')
HOW = Path('/tmp/how-to-scan-out')
COPY = (ROOT / 'docs/marketing-pack/COPY-en.md').read_text(encoding='utf-8')

W, H, FEED_H = 1080, 1920, 1350
BG, PURPLE, WHITE, MUTED, ACCENT = (11, 8, 32), (124, 92, 255), (248, 248, 255), (186, 184, 210), (93, 211, 158)
FONT_REG = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
FONT_BOLD = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
ICON = ROOT / 'brand/infoonthego-icon-1024.png'


def font(path: Path, size: int):
    return ImageFont.truetype(str(path), size)


def wrap(draw, text, fnt, max_w):
    words, lines, cur = text.split(), [], ''
    for w in words:
        trial = w if not cur else f'{cur} {w}'
        if draw.textlength(trial, font=fnt) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or ['']


def letterbox_feed(im: Image.Image) -> Image.Image:
    im = im.convert('RGB')
    if im.size == (W, FEED_H):
        return im
    canvas = Image.new('RGB', (W, FEED_H), BG)
    scale = min(W / im.width, FEED_H / im.height)
    nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas.paste(resized, ((W - nw) // 2, (FEED_H - nh) // 2))
    return canvas


def to_reels(im: Image.Image) -> Image.Image:
    im = im.convert('RGB')
    if im.size == (W, H):
        return im
    canvas = Image.new('RGB', (W, H), BG)
    scale = min(W / im.width, H / im.height)
    nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas.paste(resized, ((W - nw) // 2, (H - nh) // 2))
    return canvas


def save_jpg(im: Image.Image, dest: Path):
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.convert('RGB').save(dest, 'JPEG', quality=90, optimize=True)


def ffmpeg_letterbox(src: Path, dest: Path, height: int):
    dest.parent.mkdir(parents=True, exist_ok=True)
    vf = f'scale=1080:{height}:force_original_aspect_ratio=decrease,pad=1080:{height}:(ow-iw)/2:(oh-ih)/2:color=0x0b0820,format=yuv420p'
    subprocess.run(
        ['ffmpeg', '-y', '-i', str(src), '-vf', vf, '-an', '-c:v', 'libx264', '-crf', '21', '-movflags', '+faststart', str(dest)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def ffmpeg_reels(src: Path, dest: Path):
    dest.parent.mkdir(parents=True, exist_ok=True)
    vf = 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x0b0820,format=yuv420p'
    subprocess.run(
        ['ffmpeg', '-y', '-i', str(src), '-vf', vf, '-an', '-c:v', 'libx264', '-crf', '21', '-movflags', '+faststart', str(dest)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def parse_copy():
    out = {}
    for part in re.split(r'\n## ', COPY)[1:]:
        title, _, body = part.partition('\n')
        ig = re.search(r'### Instagram\s*\n+(.*?)(?=\n### |\n---|\Z)', body, re.S)
        fb = re.search(r'### Facebook\s*\n+(.*?)(?=\n---|\Z)', body, re.S)
        key = title.strip().lower()
        out[key] = {
            'title': title.strip(),
            'instagram': ig.group(1).strip() if ig else '',
            'facebook': fb.group(1).strip() if fb else '',
        }
    return out


def branded(title: str, subtitle: str, body: list[str], dest: Path):
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    y = 80
    if ICON.exists():
        icon = Image.open(ICON).convert('RGBA')
        icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
        im.paste(icon, ((W - icon.width) // 2, y), icon)
        y += icon.height + 24
    tf, sf, bf = font(FONT_BOLD, 52), font(FONT_REG, 32), font(FONT_REG, 34)
    for line in wrap(d, title, tf, 920):
        d.text(((W - d.textlength(line, font=tf)) / 2, y), line, fill=WHITE, font=tf)
        y += 62
    y += 8
    for line in wrap(d, subtitle, sf, 920):
        d.text(((W - d.textlength(line, font=sf)) / 2, y), line, fill=ACCENT, font=sf)
        y += 42
    y += 36
    for para in body:
        for line in wrap(d, para, bf, 900):
            d.text((90, y), line, fill=MUTED, font=bf)
            y += 46
        y += 18
    d.rectangle((W // 2 - 80, H - 48, W // 2 + 80, H - 40), fill=PURPLE)
    save_jpg(im, dest)
    save_jpg(letterbox_feed(im), dest.with_name(dest.stem.replace('-reels', '-feed') if dest.stem.endswith('-reels') else dest.stem + '-feed').with_suffix('.jpg') if False else dest)


def translate_meal_scan(src: Path) -> Image.Image:
    """English overlay on the Swedish meal-scan promo art (pack only)."""
    im = Image.open(src).convert('RGBA')
    w, h = im.size
    d = ImageDraw.Draw(im)
    # Cover Swedish title + subtitle inside the glass panel
    panel = (int(w * 0.26), int(h * 0.028), int(w * 0.985), int(h * 0.175))
    d.rounded_rectangle(panel, radius=32, fill=(92, 24, 158, 250))
    tf, sf = font(FONT_BOLD, max(30, int(w * 0.05))), font(FONT_REG, max(18, int(w * 0.026)))
    d.text((panel[0] + 22, panel[1] + 18), 'Food scanning', fill=(255, 255, 255, 255), font=tf)
    d.text((panel[0] + 22, panel[1] + 18 + int(w * 0.055)), 'Scan the meal and estimate nutrition', fill=(230, 220, 255, 255), font=sf)
    # Cover the whole kcal legend (Protein / Kolhydrater / Fett)
    legend = (int(w * 0.52), int(h * 0.162), int(w * 0.99), int(h * 0.345))
    d.rounded_rectangle(legend, radius=22, fill=(36, 12, 78, 252))
    lf = font(FONT_BOLD, max(18, int(w * 0.026)))
    d.text((legend[0] + 22, legend[1] + 16), '512 kcal', fill=(255, 255, 255, 255), font=font(FONT_BOLD, max(22, int(w * 0.032))))
    d.text((legend[0] + 22, legend[1] + 16 + int(h * 0.032)), 'Protein  42g', fill=(255, 120, 160, 255), font=lf)
    d.text((legend[0] + 22, legend[1] + 16 + int(h * 0.055)), 'Carbs  45g', fill=(80, 220, 200, 255), font=lf)
    d.text((legend[0] + 22, legend[1] + 16 + int(h * 0.078)), 'Fat  18g', fill=(190, 140, 255, 255), font=lf)
    return im.convert('RGB')


def pricing_table_slide() -> Image.Image:
    """In-app Tips Pricing & Plans table (public prices)."""
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    y = 90
    if ICON.exists():
        icon = Image.open(ICON).convert('RGBA')
        icon.thumbnail((88, 88), Image.Resampling.LANCZOS)
        im.paste(icon, ((W - icon.width) // 2, y), icon)
        y += icon.height + 24
    tf, sf, hf, bf = font(FONT_BOLD, 48), font(FONT_REG, 28), font(FONT_BOLD, 26), font(FONT_BOLD, 34)
    d.text(((W - d.textlength('Pricing & Plans', font=tf)) / 2, y), 'Pricing & Plans', fill=WHITE, font=tf)
    y += 58
    d.text(((W - d.textlength('Prices, scans and the free trial', font=sf)) / 2, y), 'Prices, scans and the free trial', fill=ACCENT, font=sf)
    y += 70
    table = (70, y, W - 70, y + 520)
    d.rounded_rectangle(table, radius=28, fill=(18, 22, 48), outline=(79, 195, 232), width=4)
    headers = ['Price (SEK)', 'Scans', 'Period']
    rows = [
        ('12 SEK', '150', '30 days'),
        ('19 SEK', '250', '30 days'),
        ('29 SEK', '400', '30 days'),
        ('39 SEK', '550', '30 days'),
        ('49 SEK', '700', '30 days'),
    ]
    col_x = [table[0] + 36, table[0] + 360, table[0] + 620]
    hy = table[1] + 28
    for i, htxt in enumerate(headers):
        d.text((col_x[i], hy), htxt, fill=MUTED, font=hf)
    yy = hy + 56
    for price, scans, days in rows:
        d.line((table[0] + 24, yy - 12, table[2] - 24, yy - 12), fill=(79, 195, 232, 80), width=1)
        d.text((col_x[0], yy), price, fill=WHITE, font=bf)
        d.text((col_x[1], yy), scans, fill=WHITE, font=bf)
        d.text((col_x[2], yy), days, fill=WHITE, font=bf)
        yy += 78
    y = table[3] + 48
    d.text((90, y), 'Free trial', fill=ACCENT, font=font(FONT_BOLD, 32))
    y += 48
    for line in wrap(d, '5 free scans within 30 days. No payment details required. No automatic charges.', font(FONT_REG, 30), 900):
        d.text((90, y), line, fill=MUTED, font=font(FONT_REG, 30))
        y += 40
    y += 16
    d.text((90, y), 'Payments are processed by SumUp.', fill=MUTED, font=font(FONT_REG, 28))
    d.rectangle((W // 2 - 80, H - 48, W // 2 + 80, H - 40), fill=PURPLE)
    return im


def bark_result_card(lang: str = 'en') -> Image.Image:
    """Example AI result for bark ID. Not presented as confirmed."""
    your = Path('/tmp/shagbark/your-photo.jpg')
    ref = Path('/tmp/shagbark/reference.jpg')
    im = Image.new('RGB', (W, H), (16, 12, 36))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, W, 88), fill=(8, 8, 12))
    d.rounded_rectangle((W * 0.32, 18, W * 0.68, 62), radius=22, fill=(0, 0, 0))
    d.ellipse((W * 0.62, 28, W * 0.62 + 22, 50), fill=(48, 209, 88))
    d.text((28, 28), '10:53', fill=WHITE, font=font(FONT_BOLD, 28))
    d.text((36, 108), 'Nature scan', fill=WHITE, font=font(FONT_BOLD, 28))
    d.text((W - 140, 108), 'Close', fill=MUTED, font=font(FONT_REG, 26))
    card = (36, 160, W - 36, H - 40)
    d.rounded_rectangle(card, radius=32, fill=(28, 20, 64))
    d.text((60, 184), 'Shagbark hickory', fill=(255, 140, 64), font=font(FONT_BOLD, 48))
    d.text((60, 244), 'Carya ovata', fill=MUTED, font=font(FONT_REG, 30))
    banner = (60, 292, W - 60, 360)
    d.rounded_rectangle(banner, radius=14, fill=(72, 32, 24))
    note = 'Example AI result — not confirmed' if lang == 'en' else 'Exempel på AI-resultat — inte bekräftat'
    nf = font(FONT_BOLD, 26)
    d.text(((W - d.textlength(note, font=nf)) / 2, 310), note, fill=(255, 196, 160), font=nf)
    left, right = (60, 384, 500, 780), (540, 384, 1020, 780)
    d.rounded_rectangle(left, radius=18, fill=(20, 14, 48))
    d.rounded_rectangle(right, radius=18, fill=(20, 14, 48))
    cap = font(FONT_BOLD, 22)
    d.text((80, 400), 'Your photo' if lang == 'en' else 'Din bild', fill=WHITE, font=cap)
    d.text((560, 400), 'Reference images' if lang == 'en' else 'Referensbilder', fill=WHITE, font=cap)
    def thumb(path: Path, box):
        if not path.exists():
            return
        pic = Image.open(path).convert('RGB')
        tw, th = box[2] - box[0], box[3] - box[1]
        scale = max(tw / pic.width, th / pic.height)
        pic = pic.resize((int(pic.width * scale), int(pic.height * scale)), Image.Resampling.LANCZOS)
        cx = max(0, (pic.width - tw) // 2)
        cy = max(0, (pic.height - th) // 2)
        pic = pic.crop((cx, cy, cx + tw, cy + th))
        im.paste(pic, box)
    thumb(your, (80, 436, 480, 736))
    thumb(ref, (560, 436, 1000, 700))
    credit = 'Source & license · Famartin · CC BY-SA 4.0 · Wikimedia Commons'
    d.text((560, 710), credit[:42], fill=(170, 190, 255), font=font(FONT_REG, 18))
    d.text((560, 734), credit[42:], fill=(170, 190, 255), font=font(FONT_REG, 18))
    d.rounded_rectangle((60, 808, W - 60, 888), radius=16, fill=(22, 16, 56), outline=(90, 70, 160), width=2)
    d.text((86, 832), 'Was this identification correct?' if lang == 'en' else 'Var identifieringen korrekt?', fill=WHITE, font=font(FONT_BOLD, 26))
    d.rounded_rectangle((60, 908, W - 60, 988), radius=18, fill=(55, 110, 255))
    again = 'Scan again' if lang == 'en' else 'Skanna igen'
    d.text(((W - d.textlength(again, font=font(FONT_BOLD, 32))) / 2, 928), again, fill=WHITE, font=font(FONT_BOLD, 32))
    warn = 'AI-generated results may be incorrect. For informational and educational purposes only.' if lang == 'en' else 'AI-genererade resultat kan vara felaktiga. Endast information och utbildning.'
    wy = 1016
    for line in wrap(d, warn, font(FONT_REG, 24), 960):
        d.text((60, wy), line, fill=(255, 120, 120), font=font(FONT_REG, 24))
        wy += 32
    about_t = 'About' if lang == 'en' else 'Om'
    about = (
        'Peeling plates of bark on the trunk. This card is an example of an AI-generated identification, not a verified determination.'
        if lang == 'en' else
        'Avflagande barkplattor på stammen. Kortet är ett exempel på en AI-genererad identifiering, inte en verifierad bestämning.'
    )
    d.text((60, wy + 16), about_t, fill=(160, 140, 255), font=font(FONT_BOLD, 28))
    wy += 56
    for line in wrap(d, about, font(FONT_REG, 26), 960):
        d.text((60, wy), line, fill=MUTED, font=font(FONT_REG, 26))
        wy += 34
    src_line = 'Reference: Famartin, CC BY-SA 4.0, Wikimedia Commons'
    d.text((60, H - 72), src_line, fill=MUTED, font=font(FONT_REG, 20))
    return im


def bark_tip_slide(lang: str = 'en') -> Image.Image:
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    y = 70
    d.rectangle((W // 2 - 80, 48, W // 2 + 80, 56), fill=PURPLE)
    kicker = 'Get better scan results' if lang == 'en' else 'Bättre skanningsresultat'
    title = 'No leaves? Try scanning the tree bark!' if lang == 'en' else 'Inga löv? Testa att skanna trädstammen!'
    kf, tf, bf = font(FONT_REG, 26), font(FONT_BOLD, 42), font(FONT_REG, 32)
    d.text(((W - d.textlength(kicker, font=kf)) / 2, y), kicker, fill=MUTED, font=kf)
    y += 50
    bx = (W - 56) / 2
    d.ellipse((bx, y, bx + 56, y + 56), fill=PURPLE)
    d.text((bx + (56 - d.textlength('5', font=font(FONT_BOLD, 30))) / 2, y + 10), '5', fill=WHITE, font=font(FONT_BOLD, 30))
    y += 78
    for line in wrap(d, title, tf, 960):
        d.text(((W - d.textlength(line, font=tf)) / 2, y), line, fill=WHITE, font=tf)
        y += 52
    y += 16
    paras = (
        [
            'Take a clear photo of the tree trunk and its bark. InfoOnTheGo can help identify many trees, even without leaves.',
            'For better results, try scanning the leaves, branches, buds or fruit when available.',
            'AI identification may not always be accurate.',
        ]
        if lang == 'en'
        else [
            'Ta en tydlig bild av stammen och barken. InfoOnTheGo kan hjälpa till att identifiera många träd, även utan löv.',
            'För bättre resultat, testa att skanna löv, grenar, knoppar eller frukt när det finns.',
            'AI-identifiering är inte alltid korrekt.',
        ]
    )
    for para in paras:
        for line in wrap(d, para, bf, 920):
            d.text((80, y), line, fill=MUTED, font=bf)
            y += 42
        y += 18
    d.rectangle((W // 2 - 80, H - 48, W // 2 + 80, H - 40), fill=PURPLE)
    return im


def write_text_slide(dest_reels: Path, title: str, subtitle: str, body: list[str]):
    dest_reels.parent.mkdir(parents=True, exist_ok=True)
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    y = 90
    if ICON.exists():
        icon = Image.open(ICON).convert('RGBA')
        icon.thumbnail((88, 88), Image.Resampling.LANCZOS)
        im.paste(icon, ((W - icon.width) // 2, y), icon)
        y += icon.height + 28
    tf, sf, bf = font(FONT_BOLD, 50), font(FONT_REG, 30), font(FONT_REG, 34)
    for line in wrap(d, title, tf, 920):
        d.text(((W - d.textlength(line, font=tf)) / 2, y), line, fill=WHITE, font=tf)
        y += 60
    for line in wrap(d, subtitle, sf, 920):
        d.text(((W - d.textlength(line, font=sf)) / 2, y), line, fill=ACCENT, font=sf)
        y += 40
    y += 40
    for para in body:
        for line in wrap(d, para, bf, 900):
            d.text((90, y), line, fill=MUTED, font=bf)
            y += 46
        y += 16
    d.rectangle((W // 2 - 80, H - 48, W // 2 + 80, H - 40), fill=PURPLE)
    save_jpg(im, dest_reels)
    save_jpg(im, dest_reels.parent / dest_reels.name.replace('-reels.jpg', '-stories.jpg'))
    save_jpg(letterbox_feed(im), dest_reels.parent / dest_reels.name.replace('-reels.jpg', '-feed.jpg'))


def export_steps(src_glob_prefix: Path, count: int, dest: Path, start=1):
    dest.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(start, start + count):
        src = Path(str(src_glob_prefix).format(i=i))
        im = Image.open(src).convert('RGB')
        reels = dest / f'{i:02d}-reels.jpg'
        feed = dest / f'{i:02d}-feed.jpg'
        save_jpg(to_reels(im), reels)
        save_jpg(to_reels(im), dest / f'{i:02d}-stories.jpg')
        save_jpg(letterbox_feed(im), feed)
        files.append(reels)
    return files


def write_captions(folder: Path, block: dict):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'instagram.txt').write_text(block['instagram'] + '\n', encoding='utf-8')
    (folder / 'facebook.txt').write_text(block['facebook'] + '\n', encoding='utf-8')


def outline_arrow(draw, box, from_above=True):
    """Outline a control and point an arrow at it (tip on the control)."""
    draw.rounded_rectangle(box, radius=18, outline=PURPLE, width=6)
    x = (box[0] + box[2]) // 2
    if from_above:
        tip_y = box[1] - 8
        draw.polygon([(x, tip_y), (x - 26, tip_y - 48), (x + 26, tip_y - 48)], fill=PURPLE)
        draw.rectangle((x - 8, tip_y - 70, x + 8, tip_y - 44), fill=PURPLE)
    else:
        tip_y = box[3] + 8
        draw.polygon([(x, tip_y), (x - 26, tip_y + 48), (x + 26, tip_y + 48)], fill=PURPLE)
        draw.rectangle((x - 8, tip_y + 44, x + 8, tip_y + 70), fill=PURPLE)


def save_formats(im: Image.Image, dest_stem: Path):
    dest_stem.parent.mkdir(parents=True, exist_ok=True)
    reels = dest_stem.with_name(dest_stem.name + '-reels.jpg')
    save_jpg(to_reels(im) if im.size != (W, H) else im, reels)
    save_jpg(to_reels(im) if im.size != (W, H) else im, dest_stem.with_name(dest_stem.name + '-stories.jpg'))
    save_jpg(letterbox_feed(im), dest_stem.with_name(dest_stem.name + '-feed.jpg'))


def ai_feedback_slides(dest: Path):
    """Current in-app feedback: collapsed toggle + two-column choices."""
    dest.mkdir(parents=True, exist_ok=True)
    pineapple = None
    for cand in [
        HOW / 'carousel' / '05-result-references-reels.jpg',
        PACK / '04-how-to-scan' / 'carousel' / '05-result-references-reels.jpg',
    ]:
        if cand.exists():
            pineapple = Image.open(cand).convert('RGB')
            break

    def chrome(kicker, number, title, footer):
        im = Image.new('RGB', (W, H), BG)
        d = ImageDraw.Draw(im)
        y = 70
        d.rectangle((W // 2 - 80, 48, W // 2 + 80, 56), fill=PURPLE)
        kf, nf, tf, ff = font(FONT_REG, 26), font(FONT_BOLD, 30), font(FONT_BOLD, 48), font(FONT_REG, 30)
        d.text(((W - d.textlength(kicker, font=kf)) / 2, y), kicker, fill=MUTED, font=kf)
        y += 44
        bx = (W - 56) / 2
        d.ellipse((bx, y, bx + 56, y + 56), fill=PURPLE)
        d.text((bx + (56 - d.textlength(str(number), font=nf)) / 2, y + 10), str(number), fill=WHITE, font=nf)
        y += 70
        for line in wrap(d, title, tf, 960):
            d.text(((W - d.textlength(line, font=tf)) / 2, y), line, fill=WHITE, font=tf)
            y += 58
        for i, line in enumerate(wrap(d, footer, ff, 960)):
            d.text(((W - d.textlength(line, font=ff)) / 2, H - 140 + i * 36), line, fill=WHITE, font=ff)
        d.rectangle((W // 2 - 80, H - 44, W // 2 + 80, H - 36), fill=PURPLE)
        return im, y + 10

    def card_panel(im, top):
        d = ImageDraw.Draw(im)
        box = (70, top, W - 70, H - 180)
        d.rounded_rectangle(box, radius=36, outline=PURPLE, width=6)
        return box

    # 1: full result screenshot; outline the real toggle (not Scan again)
    if pineapple:
        im = pineapple.resize((W, H), Image.Resampling.LANCZOS).convert('RGB')
    else:
        im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((40, 36, W - 40, 150), radius=20, fill=(11, 8, 32, 230))
    kf, nf, tf = font(FONT_REG, 22), font(FONT_BOLD, 26), font(FONT_BOLD, 34)
    d.text(((W - d.textlength('AI accuracy & feedback · 1', font=kf)) / 2, 48), 'AI accuracy & feedback · 1', fill=MUTED, font=kf)
    d.text(((W - d.textlength('Open the feedback question', font=tf)) / 2, 82), 'Open the feedback question', fill=WHITE, font=tf)
    toggle = (70, 988, 1010, 1072)
    outline_arrow(d, toggle, from_above=True)
    save_formats(im, dest / '01-open-toggle')

    # 2 two-column choices — arrow from above onto No, incorrect
    im, top = chrome('AI accuracy & feedback', 2, 'Choose an answer', 'Tap No, incorrect — or another option.')
    box = card_panel(im, top)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((box[0] + 20, box[1] + 24, box[2] - 20, box[1] + 88), radius=14, fill=(26, 18, 63))
    d.text((box[0] + 40, box[1] + 42), 'Was this identification correct?  ⌃', fill=WHITE, font=font(FONT_BOLD, 26))
    choices = ['Yes, correct', 'No, incorrect', 'Not sure', 'Could not identify', 'Other issue']
    y = box[1] + 130
    hit = None
    for i, label in enumerate(choices):
        col = i % 2
        row = i // 2
        if label == 'Other issue':
            x0, x1 = box[0] + 24, box[2] - 24
        else:
            mid = (box[0] + box[2]) // 2
            x0 = box[0] + 24 if col == 0 else mid + 8
            x1 = mid - 8 if col == 0 else box[2] - 24
        yy = y + row * 96
        fill = (107, 58, 214) if label == 'No, incorrect' else (34, 22, 79)
        d.rounded_rectangle((x0, yy, x1, yy + 72), radius=14, fill=fill, outline=PURPLE if label == 'No, incorrect' else (34, 22, 79), width=4)
        d.ellipse((x0 + 16, yy + 24, x0 + 40, yy + 48), outline=WHITE, width=3)
        d.text((x0 + 52, yy + 22), label, fill=WHITE, font=font(FONT_REG, 24))
        if label == 'No, incorrect':
            hit = (x0, yy, x1, yy + 72)
    if hit:
        outline_arrow(d, hit, from_above=True)
    save_formats(im, dest / '02-choose-answer')

    # 3 details + submit — arrow from above onto Submit
    im, top = chrome('AI accuracy & feedback', 3, 'Add details, then submit', 'Optional comment. No personal information.')
    box = card_panel(im, top)
    d = ImageDraw.Draw(im)
    d.text((box[0] + 36, box[1] + 36), 'Additional details (optional)', fill=WHITE, font=font(FONT_BOLD, 28))
    ta = (box[0] + 28, box[1] + 84, box[2] - 28, box[1] + 280)
    d.rounded_rectangle(ta, radius=12, fill=(20, 14, 51), outline=PURPLE, width=4)
    d.text((ta[0] + 20, ta[1] + 20), 'Tell us what happened...', fill=MUTED, font=font(FONT_REG, 26))
    d.text((box[0] + 36, box[1] + 300), 'Feedback includes identification details', fill=MUTED, font=font(FONT_REG, 22))
    d.text((box[0] + 36, box[1] + 332), 'and timing, but no photo.', fill=MUTED, font=font(FONT_REG, 22))
    btn = (box[0] + 28, box[1] + 430, box[2] - 28, box[1] + 510)
    d.rounded_rectangle(btn, radius=16, fill=(180, 92, 255))
    d.text(((btn[0] + btn[2]) / 2 - d.textlength('Submit feedback', font=font(FONT_BOLD, 32)) / 2, btn[1] + 22), 'Submit feedback', fill=(18, 6, 43), font=font(FONT_BOLD, 32))
    outline_arrow(d, btn, from_above=True)
    save_formats(im, dest / '03-submit')

    # 4–5 safety cards, sequential numbers (in-app guide still shows 5 and 6)
    four, _ = chrome('AI accuracy & feedback', 4, 'What AI can get wrong', 'Results can be incomplete or missing.')
    d = ImageDraw.Draw(four)
    box = card_panel(four, _)
    d.rounded_rectangle((box[0] + 28, box[1] + 40, box[2] - 28, box[1] + 280), radius=24, outline=PURPLE, width=4)
    d.rounded_rectangle((box[0] + 28, box[1] + 320, box[2] - 28, box[1] + 560), radius=24, outline=PURPLE, width=4)
    bf = font(FONT_BOLD, 32)
    for i, line in enumerate(wrap(d, 'AI may provide incorrect or incomplete information.', bf, 800)):
        d.text(((W - d.textlength(line, font=bf)) / 2, box[1] + 110 + i * 40), line, fill=WHITE, font=bf)
    for i, line in enumerate(wrap(d, 'AI may sometimes be unable to identify a subject.', bf, 800)):
        d.text(((W - d.textlength(line, font=bf)) / 2, box[1] + 390 + i * 40), line, fill=WHITE, font=bf)
    save_formats(four, dest / '04')

    five, top5 = chrome('AI accuracy & feedback', 5, 'Stay safe, then help us improve', 'Feedback helps improve InfoOnTheGo.')
    d = ImageDraw.Draw(five)
    box = card_panel(five, top5)
    d.rounded_rectangle((box[0] + 28, box[1] + 40, box[2] - 28, box[1] + 300), radius=24, outline=PURPLE, width=4)
    d.rounded_rectangle((box[0] + 28, box[1] + 340, box[2] - 28, box[1] + 560), radius=24, outline=PURPLE, width=4)
    for i, line in enumerate(wrap(d, 'Never rely on AI results to determine whether something is safe to eat, touch or handle.', bf, 800)):
        d.text(((W - d.textlength(line, font=bf)) / 2, box[1] + 90 + i * 40), line, fill=WHITE, font=bf)
    for i, line in enumerate(wrap(d, 'Your feedback helps us improve InfoOnTheGo.', bf, 800)):
        d.text(((W - d.textlength(line, font=bf)) / 2, box[1] + 410 + i * 40), line, fill=WHITE, font=bf)
    save_formats(five, dest / '05')


def slideshow(images: list[Path], dest: Path, seconds_each=2.2):
    dest.parent.mkdir(parents=True, exist_ok=True)
    with Path('/tmp/slides.txt') as _:
        pass
    tmp = dest.parent / f'_{dest.stem}_frames'
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir()
    n = 0
    fps = 12
    hold = int(seconds_each * fps)
    for img in images:
        im = Image.open(img).convert('RGB').resize((W, H), Image.Resampling.LANCZOS)
        for _ in range(hold):
            n += 1
            im.save(tmp / f'f{n:05d}.png')
    subprocess.run(
        ['ffmpeg', '-y', '-framerate', str(fps), '-i', str(tmp / 'f%05d.png'),
         '-vf', 'format=yuv420p', '-c:v', 'libx264', '-crf', '21', '-movflags', '+faststart', str(dest)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    shutil.rmtree(tmp)


def copy_topic_videos(src: Path, dest: Path):
    if not src.exists():
        return
    ffmpeg_reels(src, dest / 'video-reels.mp4')
    ffmpeg_reels(src, dest / 'video-stories.mp4')
    ffmpeg_letterbox(src, dest / 'video-feed.mp4', FEED_H)


TOPICS = [
    ('01-create-account', 'Create account', LAUNCH / 'create-account-step-{i}.webp', 8, LAUNCH / 'create-account-video.mp4'),
    ('02-free-trial', 'Free trial', LAUNCH / 'free-trial-step-{i}.webp', 5, LAUNCH / 'free-trial-video.mp4'),
    ('07-better-scan-results', 'Better scan results', LAUNCH / 'better-scan-results-step-{i}.webp', 4, LAUNCH / 'better-scan-results-video.mp4'),
    ('09-install-iphone-ipad', 'Install — iPhone and iPad', GUIDES / 'iphone-ipad-safari-step-{i}.webp', 6, GUIDES / 'iphone-ipad-safari-video.mp4'),
    ('10-install-android', 'Install — Android (Chrome)', GUIDES / 'android-chrome-step-{i}.webp', 5, GUIDES / 'android-chrome-video.mp4'),
    ('11-install-samsung', 'Install — Samsung Internet', GUIDES / 'samsung-internet-step-{i}.webp', 6, GUIDES / 'samsung-internet-video.mp4'),
    ('13-use-without-installation', 'Use without installation', GUIDES / 'use-without-installation-step-{i}.webp', 4, GUIDES / 'use-without-installation-video.mp4'),
]


def main():
    if PACK.exists():
        shutil.rmtree(PACK)
    PACK.mkdir(parents=True)
    copy = parse_copy()

    for folder, title, pattern, count, video in TOPICS:
        dest = PACK / folder
        export_steps(pattern, count, dest / 'carousel')
        copy_topic_videos(video, dest)
        key = title.lower()
        write_captions(dest, copy[key])

    # Tree bark identification — Tips EN/SV + social EN (does not change the in-app guide)
    dest = PACK / '07-better-scan-results'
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

    # computers
    dest = PACK / '12-install-computers'
    dest.mkdir(parents=True)
    n = 1
    for src in [
        GUIDES / 'use-without-installation-step-1.webp',
        *[GUIDES / f'windows-chrome-step-{i}.webp' for i in range(1, 4)],
        *[GUIDES / f'mac-safari-step-{i}.webp' for i in range(1, 4)],
    ]:
        im = Image.open(src).convert('RGB')
        save_formats(im, dest / 'carousel' / f'{n:02d}')
        n += 1
    copy_topic_videos(GUIDES / 'windows-chrome-video.mp4', dest)
    write_captions(dest, copy['install — computers'])

    # how to scan
    dest = PACK / '04-how-to-scan'
    dest.mkdir(parents=True)
    car = dest / 'carousel'
    car.mkdir()
    if HOW.exists():
        for src in sorted((HOW / 'carousel').glob('*')):
            if src.suffix.lower() in {'.jpg', '.webp'}:
                shutil.copy2(src, car / src.name)
        shutil.copy2(HOW / 'how-to-scan-reels.mp4', dest / 'video-reels.mp4')
        shutil.copy2(HOW / 'how-to-scan-stories.mp4', dest / 'video-stories.mp4')
        shutil.copy2(HOW / 'how-to-scan-feed.mp4', dest / 'video-feed.mp4')
    write_captions(dest, copy['how to scan (scan & get info)'])

    # food
    dest = PACK / '05-food-scanning'
    dest.mkdir()
    write_text_slide(dest / 'carousel' / '01-cover-reels.jpg', 'Food scanning', 'Estimate nutrition from a meal photo', ['Open Home and scan a meal you prepared.', 'Use your own photos.'])
    im = Image.open(ROOT / 'public/viktkollen-meal-scan-chicken-rice.webp').convert('RGB')
    save_formats(im, dest / 'carousel' / '02-meal')
    save_formats(translate_meal_scan(ROOT / 'public/viktkollen-meal-scan.png'), dest / 'carousel' / '03-promo-en')
    write_captions(dest, copy['food scanning'])

    # pricing — Tips & Updates public table (same figures as 26 Dec compact plans)
    dest = PACK / '03-pricing-plans'
    dest.mkdir()
    write_text_slide(dest / 'carousel' / '01-cover-reels.jpg', 'Pricing & Plans', '30-day plans · no automatic renewal on one-time payment', [])
    save_formats(pricing_table_slide(), dest / 'carousel' / '02-prices')
    write_text_slide(dest / 'carousel' / '03-trial-reels.jpg', 'Free trial', '5 scans within 30 days', [
        'No payment details required.',
        'No automatic charges.',
        'Payments are processed by SumUp.',
    ])
    write_captions(dest, copy['pricing & plans'])

    # app updates + upload from PR 288 style text slides
    dest = PACK / '14-app-updates'
    dest.mkdir()
    write_text_slide(dest / 'carousel' / '01-cover-reels.jpg', 'How to check for app updates', 'Settings · Check for updates', [
        'Open Settings and tap Check for updates.',
        'If a version is ready, tap Update now or Later.',
        'You do not need an app store for the web app.',
    ])
    write_captions(dest, copy['app updates'])

    dest = PACK / '15-upload-computer'
    dest.mkdir()
    write_text_slide(dest / 'carousel' / '01-cover-reels.jpg', 'Upload photos from a computer', 'Same account · your photos', [
        'Open infoonthego.vercel.app in the computer browser.',
        'Sign in and upload a photo you own or may use.',
    ])
    im = Image.open(GUIDES / 'windows-chrome-step-1.webp').convert('RGB')
    save_formats(im, dest / 'carousel' / '02-open')
    write_captions(dest, copy['upload photos from a computer'])

    # AI feedback current design
    dest = PACK / '08-ai-feedback'
    ai_feedback_slides(dest / 'carousel')
    slides = sorted((dest / 'carousel').glob('*-reels.jpg'))
    slideshow(slides, dest / 'video-reels.mp4')
    ffmpeg_letterbox(dest / 'video-reels.mp4', dest / 'video-feed.mp4', FEED_H)
    shutil.copy2(dest / 'video-reels.mp4', dest / 'video-stories.mp4')
    write_captions(dest, copy['ai feedback'])

    # camera support — reuse, do not regenerate
    support = PACK / 'support-camera'
    support.mkdir()
    (support / 'README.txt').write_text(
        'Camera privacy indicator — support pack\n'
        '36 step images and 12 videos copied from Tips & Updates.\n'
        'Not remade. Devices: iPhone Face ID, iPhone Home button, Samsung Galaxy, other Android.\n'
        'Topics: close/reopen, check indicator, restart.\n',
        encoding='utf-8',
    )
    write_captions(support, copy['camera privacy indicator (support)'])
    for device in ['iphone-face-id', 'iphone-home-button', 'samsung-galaxy', 'android']:
        for topic in ['reopen', 'indicator', 'restart']:
            folder = support / device / topic
            folder.mkdir(parents=True)
            for i in range(1, 4):
                src = CAMERA / f'{device}-{topic}-step-{i}.webp'
                im = Image.open(src).convert('RGB')
                save_formats(im, folder / f'step-{i}')
                shutil.copy2(src, folder / f'step-{i}.webp')
            vsrc = CAMERA / f'{device}-{topic}-video.mp4'
            shutil.copy2(vsrc, folder / 'video.mp4')
            ffmpeg_reels(vsrc, folder / 'video-reels.mp4')
            ffmpeg_letterbox(vsrc, folder / 'video-feed.mp4', FEED_H)

    shutil.copy2(ROOT / 'docs/marketing-pack/COPY-en.md', PACK / 'COPY-en.md')
    shutil.copy2(ROOT / 'docs/marketing-pack/COPY-sv.md', PACK / 'COPY-sv.md')
    (PACK / 'README.txt').write_text(
        'InfoOnTheGo marketing pack — English — review only\n'
        'Do not publish until approved. No app functions were changed.\n\n'
        'Feed images 1080×1350 (*-feed.jpg). Reels/Stories 1080×1920 (*-reels.jpg, video-reels.mp4, video-stories.mp4).\n'
        'How to scan uses the customer pineapple screen recording; red recording indicator removed.\n'
        'Camera guides are copied from Tips & Updates (36 images, 12 videos).\n',
        encoding='utf-8',
    )

    # gallery
    sections = []
    nav = []
    for folder in sorted(p for p in PACK.iterdir() if p.is_dir()):
        nav.append(f'<a href="#{html.escape(folder.name)}">{html.escape(folder.name)}</a>')
        imgs = ''.join(
            f'<a href="{html.escape(p.relative_to(PACK).as_posix())}" download title="{html.escape(p.name)}"><img src="{html.escape(p.relative_to(PACK).as_posix())}" alt="{html.escape(p.name)}"></a>'
            for p in sorted(folder.rglob('*.jpg'))
            if p.suffix.lower() == '.jpg'
        )
        vids = ''.join(
            f'<div><p>{html.escape(p.relative_to(PACK).as_posix())}</p><video controls preload="metadata" src="{html.escape(p.relative_to(PACK).as_posix())}"></video></div>'
            for p in sorted(folder.rglob('*.mp4'))
        )
        ig = folder / 'instagram.txt'
        fb = folder / 'facebook.txt'
        caps = ''
        if ig.exists():
            caps = f'<div class="caps"><pre>{html.escape(ig.read_text())}</pre><pre>{html.escape(fb.read_text() if fb.exists() else "")}</pre></div>'
        sections.append(f'<article id="{html.escape(folder.name)}"><h2>{html.escape(folder.name)}</h2><div class="grid">{imgs}</div>{vids}{caps}</article>')

    # support videos sample
    cam_vids = ''.join(
        f'<div><p>{html.escape(p.parent.parent.name)} / {html.escape(p.parent.name)}</p><video controls preload="metadata" src="{html.escape(p.relative_to(PACK).as_posix())}"></video></div>'
        for p in sorted((PACK / 'support-camera').rglob('video-reels.mp4'))
    )
    sections.append(f'<article id="support-videos"><h2>support-camera videos</h2>{cam_vids}</article>')

    (PACK / 'index.html').write_text(
        '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>InfoOnTheGo marketing pack</title>'
        '<style>body{margin:0;background:#0d0b1c;color:#f4f4ff;font-family:system-ui}header,nav,article{max-width:1100px;margin:0 auto;padding:16px}'
        'a{color:#cbbfff}nav{display:flex;flex-wrap:wrap;gap:8px}nav a{background:#221e3c;padding:6px 10px;border-radius:8px;text-decoration:none}'
        '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}.grid img{width:100%;border-radius:8px}'
        'video{width:100%;max-width:320px;margin:8px}pre{white-space:pre-wrap;background:#090716;padding:12px;border-radius:10px}'
        '.caps{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:800px){.caps{grid-template-columns:1fr}}</style>'
        '<header><h1>InfoOnTheGo marketing pack (English)</h1><p>Review only. Do not publish. Feed 1080×1350 · Reels/Stories 1080×1920.</p>'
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


if __name__ == '__main__':
    main()
