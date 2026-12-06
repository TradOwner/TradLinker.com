#!/usr/bin/env python3
"""Rafraichit le compteur avant le build Pages, sans jeton ni ecriture GitHub.

Si le bot est indisponible, reutilise le dernier compteur publie. Au premier
deploiement seulement, le fichier du depot contient le chiffre fourni par
le proprietaire. Les dates originales sont conservees pendant un incident.
"""

import argparse
import json
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

from site_stats import load_stats, validate_stats


ROOT = Path(__file__).resolve().parents[1]
STATS_FILE = ROOT / "src" / "config" / "stats.json"
API_URL = "https://tradlinker.koyeb.app/api/public/stats"
PUBLISHED_URL = "https://tradlinker.com/stats.json"


def read_remote_stats(url):
    request = Request(url, headers={
        "Accept": "application/json",
        "User-Agent": "TradLinker-Website-Stats/1.0",
    })
    with urlopen(request, timeout=15) as response:
        raw = response.read(65_537)
    if len(raw) > 65_536:
        raise ValueError("Reponse de statistiques trop volumineuse")
    return validate_stats(json.loads(raw))


def refresh_stats(path=STATS_FILE, api_url=API_URL, published_url=PUBLISHED_URL):
    stats = None
    origin = ""
    for url, candidate_origin in ((api_url, "bot"), (published_url, "dernier site publie")):
        try:
            candidate = read_remote_stats(url)
            if candidate_origin == "bot" and candidate["source"] != "discord_gateway":
                raise ValueError("L'API du bot doit fournir un compteur Discord")
            stats, origin = candidate, candidate_origin
            break
        except (URLError, OSError, ValueError, KeyError, TypeError) as error:
            print(f"Statistiques {candidate_origin} indisponibles ({type(error).__name__}).")
    if stats is None:
        stats = load_stats(path)
        origin = "valeur de secours du depot"
    if origin != "bot":
        print("::warning::API du bot indisponible : conservation du dernier compteur valide.")
    path = Path(path)
    path.write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Compteur : {stats['server_count']} serveurs ({origin}).")
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STATS_FILE)
    args = parser.parse_args()
    refresh_stats(args.output)


if __name__ == "__main__":
    main()
