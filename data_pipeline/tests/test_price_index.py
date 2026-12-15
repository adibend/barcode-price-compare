import gzip
import io
import os
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from price_index import PriceIndex, normalize_barcode, parse_price_file  # noqa: E402

SHUFERSAL_STYLE = """<?xml version="1.0" encoding="utf-8"?>
<root><ChainId>7290027600007</ChainId><StoreId>001</StoreId>
<Items>
 <Item><ItemCode>7290000066318</ItemCode><ItemType>1</ItemType>
  <ItemName>חלב תנובה 3% 1 ליטר</ItemName><ManufacturerName>תנובה</ManufacturerName>
  <ItemPrice>7.10</ItemPrice></Item>
 <Item><ItemCode>123</ItemCode><ItemType>0</ItemType>
  <ItemName>עגבניות</ItemName><ItemPrice>9.90</ItemPrice></Item>
</Items></root>"""

CERBERUS_STYLE = """<?xml version="1.0" encoding="utf-16"?>
<Root><Items Count="2">
 <Item><ItemCode>7290000066318</ItemCode><ItemType>1</ItemType>
  <ItemNm>חלב 3%</ItemNm><ManufactureName>תנובה</ManufactureName><ItemPrice>6.50</ItemPrice></Item>
 <Item><ItemCode>0012345678905</ItemCode><ItemType>1</ItemType>
  <ItemNm>Imported cereal</ItemNm><ItemPrice>21.90</ItemPrice></Item>
</Items></Root>"""

PRODUCTS_STYLE = """<?xml version="1.0" encoding="utf-8"?>
<Prices><Products>
 <Product><ItemCode>7290000066318</ItemCode><ItemType>1</ItemType>
  <ItemName>חלב</ItemName><ItemPrice>6.90</ItemPrice></Product>
</Products></Prices>"""


def zipped(text: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("PriceFull.xml", text.encode("utf-8"))
    return buffer.getvalue()


class ParseTest(unittest.TestCase):
    def test_reads_items_and_skips_internal_codes(self):
        records = list(parse_price_file(SHUFERSAL_STYLE.encode("utf-8")))
        self.assertEqual(1, len(records))
        self.assertEqual("7290000066318", records[0].barcode)
        self.assertEqual("תנובה", records[0].manufacturer)
        self.assertAlmostEqual(7.10, records[0].price)

    def test_reads_utf16_gzip_and_short_tag_names(self):
        raw = gzip.compress(CERBERUS_STYLE.encode("utf-16"))
        records = list(parse_price_file(raw))
        self.assertEqual(["7290000066318", "12345678905"], [r.barcode for r in records])
        self.assertEqual("חלב 3%", records[0].name)
        self.assertEqual("תנובה", records[0].manufacturer)

    def test_reads_zip_named_gz_and_product_tags(self):
        records = list(parse_price_file(zipped(PRODUCTS_STYLE)))
        self.assertEqual(1, len(records))
        self.assertAlmostEqual(6.90, records[0].price)

    def test_normalize_barcode(self):
        self.assertEqual("12345678905", normalize_barcode("012345678905"))
        self.assertEqual("12345678905", normalize_barcode("0012345678905"))
        self.assertIsNone(normalize_barcode("123"))
        self.assertIsNone(normalize_barcode(None))


class IndexTest(unittest.TestCase):
    def test_min_max_and_store_count_per_chain(self):
        index = PriceIndex()
        index.add_store_file("shufersal", "Shufersal", SHUFERSAL_STYLE.encode("utf-8"))
        cheaper = SHUFERSAL_STYLE.replace("7.10", "6.80")
        index.add_store_file("shufersal", "Shufersal", cheaper.encode("utf-8"))
        index.add_store_file("rami_levy", "Rami Levy", gzip.compress(CERBERUS_STYLE.encode("utf-16")))

        milk = index.products["7290000066318"]
        self.assertEqual("חלב תנובה 3% 1 ליטר", milk.name)
        self.assertAlmostEqual(6.80, milk.chains["shufersal"].low)
        self.assertAlmostEqual(7.10, milk.chains["shufersal"].high)
        self.assertEqual(2, milk.chains["shufersal"].stores)
        self.assertAlmostEqual(6.50, milk.chains["rami_levy"].low)

    def test_written_file_format(self):
        index = PriceIndex()
        index.add_store_file("shufersal", "Shufersal", SHUFERSAL_STYLE.encode("utf-8"))
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "prices.tsv.gz")
            index.write_gzip(path, "2026-12-15T00:00:00+00:00")
            with gzip.open(path, "rt", encoding="utf-8") as handle:
                lines = handle.read().splitlines()
        self.assertEqual("#v1\t2026-12-15T00:00:00+00:00\tshufersal=Shufersal", lines[0])
        self.assertEqual(
            "7290000066318\tחלב תנובה 3% 1 ליטר\tתנובה\tshufersal=7.10~7.10~1", lines[1]
        )


if __name__ == "__main__":
    unittest.main()
