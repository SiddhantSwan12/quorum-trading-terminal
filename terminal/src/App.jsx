import { useEffect } from 'react';
import Shell from './components/Shell.jsx';
import Connecting, { SimulatedNotice } from './components/Connecting.jsx';
import Overview from './screens/Overview.jsx';
import Analytics from './screens/Analytics.jsx';
import WatchlistScreen from './screens/WatchlistScreen.jsx';
import Detail from './screens/Detail.jsx';
import Screener from './screens/Screener.jsx';
import Alerts from './screens/Alerts.jsx';
import Journal from './screens/Journal.jsx';
import ResearchLab from './screens/ResearchLab.jsx';
import { useRoute } from './lib/router.js';
import { BY_SYMBOL } from './data/universe.js';
import { market, tick, endConnecting } from './data/market.js';
import { useTerminal, matchOrders, setServer, evaluateAlerts, connectPersistentAlerts } from './data/store.js';
import { health, HOSTED } from './lib/api.js';
import { connectLive } from './data/live.js';

const TITLES = { overview: 'Overview', list: 'Watchlist', analytics: 'Analytics', screen: 'Screener', alerts: 'Alerts', journal: 'Journal', lab: 'Research lab' };

market.connecting = HOSTED;

export default function App() {
  const route = useRoute();
  useTerminal();

  useEffect(() => {
    let active = true, bridgeRetry;
    const stopAlerts = connectPersistentAlerts();
    const id = setInterval(() => { if (market.connecting) return; tick(); matchOrders(); evaluateAlerts(); }, 1000);
    async function connectBridge() {
      const h = await health();
      if (!active) return;
      setServer(h);
      if (h.feed) connectLive();
      else endConnecting();
      if (!h.ok) bridgeRetry = setTimeout(connectBridge, 15_000);
    }
    connectBridge();
    return () => { active = false; clearTimeout(bridgeRetry); clearInterval(id); stopAlerts(); };
  }, []);

  useEffect(() => {
    document.title = `${route.name === 'detail' ? (BY_SYMBOL[route.symbol]?.code ?? route.symbol) : TITLES[route.name]} · Quorum`;
  }, [route]);

  return (
    <Shell route={route}>
      {market.connecting ? <Connecting /> : (
        <>
          {HOSTED && market.mode === 'sim' && <SimulatedNotice />}
          {route.name === 'overview' && <Overview />}
          {route.name === 'list' && <WatchlistScreen />}
          {route.name === 'analytics' && <Analytics />}
          {route.name === 'screen' && <Screener />}
          {route.name === 'alerts' && <Alerts symbol={route.symbol} />}
          {route.name === 'journal' && <Journal />}
          {route.name === 'lab' && <ResearchLab />}
          {route.name === 'detail' && <Detail symbol={route.symbol} />}
        </>
      )}
    </Shell>
  );
}
