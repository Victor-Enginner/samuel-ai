# 🛡️ Playbook de Defesa Local — GUARDIÃO
**Criado:** 2026-09-16 · **Incidente de referência:** C2 `51.77.132.82` (2026-08-14, ver `relatorio-c2-51.77.132.82.md`)

---

## 1. Resultado da triagem de hoje (16/09/2026)

| Checagem | Resultado |
|---|---|
| Conexões ativas p/ `51.77.132.82` ou portas 9100/9600 | ✅ NENHUMA |
| Processos mineradores (xmrig, minerd, cgminer…) | ✅ NENHUM |
| CPU anormal (top 10 processos) | ✅ Normal (browser/Code/python do Samuel) |
| Tarefas agendadas suspeitas | ✅ Nenhuma |
| Run keys de persistência | ⚠️ Todas identificadas como apps legítimos (OneDrive, Discord, Steam, Riot, TeraBox…) |
| Windows Defender | ✅ Ativo, assinaturas de 16/09 11:34, quick scan em 16/09 02:13 |
| Histórico de ameaças Defender | ⚠️ Só o instalador "sponsored" de FileZilla (baixado por Hydra Launcher) — PUA, não C2 |
| Arquivo hosts | ✅ Limpo |
| Serviços auto com caminho incomum | ✅ Nenhum |
| WMI event subscriptions | ✅ Só o `SCM Event Log Consumer` padrão do Windows |
| Key OpenRouter comprometida de agosto | ✅ Já removida do .env (existe key nova — **rotacionar mesmo assim**) |
| Discord em `C:\ProgramData\Victor Ads\Discord` | ✅ Legítimo — assinatura válida Discord Inc., SHA256 `64026b8f...c53cd0e64` |

**Veredito: máquina SEM indicadores do incidente de agosto.** A VM Kali foi o vetor, não este Windows.

### ⚠️ Pendências de segurança (fazer esta semana)
1. **Rotacionar a key OpenRouter atual** (`sk-or-v1-4a25...`) em https://openrouter.ai/keys — o .env existia numa máquina alvo de incidente.
2. **Rotacionar TODAS as keys do `.env`** (Groq, Gemini, etc.) — mesma lógica.
3. **Remover Hydra Launcher + FileZilla sponsored installer** de `D:\` — PUA persistente detectado 4x pelo Defender.
4. **Rodar um Full Scan do Defender** (nunca rodou um, só quick):
   ```powershell
   powershell -ExecutionPolicy Bypass -Command "Start-MpScan -ScanType FullScan"
   ```
5. **Snapshot/backup do projeto** antes de mexer em mais nada.

---

## 2. Bloqueios (GUARDIÃO)

### ✅ STATUS: APLICADO em 16/09/2026 (verificado)
- Firewall: `GUARDIAO-BLOCK-51.77.132.82` in+out ATIVO (2 regras)
- Hosts: `hfhlty7nkvr3ynxfpjj54df.com` e `norm4vv75nkcbkdr4ol.com` → 0.0.0.0
- Log da execução: `guardiao_resultado.log`

> ⚠️ Lição técnica: o `bloquear_c2.ps1` deve ficar SEM acentos — o Windows
> PowerShell 5.1 lê arquivos UTF-8 sem BOM como ANSI e o parser quebra
> (`TerminatorExpectedAtEndOfString`). O wrapper `run_elevated_guardiao.ps1`
> abre a janela elevada e salva o resultado no log.

### Aplicar (PowerShell como Administrador):
```powershell
cd "C:\Users\Victor Ads\Desktop\jarvis samuel\samuel-ai\security"
powershell -ExecutionPolicy Bypass -File .\bloquear_c2.ps1
# opcional, se não usar impressora de rede:
powershell -ExecutionPolicy Bypass -File .\bloquear_c2.ps1 -BloquearPortas
```

O que faz:
- **Firewall**: bloqueia in+out para `51.77.132.82` (lista em `data/malicious-ips.txt` — adicione IPs novos lá e rode de novo)
- **Hosts**: `hfhlty7nkvr3ynxfpjj54df.com` e `norm4vv75nkcbkdr4ol.com` → `0.0.0.0`
- **-BloquearPortas**: mata saída TCP 9100 (C2) e 9600 (mining proxy)

### Reverter:
```powershell
Remove-NetFirewallRule -DisplayName "GUARDIAO-BLOCK-51.77.132.82"
# e remova as linhas 0.0.0.0 do hosts
```

---

## 3. Rotina de monitoramento (semanal, 2 min)

Cole no PowerShell e salve o output:
```powershell
# 1. Conexões estranhas
netstat -ano | findstr "9100 9600 51.77.132"
# 2. Mineradores
tasklist | findstr /i "xmrig miner monero stratum"
# 3. Defender: detecções da semana
Get-MpThreatDetection | Sort InitialDetectionTime -Descending | Select -First 5
# 4. CPU do sistema (minerador = CPU alta constante)
Get-Process | Sort CPU -Descending | Select -First 5 Name,Id
```

Gatilhos de alerta:
- Qualquer linha no item 1 → investigar PID com `Get-Process -Id <PID> | Select Path`
- CPU alta constante num processo desconhecido → triagem imediata
- Detecção nova no Defender → não ignorar, ler o path

---

## 4. Agentes de segurança instalados

| Agente | Onde | Como subir | Pra quê |
|---|---|---|---|
| **HexStrike AI v6** | `agents/hexstrike-ai/` (venv pronto, core instalado) | `bash samuel-ai/security/start_agents.sh` → `http://localhost:8888/health` | Servidor MCP com 150+ tools (nmap, nuclei, sqlmap…) que qualquer agente de IA (Samuel, Cline, Claude) pode chamar via protocolo MCP |
| **METATRON** | `agents/METATRON/` (só código) | **VM Kali/Parrot** — Python + Ollama + MariaDB (README na pasta) | Analisador de recon local com LLM offline (qwen3.5). Linux-only. |
| **Awesome-AI-Hacking-Agents** | `agents/Awesome-AI-Hacking-Agents/` | Só referência (lista de 80+ agentes) | Catálogo pra escolher próximos agentes |

