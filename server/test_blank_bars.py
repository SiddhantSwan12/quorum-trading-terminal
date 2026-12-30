"""A blank Yahoo row must not break a symbol's prices: the terminal needs every symbol to go live."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

os.environ.setdefault("QUORUM_DATA_DIR", tempfile.mkdtemp())
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app  # noqa: E402

FREQ = {"1d": "D", "5m": "5min", "30m": "30min"}
START = {"1d": "2026-12-21", "5m": "2026-12-30 09:15", "30m": "2026-12-29 09:15"}


def ticker(blank, column=None):
    class Ticker:
        def __init__(self, symbol):
            pass

        def history(self, period, interval, **kwargs):
            index = pd.date_range(START[interval], periods=6, freq=FREQ[interval], tz="Asia/Kolkata")
            frame = pd.DataFrame({c: np.linspace(100, 110, 6) for c in ("Open", "High", "Low", "Close")}, index=index)
            frame["Volume"] = 1000.0
            if interval == blank:
                frame.loc[index[2], column or ["Open", "High", "Low", "Close", "Volume"]] = np.nan
            return frame
    return Ticker


class BlankBars(unittest.TestCase):
    def load(self, blank, column=None):
        import json
        app.CACHE.clear()
        with patch.object(app.yf, "Ticker", ticker(blank, column)):
            data = app.market("ASIANPAINT.BO")
        json.dumps(data, allow_nan=False)  # what FastAPI does to the response
        return data

    def test_blank_row_is_skipped_at_each_interval(self):
        self.assertEqual(len(self.load("1d")["daily"]), 5)
        self.assertEqual(len(self.load("5m")["bars"]), 5)
        self.assertEqual(len(self.load("30m")["week30"]["2026-12-29"]["closes"]), 5)

    def test_missing_volume_counts_as_zero(self):
        self.assertEqual(self.load("5m", "Volume")["bars"][2]["v"], 0)


if __name__ == "__main__":
    unittest.main()
