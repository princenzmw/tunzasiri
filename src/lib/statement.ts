// Rebuild the rows of a Safaricom M-PESA full statement from positioned PDF text (pdf.js items).
// pdf.js gives text fragments with x/y positions but no table structure, and its reading order can interleave
// columns. This reader groups fragments into visual lines by y, finds anchor lines (a 10-character receipt plus a
// completion date), takes the columns from where the fragments sit, and attaches wrapped Details / time lines to the
// row above them. Page headers, the page-1 SUMMARY table, repeated column headers and footers are dropped.
// Pure functions: no DOM, no network. Output is one tab-separated canonical line per row.

export interface PdfItem { s: string; x: number; y: number; w: number; h: number }
export interface StmtRow { receipt: string; time: string; details: string; status: string; paidIn: string; withdrawn: string; balance: string }
export interface LayoutStats {
  pages: number; anchors: number; wrapped: number; headerLines: number; summaryLines: number; footerLines: number; strayLines: number;
  columnHeaderPages: number; period?: string;
}

const RECEIPT = /^[A-Z0-9]{10}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(?::\d{2})?$/;
const MONEY = /^-?\(?[\d,]+\.\d{2}\)?$/;
const STATUS = /^(completed|failed|cancelled|canceled|reversed|pending|declined|expired)$/i;
const FOOTER = /^(page \d+ of \d+|disclaimer\b.*|statement verification code.*|.*this record is produced.*|.*terms and conditions apply.*)$/i;
const HEADER_WORDS = /receipt\s*no|completion|transaction|status|paid\s*in|withdrawn|balance|details/i;

interface Line { y: number; items: PdfItem[]; text: string }

