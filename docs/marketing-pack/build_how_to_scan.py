#!/usr/bin/env python3
"""Build How to scan videos and stills from the customer's pineapple screen recording.

Removes the red screen-recording indicator. Keeps clock, signal, Wi-Fi, battery
and the green camera privacy dot. English overlays. Does not change the app.
"""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SRC = Path('/home/ubuntu/.cursor/projects/workspace/uploads/ScreenRecording_12-29-2026_10-53-01_1__1__90e4.mp4')
FONT_BOLD = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
FONT_REG = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
PURPLE = (124, 92, 255)
WHITE = (248, 248, 255)
W, H = 1080, 1920
FEED_H = 1350


def font(path: Path, size: int):
    return ImageFont.truetype(str(path), size)


def clean_red_indicator(im: Image.Image) -> Image.Image:
    """Replace the red recording mark with a normal black Dynamic Island. Keep green."""
    rgb = im.convert('RGB')
    arr = np.array(rgb)
    h, w = arr.shape[:2]
    y1 = max(56, int(round(h * 0.082)))
    ix0, ix1 = int(w * 0.26), int(w * 0.74)
    band = arr[:y1, ix0:ix1]
    r = band[:, :, 0].astype(np.int16)
    g = band[:, :, 1].astype(np.int16)
    b = band[:, :, 2].astype(np.int16)
    mid = band.shape[1] // 2
    right = np.zeros(band.shape[:2], dtype=bool)
    right[:, mid:] = True
    green = (g > 90) & (g > r + 30) & (g > b + 15) & right
    keep_green = bool(green.sum() >= 8)
    warm = ((r > g + 6) & (r > b + 6) & (r > 16)) | ((r > 22) & (g < 40) & (b < 50) & (r > g))
    band[warm] = (0, 0, 0)
    arr[:y1, ix0:ix1] = band
    out = Image.fromarray(arr)
    draw = ImageDraw.Draw(out)
    iy0, iy1 = int(h * 0.010), int(h * 0.066)
    pad_x = int(w * 0.02)
    box = (ix0 - 2, iy0, ix1 + pad_x // 4, iy1)
    radius = max(14, (box[3] - box[1]) // 2)
    draw.rounded_rectangle(box, radius=radius, fill=(0, 0, 0))
    if keep_green:
        gx = int(ix0 + 0.78 * (ix1 - ix0))
        gy = (iy0 + iy1) // 2
        gr = max(4, int(h * 0.0065))
        draw.ellipse((gx - gr, gy - gr, gx + gr, gy + gr), fill=(48, 209, 88))
    return out


def upscale(im: Image.Image) -> Image.Image:
    return im.resize((W, H), Image.Resampling.LANCZOS)


def hide_dnd_moon(im: Image.Image) -> Image.Image:
    """Cover the Do Not Disturb crescent. Leave clock, island and green camera dot."""
    arr = np.array(im.convert('RGB'))
    h, w = arr.shape[:2]
    y0, y1 = int(h * 0.010), int(h * 0.048)
    x0, x1 = int(w * 0.198), int(w * 0.258)
    src = arr[y0:y1, max(0, x0 - 6):x0]
    if src.size:
        fill = src.mean(axis=1, keepdims=True).astype(np.uint8)
        arr[y0:y1, x0:x1] = fill
    return Image.fromarray(arr)


def english_camera_labels(im: Image.Image, mode: str) -> Image.Image:
    """Replace Swedish camera chrome: BILD→PHOTO, Ta om→Retake, Använd bild→Use Photo."""
    im = im.convert('RGB')
    d = ImageDraw.Draw(im)
    if mode == 'live':
        box = (W // 2 - 78, 1786, W // 2 + 78, 1858)
        d.rounded_rectangle(box, radius=22, fill=(12, 12, 12))
        d.rounded_rectangle(box, radius=22, outline=(255, 214, 10), width=4)
        fnt = font(FONT_BOLD, 30)
        t = 'PHOTO'
        d.text(((W - d.textlength(t, font=fnt)) / 2, 1804), t, fill=(255, 214, 10), font=fnt)
    elif mode == 'preview':
        d.rectangle((0, 1688, W, H), fill=(0, 0, 0))
        fnt = font(FONT_REG, 38)
        d.text((52, 1788), 'Retake', fill=WHITE, font=fnt)
        up = 'Use Photo'
        d.text((W - 52 - d.textlength(up, font=fnt), 1788), up, fill=WHITE, font=fnt)
    return im


def camera_mode_for_frame(i: int) -> str | None:
    if 47 <= i <= 105:
        return 'live'
    if 106 <= i <= 147:
        return 'preview'
    return None


def draw_caption(base: Image.Image, text: str, y: int = 168) -> Image.Image:
    im = base.convert('RGBA')
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    fnt = font(FONT_BOLD, 42)
    pad = 18
    tw = d.textlength(text, font=fnt)
    box = ((W - tw) / 2 - pad - 8, y, (W + tw) / 2 + pad + 8, y + 64)
    d.rounded_rectangle(box, radius=18, fill=(11, 8, 32, 210), outline=(*PURPLE, 255), width=4)
    d.text(((W - tw) / 2, y + 12), text, fill=WHITE + (255,), font=fnt)
    return Image.alpha_composite(im, ov).convert('RGB')


def draw_arrow(base: Image.Image, tip_x: int, tip_y: int, direction: str = 'down') -> Image.Image:
    """Single purple arrow. Tip sits on the target. No rings."""
    im = base.convert('RGBA')
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    fill = (*PURPLE, 240)
    head, shaft, thick = 46, 56, 16
    x, y = tip_x, tip_y
    if direction == 'down':
        d.polygon([(x, y), (x - 26, y - head), (x + 26, y - head)], fill=fill)
        d.rectangle((x - thick // 2, y - head - shaft, x + thick // 2, y - head + 2), fill=fill)
    elif direction == 'up':
        d.polygon([(x, y), (x - 26, y + head), (x + 26, y + head)], fill=fill)
        d.rectangle((x - thick // 2, y + head - 2, x + thick // 2, y + head + shaft), fill=fill)
    elif direction == 'left':
        d.polygon([(x, y), (x + head, y - 26), (x + head, y + 26)], fill=fill)
        d.rectangle((x + head - 2, y - thick // 2, x + head + shaft, y + thick // 2), fill=fill)
    elif direction == 'right':
        d.polygon([(x, y), (x - head, y - 26), (x - head, y + 26)], fill=fill)
        d.rectangle((x - head - shaft, y - thick // 2, x - head + 2, y + thick // 2), fill=fill)
    else:
        d.polygon([(x, y), (x - 26, y - head), (x + 26, y - head)], fill=fill)
    return Image.alpha_composite(im, ov).convert('RGB')


def sx(x: float, y: float) -> tuple[int, int]:
    """Map 512×1112 recording coords to 1080×1920."""
    return int(x * W / 512), int(y * H / 1112)


def letterbox_feed(im: Image.Image) -> Image.Image:
    canvas = Image.new('RGB', (W, FEED_H), (11, 8, 32))
    scale = FEED_H / H
    nw, nh = max(1, int(W * scale)), FEED_H
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas.paste(resized, ((W - nw) // 2, 0))
    return canvas


def encode(frames: Path, dest: Path, size: tuple[int, int], fps: int = 30) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            'ffmpeg', '-y', '-framerate', str(fps), '-i', str(frames / 'f%05d.png'),
            '-vf', f'scale={size[0]}:{size[1]}:flags=lanczos,format=yuv420p',
            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
            '-movflags', '+faststart', str(dest),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


CACHE = Path('/tmp/how-to-scan-clean')


def extract_clean_frames(tmp: Path) -> list[Path]:
    stamp = CACHE / 'src.stamp'
    expected = f'{SRC}:{SRC.stat().st_mtime}'
    if CACHE.exists() and stamp.exists() and stamp.read_text() == expected:
        cached = sorted(CACHE.glob('f*.png'))
        if cached:
            return cached
    if CACHE.exists():
        shutil.rmtree(CACHE)
    CACHE.mkdir(parents=True)
    raw = tmp / 'raw'
    raw.mkdir()
    subprocess.run(
        ['ffmpeg', '-y', '-i', str(SRC), str(raw / 'f%05d.png')],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    out = []
    for i, path in enumerate(sorted(raw.glob('f*.png')), 1):
        im = clean_red_indicator(Image.open(path).convert('RGB'))
        dest = CACHE / f'f{i:05d}.png'
        im.save(dest)
        out.append(dest)
    stamp.write_text(expected)
    return out


def overlay(im: Image.Image, caption: str | None, cap_y: int, arrow: tuple | None) -> Image.Image:
    frame = im
    if caption:
        frame = draw_caption(frame, caption, cap_y)
    if arrow:
        frame = draw_arrow(frame, arrow[0], arrow[1], arrow[2])
    return frame


def build(out_dir: Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        cleaned = extract_clean_frames(tmp)
        n = len(cleaned)
        fps = 30

        def grab_i(i: int) -> Image.Image:
            im = hide_dnd_moon(upscale(Image.open(cleaned[max(1, min(n, i)) - 1]).convert('RGB')))
            mode = camera_mode_for_frame(i)
            if mode:
                im = english_camera_labels(im, mode)
            return im

        seq = tmp / 'seq'
        seq.mkdir()
        k = 0

        def emit(im: Image.Image, caption, cap_y, arrow, count=1):
            nonlocal k
            frame = overlay(im, caption, cap_y, arrow)
            for _ in range(count):
                k += 1
                frame.save(seq / f'f{k:05d}.png')

        def play(a: int, b: int, caption, cap_y, arrow):
            for i in range(a, b + 1):
                emit(grab_i(i), caption, cap_y, arrow, 1)

        def hold_until(im, caption, cap_y, arrow, already: int, seconds: float):
            need = max(0, int(round(seconds * fps)) - already)
            emit(im, caption, cap_y, arrow, need)

        scan_arrow = (*sx(400, 820), 'down')
        photo_arrow = (*sx(256, 938), 'down')
        use_arrow = (W - 200, 1768, 'down')  # tip just above Use Photo
        pineapple_arrow = (*sx(200, 188), 'left')
        again_arrow = (*sx(256, 640), 'down')
        close_arrow = (*sx(470, 108), 'up')

        # Source map (1-based): home 1–46, camera 52–88, Use Photo from 110,
        # Identifying 148–215, settled result 244–276 (white Close), Home 331–375.
        # Skip shutter black 89–105 (the 5.6–6.2s gap) and result scroll 278–325.

        home = grab_i(20)
        play(1, 46, 'Tap Scan', 168, scan_arrow)
        hold_until(home, 'Tap Scan', 168, scan_arrow, 46, 3.0)

        play(47, 51, None, 168, None)  # camera opening — no shutter arrow yet
        cam = grab_i(80)
        play(52, 88, 'Take the photo', 168, photo_arrow)
        hold_until(cam, 'Take the photo', 168, photo_arrow, 88 - 52 + 1, 2.5)

        preview = grab_i(120)
        fade_n = 5
        for s in range(1, fade_n + 1):
            blended = Image.blend(cam, preview, s / (fade_n + 1))
            show_arrow = s >= 3
            emit(blended, 'Tap Use Photo' if show_arrow else None, 168, use_arrow if show_arrow else None, 1)
        play(110, 142, 'Tap Use Photo', 168, use_arrow)
        hold_until(preview, 'Tap Use Photo', 168, use_arrow, 142 - 110 + 1 + fade_n, 2.5)

        play(143, 147, None, 220, None)
        play(148, 215, 'Identifying', 220, None)  # real duration, 1×

        result = grab_i(250)
        emit(result, 'Result and references', 200, pineapple_arrow, int(3.0 * fps))
        emit(result, 'Tap Scan again', 200, again_arrow, int(2.0 * fps))
        close_im = result  # white Close, not the light-blue pressed frame
        emit(close_im, 'Tap Close', 200, close_arrow, int(1.5 * fps))

        play(331, n, None, 168, None)
        hold_until(grab_i(n), None, 168, None, n - 331 + 1, 2.0)

        encode(seq, out_dir / 'how-to-scan-reels.mp4', (W, H))
        shutil.copy2(out_dir / 'how-to-scan-reels.mp4', out_dir / 'how-to-scan-stories.mp4')
        feed = tmp / 'feed'
        feed.mkdir()
        for p in sorted(seq.glob('f*.png')):
            letterbox_feed(Image.open(p)).save(feed / p.name)
        encode(feed, out_dir / 'how-to-scan-feed.mp4', (W, FEED_H))

        stills = [
            ('01-home-scan', home, 'Tap Scan', 168, scan_arrow),
            ('02-photograph', cam, 'Take the photo', 168, photo_arrow),
            ('03-use-photo', preview, 'Tap Use Photo', 168, use_arrow),
            ('04-identifying', grab_i(180), 'Identifying', 220, None),
            ('05-result-references', result, 'Result and references', 200, pineapple_arrow),
            ('06-scan-again', result, 'Tap Scan again', 200, again_arrow),
            ('07-close', close_im, 'Tap Close', 200, close_arrow),
            ('08-home', grab_i(n), None, 168, None),
        ]
        carousel = out_dir / 'carousel'
        carousel.mkdir(exist_ok=True)
        for name, im, caption, cap_y, arrow in stills:
            still = overlay(im, caption, cap_y, arrow)
            still.save(carousel / f'{name}-reels.jpg', quality=92)
            still.save(carousel / f'{name}-stories.jpg', quality=92)
            letterbox_feed(still).save(carousel / f'{name}-feed.jpg', quality=92)
            still.save(carousel / f'{name}-reels.webp', quality=88)

    return {'frames_written': k}


if __name__ == '__main__':
    dest = Path('/tmp/how-to-scan-out')
    if dest.exists():
        shutil.rmtree(dest)
    print(build(dest))
    print('done', dest)
