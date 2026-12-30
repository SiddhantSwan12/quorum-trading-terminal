import { useEffect, useRef, useState } from 'react';
import { listDocuments, publishedReports, searchDocuments, uploadDocument, importDocument, archiveDocument, documentFile } from '../lib/documents-client.js';
import './documents.css';

const TYPES = [['annual_report', 'Annual report'], ['quarterly_report', 'Quarterly results'], ['transcript', 'Earnings transcript'], ['presentation', 'Presentation'], ['credit_rating', 'Credit rating'], ['other', 'Other report']];
const STATUS = { ready: 'Text ready', partial: 'Some pages need OCR', needs_ocr: 'Needs OCR' };

function PublishedReports({ symbol }) {
  const [index, setIndex] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setIndex(null); setError('');
    publishedReports(symbol).then((data) => { if (active) setIndex(data); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [symbol, attempt]);
  const reports = index?.reports ?? [];
  const years = [...new Set(reports.map((report) => report.year))];
  return <section className="panel published-reports" aria-labelledby="published-reports-heading">
    <div className="panel-head"><h2 id="published-reports-heading">Annual reports</h2><span className="notice">Automatically found for {symbol}</span></div>
    <div className="published-reports-intro"><p>Company reports, year by year. Open a report to read the original document.</p>{index?.sourceUrl && <a href={index.sourceUrl} target="_blank" rel="noopener noreferrer">View source index ↗</a>}</div>
    {!index && !error && <p className="published-reports-message notice" role="status">Finding published annual reports…</p>}
    {(error || index?.warning) && <div className="published-reports-message" role="status"><p>{index?.stale ? 'Showing saved links. ' : ''}{error || index.warning}</p><button className="btn small" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>}
    {index && !reports.length && <p className="published-reports-message notice">No automatic report links are available for this company right now. You can still attach a report below.</p>}
    {!!reports.length && <div className="published-report-years">{years.map((year) => <div className="published-report-year" key={year}><h3>{year}</h3><ul>{reports.filter((report) => report.year === year).map((report) => <li key={report.url}><a href={report.url} target="_blank" rel="noopener noreferrer">{report.title} <span aria-hidden="true">↗</span></a><span className="document-meta">{report.source} · {report.format}{report.reportDate ? ` · Year ended ${report.reportDate}` : ''}{report.published ? ` · Filed ${report.published}` : ''}</span></li>)}</ul></div>)}</div>}
    {index?.fetchedAt && <p className="published-reports-footer notice">{index.stale ? 'Last successful update' : 'Index updated'} {new Date(index.fetchedAt).toLocaleDateString()} · Opens on the publisher’s website. Linked reports are not automatically included in agent analysis.</p>}
  </section>;
}

export default function Documents({ symbol, selected, onSelection }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('upload');
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('annual_report');
  const [period, setPeriod] = useState('');
  const [published, setPublished] = useState('');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState(null);
  const fileInput = useRef(null);
  const requestId = useRef(0);

  async function refresh() { const response = await listDocuments(symbol); setDocs(response.documents); return response.documents; }
  useEffect(() => {
    let active = true;
    requestId.current++;
    setLoading(true); setDocs([]); setMatches(null); setError(''); setNotice(''); setQuery('');
    listDocuments(symbol).then((response) => { if (active) setDocs(response.documents); })
      .catch((e) => { if (active) setError(`Company documents need the Python backend. ${e.message}`); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; requestId.current++; };
  }, [symbol]);

  async function attach(event) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    const id = ++requestId.current;
    try {
      if (mode === 'upload' && !file) throw new Error('Choose a PDF first.');
      if (file && file.size > 20 * 1024 * 1024) throw new Error('Choose a PDF smaller than 20 MB.');
      const fields = { title, kind, period, published };
      const doc = mode === 'upload' ? await uploadDocument(symbol, file, fields) : await importDocument(symbol, { ...fields, url });
      if (id !== requestId.current) return;
      await refresh(); setMatches(null); setTitle(''); setUrl(''); setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      setNotice(`${doc.title} attached. ${doc.text_pages} of ${doc.page_count} pages have searchable text.${doc.status !== 'ready' ? ' Upload an OCR version to search scanned pages.' : ''}`);
    } catch (e) { if (id === requestId.current) setError(e.message); }
    finally { if (id === requestId.current) setBusy(false); }
  }
  async function search(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const id = ++requestId.current;
    try { const response = await searchDocuments(symbol, query); if (id === requestId.current) setMatches(response.matches); }
    catch (e) { if (id === requestId.current) setError(e.message); }
    finally { if (id === requestId.current) setBusy(false); }
  }
  async function archive(doc) {
    setBusy(true); setError('');
    try {
      await archiveDocument(symbol, doc.id); onSelection(selected.filter((id) => id !== doc.id));
      await refresh(); setMatches(null); setNotice(`${doc.title} removed from this company’s library. Its original remains available to past citations.`);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function toggle(doc) {
    if (selected.includes(doc.id)) onSelection(selected.filter((id) => id !== doc.id));
    else if (selected.length < 12) onSelection([...selected, doc.id]);
    else setError('Select at most 12 reports for an agent run.');
  }

  return <div className="company-report-workspace"><PublishedReports symbol={symbol} /><section className="panel company-documents" aria-labelledby="documents-heading">
    <div className="panel-head"><h2 id="documents-heading">Your attached documents</h2><span className="notice">{selected.length} selected for the next agent run</span></div>
    <div className="document-grid">
      <form className="document-form" onSubmit={attach}>
        <h3>Attach a report</h3>
        <div className="document-method" role="group" aria-label="Attachment method">
          <button type="button" className="btn small" aria-pressed={mode === 'upload'} onClick={() => setMode('upload')}>Upload PDF</button>
          <button type="button" className="btn small" aria-pressed={mode === 'url'} onClick={() => setMode('url')}>From URL</button>
        </div>
        {mode === 'upload' ? <div className="field"><label htmlFor="report-file">PDF, up to 20 MB</label><input id="report-file" ref={fileInput} type="file" accept="application/pdf,.pdf" required onChange={(e) => setFile(e.target.files[0] ?? null)} /></div>
          : <div className="field"><label htmlFor="report-url">Public HTTPS link to a PDF</label><input id="report-url" type="url" value={url} required onChange={(e) => setUrl(e.target.value)} placeholder="https://company.com/annual-report.pdf" /></div>}
        <div className="field"><label htmlFor="report-title">Title</label><input id="report-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Annual report FY2025–26" /></div>
        <div className="document-fields">
          <div className="field"><label htmlFor="report-kind">Document type</label><select id="report-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value)}>{TYPES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></div>
          <div className="field"><label htmlFor="report-period">Reporting period</label><input id="report-period" value={period} maxLength={40} onChange={(e) => setPeriod(e.target.value)} placeholder="FY2025–26" /></div>
        </div>
        <div className="field"><label htmlFor="report-published">Publication date</label><input id="report-published" type="date" value={published} onChange={(e) => setPublished(e.target.value)} /><p className="notice">Required to use a report in analysis. Choose its publication date, not the financial year-end.</p></div>
        <button className="btn primary" disabled={busy || loading}>{busy ? 'Working…' : 'Attach report'}</button>
        <p className="notice">Stored locally. Selected excerpts are sent to your configured LLM only when you confirm an agent run. Scanned pages need an OCR version.</p>
      </form>
      <div className="document-library">
        <form className="document-search" onSubmit={search}><div className="field"><label htmlFor="report-search">Search attached reports</label><input id="report-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Debt, segment revenue, auditor…" /></div><button className="btn" disabled={busy || !docs.length}>Search</button></form>
        {error && <p role="alert" className="error">{error}</p>}
        {notice && <p role="status" className="notice">{notice}</p>}
        {loading ? <p className="notice" role="status">Loading company documents…</p> : !docs.length ? <div className="empty">No reports attached to {symbol}. Upload a company PDF or import its official report link.</div> : <ul className="document-list">{docs.map((doc) => <li key={doc.id}>
          <div className="document-row"><label className="document-choice"><input type="checkbox" checked={selected.includes(doc.id)} disabled={!doc.published || !doc.text_pages || busy} onChange={() => toggle(doc)} /><span><strong>{doc.title}</strong><span className="document-meta">{TYPES.find(([id]) => id === doc.kind)?.[1]}{doc.period ? ` · ${doc.period}` : ''} · {doc.page_count} pages · {STATUS[doc.status]}</span><span className="document-meta">{doc.published ? `Published ${doc.published}` : 'Publication date missing; attach again with a date to use in analysis.'}</span></span></label>
          <div className="document-actions"><a className="linkbtn" target="_blank" rel="noreferrer" href={documentFile(doc.id)}>Open PDF ↗</a><button type="button" className="linkbtn" disabled={busy} onClick={() => archive(doc)}>Remove</button></div></div>
          {doc.source_url && <a className="document-source muted" href={doc.source_url} target="_blank" rel="noreferrer">{doc.source_url}</a>}
        </li>)}</ul>}
        {matches !== null && <div className="document-matches"><h3>Report passages</h3>{!matches.length ? <p className="notice">No matching text on the extracted pages.</p> : matches.map((m) => <article key={m.citation}><a className="document-match-title" href={documentFile(m.documentId, m.page)} target="_blank" rel="noreferrer">{m.title} · PDF page {m.page} ↗</a><p>{m.text}</p></article>)}</div>}
      </div>
    </div>
  </section></div>;
}
