// Account holder: the name and mobile number printed in the Safaricom statement header, masked on the device.
// Only the masked forms are ever put in a proof, hashed, shown to the recipient, or written in a cover note.
// The full name and number are read from the statement text in this tab and never stored or sent anywhere.

export type HolderSource = 'statement' | 'sms' | 'none';
export interface Holder { name?: string; phone?: string; source: HolderSource }

/** "Amani Wanjiru" -> "A**** W******"; "Mary-Jane" -> "M***-J***"; one name -> one initial. Letters only count. */
export function maskName(raw?: string): string | undefined {
  const words = (raw ?? '').normalize('NFKC').replace(/[^\p{L}\s'*.-]/gu, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w)).slice(0, 5);
  if (!words.length) return undefined;
  const part = (p: string) => { const letters = [...p.replace(/[^\p{L}*]/gu, '')]; return letters.length ? letters[0].toUpperCase() + '*'.repeat(Math.max(letters.length - 1, 1)) : ''; };
  return words.map((w) => w.split('-').map(part).filter(Boolean).join('-')).join(' ') || undefined;
}

/** Any Kenyan mobile format (0712 345 512, 254712345512, +254 712 345 512, 0112..., already masked 0712***512) -> "07*****512". */
export function maskPhone(raw?: string): string | undefined {
  let d = (raw ?? '').replace(/[^\d*]/g, '');
  if (/^254[17*]/.test(d)) d = '0' + d.slice(3);
  else if (/^[17]\d{8}$/.test(d)) d = '0' + d;
  if (!/^0[17]/.test(d) || d.length < 9 || d.length > 13) return undefined;
  const last = d.slice(-3);
  if (!/^\d{3}$/.test(last)) return undefined;
  return `${d.slice(0, 2)}*****${last}`;
}

const NAME_RE = /Customer\s*Name\s*:?[ \t]*(.+?)(?=\s+(?:Mobile\s*Number|Email\s*Address|Statement\s*Period|Request\s*Date)\b|\s*\n|$)/i;
const PHONE_RE = /Mobile\s*Number\s*:?\s*(\+?[\d*][\d* ]{7,16}[\d*])/i;

/** The masked holder from statement text (the PDF header lines, or pasted statement text). Never returns raw values. */
export function holderFromText(text: string): Holder {
  const head = text.slice(0, 6000);
  const n = head.match(NAME_RE)?.[1]?.trim();
  const p = head.match(PHONE_RE)?.[1];
  const name = n && !/^(mobile|email|statement)/i.test(n) ? maskName(n) : undefined;
  const phone = maskPhone(p);
  return { name, phone, source: name || phone ? 'statement' : 'none' };
}

/** The proof wording. Missing parts are said plainly, never guessed. */
export function holderText(h: Holder): { en: string; sw: string; digits: number[] } {
  if (h.source === 'sms') return { en: 'not in source (SMS)', sw: 'haipo kwenye chanzo (SMS)', digits: [] };
  if (!h.name && !h.phone) return { en: 'not found in the statement header', sw: 'haikupatikana kwenye kichwa cha taarifa', digits: [] };
  const en = [h.name ?? 'name not found', h.phone ? `phone ${h.phone}` : 'phone not found'].join(', ') + ' (as printed on the statement)';
  const sw = [h.name ?? 'jina halikupatikana', h.phone ? `simu ${h.phone}` : 'simu haikupatikana'].join(', ') + ' (kama ilivyochapishwa kwenye taarifa)';
  const digits = h.phone ? [Number(h.phone.slice(-3)), Number(h.phone.slice(0, 2))] : [];
  return { en, sw, digits };
}
