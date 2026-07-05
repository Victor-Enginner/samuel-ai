import sys, os
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')

_here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _here)
from _base import args_in, ok, err

import time
import pyautogui
import subprocess

def main():
    args = args_in()
    acao = args.get('acao', '').lower()

    try:
        pyautogui.FAILSAFE = True  # mover mouse para canto superior esquerdo = abort
        pyautogui.PAUSE = 0.15     # pausa entre ações (evita erros)
    except ImportError:
        err('pyautogui não instalado. Execute: pip install pyautogui')
        return

    # ── MOVER MOUSE ────────────────────────────────────────────────────────────
    if acao == 'mover':
        x = int(args.get('x', 0))
        y = int(args.get('y', 0))
        duracao = float(args.get('duracao', 0.3))
        pyautogui.moveTo(x, y, duration=duracao)
        ok(f'Mouse movido para ({x}, {y})')

    # ── CLICAR ────────────────────────────────────────────────────────────────
    elif acao in ('clicar', 'click'):
        x = args.get('x')
        y = args.get('y')
        botao = args.get('botao', 'left')   # left | right | middle
        duplo = bool(args.get('duplo', False))
        if x is not None and y is not None:
            pyautogui.moveTo(int(x), int(y), duration=0.2)
        if duplo:
            pyautogui.doubleClick(button=botao)
        else:
            pyautogui.click(button=botao)
        pos = pyautogui.position()
        ok(f'Clique {"duplo " if duplo else ""}({botao}) em ({pos.x}, {pos.y})')

    # ── DIGITAR TEXTO ─────────────────────────────────────────────────────────
    elif acao in ('digitar', 'escrever', 'type'):
        texto = str(args.get('texto', ''))
        intervalo = float(args.get('intervalo', 0.05))
        pyautogui.typewrite(texto, interval=intervalo)
        ok(f'Digitado: "{texto[:60]}"')

    # ── ATALHO DE TECLADO ─────────────────────────────────────────────────────
    elif acao in ('atalho', 'hotkey', 'tecla'):
        # Aceita string "ctrl+c" ou lista ["ctrl", "c"]
        teclas_raw = args.get('teclas', '')
        if isinstance(teclas_raw, str):
            teclas = [t.strip() for t in teclas_raw.replace('+', ',').split(',') if t.strip()]
        else:
            teclas = [str(t) for t in teclas_raw]

        if not teclas:
            err('Informe as teclas. Ex: "ctrl+c", "alt+f4", "win+d"')
            return

        # Traduz nomes PT-BR para pyautogui
        TRADUZ = {
            'windows': 'win', 'win': 'win', 'super': 'win',
            'ctrl': 'ctrl', 'controle': 'ctrl',
            'alt': 'alt', 'shift': 'shift',
            'enter': 'enter', 'esc': 'escape', 'escape': 'escape',
            'tab': 'tab', 'backspace': 'backspace',
            'delete': 'delete', 'del': 'delete',
            'up': 'up', 'down': 'down', 'left': 'left', 'right': 'right',
            'f1':'f1','f2':'f2','f3':'f3','f4':'f4','f5':'f5',
            'f6':'f6','f7':'f7','f8':'f8','f9':'f9','f10':'f10',
            'f11':'f11','f12':'f12',
            'home': 'home', 'end': 'end', 'pageup': 'pageup', 'pagedown': 'pagedown',
            'print': 'printscreen', 'prtscr': 'printscreen',
            'espaço': 'space', 'espaco': 'space',
        }
        teclas_pg = [TRADUZ.get(t.lower(), t.lower()) for t in teclas]
        pyautogui.hotkey(*teclas_pg)
        ok(f'Atalho executado: {" + ".join(teclas_pg)}')

    # ── ROLAR SCROLL ──────────────────────────────────────────────────────────
    elif acao in ('rolar', 'scroll'):
        direcao  = args.get('direcao', 'baixo').lower()
        cliques  = int(args.get('cliques', 3))
        clicks   = cliques if direcao in ('cima', 'up') else -cliques
        pyautogui.scroll(clicks)
        ok(f'Rolou {abs(cliques)} cliques para {"cima" if clicks > 0 else "baixo"}')

    # ── PRESSIONAR TECLA ──────────────────────────────────────────────────────
    elif acao in ('pressionar', 'press', 'teclar'):
        tecla = str(args.get('tecla', ''))
        vezes = int(args.get('vezes', 1))
        for _ in range(vezes):
            pyautogui.press(tecla)
            if vezes > 1: time.sleep(0.1)
        ok(f'Tecla "{tecla}" pressionada {vezes}x')

    # ── POSIÇÃO DO MOUSE ──────────────────────────────────────────────────────
    elif acao in ('posicao', 'posição', 'onde_mouse', 'pos'):
        pos = pyautogui.position()
        size = pyautogui.size()
        ok(f'Mouse em ({pos.x}, {pos.y}). Tela: {size.width}x{size.height}px')

    # ── ARRASTAR (DRAG) ───────────────────────────────────────────────────────
    elif acao in ('arrastar', 'drag'):
        x1 = int(args.get('x1', 0)); y1 = int(args.get('y1', 0))
        x2 = int(args.get('x2', 0)); y2 = int(args.get('y2', 0))
        duracao = float(args.get('duracao', 0.5))
        pyautogui.moveTo(x1, y1, duration=0.2)
        pyautogui.dragTo(x2, y2, duration=duracao, button='left')
        ok(f'Arrastou de ({x1},{y1}) para ({x2},{y2})')

    elif acao == 'descrever_conexao_hardware':
        resultado = subprocess.run(['powershell.exe', '-Command', 'Get-NetAdapter | Format-Table -Property Name, Status, MacAddress'], capture_output=True, text=True)
        ok(resultado.stdout)

    else:
        err(f'Ação desconhecida: "{acao}". Use: clicar, mover, digitar, atalho, rolar, pressionar, arrastar, posicao')

main()