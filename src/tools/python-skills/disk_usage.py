import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

try:
    result = subprocess.run(
        ["powershell", "-Command", """
Get-PSDrive -PSProvider FileSystem | 
Where-Object { $_.Used -gt 0 } |
Select-Object Name, @{N='Total_GB';E={[math]::Round(($_.Used+$_.Free)/1GB,1)}}, @{N='Used_GB';E={[math]::Round($_.Used/1GB,1)}}, @{N='Free_GB';E={[math]::Round($_.Free/1GB,1)}} |
Format-Table -AutoSize | Out-String
        """],
        capture_output=True, text=True, timeout=10
    )
    ok(f"Discos:\n{result.stdout.strip()}")
except Exception as e:
    err(f"Erro ao obter disco: {e}")
