"""
screen_read — Captura a tela e extrai o texto visível via OCR.
Usado pelo Samuel para responder "o que está escrito aqui?" ou "qual erro aparecendo?".

Engines tentadas em ordem:
  1. Windows.Media.Ocr  — OCR nativo Win10/11, sem instalação extra (RECOMENDADO)
  2. pytesseract        — precisa de Tesseract OCR instalado
  3. easyocr            — py -m pip install easyocr  (pesado, ~1.5GB)
  4. fallback           — retorna path do screenshot para o LLM descrever
"""

import sys, os, json, tempfile, subprocess, asyncio
sys.path.insert(0, os.path.dirname(__file__))
from _base import args_in

args   = args_in()
region = args.get("region", None)   # None = tela inteira | {"x","y","w","h"}
lang   = args.get("lang", "pt")

# ── Captura ──────────────────────────────────────────────────────────────────

def capture_screen(region=None):
    from PIL import ImageGrab
    if region:
        box = (region["x"], region["y"],
               region["x"] + region["w"], region["y"] + region["h"])
        return ImageGrab.grab(bbox=box)
    return ImageGrab.grab()

def save_temp(img, fmt="bmp"):
    """BMP é mais confiável no BitmapDecoder WinRT (sem codec extra)."""
    with tempfile.NamedTemporaryFile(suffix=f".{fmt}", delete=False) as f:
        path = f.name
    img.save(path, format="BMP" if fmt == "bmp" else "PNG")
    return path

# ── Engine 1: Windows.Media.Ocr (nativo Win10/11) ────────────────────────────

def ocr_windows_native(img_pil, lang="pt-BR"):
    """
    OCR nativo Win10/11 usando o pacote Python 'winrt' — bindings diretos
    para Windows.Media.Ocr sem PowerShell. Requer:
        pip install winrt-Windows.Media.Ocr winrt-Windows.Graphics.Imaging winrt-Windows.Globalization
    """
    import asyncio

    async def _run(img_pil, lang):
        from winrt.windows.media.ocr import OcrEngine
        from winrt.windows.graphics.imaging import (
            SoftwareBitmap, BitmapPixelFormat, BitmapAlphaMode
        )
        from winrt.windows.globalization import Language
        import ctypes

        # PIL → BGRA8 (Windows usa BGRA, PIL usa RGBA — trocamos B e R)
        img_rgba = img_pil.convert("RGBA")
        w, h = img_rgba.size
        raw = bytearray(img_rgba.tobytes())
        # Swap R ↔ B para cada pixel (RGBA→BGRA)
        for i in range(0, len(raw), 4):
            raw[i], raw[i+2] = raw[i+2], raw[i]

        # Cria SoftwareBitmap a partir do buffer de pixels
        bitmap = SoftwareBitmap(BitmapPixelFormat.BGRA8, w, h, BitmapAlphaMode.PREMULTIPLIED)
        bitmap.copy_from_buffer(bytes(raw))

        # Seleciona engine: tenta idioma específico, fallback para perfil do sistema
        try:
            engine = OcrEngine.try_create_from_language(Language(lang))
        except Exception:
            engine = None
        if engine is None:
            engine = OcrEngine.try_create_from_user_profile_languages()
        if engine is None:
            raise RuntimeError("OcrEngine indisponível neste sistema")

        result = await engine.recognize_async(bitmap)
        return "\n".join(line.text for line in result.lines)

    return asyncio.run(_run(img_pil, lang))

# ── Engine 1b: fallback PowerShell para quando winrt não está disponível ──────

