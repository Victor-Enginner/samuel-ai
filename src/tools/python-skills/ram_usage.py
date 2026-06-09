import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

try:
    result = subprocess.run(
        ["powershell", "-Command", """
$os = Get-CimInstance Win32_OperatingSystem
$total = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
$free  = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
$used  = [math]::Round($total - $free, 1)
$pct   = [math]::Round(($used / $total) * 100, 0)
Write-Output "$used $total $pct"
        """],
        capture_output=True, text=True, timeout=10
    )
    parts = result.stdout.strip().split()
    if len(parts) == 3:
        used, total, pct = parts
        ok(f"RAM: {used}GB usados de {total}GB ({pct}% em uso)",
           used_gb=float(used), total_gb=float(total), percent=int(pct))
    else:
        ok(result.stdout.strip())
except Exception as e:
    err(f"Erro ao obter RAM: {e}")
