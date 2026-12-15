"""Download PriceFull files for a few big Israeli chains and build the
barcode price index the app reads.

Runs in GitHub Actions (see .github/workflows/price-data.yml). Each chain is
scraped on its own, so one chain being down or geo-blocked does not stop
the others.

Usage: python fetch_prices.py --out prices.tsv.gz [--stores-per-chain 6]
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import sys
from pathlib import Path

from price_index import PriceIndex

# Scraper name in il-supermarket-scraper -> display name shown in the app.
# Victory is not here: its site (laibcatalog.co.il) only answers from Israel,
# so the app downloads Victory's prices on the phone instead.
CHAINS = {
    "SHUFERSAL": "שופרסל Shufersal",
    "RAMI_LEVY": "רמי לוי Rami Levy",
    "YOHANANOF": "יוחננוף Yohananof",
    "OSHER_AD": "אושר עד Osher Ad",
    "TIV_TAAM": "טיב טעם Tiv Taam",
    "HAZI_HINAM": "חצי חינם Hazi Hinam",
    "YAYNO_BITAN_AND_CARREFOUR": "קרפור Carrefour",
}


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


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--work-dir", default="dumps")
    parser.add_argument("--stores-per-chain", type=int, default=6)
    parser.add_argument("--chains", default=",".join(CHAINS))
    parser.add_argument(
        "--skip-download",
        action="store_true",
        help="Only index files already in --work-dir",
    )
    args = parser.parse_args()

    index = PriceIndex()
    work = Path(args.work_dir)
    summary = []
    for name in [c.strip() for c in args.chains.split(",") if c.strip()]:
        folder = work / name
        folder.mkdir(parents=True, exist_ok=True)
        if not args.skip_download:
            try:
                scrape_chain(name, folder, args.stores_per_chain)
            except Exception as error:  # pylint: disable=broad-except
                print(f"[{name}] download failed: {error}", file=sys.stderr)
        files = list(price_files(folder))
        items = 0
        for path in files:
            try:
                items += index.add_store_file(
                    name.lower(), CHAINS.get(name, name), path.read_bytes()
                )
            except Exception as error:  # pylint: disable=broad-except
                print(f"[{name}] could not parse {path.name}: {error}", file=sys.stderr)
        summary.append(f"{name}: {len(files)} files, {items} items")

    print("\n".join(summary))
    print(f"Products in index: {len(index.products)}")
    if not index.products:
        print("No prices collected; not writing an empty index.", file=sys.stderr)
        return 1
    generated_at = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    index.write_gzip(args.out, generated_at)
    print(f"Wrote {args.out} ({os.path.getsize(args.out)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
