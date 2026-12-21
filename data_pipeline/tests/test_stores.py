import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import stores  # noqa: E402

SHUFERSAL = """<?xml version="1.0" encoding="UTF-8"?>
<asx:abap xmlns:asx="http://www.sap.com/abapxml"><asx:values><STORES>
<STORE><STOREID>001</STOREID><STORENAME>שלי ת"א</STORENAME><ADDRESS>דיזנגוף 50</ADDRESS><CITY>תל אביב</CITY></STORE>
<STORE><STOREID>2</STOREID><STORENAME>אונליין</STORENAME><ADDRESS></ADDRESS><CITY></CITY></STORE>
</STORES></asx:values></asx:abap>"""

OTHERS = """<Root><SubChains><SubChain><Stores>
<Store><StoreId>7</StoreId><StoreName>תלפיות</StoreName><Address>האומן 5</Address><City>ירושלים</City></Store>
<Store><StoreId>8</StoreId><StoreName>קוד עיר</StoreName><Address>הרצל 1</Address><City>3000</City></Store>
</Stores></SubChain></SubChains></Root>"""


class StoresTest(unittest.TestCase):
    def test_parses_both_layouts(self):
        a = stores.parse_stores(SHUFERSAL.encode())
        self.assertEqual(a[0], {"id": "1", "name": 'שלי ת"א', "address": "דיזנגוף 50", "city": "תל אביב"})
        b = stores.parse_stores(OTHERS.encode())
        self.assertEqual([s["id"] for s in b], ["7", "8"])

    def test_query_skips_city_codes_and_empty_addresses(self):
        self.assertEqual(stores.query_of({"address": "הרצל 1", "city": "3000"}), "הרצל 1, ישראל")
        self.assertIsNone(stores.query_of({"address": "", "city": ""}))

    def test_locate_uses_cache_and_budget(self):
        calls = []

        def geo(q):
            calls.append(q)
            return (32.0, 34.8)

        chains = {"x": [{"id": "1", "address": "א 1", "city": "חיפה"}, {"id": "2", "address": "ב 2", "city": "חיפה"}]}
        cache = {"x:1": {"q": "א 1, חיפה, ישראל", "p": [31.5, 35.0]}}
        out = stores.locate(chains, cache, geo, budget=5, pause=0)
        self.assertEqual(calls, ["ב 2, חיפה, ישראל"])
        self.assertEqual(out["x"][0][3:], [31.5, 35.0])
        self.assertEqual(out["x"][1][3:], [32.0, 34.8])
        out = stores.locate({"x": [{"id": "3", "address": "ג", "city": "חיפה"}]}, {}, geo, budget=0, pause=0)
        self.assertEqual(out["x"], [])

    def test_main_keeps_previous_chain_when_download_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            prev = tmp / "prev.json"
            prev.write_text(json.dumps({"chains": {"victory": [["1", "v", "c", 32, 34]]}}), encoding="utf-8")

            def scrape(name, folder):
                if name == "SHUFERSAL":
                    (folder / "Stores7290027600007.xml").write_text(SHUFERSAL, encoding="utf-8")

            code = stores.main(["--out", str(tmp / "s.json"), "--previous", str(prev), "--cache", str(tmp / "c.json"),
                                "--work-dir", str(tmp / "w"), "--chains", "SHUFERSAL,VICTORY_NEW_SOURCE"],
                               scrape=scrape, geocode=lambda q: (32.1, 34.8))
            self.assertEqual(code, 0)
            data = json.loads((tmp / "s.json").read_text(encoding="utf-8"))
            self.assertEqual(data["chains"]["shufersal"], [["1", 'שלי ת"א', "תל אביב", 32.1, 34.8]])
            self.assertEqual(data["chains"]["victory"], [["1", "v", "c", 32, 34]])


if __name__ == "__main__":
    unittest.main()
