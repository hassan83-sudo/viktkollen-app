#!/usr/bin/env python3
"""Letterbox existing Tips & Updates guide stills to 1080×1350 and draw branded covers.

Review-only social pack. Does not change the app.
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent / 'assets'
W, H = 1080, 1350
BG = (11, 8, 32)
PURPLE = (124, 92, 255)
WHITE = (248, 248, 255)
MUTED = (186, 184, 210)
ACCENT = (93, 211, 158)
FOOTER = 'infoonthego.vercel.app'

FONT_REG = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
FONT_BOLD = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
LOGO = ROOT / 'brand/infoonthego-logo-on-dark-1840.png'
ICON = ROOT / 'brand/infoonthego-icon-1024.png'


def font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size)


def wrap(draw: ImageDraw.ImageDraw, text: str, fnt: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ''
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


def canvas() -> Image.Image:
    return Image.new('RGB', (W, H), BG)


def paste_logo(im: Image.Image, y: int = 64) -> int:
    logo = Image.open(LOGO).convert('RGBA')
    logo.thumbnail((640, 126), Image.Resampling.LANCZOS)
    x = (W - logo.width) // 2
    im.paste(logo, (x, y), logo)
    return y + logo.height + 36


def fit(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    image = Image.open(src).convert('RGB')
    scale = min((W - 80) / image.width, (H - 80) / image.height)
    nw, nh = max(1, int(image.width * scale)), max(1, int(image.height * scale))
    resized = image.resize((nw, nh), Image.Resampling.LANCZOS)
    out = canvas()
    out.paste(resized, ((W - nw) // 2, (H - nh) // 2))
    out.save(dest, 'WEBP', quality=84, method=6)


def cover(dest: Path, kicker: str, title: str, subtitle: str) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im = canvas()
    draw = ImageDraw.Draw(im)
    y = paste_logo(im)
    kicker_f = font(FONT_REG, 28)
    title_f = font(FONT_BOLD, 54)
    sub_f = font(FONT_REG, 32)
    foot_f = font(FONT_REG, 24)
    for line in wrap(draw, kicker.upper(), kicker_f, 900):
        draw.text(((W - draw.textlength(line, font=kicker_f)) / 2, y), line, fill=ACCENT, font=kicker_f)
        y += 40
    y += 16
    for line in wrap(draw, title, title_f, 920):
        draw.text(((W - draw.textlength(line, font=title_f)) / 2, y), line, fill=WHITE, font=title_f)
        y += 68
    y += 20
    for line in wrap(draw, subtitle, sub_f, 900):
        draw.text(((W - draw.textlength(line, font=sub_f)) / 2, y), line, fill=MUTED, font=sub_f)
        y += 44
    bar_y = H - 180
    draw.rounded_rectangle((120, bar_y, W - 120, bar_y + 8), radius=4, fill=PURPLE)
    draw.text(((W - draw.textlength(FOOTER, font=foot_f)) / 2, H - 120), FOOTER, fill=MUTED, font=foot_f)
    if ICON.exists():
        icon = Image.open(ICON).convert('RGBA')
        icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
        im.paste(icon, (W - 96 - 48, 48), icon)
    im.save(dest, 'WEBP', quality=86, method=6)


def text_slide(dest: Path, heading: str, body: list[str]) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im = canvas()
    draw = ImageDraw.Draw(im)
    y = paste_logo(im)
    title_f = font(FONT_BOLD, 44)
    body_f = font(FONT_REG, 32)
    foot_f = font(FONT_REG, 24)
    for line in wrap(draw, heading, title_f, 900):
        draw.text((90, y), line, fill=WHITE, font=title_f)
        y += 56
    y += 28
    for paragraph in body:
        for line in wrap(draw, paragraph, body_f, 900):
            draw.text((90, y), line, fill=MUTED, font=body_f)
            y += 44
        y += 18
    draw.text(((W - draw.textlength(FOOTER, font=foot_f)) / 2, H - 80), FOOTER, fill=MUTED, font=foot_f)
    im.save(dest, 'WEBP', quality=86, method=6)


def steps(folder: Path, slug: str, count: int, prefix: str = 'step') -> None:
    for i in range(1, count + 1):
        fit(ROOT / 'public/guides' / f'{slug}-step-{i}.webp', folder / f'{prefix}-{i}.webp')


def camera_steps(folder: Path, device: str, topic: str, prefix: str) -> None:
    for i in range(1, 4):
        fit(
            ROOT / 'public/guides/camera' / f'{device}-{topic}-step-{i}.webp',
            folder / f'{prefix}-{i}.webp',
        )


def rounded_paste(base: Image.Image, photo: Image.Image, box: tuple[int, int, int, int], radius: int = 36) -> None:
    x0, y0, x1, y1 = box
    tw, th = x1 - x0, y1 - y0
    fitted = Image.new('RGB', (tw, th), BG)
    scale = max(tw / photo.width, th / photo.height)
    nw, nh = max(1, int(photo.width * scale)), max(1, int(photo.height * scale))
    resized = photo.resize((nw, nh), Image.Resampling.LANCZOS)
    fitted.paste(resized, ((tw - nw) // 2, (th - nh) // 2))
    mask = Image.new('L', (tw, th), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, tw - 1, th - 1), radius=radius, fill=255)
    base.paste(fitted, (x0, y0), mask)


def draw_arrow(draw: ImageDraw.ImageDraw, tip: tuple[int, int], upward: bool = True) -> None:
    x, y = tip
    if upward:
        draw.polygon([(x, y), (x - 28, y + 48), (x + 28, y + 48)], fill=PURPLE)
        draw.rectangle((x - 10, y + 44, x + 10, y + 110), fill=PURPLE)
    else:
        draw.polygon([(x, y), (x - 28, y - 48), (x + 28, y - 48)], fill=PURPLE)
        draw.rectangle((x - 10, y - 110, x + 10, y - 44), fill=PURPLE)


def draw_tap(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int = 42) -> None:
    draw.ellipse((cx - r - 14, cy - r - 14, cx + r + 14, cy + r + 14), outline=WHITE, width=5)
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=PURPLE, width=6)


def branded_slide(
    dest: Path,
    kicker: str,
    number: str,
    title: str,
    subtitle: str,
    footer: str,
) -> Image.Image:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im = canvas()
    draw = ImageDraw.Draw(im)
    kicker_f = font(FONT_REG, 24)
    num_f = font(FONT_BOLD, 28)
    title_f = font(FONT_BOLD, 48)
    sub_f = font(FONT_REG, 28)
    foot_f = font(FONT_REG, 28)
    y = 48
    draw.rectangle((W // 2 - 80, 28, W // 2 + 80, 36), fill=PURPLE)
    if ICON.exists():
        icon = Image.open(ICON).convert('RGBA')
        icon.thumbnail((56, 56), Image.Resampling.LANCZOS)
        im.paste(icon, ((W - icon.width) // 2, y), icon)
        y += icon.height + 12
    draw.text(((W - draw.textlength(kicker, font=kicker_f)) / 2, y), kicker, fill=MUTED, font=kicker_f)
    y += 40
    badge = 54
    bx = (W - badge) / 2
    draw.ellipse((bx, y, bx + badge, y + badge), fill=PURPLE)
    draw.text((bx + (badge - draw.textlength(number, font=num_f)) / 2, y + 10), number, fill=WHITE, font=num_f)
    y += badge + 16
    for line in wrap(draw, title, title_f, 960):
        draw.text(((W - draw.textlength(line, font=title_f)) / 2, y), line, fill=WHITE, font=title_f)
        y += 58
    for line in wrap(draw, subtitle, sub_f, 960):
        draw.text(((W - draw.textlength(line, font=sub_f)) / 2, y), line, fill=MUTED, font=sub_f)
        y += 36
    content_top = y + 12
    content_bottom = H - 170
    for i, line in enumerate(wrap(draw, footer, foot_f, 960)):
        draw.text(((W - draw.textlength(line, font=foot_f)) / 2, H - 130 + i * 34), line, fill=WHITE, font=foot_f)
    draw.rectangle((W // 2 - 80, H - 36, W // 2 + 80, H - 28), fill=PURPLE)
    return im, content_top, content_bottom


def save_slide(im: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, 'WEBP', quality=86, method=6)


def daisy_photo() -> Image.Image:
    src = Image.open(ROOT / 'public/guides/launch/scan-get-info-step-3.webp').convert('RGB')
    return src.crop((214, 488, 866, 1488))


def use_photo_slide(dest: Path, lang: str) -> None:
    texts = {
        'en': ('How to scan', '5', 'Use Photo', 'Confirm the photo on the phone', 'Tap Use Photo. Other phones may say OK or Done.'),
        'sv': ('Så skannar du', '5', 'Use Photo', 'Bekräfta fotot i telefonen', 'Tryck på Use Photo. Andra telefoner kan visa OK eller Klar.'),
    }
    kicker, number, title, subtitle, footer = texts[lang]
    im, top, bottom = branded_slide(dest, kicker, number, title, subtitle, footer)
    draw = ImageDraw.Draw(im)
    box = (90, top, W - 90, bottom - 10)
    rounded_paste(im, daisy_photo(), box, 40)
    bar_h = 92
    y1 = box[3] - 16
    y0 = y1 - bar_h
    draw.rounded_rectangle((box[0] + 18, y0, box[2] - 18, y1), radius=20, fill=(20, 16, 40))
    use_label = 'Use Photo' if lang == 'en' else 'Use Photo'
    retake = 'Retake' if lang == 'en' else 'Ta om'
    body_f = font(FONT_REG, 30)
    bold_f = font(FONT_BOLD, 30)
    draw.text((box[0] + 48, y0 + 28), retake, fill=MUTED, font=body_f)
    ux = box[2] - 48 - int(draw.textlength(use_label, font=bold_f))
    draw.text((ux, y0 + 28), use_label, fill=WHITE, font=bold_f)
    chip = (ux - 18, y0 + 14, box[2] - 30, y1 - 14)
    draw.rounded_rectangle(chip, outline=PURPLE, width=5)
    draw_arrow(draw, ((chip[0] + chip[2]) // 2, y0 - 6), upward=False)
    save_slide(im, dest)


def identifying_slide(dest: Path, lang: str) -> None:
    texts = {
        'en': ('How to scan', '6', 'Identifying', 'Loading indicator', 'Wait while the photo is analysed. This usually takes a few seconds.'),
        'sv': ('Så skannar du', '6', 'Identifierar', 'Laddningsindikator', 'Vänta medan fotot analyseras. Det tar oftast några sekunder.'),
    }
    kicker, number, title, subtitle, footer = texts[lang]
    im, top, bottom = branded_slide(dest, kicker, number, title, subtitle, footer)
    draw = ImageDraw.Draw(im)
    box = (90, top, W - 90, bottom - 10)
    rounded_paste(im, daisy_photo(), box, 40)
    overlay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rounded_rectangle(box, radius=40, fill=(11, 8, 32, 150))
    cx, cy = W // 2, (box[1] + box[3]) // 2 - 20
    od.ellipse((cx - 46, cy - 46, cx + 46, cy + 46), outline=(124, 92, 255, 255), width=10)
    od.arc((cx - 46, cy - 46, cx + 46, cy + 46), start=-40, end=220, fill=(93, 211, 158, 255), width=10)
    im = Image.alpha_composite(im.convert('RGBA'), overlay).convert('RGB')
    draw = ImageDraw.Draw(im)
    label = 'Identifying' if lang == 'en' else 'Identifierar'
    hint = 'Usually takes up to 5 seconds.' if lang == 'en' else 'Tar oftast upp till 5 sekunder.'
    lf = font(FONT_BOLD, 36)
    hf = font(FONT_REG, 26)
    draw.text(((W - draw.textlength(label, font=lf)) / 2, cy + 70), label, fill=WHITE, font=lf)
    draw.text(((W - draw.textlength(hint, font=hf)) / 2, cy + 118), hint, fill=MUTED, font=hf)
    save_slide(im, dest)


def trial_activate_slide(dest: Path, lang: str) -> None:
    texts = {
        'en': (
            'Try for free',
            'How the free period starts',
            [
                'Sign in at infoonthego.vercel.app',
                'Open Settings → Subscription',
                'Tap Start 30 days free',
                'No card is asked for. The period does not renew by itself.',
            ],
        ),
        'sv': (
            'Prova gratis',
            'Så aktiveras gratisperioden',
            [
                'Logga in på infoonthego.vercel.app',
                'Öppna Inställningar → Abonnemang',
                'Tryck på Starta 30 dagar gratis',
                'Inget kort efterfrågas. Perioden förnyas inte av sig själv.',
            ],
        ),
    }
    heading, title, body = texts[lang]
    im, top, _ = branded_slide(dest, heading, '6', title, '', '')
    draw = ImageDraw.Draw(im)
    btn_f = font(FONT_BOLD, 32)
    body_f = font(FONT_REG, 30)
    y = top + 20
    btn = 'Start 30 days free' if lang == 'en' else 'Starta 30 dagar gratis'
    bw = min(920, int(draw.textlength(btn, font=btn_f) + 80))
    bx = (W - bw) // 2
    draw.rounded_rectangle((bx, y, bx + bw, y + 88), radius=22, fill=PURPLE)
    draw.rounded_rectangle((bx - 6, y - 6, bx + bw + 6, y + 94), outline=ACCENT, width=4)
    draw.text((bx + (bw - draw.textlength(btn, font=btn_f)) / 2, y + 24), btn, fill=WHITE, font=btn_f)
    draw_arrow(draw, (bx + bw // 2, y + 108), upward=True)
    y += 240
    for paragraph in body:
        for line in wrap(draw, paragraph, body_f, 900):
            draw.text((90, y), line, fill=MUTED, font=body_f)
            y += 42
        y += 10
    save_slide(im, dest)


def main() -> None:
    posts = {
        '01-install-iphone-ipad': {
            'en': ('Tips & Updates', 'Install on iPhone and iPad', 'Safari · Home Screen or browser'),
            'sv': ('Tips & Updates', 'Installera på iPhone och iPad', 'Safari · hemskärm eller webbläsare'),
        },
        '02-install-android': {
            'en': ('Tips & Updates', 'Install on Android', 'Chrome · Home screen or browser'),
            'sv': ('Tips & Updates', 'Installera på Android', 'Chrome · startskärm eller webbläsare'),
        },
        '03-install-samsung': {
            'en': ('Tips & Updates', 'Install on Samsung', 'Samsung Internet · optional install'),
            'sv': ('Tips & Updates', 'Installera på Samsung', 'Samsung Internet · valfri installation'),
        },
        '04-install-computers': {
            'en': ('Tips & Updates', 'Use InfoOnTheGo on a computer', 'Windows and Mac · install is optional'),
            'sv': ('Tips & Updates', 'InfoOnTheGo på datorn', 'Windows och Mac · installation är valfritt'),
        },
        '05-camera-privacy': {
            'en': ('Phone privacy', 'What the camera indicator means', 'A status signal on the phone — and what you can check next'),
            'sv': ('Telefonens integritet', 'Vad kameraindikatorn betyder', 'En statussignal på telefonen — och vad du kan kontrollera'),
        },
        '06-close-check-restart': {
            'en': ('Device steps', 'Close, check, restart', 'Ordinary phone controls, shown as illustrations'),
            'sv': ('Telefonsteg', 'Stäng, kontrollera, starta om', 'Vanliga kontroller, visade som illustrationer'),
        },
        '07-app-updates': {
            'en': ('Tips & Updates', 'How to check for app updates', 'Settings · Check for updates'),
            'sv': ('Tips & Updates', 'Så kontrollerar du uppdateringar', 'Inställningar · Sök efter uppdateringar'),
        },
        '08-upload-computer': {
            'en': ('On your computer', 'Upload your own photos', 'Same account · your photos or images you may use'),
            'sv': ('På datorn', 'Ladda upp egna bilder', 'Samma konto · egna foton eller bilder du får använda'),
        },
        '09-how-to-scan': {
            'en': ('How to scan', 'Photograph, confirm, analyse', 'Scan · Use Photo · Identifying · result · Scan again'),
            'sv': ('Så skannar du', 'Fotografera, bekräfta, analysera', 'Skanna · Use Photo · Identifierar · resultat · Scan again'),
        },
        '10-try-free': {
            'en': ('Try InfoOnTheGo for free', '5 scans / 30 days', 'No payment details · no automatic renewal'),
            'sv': ('Prova InfoOnTheGo gratis', '5 skanningar / 30 dagar', 'Inga betaluppgifter · ingen automatisk förnyelse'),
        },
        '11-discover': {
            'en': ('Discover InfoOnTheGo', 'Nature and food scanning', 'Current app images from Home and Scan & Get Info'),
            'sv': ('Upptäck InfoOnTheGo', 'Natur- och matskanning', 'Aktuella appbilder från Hem och Scan & Get Info'),
        },
    }

    for post_id, langs in posts.items():
        folder = OUT / post_id
        for lang, (kicker, title, subtitle) in langs.items():
            cover(folder / f'01-cover-{lang}.webp', kicker, title, subtitle)

    steps(OUT / '01-install-iphone-ipad', 'iphone-ipad-safari', 6)
    steps(OUT / '02-install-android', 'android-chrome', 5)
    steps(OUT / '03-install-samsung', 'samsung-internet', 6)

    computers = OUT / '04-install-computers'
    fit(ROOT / 'public/guides/use-without-installation-step-1.webp', computers / 'optional-browser.webp')
    for i in range(1, 4):
        fit(ROOT / 'public/guides' / f'windows-chrome-step-{i}.webp', computers / f'windows-{i}.webp')
        fit(ROOT / 'public/guides' / f'mac-safari-step-{i}.webp', computers / f'mac-{i}.webp')

    camera = OUT / '05-camera-privacy'
    camera_steps(camera, 'iphone-face-id', 'indicator', 'step')
    text_slide(
        camera / '02-colours-en.webp',
        'Green and orange on iPhone',
        [
            'Green: the camera is in use, or the camera and microphone together.',
            'Orange: only the microphone is in use.',
            'Control Center names the app. Your screen may look slightly different.',
        ],
    )
    text_slide(
        camera / '02-colours-sv.webp',
        'Grönt och orange på iPhone',
        [
            'Grön: kameran används, eller kamera och mikrofon tillsammans.',
            'Orange: bara mikrofonen används.',
            'Kontrollcenter visar appen. Din skärm kan se lite annorlunda ut.',
        ],
    )
    text_slide(
        camera / '03-browser-en.webp',
        'If you use a browser',
        [
            'The phone may show Safari, Chrome, another app or a system label — not necessarily InfoOnTheGo.',
        ],
    )
    text_slide(
        camera / '03-browser-sv.webp',
        'Om du använder webbläsare',
        [
            'Mobilen kan visa Safari, Chrome, en annan app eller en systemetikett — inte nödvändigtvis InfoOnTheGo.',
        ],
    )

    howto = OUT / '06-close-check-restart'
    camera_steps(howto, 'iphone-face-id', 'reopen', 'reopen')
    camera_steps(howto, 'iphone-face-id', 'indicator', 'indicator')
    camera_steps(howto, 'iphone-face-id', 'restart', 'restart')

    updates = OUT / '07-app-updates'
    text_slide(
        updates / '02-settings-en.webp',
        'In Settings',
        [
            'Open Settings and tap Check for updates.',
            'The app looks for a new version of the web app. You do not need an app store.',
        ],
    )
    text_slide(
        updates / '02-settings-sv.webp',
        'Under Inställningar',
        [
            'Öppna Inställningar och tryck på Sök efter uppdateringar.',
            'Appen söker efter en ny version av webbappen. Du behöver ingen appbutik.',
        ],
    )
    text_slide(
        updates / '03-banner-en.webp',
        'When a version is ready',
        [
            'You may see New version available, with Update now or Later.',
            'Updating usually takes a few seconds. Later applies the update the next time you restart the app.',
        ],
    )
    text_slide(
        updates / '03-banner-sv.webp',
        'När en version är klar',
        [
            'Du kan se Ny version tillgänglig, med Uppdatera nu eller Senare.',
            'Uppdateringen tar oftast några sekunder. Senare gäller nästa gång du startar om appen.',
        ],
    )

    upload = OUT / '08-upload-computer'
    fit(ROOT / 'public/guides/windows-chrome-step-1.webp', upload / '02-open.webp')
    text_slide(
        upload / '03-upload-en.webp',
        'Upload a photo',
        [
            'Sign in on the computer. You can upload photos of plants, animals, insects and other supported subjects.',
            'There is no separate store app: use the website in your browser.',
        ],
    )
    text_slide(
        upload / '03-upload-sv.webp',
        'Ladda upp ett foto',
        [
            'Logga in på datorn. Du kan ladda upp foton av växter, djur, insekter och andra stödda motiv.',
            'Det finns ingen separat butiksapp: använd webbplatsen i webbläsaren.',
        ],
    )
    text_slide(
        upload / '04-rights-en.webp',
        'Use photos you may share',
        [
            'Please upload your own photos, or images you have permission to use for analysis.',
            'If you are unsure about image rights, use your own photos.',
        ],
    )
    text_slide(
        upload / '04-rights-sv.webp',
        'Använd bilder du får dela',
        [
            'Ladda upp egna foton, eller bilder du har tillstånd att använda för analys.',
            'Om du är osäker på bildrättigheter: använd egna foton.',
        ],
    )

    scan = OUT / '09-how-to-scan'
    fit(ROOT / 'public/guides/launch/scan-get-info-step-1.webp', scan / '02-home.webp')
    fit(ROOT / 'public/guides/launch/scan-get-info-step-2.webp', scan / '03-tap-scan.webp')
    fit(ROOT / 'public/guides/launch/scan-get-info-step-3.webp', scan / '04-point.webp')
    fit(ROOT / 'public/guides/launch/scan-get-info-step-4.webp', scan / '05-photograph.webp')
    use_photo_slide(scan / '06-use-photo-en.webp', 'en')
    use_photo_slide(scan / '06-use-photo-sv.webp', 'sv')
    identifying_slide(scan / '07-identifying-en.webp', 'en')
    identifying_slide(scan / '07-identifying-sv.webp', 'sv')
    fit(ROOT / 'public/guides/launch/scan-get-info-step-5.webp', scan / '08-result.webp')
    fit(ROOT / 'public/guides/launch/scan-get-info-step-6.webp', scan / '09-scan-again.webp')

    trial = OUT / '10-try-free'
    steps(trial, 'launch/free-trial', 5)
    trial_activate_slide(trial / '07-activate-en.webp', 'en')
    trial_activate_slide(trial / '07-activate-sv.webp', 'sv')

    discover = OUT / '11-discover'
    fit(ROOT / 'public/guides/launch/scan-get-info-step-1.webp', discover / '02-nature-home.webp')
    fit(ROOT / 'public/guides/launch/scan-get-info-step-5.webp', discover / '03-nature-result.webp')
    fit(ROOT / 'public/guides/launch/better-scan-results-step-2.webp', discover / '04-nature-detail.webp')
    fit(ROOT / 'public/viktkollen-meal-scan-chicken-rice.webp', discover / '05-food-home.webp')
    fit(ROOT / 'public/viktkollen-meal-scan.png', discover / '06-food-scan.webp')

    print(f'Wrote assets under {OUT}')


if __name__ == '__main__':
    main()
