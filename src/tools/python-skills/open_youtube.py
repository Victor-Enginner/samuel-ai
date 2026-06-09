import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in, open_url

args = args_in()
query = args.get("query", "")

if query:
    import urllib.parse
    url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}"
    open_url(url)
    ok(f"Abri o YouTube pesquisando: {query}")
else:
    open_url("https://www.youtube.com")
    ok("YouTube aberto no navegador.")
