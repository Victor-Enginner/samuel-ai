import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in
import datetime

args = args_in()
filename = args.get("filename", "")

if not filename:
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = os.path.join(os.path.expanduser("~"), "Desktop", f"screenshot_{ts}.png")

# Tenta PIL/Pillow primeiro
try:
    from PIL import ImageGrab
    img = ImageGrab.grab()
    img.save(filename)
    ok(f"Screenshot salvo em: {filename}", path=filename)
except ImportError:
    # Fallback: PowerShell nativo (sem dependência)
    ps_cmd = f"""
Add-Type -AssemblyName System.Windows.Forms
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($screen.Width, $screen.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bmp)
$graphics.CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
$bmp.Save('{filename}')
"""
    try:
        subprocess.run(["powershell", "-Command", ps_cmd], capture_output=True, timeout=10)
        ok(f"Screenshot salvo em: {filename}", path=filename)
    except Exception as e:
        err(f"Erro ao tirar screenshot: {e}. Instale Pillow: py -m pip install pillow")
