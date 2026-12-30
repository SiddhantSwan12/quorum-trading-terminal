import { useEffect, useState } from 'react';

/** Hash routes, so the built files work from any static host: #/, #/watchlist, #/screen, #/analytics, #/symbol/NVDA */
export function parse(hash = location.hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'symbol' && parts[1]) return { name: 'detail', symbol: decodeURIComponent(parts[1]).toUpperCase() };
  if (parts[0] === 'watchlist') return { name: 'list' };
  if (parts[0] === 'analytics') return { name: 'analytics' };
  if (parts[0] === 'screen') return { name: 'screen' };
  if (parts[0] === 'alerts') return { name: 'alerts', symbol: parts[1] ? decodeURIComponent(parts[1]).toUpperCase() : null };
  if (parts[0] === 'journal') return { name: 'journal' };
  if (parts[0] === 'lab') return { name: 'lab' };
  return { name: 'overview' };
}

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (path) => { location.hash = path; };
