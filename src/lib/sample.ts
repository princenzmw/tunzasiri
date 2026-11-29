// Synthetic demo data: fake people, fake businesses, fake numbers. Three months (Sep–Nov 2026)
// in the format of real M-Pesa confirmation SMS, with a consistent running balance.
type Ev = [day: number, hh: number, mm: number, kind: 'in' | 'sent' | 'paybill' | 'till' | 'withdraw' | 'airtime', amount: number, party: string, extra?: string];

const MONTH: Ev[] = [
  [1, 9, 5, 'in', 42000, 'KIBO DESIGN STUDIO LTD'],
  [2, 8, 15, 'paybill', 15000, 'SUNRISE HOMES', 'B4-RENT'],
  [3, 18, 42, 'till', 2350, 'NAIVAS WESTLANDS'],
  [4, 7, 31, 'sent', 3000, 'MAMA ROSE NJERI 0712345678'],
  [5, 13, 12, 'withdraw', 2000, '123456 - MAMA PIMA AGENCIES Kahawa'],
  [6, 8, 20, 'paybill', 2600, 'KPLC PREPAID', '37184529011'],
  [8, 10, 20, 'paybill', 2999, 'ZUKU', '004421'],
  [9, 16, 50, 'in', 6500, 'BRIAN KIPCHOGE 0733444555'],
  [10, 23, 58, 'paybill', 500, 'SPORTPESA', '77100'],
  [11, 7, 2, 'till', 1600, 'SUPER METRO SACCO'],
  [12, 18, 0, 'paybill', 4000, 'MWANGAZA SACCO', 'SAVINGS-0712345678'],
  [14, 11, 40, 'paybill', 1800, 'MOYO CLINIC', 'OPD-2231'],
  [15, 9, 30, 'paybill', 3500, 'HARAKA LOANS', 'LN-77812'],
  [17, 14, 14, 'sent', 1500, 'MARY ACHIENG 0799888777'],
  [19, 9, 0, 'paybill', 1000, 'ST PAULS CHURCH', 'TITHE'],
  [21, 20, 30, 'till', 1200, 'JAVA HOUSE SARIT'],
  [23, 21, 44, 'airtime', 500, ''],
  [25, 19, 20, 'till', 2100, 'QUICKMART KILIMANI'],
];

const fee = (k: Ev[3], a: number) => (k === 'sent' ? (a <= 1500 ? 15 : a <= 5000 ? 53 : 87) : k === 'withdraw' ? 29 : 0);
const p2 = (n: number) => String(n).padStart(2, '0');
const money = (n: number) => 'Ksh' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clock = (h: number, m: number) => `${h % 12 || 12}:${p2(m)} ${h < 12 ? 'AM' : 'PM'}`;
const codeOf = (mo: number, i: number) => `S${'JKL'[mo - 9]}${String.fromCharCode(65 + i)}${p2(i * 7 % 97)}X${p2(mo)}Q${i % 10}`.slice(0, 10);

