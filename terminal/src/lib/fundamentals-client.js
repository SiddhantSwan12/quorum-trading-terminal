const BASE = import.meta.env.VITE_API_BASE ?? '/api';

export async function getIncomeStatements(symbol, basis, signal) {
  const response = await fetch(`${BASE}/fundamentals/${encodeURIComponent(symbol)}/income?basis=${encodeURIComponent(basis)}`, { signal });
  if (!response.ok) {
    let message = 'Could not load NSE statements.';
    try { message = (await response.json()).detail ?? message; } catch { /* response was not JSON */ }
    throw new Error(message);
  }
  return response.json();
}
