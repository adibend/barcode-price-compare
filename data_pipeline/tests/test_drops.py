import datetime as dt
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import drops  # noqa: E402
from price_index import ChainPrice, PriceIndex, Product  # noqa: E402

DAY1, DAY2 = "2026-12-28T05:00:00+00:00", "2026-12-29T05:00:00+00:00"
NOW = dt.datetime(2026, 12, 29, 6, tzinfo=dt.timezone.utc)


def index(**prices):
    """index(shufersal=(low, high)) for one product."""
    i = PriceIndex()
    i.products["7290000066325"] = Product("במבה", "אסם", {c: ChainPrice(*p) for c, p in prices.items()})
    i.chain_names = {c: c for c in prices}
    return i


class DropsTest(unittest.TestCase):
    def find(self, old, new, old_date=DAY1, old_stores=("a", "b")):
        return drops.find_drops(index(shufersal=new), index(shufersal=old), {"shufersal": DAY2}, {"shufersal": old_date},
                                {"shufersal": ["a", "b"]}, {"shufersal": list(old_stores)})

    def test_a_real_drop_at_every_branch(self):
        self.assertEqual([["7290000066325", "במבה", "shufersal", 10.0, 7.5, DAY2]], self.find((10.0, 11.0), (7.0, 7.5)))

    def test_a_cheaper_branch_in_the_sample_is_not_a_drop(self):
        self.assertEqual([], self.find((10.0, 11.0), (7.0, 10.5)))

    def test_other_branches_today_are_not_compared(self):
        self.assertEqual([], self.find((10.0, 11.0), (7.0, 7.5), old_stores=("a", "c")))
        self.assertEqual([], self.find((10.0, 11.0), (7.0, 7.5), old_stores=()))

    def test_tiny_changes_and_data_errors_are_ignored(self):
        self.assertEqual([], self.find((10.0, 10.0), (9.7, 9.7)))
        self.assertEqual([], self.find((10.0, 10.0), (1.0, 1.0)))

    def test_a_chain_that_kept_old_prices_has_no_drops(self):
        self.assertEqual([], self.find((10.0, 10.0), (7.0, 7.0), old_date=DAY2))

    def test_drops_last_a_week_and_end_when_the_price_goes_back_up(self):
        row = ["7290000066325", "במבה", "shufersal", 10.0, 7.0, DAY1]
        self.assertEqual([row], drops.merge([], [row], index(shufersal=(7.0, 7.0)), NOW))
        self.assertEqual([], drops.merge([], [row], index(shufersal=(9.0, 9.0)), NOW))
        self.assertEqual([], drops.merge([], [row], index(shufersal=(7.0, 7.0)), NOW + dt.timedelta(days=8)))

    def test_a_second_drop_keeps_the_first_price(self):
        row = ["7290000066325", "במבה", "shufersal", 10.0, 8.0, DAY1]
        today = ["7290000066325", "במבה", "shufersal", 8.0, 6.0, DAY2]
        self.assertEqual([[*row[:3], 10.0, 6.0, DAY2]], drops.merge([today], [row], index(shufersal=(6.0, 6.0)), NOW))

    def test_first_run_without_earlier_prices(self):
        with tempfile.TemporaryDirectory() as tmp:
            prices, dates, out = (os.path.join(tmp, n) for n in ("p.tsv.gz", "d.json", "drops.json"))
            index(shufersal=(7.0, 7.0)).write_gzip(prices, DAY2)
            Path(dates).write_text(json.dumps({"shufersal": DAY2}))
            self.assertEqual(0, drops.main(["--prices", prices, "--dates", dates, "--out", out]))
            self.assertEqual([], json.loads(Path(out).read_text())["drops"])


if __name__ == "__main__":
    unittest.main()
