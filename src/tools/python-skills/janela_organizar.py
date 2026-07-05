import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

# Organiza as janelas abertas lado a lado usando PowerShell
ps = """
Add-Type -AssemblyName System.Windows.Forms
$screens = [System.Windows.Forms.Screen]::AllScreens
$screen = $screens[0].WorkingArea

$procs = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' }
$count = $procs.Count
if ($count -eq 0) { Write-Output 'nenhuma'; exit }

$cols = [Math]::Ceiling([Math]::Sqrt($count))
$rows = [Math]::Ceiling($count / $cols)
$w = [int]($screen.Width / $cols)
$h = [int]($screen.Height / $rows)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int h, bool r);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
}
"@

$i = 0
foreach ($p in $procs) {
    $col = $i % $cols
    $row = [int]($i / $cols)
    $x = $screen.X + $col * $w
    $y = $screen.Y + $row * $h
    [Win32]::ShowWindow($p.MainWindowHandle, 9)
    [Win32]::MoveWindow($p.MainWindowHandle, $x, $y, $w, $h, $true)
    $i++
}
Write-Output "ok:$count"
"""

try:
    result = subprocess.run(["powershell", "-Command", ps], capture_output=True, text=True, timeout=10)
    out = result.stdout.strip()
    if "ok:" in out:
        n = out.split("ok:")[-1]
        ok(f"{n} janelas organizadas lado a lado.")
    elif out == "nenhuma":
        ok("Nenhuma janela aberta para organizar.")
    else:
        ok("Janelas reorganizadas.")
except Exception as e:
    err(f"Erro ao organizar janelas: {e}")
