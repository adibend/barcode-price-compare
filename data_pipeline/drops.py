"""Price drops for the app's Deals tab and the price-drop emails.

Compares today's index with the previous one and writes drops.json:

    {"generated_at": "...", "drops": [[barcode, name, chain, old, new, date], ...]}

The daily job samples a few branches of each chain, and not always the same
ones, so a cheaper branch showing up must not look like a price drop. A chain is
compared only when both runs read exactly the same branches, and a drop counts
only when the HIGHEST price seen today is below the LOWEST seen before. Drops stay for a week, unless
the price went back up.

Usage: python drops.py --prices new.tsv.gz --dates new.json \
         --stores new-stores.json --previous-stores old-stores.json --previous old.tsv.gz --previous-dates old.json --previous-drops drops.json --out drops.json
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

from price_index import PriceIndex

MIN_AMOUNT = 0.5
MIN_PERCENT = 5
MAX_PERCENT = 70   # more than this is almost always a data error or a changed pack size
KEEP_DAYS = 7
MAX_DROPS = 2000


def find_drops(new: PriceIndex, old: PriceIndex, new_dates: dict, old_dates: dict,
               new_stores: dict, old_stores: dict) -> list[list]:
    fresh = {c for c, when in new_dates.items() if when and old_dates.get(c) and when > old_dates[c]
             and new_stores.get(c) and new_stores[c] == old_stores.get(c)}
    drops = []
    for barcode, product in new.products.items():
        before = old.products.get(barcode)
        if before is None or not product.name:
            continue
        for chain, price in product.chains.items():
            was = before.chains.get(chain)
            if chain not in fresh or was is None:
                continue
            amount = was.low - price.high
            percent = amount / was.low * 100 if was.low else 0
            if amount >= MIN_AMOUNT and MIN_PERCENT <= percent <= MAX_PERCENT:
                drops.append([barcode, product.name, chain, was.low, price.high, new_dates[chain]])
    return drops


def merge(today: list[list], earlier: list[list], new: PriceIndex, now: dt.datetime) -> list[list]:
    """Today's drops plus last week's that still hold; the first old price is kept while it falls."""
    out = {}
    for barcode, name, chain, was, price, when in earlier:
        current = new.products.get(barcode)
        current = current.chains.get(chain) if current else None
        if current and current.high <= price and now - dt.datetime.fromisoformat(when) < dt.timedelta(days=KEEP_DAYS):
            out[(barcode, chain)] = [barcode, name, chain, was, current.high, when]
    for row in today:
        kept = out.get((row[0], row[2]))
        out[(row[0], row[2])] = [*row[:3], max(row[3], kept[3]) if kept else row[3], *row[4:]]
    return sorted(out.values(), key=lambda d: (d[4] / d[3], d[0]))[:MAX_DROPS]


def read_json(path, default):
    return json.loads(Path(path).read_text(encoding="utf-8")) if path and Path(path).exists() else default


def main(argv=None) -> int:
    parser = argparse.ArgumentParser()
    for name in ("--prices", "--dates", "--out"):
        parser.add_argument(name, required=True)
    for name in ("--stores", "--previous", "--previous-dates", "--previous-stores", "--previous-drops"):
        parser.add_argument(name)
    args = parser.parse_args(argv)
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    new = PriceIndex.read_gzip(args.prices)
    today = []
    if args.previous and Path(args.previous).exists():
        today = find_drops(new, PriceIndex.read_gzip(args.previous), read_json(args.dates, {}), read_json(args.previous_dates, {}),
                           read_json(args.stores, {}), read_json(args.previous_stores, {}))
    drops = merge(today, read_json(args.previous_drops, {}).get("drops", []), new, now)
    Path(args.out).write_text(json.dumps({"generated_at": now.isoformat(), "drops": drops}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Price drops: {len(today)} new, {len(drops)} shown")
    return 0


if __name__ == "__main__":
    sys.exit(main())
