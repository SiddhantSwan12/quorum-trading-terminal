// A small Markdown reader for agent reports: paragraphs, headings, lists, tables, bold and italics.
// Builds React nodes, never HTML strings, so report text cannot inject markup.
import { documentFile } from '../lib/documents-client.js';

function parseInline(text, key = 0, sources = []) {
  const out = [];
  const re = /(\[DOC:[a-f0-9]{32}:p\d+\]|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0;
  let m;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('[DOC:')) {
      const source = sources.find((s) => s.citation === t);
      out.push(source ? <a key={`${key}-${i++}`} className="report-citation" href={documentFile(source.documentId, source.page)} target="_blank" rel="noreferrer" title={source.title}>{source.title}, p. {source.page}</a> : <span key={`${key}-${i++}`} className="muted">[Unverified page reference]</span>);
    }
    else if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{parseInline(t.slice(2, -2), `${key}-${i}`, sources)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`} className="num">{t.slice(1, -1)}</code>);
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text, sources = [] }) {
  if (!text) return null;
  const inline = (value, key) => parseInline(value, key, sources);
  const lines = String(text).replace(/\r/g, '').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      const Tag = h[1].length <= 2 ? 'h3' : 'h4';
      blocks.push(<Tag key={i}>{inline(h[2], i)}</Tag>);
      i++;
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      while (i < lines.length && (/^\s*[-*•]\s+/.test(lines[i]) || /^\s*\d+[.)]\s+/.test(lines[i]))) {
        items.push(<li key={i}>{inline(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''), i)}</li>);
        i++;
      }
      blocks.push(ordered ? <ol key={`l${i}`}>{items}</ol> : <ul key={`l${i}`}>{items}</ul>);
      continue;
    }
    if (line.trim().startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        i++;
      }
      blocks.push(
        <table key={`t${i}`}>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => (k === 0 ? <th key={j}>{inline(c)}</th> : <td key={j}>{inline(c)}</td>))}</tr>)}</tbody>
        </table>,
      );
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s|^\s*[-*•]\s|^\s*\|/.test(lines[i])) { para.push(lines[i]); i++; }
    blocks.push(<p key={`p${i}`}>{inline(para.join(' '), i)}</p>);
  }
  return <div className="report">{blocks}</div>;
}