function build() {
  let bal = 2150;
  const sms: string[] = [];
  const stmt: string[] = [];
  for (const mo of [9, 10, 11]) {
    MONTH.forEach(([day, hh, mm, kind, base, party, extra], i) => {
      // small month-to-month variation, deterministic
      const amount = kind === 'in' && i === 0 ? base + (mo - 9) * 500 : kind === 'till' ? base + (mo - 10) * 150 : base;
      const f = fee(kind, amount);
      const d = `${day}/${mo}/26`, at = clock(hh, mm), code = codeOf(mo, i);
      const iso = `2026-${p2(mo)}-${p2(day)} ${p2(hh)}:${p2(mm)}:00`;
      bal = kind === 'in' ? bal + amount : bal - amount - f;
      const B = money(bal);
      const masked = party.replace(/0(7\d)(\d{5})(\d{2})/, '0$1*****$3');
      switch (kind) {
        case 'in':
          sms.push(`${code} Confirmed.You have received ${money(amount)} from ${party} on ${d} at ${at}  New M-PESA balance is ${B}.`);
          stmt.push(/\d{9}/.test(party) ? `${code} ${iso} Funds received from - ${masked} Completed ${amount.toFixed(2)} ${bal.toFixed(2)}` : `${code} ${iso} Business Payment from 5${p2(i)}200 - ${party} via API. Original conversation ID is ${code}X Completed ${amount.toFixed(2)} ${bal.toFixed(2)}`);
          break;
        case 'sent':
          sms.push(`${code} Confirmed. ${money(amount)} sent to ${party} on ${d} at ${at}. New M-PESA balance is ${B}. Transaction cost, ${money(f)}.`);
          stmt.push(`${code} ${iso} Customer Transfer to - ${masked} Completed -${amount.toFixed(2)} ${(bal + f).toFixed(2)}`, `${code} ${iso} Customer Transfer of Funds Charge Completed -${f.toFixed(2)} ${bal.toFixed(2)}`);
          break;
        case 'paybill':
          sms.push(`${code} Confirmed. ${money(amount)} sent to ${party} for account ${extra} on ${d} at ${at} New M-PESA balance is ${B}. Transaction cost, Ksh0.00.`);
          stmt.push(`${code} ${iso} Pay Bill Online to 8${p2(i)}100 - ${party} Acc. ${extra} Completed -${amount.toFixed(2)} ${bal.toFixed(2)}`);
          break;
        case 'till':
          sms.push(`${code} Confirmed. ${money(amount)} paid to ${party}. on ${d} at ${at}.New M-PESA balance is ${B}. Transaction cost, Ksh0.00.`);
          stmt.push(`${code} ${iso} Merchant Payment to 5${p2(i)}233 - ${party} Completed -${amount.toFixed(2)} ${bal.toFixed(2)}`);
          break;
        case 'withdraw':
          sms.push(`${code} Confirmed.on ${d} at ${at}Withdraw ${money(amount)} from ${party} New M-PESA balance is ${B}. Transaction cost, ${money(f)}.`);
          stmt.push(`${code} ${iso} Customer Withdrawal At Agent Till ${party} Completed -${amount.toFixed(2)} ${(bal + f).toFixed(2)}`, `${code} ${iso} Withdrawal Charge Completed -${f.toFixed(2)} ${bal.toFixed(2)}`);
          break;
        case 'airtime':
          sms.push(`${code} Confirmed.You bought ${money(amount)} of airtime on ${d} at ${at}.New M-PESA balance is ${B}. Transaction cost, Ksh0.00.`);
          stmt.push(`${code} ${iso} Airtime Purchase Completed -${amount.toFixed(2)} ${bal.toFixed(2)}`);
          break;
      }
    });
  }
  const header = 'M-PESA STATEMENT (SYNTHETIC DEMO)\nCustomer Name: AMANI WANJIRU\nMobile Number: 0712 345 512\nStatement Period: 01 Sep 2026 - 30 Nov 2026\nReceipt No. Completion Time Details Transaction Status Paid In Withdrawn Balance\n';
  return { sms: sms.join('\n'), statement: header + stmt.join('\n') };
}

const built = build();
export const SAMPLE = built.sms;
export const SAMPLE_STATEMENT = built.statement;

/**
 * "Try to fake it": raise the first salary from the synthetic employer by KES 40,000, in either demo format (SMS or
 * statement), leaving every running balance as printed, so the balance chain catches it. Undefined when the text
 * holds no demo salary (the user's own data is never edited).
 */
export function fakeSalary(text: string): { text: string; from: number; to: number } | undefined {
  const sms = /(You have received Ksh)(\d{1,3}(?:,\d{3})*)\.00( from KIBO DESIGN STUDIO LTD)/g;
  const stmt = /(KIBO DESIGN STUDIO LTD via API\. Original conversation ID is \w+ Completed )(\d+)()\.00/g;
  for (const re of [sms, stmt]) {
    const ms = [...text.matchAll(re)];
    // Not the very first transaction: it has no earlier balance to disagree with. The second month's salary does.
    const m = ms[1] ?? ms[0];
    if (!m || m.index === undefined) continue;
    const from = Number(m[2].replace(/,/g, ''));
    const to = from + 40000;
    const shown = re === sms ? to.toLocaleString('en-US') : String(to);
    const edited = `${m[1]}${shown}.00${m[3]}`;
    return { text: text.slice(0, m.index) + edited + text.slice(m.index + m[0].length), from, to };
  }
  return undefined;
}
