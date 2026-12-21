"""Build a compact barcode -> price-per-chain index from Israeli
price-transparency files (PriceFull XML published under the 2015 Food Law).

Output format (UTF-8 text, gzipped), read by the Android app:

    #v1<TAB>generated_at_iso<TAB>chain_id=Display name|chain_id=Display name...
    barcode<TAB>item name<TAB>manufacturer<TAB>chain_id=min~max~stores;chain_id=...

Prices are in shekels with two decimals.
"""

from __future__ import annotations

import gzip
import io
import re
import zipfile
from dataclasses import dataclass, field
from typing import Dict, Iterator, Optional
from xml.etree import ElementTree as ET

MIN_BARCODE_LENGTH = 7


@dataclass
class PriceRecord:
    barcode: str
    name: str
    manufacturer: str
    price: float


def decompress(raw: bytes) -> bytes:
    """Chains publish plain XML, real gzip, or ZIP archives named .gz."""
    if raw[:2] == b"\x1f\x8b":
        return gzip.decompress(raw)
    if raw[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            first = archive.namelist()[0]
            return archive.read(first)
    return raw


def normalize_barcode(code: Optional[str]) -> Optional[str]:
    """Keep digits only and drop leading zeros so EAN-13 and UPC-A match."""
    if not code:
        return None
    digits = re.sub(r"\D", "", code).lstrip("0")
    if len(digits) < MIN_BARCODE_LENGTH:
        return None
    return digits


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def _clean(text: Optional[str]) -> str:
    return " ".join((text or "").replace("\t", " ").split())


def parse_price_file(raw: bytes) -> Iterator[PriceRecord]:
    """Yield one record per priced item in a PriceFull/Price XML file.

    Chains differ in casing and wrapper names (Items/Item, Products/Product),
    so any element that has ItemCode and ItemPrice children counts as an item.
    """
    data = decompress(raw)
    for _, element in ET.iterparse(io.BytesIO(data), events=("end",)):
        children = {_local(child.tag): child.text for child in element}
        if "itemcode" not in children or "itemprice" not in children:
            continue
        element.clear()
        # ItemType 0 marks the chain's internal codes (weighed produce etc.).
        if (children.get("itemtype") or "").strip() == "0":
            continue
        barcode = normalize_barcode(children.get("itemcode"))
        if barcode is None:
            continue
        try:
            price = float((children.get("itemprice") or "").strip())
        except ValueError:
            continue
        if price <= 0:
            continue
        yield PriceRecord(
            barcode=barcode,
            name=_clean(children.get("itemname") or children.get("itemnm")),
            manufacturer=_clean(
                children.get("manufacturername") or children.get("manufacturename")
            ),
            price=price,
        )


@dataclass
class ChainPrice:
    low: float
    high: float
    stores: int = 1


@dataclass
class Product:
    name: str
    manufacturer: str
    chains: Dict[str, ChainPrice] = field(default_factory=dict)


class PriceIndex:
    def __init__(self) -> None:
        self.chain_names: Dict[str, str] = {}
        self.products: Dict[str, Product] = {}

    def add_store_file(self, chain_id: str, chain_name: str, raw: bytes) -> int:
        """Add one store's price file. Returns the number of items read."""
        self.chain_names[chain_id] = chain_name
        seen = 0
        counted: set = set()
        for record in parse_price_file(raw):
            seen += 1
            product = self.products.get(record.barcode)
            if product is None:
                product = Product(record.name, record.manufacturer)
                self.products[record.barcode] = product
            elif not product.name and record.name:
                product.name = record.name
            if not product.manufacturer and record.manufacturer:
                product.manufacturer = record.manufacturer
            current = product.chains.get(chain_id)
            if current is None:
                product.chains[chain_id] = ChainPrice(record.price, record.price)
            else:
                current.low = min(current.low, record.price)
                current.high = max(current.high, record.price)
                if record.barcode not in counted:
                    current.stores += 1
            counted.add(record.barcode)
        return seen

    def write(self, out: io.TextIOBase, generated_at: str) -> None:
        chains = "|".join(
            f"{cid}={_clean(name).replace('|', ' ')}"
            for cid, name in sorted(self.chain_names.items())
        )
        out.write(f"#v1\t{generated_at}\t{chains}\n")
        for barcode in sorted(self.products):
            product = self.products[barcode]
            prices = ";".join(
                f"{cid}={p.low:.2f}~{p.high:.2f}~{p.stores}"
                for cid, p in sorted(product.chains.items())
            )
            out.write(
                f"{barcode}\t{product.name}\t{product.manufacturer}\t{prices}\n"
            )

    @classmethod
    def read(cls, text: io.TextIOBase) -> "PriceIndex":
        """Load an index written by write(), so a later run can reuse it."""
        index = cls()
        header = text.readline().rstrip("\n").split("\t")
        if not header or header[0] != "#v1":
            raise ValueError("not a v1 price index")
        if len(header) > 2 and header[2]:
            for part in header[2].split("|"):
                cid, _, name = part.partition("=")
                index.chain_names[cid] = name
        for line in text:
            fields = line.rstrip("\n").split("\t")
            if len(fields) < 4:
                continue
            barcode, name, manufacturer, prices = fields[:4]
            product = Product(name, manufacturer)
            for part in prices.split(";"):
                cid, _, value = part.partition("=")
                try:
                    low, high, stores = value.split("~")
                    product.chains[cid] = ChainPrice(float(low), float(high), int(stores))
                except ValueError:
                    continue
            if product.chains:
                index.products[barcode] = product
        return index

    @classmethod
    def read_gzip(cls, path: str) -> "PriceIndex":
        with gzip.open(path, "rt", encoding="utf-8") as text:
            return cls.read(text)

    def chain_item_count(self, chain_id: str) -> int:
        return sum(1 for p in self.products.values() if chain_id in p.chains)

    def copy_chain_from(self, other: "PriceIndex", chain_id: str) -> int:
        """Bring one chain's prices over from an older index. Returns products copied."""
        if chain_id not in other.chain_names:
            return 0
        self.chain_names[chain_id] = other.chain_names[chain_id]
        copied = 0
        for barcode, old in other.products.items():
            price = old.chains.get(chain_id)
            if price is None:
                continue
            product = self.products.get(barcode)
            if product is None:
                product = Product(old.name, old.manufacturer)
                self.products[barcode] = product
            product.chains[chain_id] = ChainPrice(price.low, price.high, price.stores)
            copied += 1
        return copied

    def write_gzip(self, path: str, generated_at: str) -> None:
        with gzip.open(path, "wt", encoding="utf-8", newline="\n") as out:
            self.write(out, generated_at)

