#!/usr/bin/env python3
"""Build How to scan videos and stills from the customer's pineapple screen recording.

Removes the red screen-recording indicator. Keeps clock, signal, Wi-Fi, battery
and the green camera privacy dot. English overlays. Does not change the app.
"""
from __future__ import annotations

import math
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


def draw_tap(base: Image.Image, cx: int, cy: int, frame_i: int, fps: int = 30) -> Image.Image:
    im = base.convert('RGBA')
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    t = (frame_i % fps) / fps
    r = 36 + int(14 * (0.5 + 0.5 * math.sin(t * math.pi * 2)))
    a = 100 + int(100 * (0.5 + 0.5 * math.sin(t * math.pi * 2)))
    d.ellipse((cx - r - 16, cy - r - 16, cx + r + 16, cy + r + 16), outline=(248, 248, 255, a), width=5)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(*PURPLE, min(255, a + 50)), width=7)
    ax, ay = cx, cy - r - 58
    d.polygon([(ax, ay + 46), (ax - 24, ay), (ax + 24, ay)], fill=(*PURPLE, 235))
    d.rectangle((ax - 8, ay, ax + 8, ay + 52), fill=(*PURPLE, 235))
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


def build(out_dir: Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        cleaned = extract_clean_frames(tmp)
        n = len(cleaned)
        fps = 30
        # Source ~12.5s. Map beats (start,end inclusive frame index 1-based)
        # 0.0-1.0 home, 1.0 tap, 1.2-3.0 camera, 3.0-4.2 preview, 4.2-7.2 id, 7.2-10.2 result, 10.2-12.5 again
        def fr(t: float) -> int:
            return max(1, min(n, int(round(t * fps)) + 1))

        # ~12.5s source. Identifying stays 1×. Extra holds make ~26–28s.
        # Cut Scan again before the recording returns to Home (~11.1s).
        beats = [
            # start, end, caption, tx, ty, hold_start, hold_end, cap_y
            (0.00, 1.05, 'Tap Scan', *sx(400, 820), 48, 24, 168),
            (1.05, 2.85, 'Take the photo', *sx(256, 938), 42, 18, 168),
            (2.90, 4.15, 'Tap Use Photo', *sx(430, 1078), 48, 24, 168),
            (4.20, 7.10, 'Identifying', None, None, 0, 0, 220),
            (7.15, 10.15, 'Result and references', None, None, 90, 90, 220),
            (10.20, 10.88, 'Tap Scan again', *sx(430, 668), 48, 36, 220),
        ]

        seq = tmp / 'seq'
        seq.mkdir()
        k = 0
        stills = {}
        still_names = [
            (0.05, '01-home-scan'),
            (2.35, '02-photograph'),
            (3.4, '03-use-photo'),
            (5.5, '04-identifying'),
            (8.4, '05-result-references'),
            (10.5, '06-scan-again'),
        ]

        def grab(t: float) -> Image.Image:
            return upscale(Image.open(cleaned[fr(t) - 1]).convert('RGB'))

        for t, name in still_names:
            stills[name] = grab(t)

        for start, end, caption, tx, ty, hold_s, hold_e, cap_y in beats:
            a, b = fr(start), fr(end)
            first = upscale(Image.open(cleaned[a - 1]).convert('RGB'))
            for p in range(hold_s):
                k += 1
                frame = draw_caption(first, caption, cap_y)
                if tx is not None:
                    frame = draw_tap(frame, tx, ty, p)
                frame.save(seq / f'f{k:05d}.png')
            for i in range(a, b + 1):
                k += 1
                frame = upscale(Image.open(cleaned[i - 1]).convert('RGB'))
                frame = draw_caption(frame, caption, cap_y)
                if tx is not None:
                    frame = draw_tap(frame, tx, ty, i)
                frame.save(seq / f'f{k:05d}.png')
            last = upscale(Image.open(cleaned[b - 1]).convert('RGB'))
            for p in range(hold_e):
                k += 1
                frame = draw_caption(last, caption, cap_y)
                if tx is not None:
                    frame = draw_tap(frame, tx, ty, p + hold_s)
                frame.save(seq / f'f{k:05d}.png')

        encode(seq, out_dir / 'how-to-scan-reels.mp4', (W, H))
        shutil.copy2(out_dir / 'how-to-scan-reels.mp4', out_dir / 'how-to-scan-stories.mp4')
        # Feed: letterbox each frame
        feed = tmp / 'feed'
        feed.mkdir()
        for p in sorted(seq.glob('f*.png')):
            letterbox_feed(Image.open(p)).save(feed / p.name)
        encode(feed, out_dir / 'how-to-scan-feed.mp4', (W, FEED_H))

        carousel = out_dir / 'carousel'
        carousel.mkdir(exist_ok=True)
        for name, im in stills.items():
            cap = {
                '01-home-scan': ('Tap Scan', 168),
                '02-photograph': ('Take the photo', 168),
                '03-use-photo': ('Tap Use Photo', 168),
                '04-identifying': ('Identifying', 220),
                '05-result-references': ('Result and references', 220),
                '06-scan-again': ('Tap Scan again', 220),
            }[name]
            taps = {
                '01-home-scan': sx(400, 820),
                '02-photograph': sx(256, 938),
                '03-use-photo': sx(430, 1078),
                '06-scan-again': sx(430, 668),
            }
            still = draw_caption(im, cap[0], cap[1])
            if name in taps:
                still = draw_tap(still, taps[name][0], taps[name][1], 8)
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
