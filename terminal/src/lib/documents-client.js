const BASE = import.meta.env.VITE_API_BASE ?? '/api';

async function request(path, options = {}) {
  const response = await fetch(BASE + path, options);
  if (!response.ok) {
    let message = `Document service returned ${response.status}`;
    try { const body = await response.json(); message = typeof body.detail === 'string' ? body.detail : message; } catch { /* non-JSON error */ }
    throw new Error(message);
  }
  return response.json();
}
const path = (symbol) => `/companies/${encodeURIComponent(symbol)}/documents`;
export const listDocuments = (symbol) => request(path(symbol));
export const publishedReports = (symbol) => request(`/companies/${encodeURIComponent(symbol)}/reports`);
export const searchDocuments = (symbol, q) => request(`${path(symbol)}/search?q=${encodeURIComponent(q)}`);
export const archiveDocument = (symbol, id) => request(`${path(symbol)}/${id}`, { method: 'DELETE' });
export const importDocument = (symbol, fields) => request(`${path(symbol)}/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) });
export const uploadDocument = (symbol, file, fields) => request(`${path(symbol)}?${new URLSearchParams({ ...fields, filename: file.name })}`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: file });
export const documentFile = (id, page = 1) => `${BASE}/documents/${id}/file#page=${page}`;
