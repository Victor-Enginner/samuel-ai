import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
top = args.get("top", 10)

try:
    result = subprocess.run(
        ["powershell", "-Command", f"""
Get-Process | Sort-Object CPU -Descending | 
Select-Object -First {top} Name, @{{N='CPU_s';E={{[math]::Round($_.CPU,1)}}}}, @{{N='RAM_MB';E={{[math]::Round($_.WorkingSet/1MB,0)}}}} |
Format-Table -AutoSize | Out-String
        """],
        capture_output=True, text=True, timeout=10
    )
    ok(f"Top {top} processos por CPU:\n{result.stdout.strip()}")
except Exception as e:
    err(f"Erro ao listar processos: {e}")
