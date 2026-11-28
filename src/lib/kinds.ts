/**
 * Extra M-Pesa product rows (Fuliza, Pochi la Biashara, M-Shwari, KCB M-Pesa).
 *
 * PLACEHOLDERS: the exact row wording on real statements and SMS has NOT been confirmed yet, so no pattern is
 * shipped. We do not guess formats: a wrong guess would silently mislabel someone's money. Each entry stays
 * `verified: false` with `statement`/`sms` set to null until real (redacted) row labels are copied in from a
 * genuine statement. The plumbing below is live and tested, so adding a confirmed pattern is a one-line change.
 */
export type Role = 'loan' | 'loan_repayment' | 'savings' | 'income';
export interface ExtraKind {
  id: 'fuliza' | 'pochi' | 'mshwari' | 'kcb_mpesa' | string;
  label: string;
  role: Role;
  /** Pattern for the "Details" column of the PDF statement. null = awaiting real row label. */
  statement: RegExp | null;
  /** Pattern for the confirmation SMS. null = awaiting real wording. */
  sms: RegExp | null;
  verified: boolean;
  todo?: string;
}

export const EXTRA_KINDS: ExtraKind[] = [
  { id: 'fuliza', label: 'Fuliza overdraft', role: 'loan', statement: null, sms: null, verified: false,
    todo: 'Copy the exact Details text of a Fuliza draw row and a Fuliza repayment row from a real statement.' },
  { id: 'pochi', label: 'Pochi la Biashara', role: 'income', statement: null, sms: null, verified: false,
    todo: 'Copy the exact Details text of a payment received into Pochi la Biashara, and one sent to a Pochi.' },
  { id: 'mshwari', label: 'M-Shwari', role: 'savings', statement: null, sms: null, verified: false,
    todo: 'Copy the exact Details text of an M-Shwari deposit, withdrawal and loan repayment row.' },
  { id: 'kcb_mpesa', label: 'KCB M-Pesa', role: 'savings', statement: null, sms: null, verified: false,
    todo: 'Copy the exact Details text of a KCB M-Pesa deposit and loan repayment row.' },
];

/** Tag a row's raw text with the first confirmed extra kind it matches. Unconfirmed entries never match. */
export function tagExtra(raw: string, source: 'sms' | 'statement' | undefined, kinds: ExtraKind[] = EXTRA_KINDS): ExtraKind | undefined {
  for (const k of kinds) {
    if (!k.verified) continue;
    const re = source === 'sms' ? k.sms : k.statement;
    if (re && re.test(raw)) return k;
  }
  return undefined;
}
