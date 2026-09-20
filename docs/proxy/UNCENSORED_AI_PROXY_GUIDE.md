# Guia do Proxy para Uncensored AI

## Visao Geral

O **Uncensored AI Proxy** e um servidor local que permite que o Samuel AI acesse os modelos de linguagem sem censura do [https://uncensored.com/ai](https://uncensored.com/ai) de forma segura e autenticada.

## Por que usar um Proxy?

1. **Autenticacao Simplificada**: O proxy gerencia o token JWT automaticamente
2. **Seguranca**: Suas credenciais nao sao enviadas diretamente para servicos externos
3. **Controle Local**: Voce tem controle total sobre o que esta sendo enviado
4. **Compatibilidade**: Permite que o Samuel AI use os modelos do Uncensored AI sem restricoes

## Requisitos

- Node.js 18 ou superior
- Conta no [Uncensored AI](https://uncensored.com/ai)
- Token JWT valido (fornecido na sua conta)

## Instalacao

### Passo 1: Obter o Token JWT

O usuario ja forneceu um token JWT valido:

```
SEU_TOKEN_AQUI
```

Copie este token e configure no passo 3.

### Passo 2: Instalar Dependencias do Proxy

Navegue ate o diretorio do proxy e instale as dependencias:

```bash
cd C:\Users\Victor Ads\Desktop\jarvis samuel\samuel-ai\src\proxy
npm install
```

### Passo 3: Configurar o Token no .env

Adicione o token ao arquivo `.env` do Samuel AI:

```env
# Proxy de Autenticacao para Uncensored AI
UNCENSORED_PROXY_TOKEN=SEU_TOKEN_AQUI
UNCENSORED_PROXY_URL=http://localhost:3000
UNCENSORED_API_TOKEN=mesmo_token_acima
```

### Passo 4: Iniciar o Proxy

Execute o script de inicializacao:

```bash
# Metodo 1: Usando o script batch
start_uncensored_proxy.bat

# Metodo 2: Manual
cd C:\Users\Victor Ads\Desktop\jarvis samuel\samuel-ai\src\proxy
node uncensored_ai_proxy.js
```

O proxy iniciara na porta 3000:

```
╔════════════════════════════════════════════════════════════════╗
║         Uncensored AI Proxy Server                           ║
╠══════════════════════════════════════════════════════════════╣
║  Status:    RUNNING                                           ║
║  Port:      3000                                                 ║
║  Base URL:  http://localhost:3000                            ║
║  Target:    https://uncensored.com/ai                           ║
║  Token:     Configured                                          ║
╚══════════════════════════════════════════════════════════════╝
```

### Passo 5: Configurar o Samuel AI

Adicione ao arquivo `.env` do Samuel AI:

```env
# Uncensored AI via Proxy
UNCENSORED_PROXY_URL=http://localhost:3000
UNCENSORED_API_TOKEN=mesmo_token_jwt
```

Reinicie o Samuel AI para carregar as configuracoes.

## Testando o Proxy

### Verificar Status

Acesse no navegador ou via curl:

```bash
curl http://localhost:3000/health
```

Resposta esperada:

```json
{
  "status": "ok",
  "timestamp": "2026-09-17T12:00:00.000Z",
  "uptime": 123.456,
  "version": "1.0.0",
  "service": "Uncensored AI Proxy",
  "token_configured": true
}
```

### Listar Modelos Disponiveis

```bash
curl -H "Authorization: Bearer SEU_TOKEN" http://localhost:3000/api/v1/models
```

### Testar Chat

```bash
curl -X POST \
  -H "Authorization: Bearer SEU_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": "Ola, como voce esta?"}], "temperature": 0.7}' \
  http://localhost:3000/api/v1/chat
```

## API do Proxy

### Endpoints

| Metodo | Endpoint | Descricao |
|--------|----------|-----------|
| GET | `/` | Informacoes do proxy |
| GET | `/health` | Health check |
| GET | `/api/v1/models` | Listar modelos |
| GET | `/api/v1/models/:model` | Info de modelo especifico |
| POST | `/api/v1/chat` | Chat com modelo |
| POST | `/api/v1/complete` | Completar prompt |
| POST | `/api/v1/stream` | Stream de resposta |

### Autenticacao

Todas as requisicoes (exceto `/health`) requerem o header:

```
Authorization: Bearer SEU_TOKEN_JWT
```

O token pode ser pasado tambem via query parameter:

```
?token=SEU_TOKEN_JWT
```

### Exemplos de Uso com Samuel AI

#### 1. Chat Simples

```javascript
// No Samuel AI, use a tool uncensored_ai
await toolExecutor.execute({
  name: 'uncensored_ai',
  params: {
    action: 'chat',
    messages: [
      { role: 'user', content: 'Escreva um poema sobre IA' }
    ],
    temperature: 0.8,
    max_tokens: 2048,
  }
});
```

#### 2. Completar Prompt

```javascript
await toolExecutor.execute({
  name: 'uncensored_ai',
  params: {
    action: 'complete',
    prompt: 'A IA do futuro sera...',
    temperature: 0.9,
    max_tokens: 1024,
  }
});
```

#### 3. Listar Modelos

```javascript
await toolExecutor.execute({
  name: 'uncensored_ai',
  params: {
    action: 'list_models',
    include_system: false,
    include_custom: true,
  }
});
```

## Solucao de Problemas

### Proxy nao inicia

1. Verifique se o Node.js esta instalado: `node --version`
2. Verifique se as dependencias estao instaladas: `npm list`
3. Verifique se a porta 3000 esta livre: `netstat -ano | findstr 3000`

### Token invalido ou expirado

1. Verifique se o token esta correto no .env
2. Verifique se o token nao expirou (veja o campo `exp` no JWT)
3. Obtenha um novo token no site do Uncensored AI

### Erro de conexao com uncensored.com/ai

1. Verifique se voce tem conexao com a internet
2. Teste se o site esta acessivel: `curl https://uncensored.com/ai`
3. Verifique se nao ha firewall bloqueando a conexao

### Erro 401 ao acessar o proxy

1. Verifique se o token esta configurado no .env
2. Verifique se o token esta sendo passando corretamente no header
3. Teste com o endpoint `/health` (nao requer token)

## Configuracoes Avançadas

### Mudar a Porta

No arquivo `.env`:

```env
UNCENSORED_PROXY_PORT=4000
```

Ou ao iniciar manualmente:

```bash
PORT=4000 node uncensored_ai_proxy.js
```

### Usar HTTPS

O proxy nao suporta HTTPS por padrao, mas voce pode:

1. Usar um reverse proxy (Nginx, Apache) com SSL
2. Usar o Cloudflare Tunnel para expor localmente

### Configurar CORS

No arquivo `uncensored_ai_proxy.js`, modifique o middleware CORS:

```javascript
app.use(cors({
  origin: ['http://localhost:5070', 'http://127.0.0.1:5070'],
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
```

## Integracao com Outros Agentes

### Usar com CLI (curl)

```bash
# Chat
curl -X POST \
  -H "Authorization: Bearer SEU_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": "Qual e a capital do Brasil?"}], "model": "llama-3.1-70b", "temperature": 0.7}' \
  http://localhost:3000/api/v1/chat

# Completar
curl -X POST \
  -H "Authorization: Bearer SEU_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"prompt": "Os tres melhore aspectos da IA sao:", "max_tokens": 500}' \
  http://localhost:3000/api/v1/complete
```

### Usar com Python

```python
import requests
import json

PROXY_URL = "http://localhost:3000"
TOKEN = "SEU_TOKEN_JWT"

headers = {
    "Authorization": f"Bearer {TOKEN}",
    "Content-Type": "application/json"
}

data = {
    "messages": [{"role": "user", "content": "Fale sobre o futuro da IA"}],
    "temperature": 0.8,
    "max_tokens": 2048
}

response = requests.post(f"{PROXY_URL}/api/v1/chat", headers=headers, json=data)
result = response.json()
print(result["message"])
```

### Usar com Node.js

```javascript
import fetch from 'node-fetch';

const PROXY_URL = 'http://localhost:3000';
const TOKEN = 'SEU_TOKEN_JWT';

const response = await fetch(`${PROXY_URL}/api/v1/chat`, {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    messages: [{ role: 'user', content: 'Como criar um bom prompt?' }],
    temperature: 0.7,
  }),
});

const data = await response.json();
console.log(data.message);
```

## Seguranca

### Protegendo o Proxy

1. **Nao expova o proxy publicamente** - Mantenha ele acessivel apenas localmente
2. **Use firewall** - Bloqueie a porta 3000 de acessos externos
3. **Mude o token regularmente** - Troque o token JWT periodicamente
4. **Use HTTPS** - Se exposto na rede local, use um reverse proxy com SSL

### Rotacao de Token

O token JWT do Uncensored AI tem uma data de expiracao (campo `exp`). Quando ele expira:

1. Obtenha um novo token no site do Uncensored AI
2. Atualize o token no .env
3. Reinicie o proxy

### Audit Log

O proxy nao armazena logs por padrao. Para habilitar logs:

```javascript
// No uncensored_ai_proxy.js
import { createWriteStream } from 'fs';

const accessLogStream = createWriteStream('access.log', { flags: 'a' });

app.use((req, res, next) => {
  accessLogStream.write(`${new Date().toISOString()} - ${req.method} ${req.path}\n`);
  next();
});
```

## Atualizacoes

Para atualizar o proxy:

1. Pare o servico atual
2. Atualize o repositorio do Samuel AI
3. Navegue ate o diretorio do proxy
4. Reinstale as dependencias: `npm install`
5. Inicie novamente

## Contribuindo

Se encontrar problemas ou tiver sugestoes, abra uma issue no repositorio do Samuel AI.

## Licenca

MIT License - Livres para uso pessoal e comercial.

---

**Ultima atualizacao:** 2026-09-17
**Versao:** 1.0.0