def ocr_windows_ps(img_path, lang="pt-BR"):
    """Fallback: usa PowerShell + WinRT via reflexão (requer acesso a short-path)."""
    img_path = os.path.abspath(img_path).replace("/", "\\")
    ps_lines = [
        'Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null',
        '[void][Windows.Storage.StorageFile,               Windows.Storage,   ContentType=WindowsRuntime]',
        '[void][Windows.Media.Ocr.OcrEngine,               Windows.Foundation,ContentType=WindowsRuntime]',
        '[void][Windows.Graphics.Imaging.BitmapDecoder,    Windows.Graphics,  ContentType=WindowsRuntime]',
        '[void][Windows.Graphics.Imaging.SoftwareBitmap,   Windows.Graphics,  ContentType=WindowsRuntime]',
        '[void][Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics,  ContentType=WindowsRuntime]',
        '[void][Windows.Graphics.Imaging.BitmapAlphaMode,  Windows.Graphics,  ContentType=WindowsRuntime]',
        'function Await($op) {',
        '  $m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1)',
        '  $args0 = $op.GetType().GetGenericArguments()',
        '  if ($args0.Count -eq 0) { return $op }',
        '  $g = $m.MakeGenericMethod($args0[0])',
        '  $t = $g.Invoke($null, @($op))',
        '  $t.GetAwaiter().GetResult()',
        '}',
        f'$f = Await([Windows.Storage.StorageFile]::GetFileFromPathAsync("{img_path}"))',
        '$s = Await($f.OpenAsync([Windows.Storage.FileAccessMode]::Read))',
        '$d = Await([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s))',
        '$b = Await($d.GetSoftwareBitmapAsync())',
        '$b2 = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert($b,[Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)',
        '$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()',
        'if (-not $eng) { exit 1 }',
        '$res = Await($eng.RecognizeAsync($b2))',
        'foreach ($l in $res.Lines) { Write-Output $l.Text }',
    ]
    ps_content = '\n'.join(ps_lines)
    with tempfile.NamedTemporaryFile(suffix=".ps1", delete=False, mode="w", encoding="utf-8") as f:
        f.write(ps_content)
        ps_path = f.name
    try:
        r = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps_path],
            capture_output=True, timeout=40, encoding="utf-8", errors="replace"
        )
    finally:
        try: os.unlink(ps_path)
        except: pass
    output = r.stdout.strip()
    if not output:
        raise RuntimeError(r.stderr.strip()[:200] or "saída vazia")
    return output

# ── Engine 2: pytesseract ─────────────────────────────────────────────────────

def ocr_tesseract(img, lang="por+eng"):
    import pytesseract
    for candidate in [
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    ]:
        if os.path.exists(candidate):
            pytesseract.pytesseract.tesseract_cmd = candidate
            break
    return pytesseract.image_to_string(img, lang=lang, config="--psm 6").strip()

# ── Engine 3: easyocr ─────────────────────────────────────────────────────────

def ocr_easyocr(img):
    import easyocr, numpy as np
    reader = easyocr.Reader(["pt", "en"], gpu=False, verbose=False)
    return "\n".join(reader.readtext(np.array(img), detail=0)).strip()

# ── Main ──────────────────────────────────────────────────────────────────────

try:
    from PIL import ImageGrab
except ImportError:
    print(json.dumps({"success": False, "error": "Pillow não instalado. Execute: py -m pip install pillow"}))
    sys.exit(1)

try:
    img      = capture_screen(region)
    text     = None
    engine   = None

    # 1. Windows native OCR (via winrt Python package — sem PowerShell)
    try:
        text   = ocr_windows_native(img, lang)
        engine = "windows_ocr"
    except Exception as e1:
        # Fallback para versão PowerShell se winrt não disponível
        try:
            tmp_path = save_temp(img, fmt="bmp")
            text   = ocr_windows_ps(tmp_path, lang)
            engine = "windows_ocr_ps"
            try: os.unlink(tmp_path)
            except: pass
        except Exception:
            pass

    # 2. Tesseract
    if not text:
        try:
            text   = ocr_tesseract(img)
            engine = "tesseract"
        except Exception:
            pass

    # 3. EasyOCR
    if not text:
        try:
            text   = ocr_easyocr(img)
            engine = "easyocr"
        except Exception:
            pass

    # 4. Fallback: sem texto mas temos o path
    if not text:
        print(json.dumps({
            "success": True,
            "text":    "",
            "engine":  "none",
            "warning": (
                "OCR não reconheceu texto. "
                "Para melhor resultado instale o Tesseract: "
                "https://github.com/UB-Mannheim/tesseract/wiki"
            )
        }, ensure_ascii=False))
        sys.exit(0)

    # Limpa e trunca
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    clean = "\n".join(lines)
    if len(clean) > 4000:
        clean = clean[:4000] + "\n[... texto truncado ...]"

    print(json.dumps({
        "success": True,
        "text":    clean,
        "engine":  engine,
        "chars":   len(clean),
    }, ensure_ascii=False))

except Exception as e:
    print(json.dumps({"success": False, "error": str(e)}, ensure_ascii=False))
    sys.exit(1)
