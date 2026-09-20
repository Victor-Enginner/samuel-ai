# -*- coding: utf-8 -*-
"""
render_slides.py — desenha os slides (PNG) de um vídeo explicativo. Entrada: JSON em stdin (UTF-8).
  {"outDir": "...", "width": 1280, "height": 720, "brand": "Samuel AI",
   "slides": [{"kind": "title"|"content", "title": "...", "subtitle": "...", "bullets": ["..."]}]}
Saída: JSON em stdout {"files": [...]}. Sem emoji (a fonte do Windows não os desenha) e sem dependências além do Pillow.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

FONTS = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")
BG_TOP, BG_BOT = (8, 12, 22), (14, 26, 46)
CYAN, WHITE, MUTED = (25, 230, 255), (238, 244, 252), (150, 168, 192)


def font(bold, size):
    for name in (("segoeuib.ttf" if bold else "segoeui.ttf"), ("arialbd.ttf" if bold else "arial.ttf")):
        p = os.path.join(FONTS, name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def wrap(draw, text, fnt, max_w):
    words, lines, cur = str(text).split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=fnt) <= max_w or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def background(w, h):
    img = Image.new("RGB", (w, h), BG_TOP)
    px = ImageDraw.Draw(img)
    for y in range(h):
        k = y / max(1, h - 1)
        px.line([(0, y), (w, y)], fill=tuple(int(BG_TOP[i] + (BG_BOT[i] - BG_TOP[i]) * k) for i in range(3)))
    # grade sutil
    for x in range(0, w, 64):
        px.line([(x, 0), (x, h)], fill=(16, 28, 48))
    for y in range(0, h, 64):
        px.line([(0, y), (w, y)], fill=(16, 28, 48))
    return img


def fit_lines(draw, text, bold, start, minimum, max_w, max_lines):
    size = start
    while size >= minimum:
        f = font(bold, size)
        lines = wrap(draw, text, f, max_w)
        if len(lines) <= max_lines:
            return f, lines, size
        size -= 2
    f = font(bold, minimum)
    return f, wrap(draw, text, f, max_w)[:max_lines], minimum


def draw_slide(s, i, n, w, h, brand):
    img = background(w, h)
    d = ImageDraw.Draw(img)
    m = int(w * 0.07)
    maxw = w - 2 * m
    # barra de acento + rodapé
    d.rectangle([0, 0, w, 6], fill=CYAN)
    d.text((m, h - 52), brand.upper(), font=font(True, 20), fill=CYAN)
    tag = f"{i + 1} / {n}"
    d.text((w - m - d.textlength(tag, font=font(False, 20)), h - 52), tag, font=font(False, 20), fill=MUTED)
    d.line([(m, h - 66), (w - m, h - 66)], fill=(30, 52, 84), width=2)

    if s.get("kind") == "title":
        f, lines, size = fit_lines(d, s.get("title", ""), True, 76, 44, maxw, 3)
        y = int(h * 0.30)
        for ln in lines:
            d.text((m, y), ln, font=f, fill=WHITE)
            y += int(size * 1.25)
        d.rectangle([m, y + 26, m + 140, y + 32], fill=CYAN)
        if s.get("subtitle"):
            f2, l2, sz2 = fit_lines(d, s["subtitle"], False, 32, 22, maxw, 3)
            y += 60
            for ln in l2:
                d.text((m, y), ln, font=f2, fill=MUTED)
                y += int(sz2 * 1.4)
        return img

    f, lines, size = fit_lines(d, s.get("title", ""), True, 52, 34, maxw, 2)
    y = int(h * 0.09)
    for ln in lines:
        d.text((m, y), ln, font=f, fill=WHITE)
        y += int(size * 1.22)
    d.rectangle([m, y + 16, m + 110, y + 20], fill=CYAN)
    y += 56
    bullets = s.get("bullets") or []
    area = (h - 90) - y
    per = max(1, len(bullets))
    bsize = 32
    while bsize > 20:
        fb = font(False, bsize)
        total = sum(len(wrap(d, b, fb, maxw - 44)) * int(bsize * 1.3) + 22 for b in bullets)
        if total <= area:
            break
        bsize -= 2
    fb = font(False, bsize)
    for b in bullets:
        d.ellipse([m, y + int(bsize * 0.42), m + 14, y + int(bsize * 0.42) + 14], fill=CYAN)
        for ln in wrap(d, b, fb, maxw - 44):
            d.text((m + 36, y), ln, font=fb, fill=WHITE)
            y += int(bsize * 1.3)
        y += 22
    return img


def main():
    cfg = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    out = cfg["outDir"]
    os.makedirs(out, exist_ok=True)
    w, h = int(cfg.get("width", 1280)), int(cfg.get("height", 720))
    slides = cfg["slides"]
    files = []
    for i, s in enumerate(slides):
        p = os.path.join(out, f"slide_{i + 1:02d}.png")
        draw_slide(s, i, len(slides), w, h, cfg.get("brand", "Samuel AI")).save(p, "PNG")
        files.append(p)
    sys.stdout.write(json.dumps({"files": files}))


if __name__ == "__main__":
    main()
