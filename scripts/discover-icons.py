"""Discover publisher-declared image URLs for static and Pages deployments."""
import json
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.icons, self.images = [], []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "link" and a.get("href"):
            rel = (a.get("rel") or "").lower().split()
            if set(rel) & {"icon", "apple-touch-icon", "apple-touch-icon-precomposed"}:
                sizes = a.get("sizes") or ""
                rank = 500 if any("apple-touch" in x for x in rel) else 400 if sizes == "any" else max([int(x.split("x")[0]) for x in sizes.split() if x.split("x")[0].isdigit()] or [0])
                self.icons.append((rank, a["href"]))
        if tag == "meta" and (a.get("property") or a.get("name") or "").lower() in {"og:image", "og:image:secure_url", "twitter:image", "twitter:image:src"} and a.get("content"):
            self.images.append(a["content"])

p = Path("games.json")
games = json.loads(p.read_text())
changed = False
for game in games:
    url = game.get("url")
    if not url or urlparse(url).scheme != "https":
        continue
    try:
        with urlopen(Request(url, headers={"User-Agent": "SimplyGames icon discovery", "Accept": "text/html"}), timeout=15) as r:
            parser = Metadata()
            parser.feed(r.read(2_000_000).decode("utf-8", errors="replace"))
            base = r.geturl()
        def urls(values):
            return list(dict.fromkeys(u for v in values if (u := urljoin(base, v)).startswith("https://")))
        icons = urls([v for _, v in sorted(parser.icons, reverse=True)])
        art = urls(parser.images)
        specific = [u for u in icons if game["id"] in u.lower()]
        ordered = specific + art + icons if urlparse(url).hostname == "playdaily.org" else icons + art
        candidates = list(dict.fromkeys(game.get("iconCandidates", []) + ordered + urls(["/favicon.ico"])))
        if candidates != game.get("iconCandidates"):
            game["iconCandidates"] = candidates
            changed = True
        print(game["id"], candidates)
    except Exception as exc:
        print(game["id"], "retaining previous icons:", exc)
if changed:
    p.write_text(json.dumps(games, ensure_ascii=False, indent=2) + "\n")
