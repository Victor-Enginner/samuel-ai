import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

def main():
    try:
        if len(sys.argv) > 1:
            query = " ".join(sys.argv[1:])
            import urllib.parse
            url = f"https://www.google.com/search?q={urllib.parse.quote(query)}"
        else:
            query = ""
            url = "https://www.google.com"
        
        # Windows: use webbrowser or os.startfile for reliability
        import webbrowser
        webbrowser.open(url)
        
        if query:
            ok(f"Pesquisei no Google: {query}")
        else:
            ok("Google aberto no navegador.")
    except Exception as e:
        err(f"Falha ao abrir o Google: {str(e)}")

if __name__ == "__main__":
    main()