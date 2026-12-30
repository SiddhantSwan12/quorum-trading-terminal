// Alert transport is separate from market simulation. These endpoints never use
// the browser's synthetic tick data to trigger a persistent alert.
const BASE = import.meta.env.VITE_API_BASE ?? '/api';

async function request(path, options = {}) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 8000);
  try {
    const response = await fetch(BASE + '/alerts' + path, { ...options, headers: { 'content-type': 'application/json' }, signal: ctrl.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `Alert service returned ${response.status}`);
    return body;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The alert service did not respond. Keep the backend running.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const readPersistentAlerts = () => request('');
export const savePersistentAlert = (alert) => request('', { method: 'POST', body: JSON.stringify({ id: alert.id, symbol: alert.symbol, kind: alert.kind, value: alert.value, note: alert.note }) });
export const deletePersistentAlert = (id) => request('/' + encodeURIComponent(id), { method: 'DELETE' });
