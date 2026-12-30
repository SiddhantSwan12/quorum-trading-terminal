// The sample universe: two markets, each with its own exchange hours and currency.
// `symbol` is the Yahoo Finance ticker (NSE names carry .NS, BSE names .BO), so the same key works
// for the live feed and for TradingAgents. `ref` is a sample reference close the simulated history
// ends on; `sigma` is daily volatility; `adv` is average daily volume in shares. The live server
// replaces every price. Replace or extend the list freely: the order here is the default watchlist.
export const MARKETS = {
  US: { id: 'US', name: 'United States', ccy: 'USD', tz: 'America/New_York', tzShort: 'ET', openMin: 9 * 60 + 30, closeMin: 16 * 60, exchanges: 'NYSE, Nasdaq', benchmark: 'SPY' },
  IN: { id: 'IN', name: 'India', ccy: 'INR', tz: 'Asia/Kolkata', tzShort: 'IST', openMin: 9 * 60 + 15, closeMin: 15 * 60 + 30, exchanges: 'NSE, BSE', benchmark: 'NIFTYBEES.NS' },
};

const us = (symbol, name, sector, exchange, ref, sigma, adv) => ({ symbol, name, sector, market: 'US', ccy: 'USD', exchange, listed: exchange, ref, sigma, adv });
// Most large Indian companies trade on both exchanges; the quote comes from the venue in the ticker.
const nse = (symbol, name, sector, ref, sigma, adv, listed = 'NSE, BSE') => ({ symbol: `${symbol}.NS`, code: symbol, name, sector, market: 'IN', ccy: 'INR', exchange: 'NSE', listed, ref, sigma, adv });
const bse = (symbol, name, sector, ref, sigma, adv, listed = 'BSE, NSE') => ({ symbol: `${symbol}.BO`, code: symbol, name, sector, market: 'IN', ccy: 'INR', exchange: 'BSE', listed, ref, sigma, adv });

