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
            'en': ('Phone privacy', 'What the camera indicator means', 'A system signal — not a fault in InfoOnTheGo'),
            'sv': ('Telefonens integritet', 'Vad kameraindikatorn betyder', 'En systemsignal — inte ett fel i InfoOnTheGo'),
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

    print(f'Wrote assets under {OUT}')


if __name__ == '__main__':
    main()