function lines(items: PdfItem[]): Line[] {
  const its = items.filter((i) => i.s.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const out: Line[] = [];
  for (const it of its) {
    const tol = Math.max(1.5, (it.h || 7) * 0.4);
    const l = out.find((o) => Math.abs(o.y - it.y) <= tol);
    if (l) l.items.push(it); else out.push({ y: it.y, items: [it], text: '' });
  }
  for (const l of out) { l.items.sort((a, b) => a.x - b.x); l.text = l.items.map((i) => i.s.trim()).join(' ').replace(/\s+/g, ' '); }
  return out.sort((a, b) => b.y - a.y);
}

/** Split fragments into single tokens with estimated x positions (pdf.js may merge "TKX1 2026-11-28" into one item). */
function tokens(l: Line): PdfItem[] {
  const out: PdfItem[] = [];
  for (const it of l.items) {
    const parts = it.s.split(/(\s+)/);
    const total = it.s.length || 1;
    let off = 0;
    for (const p of parts) {
      if (p.trim()) out.push({ s: p, x: it.x + (it.w * off) / total, y: it.y, w: (it.w * p.length) / total, h: it.h });
      off += p.length;
    }
  }
  return out;
}

const isAnchor = (l: Line) => { const t = tokens(l); return t.length >= 3 && RECEIPT.test(t[0].s) && /[A-Z]/.test(t[0].s) && t.slice(1, 3).some((x) => DATE.test(x.s) || /^\d{4}-\d{2}-\d{2}\s/.test(x.s)); };

export function readStatementLayout(pages: PdfItem[][]): { rows: StmtRow[]; stats: LayoutStats } {
  const stats: LayoutStats = { pages: pages.length, anchors: 0, wrapped: 0, headerLines: 0, summaryLines: 0, footerLines: 0, strayLines: 0, columnHeaderPages: 0 };
  const rows: (StmtRow & { _dx?: number })[] = [];
  // Learn the Details column's left edge and the status column's left edge from anchor lines (median), so wrapped
  // lines can be told apart from page furniture.
  const all = pages.map(lines);
  const detX: number[] = [], statX: number[] = [];
  for (const ls of all) for (const l of ls) if (isAnchor(l)) {
    const t = tokens(l);
    const di = t.findIndex((x, k) => k >= 2 && !DATE.test(x.s) && !TIME.test(x.s));
    const si = t.findIndex((x) => STATUS.test(x.s));
    if (di > 0) detX.push(t[di].x); if (si > 0) statX.push(t[si].x);
  }
  const med = (a: number[]) => (a.length ? [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)] : NaN);
  const detailsLeft = med(detX), statusLeft = med(statX);
  for (const ls of all) {
    let inTable = false, last: (StmtRow & { _dx?: number }) | undefined = rows[rows.length - 1], gapRef = 0;
    let sawHeader = false;
    for (const l of ls) {
      if (/statement period/i.test(l.text) && !stats.period) stats.period = l.text.replace(/.*statement period\s*:?\s*/i, '').trim();
      if (FOOTER.test(l.text)) { stats.footerLines++; inTable = false; continue; }
      const hw = l.text.match(new RegExp(HEADER_WORDS.source, 'gi'))?.length ?? 0;
      if (/receipt\s*no/i.test(l.text) && /balance/i.test(l.text)) { sawHeader = true; inTable = true; stats.columnHeaderPages++; stats.headerLines++; continue; }
      if (inTable && hw >= 1 && l.items.every((i) => HEADER_WORDS.test(i.s) || /^(no\.?|time|status|in)$/i.test(i.s.trim()))) { stats.headerLines++; continue; } // wrapped header words
      if (isAnchor(l)) {
        inTable = true;
        const t = tokens(l);
        const receipt = t[0].s;
        let k = 1;
        let date = '', time = '';
        if (/^\d{4}-\d{2}-\d{2}\s/.test(t[k].s)) { [date, time] = t[k].s.split(/\s+/); k++; } else { date = t[k].s; k++; if (t[k] && TIME.test(t[k].s)) { time = t[k].s; k++; } }
        const si = t.findIndex((x, j) => j >= k && STATUS.test(x.s) && (isNaN(statusLeft) || Math.abs(x.x - statusLeft) < 40));
        const sIdx = si > 0 ? si : t.findIndex((x, j) => j >= k && STATUS.test(x.s));
        if (sIdx < 0) { stats.strayLines++; continue; }
        const details = t.slice(k, sIdx).map((x) => x.s).join(' ');
        const nums = t.slice(sIdx + 1).filter((x) => MONEY.test(x.s));
        const balance = nums[nums.length - 1]?.s ?? '';
        const amounts = nums.slice(0, -1);
        let paidIn = '', withdrawn = '';
        if (amounts.length >= 2) { paidIn = amounts[0].s; withdrawn = amounts[1].s; }
        else if (amounts.length === 1) {
          const a = amounts[0];
          if (/^-|\(/.test(a.s)) withdrawn = a.s;
          else {
            // Unsigned single amount: decide by position between the status column and the balance column.
            const balX = nums[nums.length - 1].x + nums[nums.length - 1].w;
            const span = balX - (t[sIdx].x + t[sIdx].w);
            const right = a.x + a.w - (t[sIdx].x + t[sIdx].w);
            if (span > 0 && right / span > 0.62) withdrawn = a.s; else paidIn = a.s;
          }
        }
        const row = { receipt, time: `${date} ${time || '00:00:00'}`.trim(), details, status: t[sIdx].s, paidIn, withdrawn, balance, _dx: detailsLeft };
        rows.push(row); last = row; stats.anchors++; gapRef = l.y;
        continue;
      }
      if (!inTable) { if (sawHeader || rows.length) stats.headerLines++; else if (/[\d,]+\.\d{2}/.test(l.text)) stats.summaryLines++; else stats.headerLines++; continue; }
      // A non-anchor line inside the table: wrapped Details (and/or the wrapped time) of the row above.
      const t = tokens(l);
      const timeTok = t.find((x) => TIME.test(x.s) && (isNaN(detailsLeft) || x.x < detailsLeft - 2));
      const det = t.filter((x) => x !== timeTok && (isNaN(detailsLeft) || (x.x >= detailsLeft - 3 && (isNaN(statusLeft) || x.x < statusLeft - 2))));
      const rest = t.filter((x) => x !== timeTok && !det.includes(x));
      if (!last || (gapRef && gapRef - l.y > 40) || rest.length) {
        if (/[\d,]+\.\d{2}/.test(l.text) && !sawHeader) stats.summaryLines++; else stats.strayLines++;
        continue;
      }
      if (timeTok && /00:00:00$/.test(last.time)) last.time = last.time.replace(/00:00:00$/, timeTok.s.length === 5 ? timeTok.s + ':00' : timeTok.s);
      if (det.length) { last.details = `${last.details} ${det.map((x) => x.s).join(' ')}`.trim(); stats.wrapped++; }
      gapRef = l.y;
    }
  }
  return { rows: rows.map(({ _dx, ...r }) => r), stats };
}

/** One tab-separated line per row, in the statement's own order; parseStatement reads this exactly. */
export function canonicalText(rows: StmtRow[], period?: string): string {
  const head = period ? `Statement Period: ${period}\n` : '';
  return head + rows.map((r) => [r.receipt, r.time, r.details, r.status, r.paidIn, r.withdrawn, r.balance].join('\t')).join('\n');
}
