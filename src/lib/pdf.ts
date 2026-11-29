// Read an M-Pesa statement PDF entirely in the browser (pdf.js). The file never leaves the device.
// Statements are usually protected with a password (often the ID number); it is used locally and not stored.
import { readStatementLayout, canonicalText, type PdfItem, type LayoutStats } from './statement';
import { parseStatement } from './parse';
import { balanceChain } from './verify';
export class NeedsPassword extends Error {}

/** Layout counts from the last PDF read (no text, names or numbers): shown in the ?diag Statement check. */
export let lastLayout: (LayoutStats & { mode: 'layout' | 'text'; layoutBreaks?: number; textBreaks?: number }) | undefined;

export function toItems(content: { items: any[] }): PdfItem[] {
  return content.items.filter((it: any) => 'str' in it && it.str.trim()).map((it: any) => ({
    s: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, h: it.height || Math.abs(it.transform[3]) || 7,
  }));
}

/**
 * Positioned items → text for the parser. Two readings are tried: the column layout (Safaricom's table, rebuilt from
 * x positions) and plain reading order (for PDFs that are just printed text). The one whose balances chain better wins.
 */
export function pagesToText(pages: PdfItem[][]): string {
  const { rows, stats } = readStatementLayout(pages);
  const plain = pages.map((p) => [...p].sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.s).join(' ')).join('\n');
  const score = (t: string) => { const tx = parseStatement(t); return { n: tx.length, breaks: balanceChain(tx).breaks.length }; };
  const p = score(plain);
  if (rows.length) {
    const text = canonicalText(rows, stats.period);
    const l = score(text);
    const useLayout = l.n > 0 && (l.breaks <= p.breaks || p.n < l.n * 0.9);
    lastLayout = { ...stats, mode: useLayout ? 'layout' : 'text', layoutBreaks: l.breaks, textBreaks: p.breaks };
    if (useLayout) return headerLines(plain) + text;
    return plain;
  }
  lastLayout = { ...stats, mode: 'text', textBreaks: p.breaks };
  return plain;
}

/**
 * The rebuilt table drops page headers, so the two holder lines (Customer Name, Mobile Number) are carried over from
 * page 1 for the on-device account-holder fact. They stay in this tab; only masked forms ever reach a proof.
 */
function headerLines(plain: string): string {
  const head = plain.slice(0, 6000);
  const n = head.match(/Customer\s*Name\s*:?[ \t]*(.+?)(?=\s+(?:Mobile\s*Number|Email\s*Address|Statement\s*Period|Request\s*Date)\b|\s*\n|$)/i)?.[1]?.trim();
  const p = head.match(/Mobile\s*Number\s*:?\s*(\+?[\d*][\d* ]{7,16}[\d*])/i)?.[1]?.trim();
  return (n ? `Customer Name: ${n}\n` : '') + (p ? `Mobile Number: ${p}\n` : '');
}

export async function pdfText(file: File, password?: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await pdfjs.getDocument({ data, password }).promise;
  } catch (e: any) {
    if (e?.name === 'PasswordException') throw new NeedsPassword(e.code === 2 ? 'wrong' : 'needed');
    throw e;
  }
  const pages: PdfItem[][] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(toItems(await (await doc.getPage(i)).getTextContent()));
  await (doc as any).cleanup?.();
  return pagesToText(pages);
}
