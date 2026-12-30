import gzip
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import export_web  # noqa: E402
import fetch_prices  # noqa: E402
from price_index import PriceIndex  # noqa: E402

FILE = """<?xml version="1.0" encoding="utf-8"?>
<root><Items>
 <Item><ItemCode>{code}</ItemCode><ItemType>1</ItemType>
  <ItemName>{name}</ItemName><ManufacturerName>תנובה</ManufacturerName>
  <ItemPrice>{price}</ItemPrice></Item>
</Items></root>"""


def fake_scraper(working):
    """A scrape function that writes one price file for chains in `working`."""
    def scrape(name, folder, stores):
        if name not in working:
            raise ConnectionError("timed out")
        code, price = working[name]
        (folder / f"PriceFull{name}.xml").write_text(
            FILE.format(code=code, name="חלב 3%", price=price), encoding="utf-8")
    return scrape


class RoundTripTest(unittest.TestCase):
    def test_write_then_read_keeps_everything(self):
        index = PriceIndex()
        index.add_store_file("shufersal", "שופרסל Shufersal",
                             FILE.format(code="7290000066318", name="חלב", price="7.10").encode())
        buffer = io.StringIO()
        index.write(buffer, "2026-12-21T05:00:00+00:00")
        buffer.seek(0)
        again = PriceIndex.read(buffer)
        self.assertEqual({"shufersal": "שופרסל Shufersal"}, again.chain_names)
        self.assertAlmostEqual(7.10, again.products["7290000066318"].chains["shufersal"].low)


class DailyRunTest(unittest.TestCase):
    def run_main(self, tmp, working, previous=None, previous_dates=None):
        out = os.path.join(tmp, "prices.tsv.gz")
        dates = os.path.join(tmp, "dates.json")
        argv = ["--out", out, "--dates-out", dates, "--work-dir", os.path.join(tmp, "work"),
                "--chains", "SHUFERSAL,RAMI_LEVY", "--retry-wait", "0"]
        if previous:
            argv += ["--previous", previous, "--previous-dates", previous_dates]
        code = fetch_prices.main(argv, scrape=fake_scraper(working))
        return code, out, dates

    def test_failed_chain_keeps_yesterdays_prices_and_date(self):
        with tempfile.TemporaryDirectory() as day1, tempfile.TemporaryDirectory() as day2:
            code, out1, dates1 = self.run_main(day1, {
                "SHUFERSAL": ("7290000066318", "7.10"), "RAMI_LEVY": ("7290000066318", "6.50")})
            self.assertEqual(0, code)
            yesterday = json.load(open(dates1))["rami_levy"]
            code, out2, dates2 = self.run_main(
                day2, {"SHUFERSAL": ("7290000066318", "7.20")}, out1, dates1)
            self.assertEqual(0, code)
            index = PriceIndex.read_gzip(out2)
            chains = index.products["7290000066318"].chains
            self.assertAlmostEqual(7.20, chains["shufersal"].low)
            self.assertAlmostEqual(6.50, chains["rami_levy"].low)
            self.assertEqual(yesterday, json.load(open(dates2))["rami_levy"])

    def test_a_chain_that_failed_for_too_long_leaves_the_app(self):
        with tempfile.TemporaryDirectory() as day1, tempfile.TemporaryDirectory() as day2:
            both = {"SHUFERSAL": ("7290000066318", "7.10"), "RAMI_LEVY": ("7290000066318", "6.50")}
            _, out1, dates1 = self.run_main(day1, both)
            dates = json.load(open(dates1))
            dates["rami_levy"] = "2026-01-01T05:00:00+00:00"
            json.dump(dates, open(dates1, "w"))
            _, out2, _ = self.run_main(day2, {"SHUFERSAL": ("7290000066318", "7.20")}, out1, dates1)
            self.assertEqual(["shufersal"], list(PriceIndex.read_gzip(out2).chain_names))

    def test_branch_name_ignores_the_time(self):
        for name in ("PriceFull7290875100001-001-066-20261230-155916.xml", "PriceFull7290875100001-001-066-20261229-010203.xml.gz",
                     "PriceFull7290875100001-001-066-202612300054.xml"):
            self.assertEqual("PriceFull7290875100001-001-066", fetch_prices.branch_of(name))

    def test_retries_a_chain_before_giving_up(self):
        calls = []

        def flaky(name, folder, stores):
            calls.append(name)
            if len(calls) < 2:
                raise ConnectionError("timed out")
            fake_scraper({name: ("7290000066318", "7.10")})(name, folder, stores)

        with tempfile.TemporaryDirectory() as tmp:
            code = fetch_prices.main(
                ["--out", os.path.join(tmp, "p.tsv.gz"), "--dates-out", os.path.join(tmp, "d.json"),
                 "--work-dir", tmp, "--chains", "SHUFERSAL", "--retry-wait", "0"], scrape=flaky)
            self.assertEqual(0, code)
            self.assertEqual(2, len(calls))

    def test_nothing_collected_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            code, out, _ = self.run_main(tmp, {})
            self.assertEqual(1, code)
            self.assertFalse(os.path.exists(out))


class ExportTest(unittest.TestCase):
    def test_shards_names_and_meta(self):
        index = PriceIndex()
        index.add_store_file("shufersal", "שופרסל Shufersal",
                             FILE.format(code="7290000066318", name="חלב 3%", price="7.10").encode())
        index.add_store_file("rami_levy", "רמי לוי Rami Levy",
                             FILE.format(code="7290000066318", name="חלב 3%", price="6.50").encode())
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            meta = export_web.export(index, "2026-12-21T05:00:00+00:00",
                                     {"rami_levy": "2026-12-20T05:00:00+00:00"}, out)
            self.assertEqual(1, meta["products"])
            byid = {c["id"]: c for c in meta["chains"]}
            self.assertEqual("רמי לוי", byid["rami_levy"]["he"])
            self.assertEqual("Rami Levy", byid["rami_levy"]["en"])
            self.assertEqual("2026-12-20T05:00:00+00:00", byid["rami_levy"]["updated"])
            shard = json.loads((out / "p" / "18.json").read_text(encoding="utf-8"))
            self.assertEqual([6.5, 6.5, 1], shard["7290000066318"][2]["rami_levy"])
            self.assertEqual(100, len(list((out / "p").iterdir())))
            names = json.loads((out / "names.json").read_text(encoding="utf-8"))
            self.assertEqual([["7290000066318", "חלב 3%"]], names)

    def test_small_chains_are_marked_and_kept_out_of_the_name_search(self):
        index = PriceIndex()
        index.add_store_file("polizer", "פוליצר Politzer", FILE.format(code="7290000066318", name="רק שם", price="6").encode())
        with tempfile.TemporaryDirectory() as tmp:
            meta = export_web.export(index, "2026-12-21T05:00:00+00:00", {}, Path(tmp))
            self.assertTrue(meta["chains"][0]["more"])
            self.assertEqual([], json.loads((Path(tmp) / "names.json").read_text(encoding="utf-8")))
            self.assertIn("7290000066318", (Path(tmp) / "p" / "18.json").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
