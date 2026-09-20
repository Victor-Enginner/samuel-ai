import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

args = sys.argv[1:]
query = ""

if args:
    query = args[0]

if query:
    import urllib.parse
    import webbrowser
    url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}"
    webbrowser.open(url)
    ok(f"Abri o YouTube pesquisando: {query}")
else:
    import webbrowser
    webbrowser.open("https://www.youtube.com")
    ok("YouTube aberto no navegador.")