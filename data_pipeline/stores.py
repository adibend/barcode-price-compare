"""Branch locations for the split-basket feature.

Downloads each chain's Stores file, reads branch addresses, and finds their
coordinates with OpenStreetMap's Nominatim (at most one request a second, and
only for branches not already in the cache from yesterday). Writes stores.json:

    {"generated_at": "...", "chains": {"rami_levy": [[id, name, city, lat, lon], ...]}}

The phone downloads this file and works out the nearest branch itself, so the
user's location never leaves the phone.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from fetch_prices import CHAINS, chain_id_of
from price_index import decompress

USER_AGENT = "sal-chacham-price-compare/1.1 (open-source supermarket price app)"
FIELDS = {"storeid": "id", "storename": "name", "address": "address", "city": "city"}


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def parse_stores(raw: bytes) -> list[dict]:
    """Every <Store>/<STORE>/<Branch> element with an id, in any chain's layout."""
    root = ET.fromstring(decompress(raw))
    found = []
    for element in root.iter():
        if _local(element.tag) not in ("store", "branch"):
            continue
        row = {}
        for child in element:
            key = FIELDS.get(_local(child.tag))
            if key and child.text and child.text.strip():
                row[key] = " ".join(child.text.split())
        if row.get("id"):
            row["id"] = row["id"].lstrip("0") or "0"
            found.append(row)
    return found


def query_of(store: dict) -> str | None:
    address = store.get("address", "")
    city = store.get("city", "")
    if city.isdigit():  # some chains publish a city code, not a name
        city = ""
    if not address and not city:
        return None
    parts = [p for p in (address, city) if p and p.lower() not in ("unknown", "לא ידוע")]
    return ", ".join(parts + ["ישראל"]) if parts else None


def nominatim(query: str) -> tuple[float, float] | None:
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": query, "format": "json", "limit": 1, "countrycodes": "il"})
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "he"})
    with urllib.request.urlopen(request, timeout=30) as response:
        results = json.load(response)
    if not results:
        return None
    return round(float(results[0]["lat"]), 5), round(float(results[0]["lon"]), 5)


def locate(chains: dict[str, list[dict]], cache: dict, geocode=nominatim, budget=600, pause=1.1) -> dict:
    """Coordinates for each branch, reusing the cache when the address is unchanged."""
    out = {}
    used = 0
    for chain_id, stores in chains.items():
        rows = []
        for store in stores:
            query = query_of(store)
            if not query:
                continue
            key = f"{chain_id}:{store['id']}"
            hit = cache.get(key)
            if hit and hit.get("q") == query:
                point = hit.get("p")
            elif used < budget:
                used += 1
                try:
                    point = geocode(query)
                except Exception as error:  # pylint: disable=broad-except
                    print(f"[{key}] geocode failed: {error}", file=sys.stderr)
                    point = None
                cache[key] = {"q": query, "p": point}
                if pause:
                    time.sleep(pause)
            else:
                continue
            if point:
                rows.append([store["id"], store.get("name", ""), store.get("city", ""), point[0], point[1]])
        out[chain_id] = rows
    print(f"Geocoded {used} new addresses", file=sys.stderr)
    return out


def scrape_stores(scraper_name: str, folder: Path) -> None:
    from il_supermarket_scarper import ScarpingTask
    from il_supermarket_scarper.utils import FileTypesFilters

    task = ScarpingTask(
        enabled_scrapers=[scraper_name],
        files_types=[FileTypesFilters.STORE_FILE.name],
        multiprocessing=1,
        output_configuration={"output_mode": "disk", "base_storage_path": str(folder)},
        status_configuration={"database_type": "json", "base_path": str(folder / "status")},
        timeout_in_seconds=60 * 5,
    )
    task.start(limit=1)
    task.join()


def main(argv=None, scrape=scrape_stores, geocode=nominatim) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--cache", help="geocode cache (read and rewritten)")
    parser.add_argument("--previous", help="Last published stores.json, kept for chains that fail")
    parser.add_argument("--work-dir", default="store-dumps")
    parser.add_argument("--chains", default=",".join(CHAINS))
    parser.add_argument("--budget", type=int, default=600)
    args = parser.parse_args(argv)

    cache = {}
    if args.cache and Path(args.cache).exists():
        cache = json.loads(Path(args.cache).read_text(encoding="utf-8"))
    previous = {}
    if args.previous and Path(args.previous).exists():
        previous = json.loads(Path(args.previous).read_text(encoding="utf-8")).get("chains", {})

    parsed = {}
    for name in [c.strip() for c in args.chains.split(",") if c.strip()]:
        folder = Path(args.work_dir) / name
        folder.mkdir(parents=True, exist_ok=True)
        try:
            scrape(name, folder)
        except Exception as error:  # pylint: disable=broad-except
            print(f"[{name}] stores download failed: {error}", file=sys.stderr)
        stores = {}
        for path in sorted(folder.rglob("*")):
            if path.is_file() and "store" in path.name.lower() and "status" not in path.parts:
                try:
                    for row in parse_stores(path.read_bytes()):
                        stores[row["id"]] = row
                except Exception as error:  # pylint: disable=broad-except
                    print(f"[{name}] could not parse {path.name}: {error}", file=sys.stderr)
        print(f"[{name}] {len(stores)} branches", file=sys.stderr)
        if stores:
            parsed[chain_id_of(name)] = list(stores.values())

    located = locate(parsed, cache, geocode, args.budget)
    for chain_id, rows in previous.items():
        if not located.get(chain_id):
            located[chain_id] = rows
    result = {
        "generated_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "chains": {k: v for k, v in located.items() if v},
    }
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if args.cache:
        Path(args.cache).write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    for chain_id, rows in result["chains"].items():
        print(f"{chain_id}: {len(rows)} branches with a location")
    return 0


if __name__ == "__main__":
    sys.exit(main())
