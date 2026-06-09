import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, args_in, open_url

args = args_in()
query = args.get("query", "")
repo  = args.get("repo", "")

if repo:
    open_url(f"https://github.com/{repo}")
    ok(f"Repositório {repo} aberto no GitHub.")
elif query:
    import urllib.parse
    open_url(f"https://github.com/search?q={urllib.parse.quote(query)}")
    ok(f"Pesquisei no GitHub: {query}")
else:
    open_url("https://github.com")
    ok("GitHub aberto no navegador.")
