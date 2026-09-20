#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
airllm_bridge — ponte do Samuel AI para o AirLLM (https://github.com/lyogavin/airllm)

Expõe um servidor HTTP OpenAI-compatível (/v1/chat/completions e /v1/models) que
carrega modelos gigantes (70B+) em pouquíssima VRAM usando o AirLLM (layer-wise
streaming). No hardware do Samuel (i7-3770S, CPU-only, 16GB RAM) a inferência é
lenta — o objetivo é ter acesso a modelos 70B+ OFFLINE como fallback de reasoning,
quando a nuvem cai ou as cotas free acabam.

Uso:
    py src/media/airllm/airllm_bridge.py --port 7020 --model Qwen/Qwen3-32B

Instalação (uma vez):
    pip install airllm

O Samuel fala com esta ponte como se fosse qualquer API OpenAI
(AIRLLM_URL=http://127.0.0.1:7020/v1 no .env).
"""

import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# Estado global do modelo (carregado sob demanda, lazy)
_model = None
_tokenizer = None
_model_lock = threading.Lock()
_model_name = None
_max_length = 128
_loaded_at = 0.0
_last_error = None


def _log(msg):
    print(f"[airllm] {msg}", flush=True)


def _ensure_model():
    """Carrega o modelo AirLLM sob demanda (primeira chamada pode demorar MUITO)."""
    global _model, _tokenizer, _model_name, _max_length, _loaded_at, _last_error
    if _model is not None:
        return True
    with _model_lock:
        if _model is not None:
            return True
        try:
            from airllm import AutoModel  # import preguiçoso: não exige airllm no boot
            _log(f"carregando modelo '{_model_name}' (pode demorar vários minutos na 1ª vez)...")
            start = time.time()
            _model = AutoModel.from_pretrained(_model_name, max_length=_max_length)
            _tokenizer = _model.tokenizer
            _loaded_at = time.time()
            _last_error = None
            _log(f"modelo pronto em {time.time() - start:.0f}s")
            return True
        except Exception as exc:  # noqa: BLE001
            _last_error = str(exc)[:300]
            _log(f"FALHA ao carregar modelo: {_last_error}")
            return False


def _build_chat_prompt(messages):
    """Converte mensagens estilo OpenAI em um único prompt de texto."""
    parts = []
    for msg in messages:
        role = str(msg.get("role", "user"))
        content = msg.get("content", "")
        if isinstance(content, list):  # formato multimodal: usa só os trechos de texto
            content = " ".join(
                chunk.get("text", "") for chunk in content
                if isinstance(chunk, dict) and chunk.get("type") == "text"
            )
        if role == "system":
            parts.append(f"[INSTRUÇÕES]\n{content}")
        elif role == "assistant":
            parts.append(f"[ASSISTENTE]\n{content}")
        else:
            parts.append(f"[USUÁRIO]\n{content}")
    parts.append("[ASSISTENTE]")
    return "\n\n".join(parts)


def _generate(messages, max_new_tokens, temperature):
    """Roda a inferência AirLLM e devolve o texto gerado."""
    if not _ensure_model():
        raise RuntimeError(_last_error or "modelo AirLLM não carregado")

    prompt = _build_chat_prompt(messages)
    inputs = _tokenizer(
        [prompt],
        return_tensors="pt",
        return_attention_mask=False,
        truncation=True,
        max_length=_max_length,
        padding=False,
    )
    # temperatura: AirLLM não expõe sampling completo; repetição penalizada via greedy
    # simples é aceitável para o caso de uso (fallback reasoning offline).
    output = _model.generate(
        inputs["input_ids"],
        max_new_tokens=max(1, int(max_new_tokens)),
        use_cache=True,
        return_dict_in_generate=True,
    )
    text = _tokenizer.decode(output.sequences[0])
    # remove o eco do prompt quando o decoder devolve tudo
    if text.startswith(prompt):
        text = text[len(prompt):]
    return text.strip()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # silencia log padrão verboso
        pass

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/") in ("/v1/models", "/models"):
            self._json(200, {
                "object": "list",
                "data": [{
                    "id": _model_name,
                    "object": "model",
                    "owned_by": "airllm",
                    "loaded": _model is not None,
                }],
            })
            return
        if self.path.rstrip("/") == "/health":
            self._json(200, {
                "ok": True,
                "model": _model_name,
                "loaded": _model is not None,
                "loaded_at": _loaded_at,
                "last_error": _last_error,
            })
            return
        self._json(404, {"error": "rota não encontrada"})

    def do_POST(self):
        if not self.path.rstrip("/").endswith("/chat/completions"):
            self._json(404, {"error": "rota não encontrada"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > 4 * 1024 * 1024:
                self._json(400, {"error": "corpo inválido"})
                return
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            self._json(400, {"error": f"JSON inválido: {exc}"})
            return

        messages = payload.get("messages") or []
        if not messages:
            self._json(400, {"error": "messages é obrigatório"})
            return

        max_tokens = payload.get("max_tokens") or 512
        temperature = payload.get("temperature") or 0.7
        start = time.time()
        try:
            text = _generate(messages, max_tokens, temperature)
        except Exception as exc:  # noqa: BLE001
            self._json(503, {"error": {"message": f"AirLLM indisponível: {exc}", "type": "airllm_error"}})
            return

        elapsed = time.time() - start
        self._json(200, {
            "id": f"chatcmpl-airllm-{int(time.time())}",
            "object": "chat.completion",
            "created": int(time.time()),
            "model": _model_name,
            "choices": [{
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }],
            "usage": {
                # estimativa grosseira — AirLLM não devolve contadores
                "prompt_tokens": int(len(json.dumps(messages)) / 2.5),
                "completion_tokens": int(len(text) / 2.5),
                "total_tokens": int((len(json.dumps(messages)) + len(text)) / 2.5),
            },
            "_samuel_meta": {"generation_seconds": round(elapsed, 1)},
        })


def main():
    global _model_name, _max_length
    parser = argparse.ArgumentParser(description="Ponte AirLLM para o Samuel AI")
    parser.add_argument("--port", type=int, default=int(__import__("os").environ.get("AIRLLM_PORT", "7020")))
    parser.add_argument("--model", default=__import__("os").environ.get("AIRLLM_MODEL", "Qwen/Qwen3-32B"))
    parser.add_argument("--max-length", type=int, default=int(__import__("os").environ.get("AIRLLM_MAX_LENGTH", "128")))
    args = parser.parse_args()

    _model_name = args.model
    _max_length = max(64, args.max_length)

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    _log(f"ponte AirLLM em http://127.0.0.1:{args.port}/v1 (modelo={_model_name}, max_length={_max_length})")
    _log("modelo carrega SOB DEMANDA na primeira mensagem — tenha paciência no i7")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        _log("encerrada")


if __name__ == "__main__":
    main()
