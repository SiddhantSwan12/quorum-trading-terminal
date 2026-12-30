"""Batch live prices (/api/live) from a canned Yahoo spark response: no network.

Run: python -m unittest server.test_live_batch -v
"""
import importlib
import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))
store_module = importlib.import_module('qstore')
documents_module = importlib.import_module('qdocuments')
alerts_module = importlib.import_module('qalerts')
with patch.object(store_module, 'init'), patch.object(documents_module, 'install', return_value=None), patch.object(alerts_module, 'install', return_value=None):
    bridge = importlib.import_module('server.app')


def ts(day, hh, mm, tz):
    return int(datetime.fromisoformat(f'{day}T{hh:02d}:{mm:02d}').replace(tzinfo=ZoneInfo(tz)).timestamp())


def spark(symbol, points, tz, last=101.0):
    return {'symbol': symbol, 'response': [{
        'meta': {'regularMarketPrice': last, 'regularMarketTime': points[-1][0], 'regularMarketDayHigh': 102.0,
                 'regularMarketDayLow': 99.0, 'regularMarketVolume': 12345},
        'timestamp': [p[0] for p in points],
        'indicators': {'quote': [{'close': [p[1] for p in points]}]},
    }]}


NY, IST = 'America/New_York', 'Asia/Kolkata'
PAYLOAD = {'spark': {'result': [
    spark('AAPL', [(ts('2026-12-10', 15, 55, NY), 99.5),        # the day before: dropped
                   (ts('2026-12-11', 9, 30, NY), 100.0),
                   (ts('2026-12-11', 9, 35, NY), None),         # a gap in Yahoo's closes: skipped
                   (ts('2026-12-11', 9, 40, NY), 100.5)], NY),
    spark('TCS.NS', [(ts('2026-12-11', 9, 15, IST), 3200.0), (ts('2026-12-11', 15, 30, IST), 3210.0)], IST, 3205.0),
    {'symbol': 'EMPTY', 'response': [{'meta': {}, 'timestamp': None, 'indicators': {'quote': [{}]}}]},
]}}


class SparkParseTest(unittest.TestCase):
    def test_keeps_the_last_session_in_exchange_minutes(self):
        rows = bridge._spark_rows(PAYLOAD)
        self.assertEqual(set(rows), {'AAPL', 'TCS.NS'})
        aapl = rows['AAPL']
        self.assertEqual(aapl['sessionDate'], '2026-12-11')
        self.assertEqual(aapl['bars'], [{'t': 570, 'c': 100.0}, {'t': 580, 'c': 100.5}])

    def test_drops_bars_outside_regular_hours(self):
        tcs = bridge._spark_rows(PAYLOAD)['TCS.NS']
        self.assertEqual(tcs['bars'], [{'t': 555, 'c': 3200.0}])  # 15:30 is the close, not a bar


class LiveEndpointTest(unittest.TestCase):
    def setUp(self):
        bridge.CACHE.clear()
        bridge.BREAKER['until'] = 0.0
        self.client = TestClient(bridge.app)

    def test_batches_twenty_symbols_a_call_and_caches(self):
        calls = []

        def fake(symbols):
            calls.append(list(symbols))
            return {s: {'symbol': s, 'sessionDate': '2026-12-11', 'bars': [], 'last': 1.0} for s in symbols if s != 'NOPE'}

        syms = [f'S{i}' for i in range(45)] + ['NOPE']
        with patch.object(bridge, '_spark_fetch', side_effect=fake):
            body = self.client.get('/api/live', params={'symbols': ','.join(syms)}).json()
            self.assertEqual([len(c) for c in calls], [20, 20, 6])
            self.assertEqual(len(body['rows']), 45)
            self.assertEqual(body['missing'], ['NOPE'])
            self.client.get('/api/live', params={'symbols': 'S1,S2'})
            self.assertEqual(len(calls), 3)  # served from the cache

    def test_rejects_bad_symbol_lists(self):
        self.assertEqual(self.client.get('/api/live', params={'symbols': 'AAPL,../x'}).status_code, 400)
        self.assertEqual(self.client.get('/api/live', params={'symbols': ','.join(f'S{i}' for i in range(101))}).status_code, 400)

    def test_rate_limit_trips_the_breaker(self):
        with patch.object(bridge, '_spark_fetch', side_effect=Exception('HTTP Error 429: Too Many Requests')):
            self.assertEqual(self.client.get('/api/live', params={'symbols': 'AAPL'}).status_code, 503)
        self.assertGreater(bridge.BREAKER['until'], 0)
        bridge.BREAKER['until'] = 0.0


if __name__ == '__main__':
    unittest.main()
