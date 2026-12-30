"""Download PriceFull files for the big Israeli chains and build the
barcode price index the app reads.

Runs daily in GitHub Actions (.github/workflows/prices-daily.yml). Each chain
is scraped on its own and retried, so one chain being slow or down does not
stop the others. When a chain still fails, its prices from the previous run
are kept (with their old date), so a bad day never empties the app.

Usage:
  python fetch_prices.py --out prices.tsv.gz --dates-out chain_dates.json \
      [--previous old_prices.tsv.gz --previous-dates old_chain_dates.json]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

from price_index import PriceIndex

# Scraper name in il-supermarket-scraper -> display name shown in the app.
CHAINS = {
    "SHUFERSAL": "שופרסל Shufersal",
    "RAMI_LEVY": "רמי לוי Rami Levy",
    "YOHANANOF": "יוחננוף Yohananof",
    "VICTORY_NEW_SOURCE": "ויקטורי Victory",
    "OSHER_AD": "אושר עד Osher Ad",
    "TIV_TAAM": "טיב טעם Tiv Taam",
    "HAZI_HINAM": "חצי חינם Hazi Hinam",
    "YAYNO_BITAN_AND_CARREFOUR": "קרפור Carrefour",
    "KESHET": "קשת טעמים Keshet Teamim",
    "DOR_ALON": "דור אלון Dor Alon",
    # Smaller or local chains, checked on 30.12.2026 to answer GitHub's servers with today's prices.
    "POLIZER": "פוליצר Politzer",
    "SALACH_DABACH": "סאלח דבאח Salah Dabbah",
    "KING_STORE": "קינג סטור King Store",
    "MAAYAN_2000": "מעיין אלפיים Maayan 2000",
    "SHEFA_BARCART_ASHEM": "שפע ברכת השם Shefa Birkat Hashem",
    "SHUK_AHIR": "שוק העיר Shuk Hair",
    "ZOL_VEBEGADOL": "זול ובגדול Zol Vebegadol",
    "BAREKET": "עוף והודו ברקת Bareket",
    "SUPER_SAPIR": "סופר ספיר Super Sapir",
    "GOOD_PHARM": "גוד פארם Good Pharm",
    "WOLT": "וולט מרקט Wolt Market",
}
# Shown in the app only when the person asks for more chains, so a price from a chain with a few
# branches far away doesn't lead by default.
MORE_CHAINS = {"POLIZER", "SALACH_DABACH", "KING_STORE", "MAAYAN_2000", "SHEFA_BARCART_ASHEM", "SHUK_AHIR",
               "ZOL_VEBEGADOL", "BAREKET", "SUPER_SAPIR", "GOOD_PHARM", "WOLT"}
# A chain that keeps failing leaves the app after this long: its prices are no longer worth showing.
MAX_AGE_DAYS = 10


# Short ids the app uses, where they differ from the scraper name.
CHAIN_IDS = {"VICTORY_NEW_SOURCE": "victory", "YAYNO_BITAN_AND_CARREFOUR": "carrefour"}


def too_old(when: str, now: dt.datetime) -> bool:
    return not when or now - dt.datetime.fromisoformat(when) > dt.timedelta(days=MAX_AGE_DAYS)


def chain_id_of(name: str) -> str:
    return CHAIN_IDS.get(name, name.lower())


def scrape_chain(scraper_name: str, folder: Path, stores: int) -> None:
    # Imported here so the index builder and its tests need no scraper deps.
    from il_supermarket_scarper import ScarpingTask
    from il_supermarket_scarper.utils import FileTypesFilters

    task = ScarpingTask(
        enabled_scrapers=[scraper_name],
        files_types=[FileTypesFilters.PRICE_FULL_FILE.name],
        multiprocessing=1,
        output_configuration={
            "output_mode": "disk",
            "base_storage_path": str(folder),
        },
        status_configuration={
            "database_type": "json",
            "base_path": str(folder / "status"),
        },
        timeout_in_seconds=60 * 10,
    )
    task.start(limit=stores)
    task.join()


def price_files(folder: Path):
    for path in sorted(folder.rglob("*")):
        if path.is_file() and "price" in path.name.lower() and "status" not in path.parts:
            yield path


def branch_of(filename: str) -> str:
    """The file's chain and branch, without its time: PriceFull729...-001-066-20261230-155916.xml."""
    return re.sub(r"-\d{8}-?\d{4,6}$", "", filename.split(".")[0])


