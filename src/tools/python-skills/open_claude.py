import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, open_url

open_url("https://claude.ai")
ok("Claude AI aberto no navegador.")