export const UNIVERSE = [
  // United States
  us('NVDA', 'NVIDIA', 'Semiconductors', 'Nasdaq', 186.4, 0.028, 210e6),
  us('AAPL', 'Apple', 'Hardware', 'Nasdaq', 248.1, 0.015, 52e6),
  us('MSFT', 'Microsoft', 'Software', 'Nasdaq', 512.3, 0.014, 21e6),
  us('AMZN', 'Amazon.com', 'Retail', 'Nasdaq', 221.75, 0.019, 41e6),
  us('GOOGL', 'Alphabet Class A', 'Internet', 'Nasdaq', 244.6, 0.017, 33e6),
  us('META', 'Meta Platforms', 'Internet', 'Nasdaq', 712.9, 0.021, 13e6),
  us('TSLA', 'Tesla', 'Autos', 'Nasdaq', 438.2, 0.034, 96e6),
  us('AMD', 'Advanced Micro Devices', 'Semiconductors', 'Nasdaq', 231.5, 0.031, 58e6),
  us('AVGO', 'Broadcom', 'Semiconductors', 'Nasdaq', 349.8, 0.024, 22e6),
  us('TSM', 'Taiwan Semiconductor ADR', 'Semiconductors', 'NYSE', 298.4, 0.022, 14e6),
  us('JPM', 'JPMorgan Chase', 'Banks', 'NYSE', 306.1, 0.013, 9e6),
  us('V', 'Visa Class A', 'Payments', 'NYSE', 341.2, 0.011, 6e6),
  us('XOM', 'Exxon Mobil', 'Energy', 'NYSE', 113.6, 0.014, 15e6),
  us('LLY', 'Eli Lilly', 'Pharma', 'NYSE', 812.3, 0.019, 3.5e6),
  us('UNH', 'UnitedHealth', 'Health care', 'NYSE', 352.7, 0.018, 8e6),
  us('COST', 'Costco', 'Retail', 'Nasdaq', 921.5, 0.012, 2e6),
  us('WMT', 'Walmart', 'Retail', 'NYSE', 101.8, 0.012, 17e6),
  us('NFLX', 'Netflix', 'Media', 'Nasdaq', 1218.4, 0.02, 3e6),
  us('PLTR', 'Palantir', 'Software', 'Nasdaq', 182.3, 0.038, 72e6),
  us('ORCL', 'Oracle', 'Software', 'NYSE', 296.4, 0.026, 18e6),
  us('COIN', 'Coinbase', 'Financials', 'Nasdaq', 341.7, 0.041, 11e6),
  us('SPY', 'SPDR S&P 500 ETF', 'ETF', 'NYSE Arca', 668.9, 0.009, 68e6),
  us('QQQ', 'Invesco QQQ', 'ETF', 'Nasdaq', 604.2, 0.011, 44e6),

  // India
  nse('RELIANCE', 'Reliance Industries', 'Conglomerate', 1412.5, 0.014, 9.5e6),
  nse('TCS', 'Tata Consultancy Services', 'IT services', 3084.2, 0.013, 2.4e6),
  nse('HDFCBANK', 'HDFC Bank', 'Banks', 962.4, 0.012, 18e6),
  nse('ICICIBANK', 'ICICI Bank', 'Banks', 1398.6, 0.012, 11e6),
  nse('INFY', 'Infosys', 'IT services', 1486.3, 0.015, 6.2e6),
  nse('BHARTIARTL', 'Bharti Airtel', 'Telecom', 1922.8, 0.013, 4.1e6),
  nse('SBIN', 'State Bank of India', 'Banks', 864.1, 0.015, 12e6),
  nse('ITC', 'ITC', 'Consumer goods', 408.6, 0.011, 13e6),
  nse('LT', 'Larsen & Toubro', 'Engineering', 3642.7, 0.014, 1.6e6),
  nse('HINDUNILVR', 'Hindustan Unilever', 'Consumer goods', 2486.9, 0.011, 1.4e6),
  nse('BAJFINANCE', 'Bajaj Finance', 'Financials', 984.3, 0.018, 7.5e6),
  nse('MARUTI', 'Maruti Suzuki', 'Autos', 15612, 0.014, 0.4e6),
  nse('TATASTEEL', 'Tata Steel', 'Metals', 171.4, 0.019, 38e6),
  nse('SUNPHARMA', 'Sun Pharma', 'Pharma', 1648.2, 0.013, 2.1e6),
  nse('TITAN', 'Titan Company', 'Consumer goods', 3512.6, 0.015, 1.1e6),
  nse('HCLTECH', 'HCL Technologies', 'IT services', 1498.5, 0.015, 2.6e6),
  nse('AXISBANK', 'Axis Bank', 'Banks', 1142.7, 0.014, 7.8e6),
  nse('KOTAKBANK', 'Kotak Mahindra Bank', 'Banks', 2118.3, 0.013, 3.4e6),
  nse('ADANIENT', 'Adani Enterprises', 'Conglomerate', 2394.1, 0.024, 1.5e6),
  nse('ETERNAL', 'Eternal (Zomato)', 'Internet', 328.4, 0.026, 42e6),
  bse('ASIANPAINT', 'Asian Paints', 'Consumer goods', 2452.3, 0.013, 0.3e6),
  bse('NESTLEIND', 'Nestlé India', 'Consumer goods', 1226.4, 0.011, 0.2e6),
  nse('NIFTYBEES', 'Nippon India Nifty 50 ETF', 'ETF', 281.6, 0.008, 9e6, 'NSE'),
];

export const BY_SYMBOL = Object.fromEntries(UNIVERSE.map((u) => [u.symbol, u]));

/**
 * Add a symbol found through search (live mode only: the simulated feed cannot invent a history).
 * `u` is a profile from the server: symbol, code, name, exchange, listed, market, ccy, sector.
 */
export function registerSymbol(u) {
  if (BY_SYMBOL[u.symbol]) return BY_SYMBOL[u.symbol];
  const entry = { ...u, ref: 0, sigma: u.sigma ?? 0.02, adv: u.adv ?? 1e6, added: true };
  UNIVERSE.push(entry);
  BY_SYMBOL[u.symbol] = entry;
  return entry;
}

/** What the terminal prints for a symbol: the exchange code without the Yahoo suffix. */
export const display = (symbol) => BY_SYMBOL[symbol]?.code ?? symbol;

// The default watchlist on the overview, per market, in the trader's own order.
export const WATCHLIST = {
  US: ['NVDA', 'AAPL', 'MSFT', 'AMD', 'META', 'AVGO', 'TSLA', 'PLTR', 'JPM', 'COST', 'SPY', 'QQQ'],
  IN: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS', 'ICICIBANK.NS', 'BHARTIARTL.NS', 'SBIN.NS', 'ITC.NS', 'LT.NS', 'BAJFINANCE.NS', 'TATASTEEL.NS', 'NIFTYBEES.NS'],
};