### ⚠️ Realidade do HexStrike no Windows (testado 16/09):
O server **sobe e fica `healthy`**, mas só **3/127 tools** existem no Windows (curl, file, xxd).
O arsenal ofensivo (nmap, sqlmap, hydra, nuclei…) é binário Linux. Dois caminhos:
- **Windows (OK pra testar a API/integração MCP):** `bash samuel-ai/security/start_agents.sh`
  → `http://localhost:8888/health` (primeira chamada demora ~9s; logs em `agents/hexstrike-ai/hexstrike.log`)
- **Poder total:** rode o HexStrike **dentro da VM Kali** (`python3 hexstrike_server.py`) —
  lá o Kali já traz a maioria das 150+ tools. O MCP client (Samuel/Claude) aponta pro IP da VM.

> ⚠️ NUNCA use `taskkill` sem conferir antes a CommandLine do PID:
> `powershell "Get-CimInstance Win32_Process -Filter 'ProcessId=<PID>' | Select CommandLine"`
> (lição de 16/09: quase matamos um bot do usuário por confiar só no nome do processo)

### Integrar o HexStrike ao Samuel AI (futuro):
O HexStrike expõe um endpoint MCP (`hexstrike_mcp.py --server http://localhost:8888`).
Quando o Samuel ganhar suporte a MCP, registre o server apontando pra esse comando —
as 150+ tools viram tools do Samuel automaticamente.

### "hackagent":
Não existe agente com esse nome na lista Awesome-AI-Hacking-Agents nem instalado no seu disco.
Se você quer um agente de hacking específico chamado assim, me passa o link do repositório.

---

## 5. Lição do incidente de agosto (por que isso importa)

O vetor suspeito foi **supply-chain via pacote npm/opencode** na VM Kali + **key OpenRouter vazada**.
O que já existe no Samuel como resposta direta (auditoria de 16/09):
- **Canary tokens** em `data/canary.env` — se alguém ler o .env falso, alerta em `data/canary_alerts.jsonl`
- **Jail de workspace** no `file_io.js` — traversal não sai do HOME/cwd
- **spawn sem shell** no `python_skill.js` — command injection impossível por construção
- **Approval gate real** — ferramentas sensíveis esperam "sim" do usuário

A defesa em camadas é: **GUARDIÃO (rede) + Defender (arquivo) + canary (detecção) + jail (contenção)**.
