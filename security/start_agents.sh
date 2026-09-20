#!/usr/bin/env bash
# =====================================================================
# GUARDIÃO — iniciar agentes de segurança
# Uso:  bash samuel-ai/security/start_agents.sh
#
# Sobe o HexStrike AI MCP Server (150+ tools para agentes de IA).
# O METATRON é Linux-only (Parrot/apt/MariaDB) — rode dentro da VM
# Kali, seguindo o README dele em agents/METATRON/.
# =====================================================================
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HEXSTRIKE_DIR="$SCRIPT_DIR/../../agents/hexstrike-ai"
PY="$HEXSTRIKE_DIR/hexstrike-env/Scripts/python.exe"
PORT="${HEXSTRIKE_PORT:-8888}"

echo "=== 1/2. HexStrike AI MCP Server ==="
if [ ! -f "$PY" ]; then
    echo "venv não encontrado — criando e instalando core..."
    (cd "$HEXSTRIKE_DIR" && python -m venv hexstrike-env \
      && ./hexstrike-env/Scripts/python -m pip install --quiet flask requests psutil "fastmcp<1.0.0" beautifulsoup4 aiohttp)
fi

echo "Iniciando servidor na porta $PORT..."
# PYTHONUTF8=1: o banner do HexStrike tem emoji e o console cp1252 do Windows quebra sem isso
# Health demora ~9s na primeira chamada (varre 127 tools) — timeout de 25s
(cd "$HEXSTRIKE_DIR" && PYTHONUTF8=1 "$PY" hexstrike_server.py --port "$PORT" > hexstrike.log 2>&1 &
 SERVER_PID=$!
 sleep 10
 for i in $(seq 1 10); do
   HEALTH=$(curl -s -m 25 "http://localhost:$PORT/health" || true)
   if echo "$HEALTH" | grep -q '"status"'; then
     echo ""
     echo "✅ HexStrike no ar: http://localhost:$PORT/health"
     echo "$HEALTH" | head -c 400; echo " ..."
     echo "   Logs: $HEXSTRIKE_DIR/hexstrike.log | Parar: taskkill //F //PID $SERVER_PID"
     wait $SERVER_PID
     exit 0
   fi
   sleep 3
 done
 echo "⚠️  Servidor não respondeu ao /health — veja $HEXSTRIKE_DIR/hexstrike.log"
 wait $SERVER_PID)

echo "=== 2/2. METATRON (opcional, VM Kali/Parrot) ==="
cat <<'DICA'
METATRON roda em Linux. Na sua VM Kali:
  git clone https://github.com/sooryathejas/METATRON.git && cd METATRON
  python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt
  sudo apt install nmap whois whatweb curl dnsutils nikto mariadb-server
  ollama pull huihui_ai/qwen3.5-abliterated:4b   # 9b exige 8.4GB RAM
  ollama create metatron-qwen -f Modelfile
  python metatron.py
DICA
