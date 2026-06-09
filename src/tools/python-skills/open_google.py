import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in, open_url

args = args_in()
query = args.get("query", "")

if query:
    import urllib.parse
    url = f"https://www.google.com/search?q={urllib.parse.quote(query)}"
    open_url(url)
    ok(f"Pesquisei no Google: {query}")
else:
    open_url("https://www.google.com")
    ok("Google aberto no navegador.")
