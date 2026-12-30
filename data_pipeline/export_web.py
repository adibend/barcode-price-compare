"""Turn prices.tsv.gz into small static JSON files the web/Android app reads.

    out/meta.json          generated_at, chains (id, name_he, name_en, updated)
    out/p/NN.json          products whose barcode ends with NN:
                           {barcode: [name, manufacturer, {chain: [low, high, stores]}]}
    out/names.json         [[barcode, name], ...] for search by name

Usage: python export_web.py prices.tsv.gz chain_dates.json out_dir
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from fetch_prices import MORE_CHAINS, chain_id_of
from price_index import PriceIndex

MORE = {chain_id_of(name) for name in MORE_CHAINS}

SHARDS = 100


def shard_of(barcode: str) -> str:
    return barcode[-2:].rjust(2, "0")


def split_name(display: str):
    """'שופרסל Shufersal' -> ('שופרסל', 'Shufersal')."""
    hebrew = [w for w in display.split() if any("\u0590" <= ch <= "\u05ff" for ch in w)]
    latin = [w for w in display.split() if w not in hebrew]
    return (" ".join(hebrew) or display, " ".join(latin) or display)


def export(index: PriceIndex, generated_at: str, dates: dict, out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    (out / "p").mkdir(exist_ok=True)
    chains = []
    for cid, display in sorted(index.chain_names.items()):
        he, en = split_name(display)
        chains.append({"id": cid, "he": he, "en": en, "updated": dates.get(cid, generated_at),
                       "products": index.chain_item_count(cid), **({"more": True} if cid in MORE else {})})
    shards = {f"{i:02d}": {} for i in range(SHARDS)}
    names = []
    for barcode, product in index.products.items():
        shards[shard_of(barcode)][barcode] = [
            product.name, product.manufacturer,
            {cid: [p.low, p.high, p.stores] for cid, p in sorted(product.chains.items())},
        ]
        # Search by name leaves out products only one small chain sells: the file stays quick to load.
        if product.name and (len(product.chains) > 1 or not MORE.issuperset(product.chains)):
            names.append([barcode, product.name])
    for key, data in shards.items():
        (out / "p" / f"{key}.json").write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    names.sort(key=lambda item: item[1])
    (out / "names.json").write_text(
        json.dumps(names, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    meta = {"generated_at": generated_at, "products": len(index.products), "chains": chains}
    (out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    return meta


def main(argv) -> int:
    import gzip
    prices, dates_path, out = argv[1], argv[2], Path(argv[3])
    with gzip.open(prices, "rt", encoding="utf-8") as text:
        generated_at = text.readline().split("\t")[1]
    index = PriceIndex.read_gzip(prices)
    dates = {}
    if Path(dates_path).exists():
        dates = json.loads(Path(dates_path).read_text(encoding="utf-8"))
    meta = export(index, generated_at, dates, out)
    print(json.dumps(meta, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