def collect_chain(index: PriceIndex, name: str, folder: Path, args, scrape=scrape_chain) -> tuple:
    """Download (with retries) and index one chain. Returns (files, items)."""
    attempts = 0 if args.skip_download else args.attempts
    for attempt in range(1, attempts + 1):
        if attempt > 1:
            shutil.rmtree(folder, ignore_errors=True)
            folder.mkdir(parents=True, exist_ok=True)
            time.sleep(args.retry_wait * (attempt - 1))
        try:
            scrape(name, folder, args.stores_per_chain)
        except Exception as error:  # pylint: disable=broad-except
            print(f"[{name}] attempt {attempt} failed: {error}", file=sys.stderr)
        if any(True for _ in price_files(folder)):
            break
        print(f"[{name}] attempt {attempt}: no files", file=sys.stderr)
    files = list(price_files(folder))
    items = 0
    for path in files:
        try:
            items += index.add_store_file(chain_id_of(name), CHAINS.get(name, name), path.read_bytes())
        except Exception as error:  # pylint: disable=broad-except
            print(f"[{name}] could not parse {path.name}: {error}", file=sys.stderr)
    return len(files), items


def main(argv=None, scrape=scrape_chain) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--dates-out", default="chain_dates.json")
    parser.add_argument("--stores-out", help="Which branches each chain's prices came from today")
    parser.add_argument("--previous", help="Last published prices.tsv.gz")
    parser.add_argument("--previous-dates", help="Last published chain_dates.json")
    parser.add_argument("--work-dir", default="dumps")
    parser.add_argument("--stores-per-chain", type=int, default=6)
    parser.add_argument("--attempts", type=int, default=3)
    parser.add_argument("--retry-wait", type=int, default=60)
    parser.add_argument("--chains", default=",".join(CHAINS))
    parser.add_argument("--skip-download", action="store_true",
                        help="Only index files already in --work-dir")
    args = parser.parse_args(argv)

    today = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    previous = None
    if args.previous and os.path.exists(args.previous):
        try:
            previous = PriceIndex.read_gzip(args.previous)
        except Exception as error:  # pylint: disable=broad-except
            print(f"Could not read previous index: {error}", file=sys.stderr)
    previous_dates = {}
    if args.previous_dates and os.path.exists(args.previous_dates):
        with open(args.previous_dates, encoding="utf-8") as handle:
            previous_dates = json.load(handle)

    index = PriceIndex()
    work = Path(args.work_dir)
    dates = {}
    branches = {}
    summary = []
    failed = []
    for name in [c.strip() for c in args.chains.split(",") if c.strip()]:
        chain_id = chain_id_of(name)
        folder = work / name
        folder.mkdir(parents=True, exist_ok=True)
        files, items = collect_chain(index, name, folder, args, scrape)
        if items:
            dates[chain_id] = today
            branches[chain_id] = sorted({branch_of(p.name) for p in price_files(folder)})
            summary.append(f"{name}: {files} files, {items} items (fresh)")
            continue
        failed.append(name)
        old = previous_dates.get(chain_id, "")
        kept = index.copy_chain_from(previous, chain_id) if previous and not too_old(old, dt.datetime.fromisoformat(today)) else 0
        if kept:
            dates[chain_id] = previous_dates.get(chain_id, "")
            summary.append(f"{name}: FAILED today, kept {kept} products from {dates[chain_id] or 'last run'}")
        else:
            summary.append(f"{name}: FAILED, no earlier prices")

    print("\n".join(summary))
    print(f"Products in index: {len(index.products)}")
    if failed:
        print(f"::warning::Chains that failed today: {', '.join(failed)}")
    if not index.products:
        print("No prices collected; not writing an empty index.", file=sys.stderr)
        return 1
    index.write_gzip(args.out, today)
    with open(args.dates_out, "w", encoding="utf-8") as handle:
        json.dump(dates, handle, ensure_ascii=False, indent=1)
    if args.stores_out:
        Path(args.stores_out).write_text(json.dumps(branches, indent=1), encoding="utf-8")
    print(f"Wrote {args.out} ({os.path.getsize(args.out)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
