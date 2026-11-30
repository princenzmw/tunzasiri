// Every M-Pesa / Safaricom service a statement row or confirmation SMS can describe, mapped to what the money IS.
// Wording comes from public sources: Safaricom statement layouts shared publicly (summary types SEND MONEY, RECEIVED
// MONEY, AGENT DEPOSIT, AGENT WITHDRAWAL, LIPA NA M-PESA PAYBILL / BUY GOODS, OTHERS; Details such as "OverDraft of
// Credit Party", "OD Loan Repayment to 232323 - M-PESA Overdraw", "Merchant Payment Fuliza M-Pesa to", "M-Shwari Loan
// Disburse", "Business Payment from 501901 - KCB 1 via API"), Safaricom product pages and public confirmation SMS
// formats. Every example below is INVENTED (fictional names, numbers and amounts) and doubles as a test fixture.
import type { Kind } from './parse';

/** What the money is. Only 'income' can count as income by default, and only when it recurs (see proof.ts). */
export type Category =
  | 'income'      // salary, stipend, employer, sponsor, business (B2C) payment, Pochi / till sales: recurring-income candidate
  | 'one_off_in'  // promotions, refunds, one-time payouts: shown separately, opt-in
  | 'person_in'   // money from people (Send Money, international remittances): opt-in, counted net of money sent to people
  | 'betting_in'  // betting / gaming winnings: never income
  | 'self_in'     // own money: bank-to-M-Pesa, other wallets, cash deposit at an agent: opt-in
  | 'self_out'    // own money out: M-Pesa-to-bank, own wallet: not spending
  | 'loan_in'     // Fuliza, M-Shwari, KCB M-Pesa, Hustler Fund, app lenders, device loans: never income
  | 'loan_repay'  // repayments of any of the above
  | 'savings_in' | 'savings_out' // M-Shwari, Lock Savings, KCB M-Pesa savings, Ziidi / money-market funds, SACCO savings
  | 'spend'       // money that left for good
  | 'charge'      // transaction costs of every kind (folded into their payment when the receipt matches)
  | 'reversal'    // money coming back or going back: neither income nor spending
  | 'other';      // e.g. Bonga points: no M-Pesa money changes hands

export type SpendType = 'send_money' | 'pochi' | 'till' | 'paybill' | 'utility' | 'tv_internet' | 'school' | 'health' | 'statutory'
  | 'betting' | 'airtime' | 'cash' | 'abroad' | 'religion';

export const LENDER = /hustler fund|\btala\b|\bbranch (?:international|microfinance|finance|loan)\b|zenka|okash|timiza|m-?kopa|lipa mdogo mdogo|watu (credit|simu)|\bmogo\b|zash|kashway|haraka loans|\bhelb\b|okoa jahazi|eazzy ?loan|stawi|letshego|ngao credit|platinum credit|\bloans?\b|lending|\bmkopo\b/i;
export const BETTING = /sportpesa|betika|odibets|mozzart|betway|1xbet|22bet|shabiki|bangbet|betlion|helabet|kwikbet|sportybet|cheza|dafabet|melbet|pepeta|\bbet\b|\bbetting\b|lotto|jackpot|casino|aviator/i;
export const REMIT = /worldremit|western union|moneygram|remitly|sendwave|mukuru|taptap|lemfi|\bnala\b|transferwise|\bwise\b|dahabshiil|amal express|ria money|\bxoom\b|international/i;
export const MMF = /ziidi|money market|\bmmf\b|cic asset|sanlam invest|etica|cytonn|britam (mmf|asset)|old mutual invest|ndovu|arvocap|lock savings|m-?shwari|kcb m-?pesa/i;
export const SACCO_SAVE = /sacco|savings|chama|investment club/i;
export const TRANSPORT = /metro|matatu|shuttle|\bbus\b|travel|express|coach/i; // matatu SACCOs are fares, not savings
export const BANK = /\bbank\b|equity|\bkcb\b|co-?op(erative)?\b|ncba|absa|stanbic|\bdtb\b|diamond trust|i&m|family bank|standard chartered|sidian|kingdom bank|prime bank|gulf african|credit bank|faulu|kwft|bulk account|paybill account/i;
const UTILITY = /kplc|power|prepaid|postpaid|water|wasco|sewerage|\bgas\b|k-?gas/i;
const TV = /dstv|gotv|zuku|startimes|showmax|netflix|safaricom home|fibre|faiba|\bjtl\b|wifi|internet/i;
const SCHOOL = /school|university|college|academy|institute|polytechnic|\bfees\b|tuition/i;
const HEALTH = /nhif|\bsha\b|shif|social health|insurance|jubilee|\baar\b|madison|clinic|hospital|pharm|chemist|medical|dental/i;
const STATUTORY = /nssf|\bkra\b|itax|kenya revenue|e-?citizen|county|ntsa|huduma/i;
const AIRTIME_PB = /safaricom offers|tunukiwa|bundles?|airtime/i;
const RELIGION = /church|mosque|tithe|offering|parish|temple/i;

export interface Service {
  id: string; group: string; label: string; dir: 'in' | 'out';
  /** Statement Details pattern (direction from the column). */
  re: RegExp;
  kind: Kind; cat: Category; spend?: SpendType; party?: string;
  /** b2c: refine by payer (lender, betting, bank, remitter, fund). payout: refine by payee. */
  refine?: 'b2c' | 'payout';
  /** Invented example Details and amount (fixture + test). */
  ex: string; amt: number;
  /** Expected category of the example after refinement (defaults to cat). */
  expect?: Category;
}

const S = (id: string, group: string, label: string, dir: 'in' | 'out', re: RegExp, kind: Kind, cat: Category, ex: string, amt: number, o: Partial<Service> = {}): Service =>
  ({ id, group, label, dir, re, kind, cat, ex, amt, ...o });

/** Ordered: the first matching entry wins, so specific wording comes before generic wording. */
export const SERVICES: Service[] = [
  // Charges of every kind (folded into their payment when receipt and balances agree).
  S('chg_send', 'Charges', 'Send Money charge', 'out', /customer transfer of funds charge|send money charge/i, 'charge', 'charge', 'Customer Transfer of Funds Charge', 13),
  S('chg_paybill', 'Charges', 'Pay Bill charge', 'out', /pay ?bill charge/i, 'charge', 'charge', 'Pay Bill Charge', 5),
  S('chg_withdraw', 'Charges', 'Agent / ATM withdrawal charge', 'out', /withdrawal charge|atm .*charge/i, 'charge', 'charge', 'Withdrawal Charge', 29),
  S('chg_merchant', 'Charges', 'Buy Goods / Pochi charge', 'out', /(merchant|buy goods|small business|pochi).*charge/i, 'charge', 'charge', 'Pay Merchant Charge', 2),
  S('chg_unreg', 'Charges', 'Send to unregistered user charge', 'out', /unregistered.*charge/i, 'charge', 'charge', 'Customer Send Money To Unregistered User Charge', 50),
  S('chg_fuliza', 'Charges', 'Fuliza access fee / interest', 'out', /\b(od|overdraft|fuliza)\b.*(interest|access fee|daily fee|charge)\s*$/i, 'charge', 'charge', 'Overdraft Access Fee Charge', 10, { party: 'Fuliza' }),
  S('chg_other', 'Charges', 'Other charge', 'out', /^(?!.*(?:pay ?bill|merchant|customer transfer)).*\b(charges?|fee)\s*$/i, 'charge', 'charge', 'M-PESA Global Transaction Fee', 30),
  // Reversals.
  S('rev_utility', 'Reversals', 'Pay Utility reversal', 'in', /pay utility reversal/i, 'reversal', 'reversal', 'Pay Utility Reversal by M-PESA', 150),
  S('rev_send_in', 'Reversals', 'Send Money reversal (back to me)', 'in', /reversal|reversed/i, 'reversal', 'reversal', 'Send Money Reversal via API', 500),
  S('rev_out', 'Reversals', 'Reversal (taken back)', 'out', /reversal|reversed/i, 'reversal', 'reversal', 'Send Money Reversal to 0700***111 - EXAMPLE PERSON', 300),
  // Fuliza.
  S('fuliza_draw', 'Fuliza', 'Fuliza draw', 'in', /overdraft of credit party|fuliza.*(disburse|draw)|od loan disburse/i, 'loan_in', 'loan_in', 'OverDraft of Credit Party', 120, { party: 'Fuliza' }),
  S('fuliza_repay', 'Fuliza', 'Fuliza repayment', 'out', /od loan repayment|overdraft repayment|overdraw|fuliza.*repay/i, 'loan_repay', 'loan_repay', 'OD Loan Repayment to 232323 - M-PESA Overdraw', 122, { party: 'Fuliza' }),
  S('fuliza_send', 'Fuliza', 'Send Money funded by Fuliza', 'out', /customer transfer fuliza|send money fuliza/i, 'sent', 'spend', 'Customer Transfer Fuliza M-Pesa to 0700***222 - EXAMPLE FRIEND', 50, { spend: 'send_money' }),
  S('fuliza_till', 'Fuliza', 'Buy Goods funded by Fuliza', 'out', /merchant payment fuliza/i, 'till', 'spend', 'Merchant Payment Fuliza M-Pesa Online to 700100 - EXAMPLE CEREALS', 75, { spend: 'till' }),
  S('fuliza_paybill', 'Fuliza', 'Pay Bill funded by Fuliza', 'out', /pay ?bill( online)? fuliza/i, 'paybill', 'spend', 'Pay Bill Online Fuliza M-Pesa to 888880 - KPLC PREPAID Acc. 11112222', 300, { spend: 'paybill', refine: 'payout', expect: 'spend' }),
  S('fuliza_airtime', 'Fuliza', 'Airtime / bundles funded by Fuliza', 'out', /(airtime|bundles?).*(fuliza|with od)/i, 'airtime', 'spend', 'Airtime Purchase with Fuliza', 20, { spend: 'airtime', party: 'Airtime' }),
  // M-Shwari (loans before savings).
  S('mshwari_loan', 'M-Shwari', 'M-Shwari loan', 'in', /m-?shwari loan (disburse|credit)|loan from m-?shwari/i, 'loan_in', 'loan_in', 'M-Shwari Loan Disburse', 2000, { party: 'M-Shwari' }),
  S('mshwari_repay', 'M-Shwari', 'M-Shwari loan repayment', 'out', /m-?shwari loan repay/i, 'loan_repay', 'loan_repay', 'M-Shwari Loan Repayment', 2150, { party: 'M-Shwari' }),
  S('mshwari_lock_out', 'M-Shwari', 'Lock Savings deposit', 'out', /lock savings/i, 'savings_out', 'savings_out', 'M-Shwari Lock Savings Deposit', 1000, { party: 'Lock Savings' }),
  S('mshwari_lock_in', 'M-Shwari', 'Lock Savings withdrawal', 'in', /lock savings/i, 'savings_in', 'savings_in', 'M-Shwari Lock Savings Withdraw', 1000, { party: 'Lock Savings' }),
  S('mshwari_dep', 'M-Shwari', 'M-Shwari deposit', 'out', /m-?shwari|fsi deposit/i, 'savings_out', 'savings_out', 'M-Shwari Deposit', 500, { party: 'M-Shwari' }),
  S('mshwari_wd', 'M-Shwari', 'M-Shwari withdrawal', 'in', /m-?shwari|fsi withdraw/i, 'savings_in', 'savings_in', 'M-Shwari Withdraw', 500, { party: 'M-Shwari' }),
  // KCB M-Pesa.
  S('kcb_loan', 'KCB M-Pesa', 'KCB M-Pesa loan', 'in', /kcb m-?pesa loan/i, 'loan_in', 'loan_in', 'KCB M-PESA Loan Disbursement', 3000, { party: 'KCB M-Pesa' }),
  S('kcb_repay', 'KCB M-Pesa', 'KCB M-Pesa loan repayment', 'out', /kcb m-?pesa loan repay|kcb m-?pesa.*repay/i, 'loan_repay', 'loan_repay', 'KCB M-PESA Loan Repayment', 3100, { party: 'KCB M-Pesa' }),
  S('kcb_dep', 'KCB M-Pesa', 'KCB M-Pesa savings deposit', 'out', /kcb m-?pesa/i, 'savings_out', 'savings_out', 'Transfer to KCB M-PESA Account', 800, { party: 'KCB M-Pesa' }),
  S('kcb_wd', 'KCB M-Pesa', 'KCB M-Pesa savings withdrawal', 'in', /kcb m-?pesa/i, 'savings_in', 'savings_in', 'Transfer from KCB M-PESA Account', 800, { party: 'KCB M-Pesa' }),
  // Ziidi and other money-market funds.
  S('mmf_in', 'Ziidi / MMF', 'Money-market fund withdrawal', 'in', /ziidi|money market|\bmmf\b/i, 'savings_in', 'savings_in', 'Business Payment from 300300 - ZIIDI MMF via API. Original conversation ID is ZZ01', 1500, { party: 'Ziidi' }),
  S('mmf_out', 'Ziidi / MMF', 'Money-market fund deposit', 'out', /ziidi|money market|\bmmf\b/i, 'savings_out', 'savings_out', 'Pay Bill Online to 300301 - ZIIDI MMF Acc. 0700000000', 1500, { party: 'Ziidi' }),
  // Lipa Mdogo Mdogo and Okoa Jahazi (device and airtime credit).
  S('lmm', 'Device / airtime credit', 'Lipa Mdogo Mdogo phone repayment', 'out', /lipa mdogo mdogo/i, 'loan_repay', 'loan_repay', 'Pay Bill Online to 500100 - LIPA MDOGO MDOGO Acc. 0700000000', 50, { party: 'Lipa Mdogo Mdogo' }),
  S('okoa', 'Device / airtime credit', 'Okoa Jahazi repayment', 'out', /okoa jahazi/i, 'loan_repay', 'loan_repay', 'Okoa Jahazi Repayment', 55, { party: 'Okoa Jahazi' }),
  // Bonga points: redeemed points, no M-Pesa money.
  S('bonga_in', 'Bonga', 'Bonga points redemption', 'in', /bonga/i, 'other', 'other', 'Bonga Points Redemption', 100),
  S('bonga_out', 'Bonga', 'Bonga for goods', 'out', /bonga/i, 'other', 'other', 'Bonga for Goods to 700200 - EXAMPLE STORE', 100),
  // M-Pesa Global.
  S('global_in', 'M-Pesa Global', 'International transfer received', 'in', /receive international|international (money )?transfer from|zero rated transfer/i, 'received', 'person_in', 'Receive International Zero Rated Transfer From 1234567 - EXAMPLE REMIT', 4000),
  S('global_out', 'M-Pesa Global', 'Send Money abroad', 'out', /send money abroad|international (money )?transfer to|m-?pesa global/i, 'sent', 'spend', 'ZR Send Money Abroad to 1234568 - EXAMPLE ABROAD', 2500, { spend: 'abroad' }),
  // Other wallets and banks.
  S('offnet_in', 'Banks and wallets', 'From another network / wallet (Offnet B2C)', 'in', /offnet b2c/i, 'bank_in', 'self_in', 'Offnet B2C Transfer by EXAMPLE WALLET', 900),
  S('offnet_out', 'Banks and wallets', 'To another network (Offnet C2B)', 'out', /offnet c2b/i, 'sent', 'spend', 'Offnet C2B Transfer to 0730000000 - EXAMPLE PERSON', 600, { spend: 'send_money' }),
  S('bank_in_txt', 'Banks and wallets', 'Bank to M-Pesa', 'in', /bank to m-?pesa|from bank|transfer from bank/i, 'bank_in', 'self_in', 'Bank to M-PESA Transfer from 400200 - EXAMPLE BANK', 5000),
  // B2C (salary, business payment, promotion; refined by payer).
  S('salary', 'B2C', 'Salary payment', 'in', /salary payment/i, 'business_in', 'income', 'Salary Payment from 600123 - EXAMPLE EMPLOYER LTD via API. Original conversation ID is AA01', 30000),
  S('promotion', 'B2C', 'Promotion payment', 'in', /promotion payment/i, 'other', 'one_off_in', 'Promotion Payment from 600200 - EXAMPLE PROMOTIONS via API', 800, { refine: 'b2c' }),
  S('b2c_bet', 'B2C', 'Betting winnings', 'in', /business payment|b2c payment|promotion payment/i, 'other', 'betting_in', 'Business Payment from 600300 - EXAMPLE SPORTPESA via API. Original conversation ID is BB01', 1200, { refine: 'b2c', expect: 'betting_in' }),
  S('b2c_hustler', 'B2C', 'Hustler Fund loan', 'in', /business payment|b2c payment/i, 'loan_in', 'loan_in', 'Business Payment from 4003333 - HUSTLER FUND via API. Original conversation ID is HF01', 1000, { refine: 'b2c', expect: 'loan_in' }),
  S('b2c_lender', 'B2C', 'App / device lender loan (M-KOPA, Tala, ...)', 'in', /business payment|b2c payment/i, 'loan_in', 'loan_in', 'Business Payment from 333223 - M-KOPA via API. Original conversation ID is MK01', 7000, { refine: 'b2c', expect: 'loan_in' }),
  S('b2c_bank', 'B2C', 'Bank to M-Pesa (bulk account)', 'in', /business payment|b2c payment/i, 'bank_in', 'self_in', 'Business Payment from 300600 - EXAMPLE BANK Bulk Account via API. Original conversation ID is EQ01', 2000, { refine: 'b2c', expect: 'self_in' }),
  S('b2c_remit', 'B2C', 'WorldRemit / Western Union inbound', 'in', /business payment|b2c payment/i, 'received', 'person_in', 'Business Payment from 600400 - WORLDREMIT via API. Original conversation ID is WR01', 3500, { refine: 'b2c', expect: 'person_in' }),
  S('b2c', 'B2C', 'Business payment (employer, sponsor, client)', 'in', /business payment|b2c payment/i, 'business_in', 'income', 'Business Payment from 512900 - EXAMPLE SCHOLARS FUND via API. Original conversation ID is SF01', 15000, { refine: 'b2c' }),
  // Pochi la Biashara and till sales received by a trader.
  S('pochi_in', 'Pochi / till sales', 'Pochi la Biashara payment received', 'in', /small business payment|payment to small business|pochi/i, 'business_in', 'income', 'Customer Payment to Small Business from 0700***333 - EXAMPLE CUSTOMER', 450, { party: 'Pochi sales' }),
  S('till_in', 'Pochi / till sales', 'Till / merchant payment received', 'in', /merchant (customer )?payment from|customer merchant payment|merchant payment received/i, 'business_in', 'income', 'Customer Merchant Payment from 0700***444 - EXAMPLE BUYER', 650, { party: 'Till sales' }),
  // Agents and ATMs.
  S('agent_dep', 'Agent', 'Cash deposit at agent', 'in', /deposit of funds at agent|agent deposit|cash deposit/i, 'deposit', 'self_in', 'Deposit of Funds at Agent Till 123456 - EXAMPLE AGENCIES', 2000),
  S('atm_wd', 'Agent', 'ATM withdrawal', 'out', /withdraw.*\batm\b|\batm\b.*withdraw/i, 'withdraw', 'spend', 'Customer Withdrawal At ATM 400500 - EXAMPLE BANK ATM', 1000, { spend: 'cash' }),
  S('agent_wd', 'Agent', 'Cash withdrawal at agent', 'out', /withdrawal|withdraw/i, 'withdraw', 'spend', 'Customer Withdrawal At Agent Till 123457 - EXAMPLE SHOP', 1500, { spend: 'cash' }),
  // Airtime and bundles.
  S('airtime_other', 'Airtime', 'Airtime for another number', 'out', /recharge for customer|airtime purchase for other|top ?up for/i, 'airtime', 'spend', 'Recharge for Customer', 50, { spend: 'airtime', party: 'Airtime' }),
  S('airtime', 'Airtime', 'Airtime / bundles', 'out', /airtime|bundle/i, 'airtime', 'spend', 'Customer Bundle Purchase', 99, { spend: 'airtime', party: 'Airtime' }),
  // Send Money.
  S('send_unreg', 'Send Money', 'Send to unregistered user', 'out', /unregistered/i, 'sent', 'spend', 'Customer Send Money To Unregistered User 0700***555', 200, { spend: 'send_money' }),
  S('send', 'Send Money', 'Send Money', 'out', /customer transfer|send money|transfer to|sent to/i, 'sent', 'spend', 'Customer Transfer to 0700***666 - EXAMPLE SIBLING', 1000, { spend: 'send_money' }),
  S('recv', 'Send Money', 'Money received from a person', 'in', /funds received from|received from|customer transfer from|transfer from/i, 'received', 'person_in', 'Funds received from 0700***777 - EXAMPLE PARENT', 3000),
  // Pochi / Buy Goods payments out.
  S('pochi_out', 'Buy Goods / Pochi', 'Pay a Pochi la Biashara', 'out', /small business|pochi|micro sme/i, 'till', 'spend', 'Customer Payment to Small Business to 0700***888 - EXAMPLE VENDOR', 250, { spend: 'pochi' }),
  S('till', 'Buy Goods / Pochi', 'Buy Goods (till)', 'out', /merchant payment|buy goods|\btill\b/i, 'till', 'spend', 'Merchant Payment Online to 700300 - EXAMPLE SUPERMARKET', 1200, { spend: 'till', refine: 'payout' }),
  // Pay Bill (refined by payee: bank, lender, betting, fund, SACCO, utility, school, health, statutory, TV).
  S('pb_bank', 'Pay Bill', 'M-Pesa to bank (own account)', 'out', /pay ?bill/i, 'paybill', 'self_out', 'Pay Bill Online to 247247 - EXAMPLE BANK Paybill Account Acc. 0700000000', 4000, { refine: 'payout', expect: 'self_out' }),
  S('pb_hustler', 'Pay Bill', 'Hustler Fund repayment', 'out', /pay ?bill/i, 'loan_repay', 'loan_repay', 'Pay Bill to 4005555 - HUSTLER FUND Acc. 0700000000', 1050, { refine: 'payout', expect: 'loan_repay' }),
  S('pb_lender', 'Pay Bill', 'App lender / HELB repayment', 'out', /pay ?bill/i, 'loan_repay', 'loan_repay', 'Pay Bill Online to 333222 - M-KOPA Kenya Ltd Acc. 0700000000', 210, { refine: 'payout', expect: 'loan_repay' }),
  S('pb_bet', 'Pay Bill', 'Betting deposit', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 290290 - EXAMPLE BETIKA Acc. 0700000000', 100, { refine: 'payout', spend: 'betting' }),
  S('pb_sacco', 'Pay Bill', 'SACCO / chama savings', 'out', /pay ?bill/i, 'savings_out', 'savings_out', 'Pay Bill Online to 500500 - EXAMPLE SACCO Acc. SAVINGS-01', 2000, { refine: 'payout', expect: 'savings_out' }),
  S('pb_kplc', 'Pay Bill', 'KPLC electricity', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 888880 - KPLC PREPAID Acc. 11112222', 500, { refine: 'payout', spend: 'utility' }),
  S('pb_water', 'Pay Bill', 'Water', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 444400 - EXAMPLE WATER AND SEWERAGE Acc. 8821', 600, { refine: 'payout', spend: 'utility' }),
  S('pb_school', 'Pay Bill', 'School / university fees', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill to 555500 - EXAMPLE UNIVERSITY Acc. STU-001', 10000, { refine: 'payout', spend: 'school' }),
  S('pb_health', 'Pay Bill', 'SHA / NHIF / insurance / hospital', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 222333 - SOCIAL HEALTH AUTHORITY Acc. ID00001', 500, { refine: 'payout', spend: 'health' }),
  S('pb_statutory', 'Pay Bill', 'NSSF / KRA / eCitizen', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 222222 - E-CITIZEN Acc. ABC123', 1050, { refine: 'payout', spend: 'statutory' }),
  S('pb_tv', 'Pay Bill', 'TV / internet', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 444900 - EXAMPLE ZUKU FIBRE Acc. 99887', 2999, { refine: 'payout', spend: 'tv_internet' }),
  S('pb_airtime', 'Pay Bill', 'Safaricom offers / bundles via Pay Bill', 'out', /pay ?bill/i, 'airtime', 'spend', 'Pay Bill Online to 826915 - Safaricom Offers Acc. Tunukiwa', 30, { refine: 'payout', spend: 'airtime' }),
  S('pb_religion', 'Pay Bill', 'Church / mosque giving', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill to 600600 - EXAMPLE PARISH CHURCH Acc. TITHE', 500, { refine: 'payout', spend: 'religion' }),
  S('pb', 'Pay Bill', 'Pay Bill (other)', 'out', /pay ?bill/i, 'paybill', 'spend', 'Pay Bill Online to 700700 - EXAMPLE SERVICES LTD Acc. 12345', 700, { refine: 'payout', spend: 'paybill' }),
];

export interface Classified { kind: Kind; cat: Category; svc: string; spend?: SpendType; party?: string }

/** B2C payer → what the money is. Salary keeps 'income' even when a bank bulk-pays it. */
export function refineB2C(party: string, base: Classified): Classified {
  if (LENDER.test(party)) return { ...base, kind: 'loan_in', cat: 'loan_in', svc: /hustler/i.test(party) ? 'b2c_hustler' : 'b2c_lender' };
  if (BETTING.test(party)) return { ...base, kind: 'other', cat: 'betting_in', svc: 'b2c_bet' };
  if (/ziidi|money market|\bmmf\b|cic asset|sanlam invest|etica|cytonn|old mutual invest|ndovu|arvocap/i.test(party)) return { ...base, kind: 'savings_in', cat: 'savings_in', svc: 'mmf_in' };
  if (REMIT.test(party)) return { ...base, kind: 'received', cat: 'person_in', svc: 'b2c_remit' };
  if (BANK.test(party)) return { ...base, kind: 'bank_in', cat: 'self_in', svc: 'b2c_bank' };
  return base;
}
/** Pay Bill / till payee → what the money is. */
export function refinePayout(party: string, account: string | undefined, base: Classified): Classified {
  const p = `${party} ${account ?? ''}`;
  if (/hustler fund/i.test(p)) return { ...base, kind: 'loan_repay', cat: 'loan_repay', spend: undefined, svc: 'pb_hustler' };
  if (LENDER.test(party)) return { ...base, kind: 'loan_repay', cat: 'loan_repay', spend: undefined, svc: 'pb_lender' };
  if (BETTING.test(p)) return { ...base, cat: 'spend', spend: 'betting', svc: 'pb_bet' };
  if (/ziidi|money market|\bmmf\b|cic asset|sanlam invest|etica|cytonn|old mutual invest|ndovu|arvocap/i.test(party)) return { ...base, kind: 'savings_out', cat: 'savings_out', spend: undefined, svc: 'mmf_out' };
  if (BANK.test(party)) return { ...base, cat: 'self_out', spend: undefined, svc: 'pb_bank' };
  if (SACCO_SAVE.test(p) && !TRANSPORT.test(party)) return { ...base, kind: 'savings_out', cat: 'savings_out', spend: undefined, svc: 'pb_sacco' };
  if (base.kind !== 'paybill') return base;
  if (UTILITY.test(party)) return { ...base, spend: 'utility', svc: /water|sewer|wasco/i.test(party) ? 'pb_water' : 'pb_kplc' };
  if (SCHOOL.test(p)) return { ...base, spend: 'school', svc: 'pb_school' };
  if (HEALTH.test(party)) return { ...base, spend: 'health', svc: 'pb_health' };
  if (STATUTORY.test(party)) return { ...base, spend: 'statutory', svc: 'pb_statutory' };
  if (TV.test(party)) return { ...base, spend: 'tv_internet', svc: 'pb_tv' };
  if (AIRTIME_PB.test(party)) return { ...base, kind: 'airtime', spend: 'airtime', svc: 'pb_airtime' };
  if (RELIGION.test(p)) return { ...base, spend: 'religion', svc: 'pb_religion' };
  return { ...base, svc: 'pb', spend: 'paybill' };
}

/** Classify a statement Details string (direction from its column). */
export function classifyService(details: string, direction: 'in' | 'out', party: string, account?: string): Classified {
  const s = SERVICES.find((x) => x.dir === direction && x.re.test(details));
  if (!s) return { kind: 'other', cat: direction === 'in' ? 'one_off_in' : 'spend', svc: direction === 'in' ? 'other_in' : 'other_out' };
  let c: Classified = { kind: s.kind, cat: s.cat, svc: s.id, spend: s.spend, party: s.party };
  if (s.refine === 'b2c') c = refineB2C(party, { ...c, kind: s.id === 'promotion' ? 'other' : 'business_in', cat: s.id === 'promotion' ? 'one_off_in' : 'income', svc: s.id === 'promotion' ? 'promotion' : 'b2c' });
  if (s.refine === 'payout') {
    c = refinePayout(party, account, { ...c, kind: s.kind === 'till' ? 'till' : 'paybill', cat: 'spend', spend: s.kind === 'till' ? 'till' : 'paybill', svc: s.kind === 'till' ? 'till' : 'pb' });
    if (s.id.startsWith('fuliza')) c = { ...c, svc: s.id }; // a Fuliza-funded payment keeps its service; the payee sets the spending type
  }
  // Money "received" from a bank account name with no phone number is the user's own bank money.
  if (s.id === 'recv' && BANK.test(party) && !/\*{2,}|\d{6,}/.test(details)) c = { ...c, kind: 'bank_in', cat: 'self_in', svc: 'bank_in_txt' };
  if (c.kind === 'till' && s.id === 'till') c = { ...c, svc: 'till', spend: 'till' };
  return c;
}

/** Category for rows that carry none (older proofs, hand-built test rows): derived from the kind. */
export function categoryOf(t: { kind: Kind; direction: 'in' | 'out'; cat?: Category }): Category {
  if (t.cat) return t.cat;
  switch (t.kind) {
    case 'business_in': return 'income';
    case 'received': return 'person_in';
    case 'bank_in': case 'deposit': return 'self_in';
    case 'loan_in': return 'loan_in';
    case 'loan_repay': return 'loan_repay';
    case 'savings_in': return 'savings_in';
    case 'savings_out': return 'savings_out';
    case 'charge': return 'charge';
    case 'reversal': return 'reversal';
    case 'other': return t.direction === 'in' ? 'one_off_in' : 'spend';
    default: return t.direction === 'in' ? 'person_in' : 'spend';
  }
}

/** Confirmation SMS formats for the products whose SMS do not follow the generic received / sent / paid shapes. */
export interface SmsService { id: string; label: string; re: RegExp; kind: Kind; cat: Category; dir: 'in' | 'out'; party: string; ex: string }
const A = String.raw`Ksh\s?([\d,]+(?:\.\d{1,2})?)`;
export const SMS_SERVICES: SmsService[] = [
  { id: 'sms_fuliza_draw', label: 'Fuliza draw', re: new RegExp(String.raw`Fuliza M-?PESA amount is\s+${A}`, 'i'), kind: 'loan_in', cat: 'loan_in', dir: 'in', party: 'Fuliza',
    ex: 'QZS0000001 Confirmed. Fuliza M-PESA amount is Ksh120.00. Access Fee charged Ksh1.20. Total Fuliza M-PESA outstanding amount is Ksh121.20 due on 10/04/25. To check daily charges, Dial *234#' },
  { id: 'sms_fuliza_repay', label: 'Fuliza repayment', re: new RegExp(String.raw`${A}\s+from your M-?PESA has been used to (?:fully |partially )?pay your (?:outstanding )?Fuliza`, 'i'), kind: 'loan_repay', cat: 'loan_repay', dir: 'out', party: 'Fuliza',
    ex: 'QZS0000002 Confirmed. Ksh121.20 from your M-PESA has been used to fully pay your outstanding Fuliza M-PESA. Available Fuliza M-PESA limit is Ksh500.00. M-PESA balance is Ksh378.80.' },
  { id: 'sms_mshwari_out', label: 'M-Shwari deposit', re: new RegExp(String.raw`${A}\s+transferred (?:from M-?PESA account )?to M-?Shwari`, 'i'), kind: 'savings_out', cat: 'savings_out', dir: 'out', party: 'M-Shwari',
    ex: 'QZS0000003 Confirmed. Ksh500.00 transferred from M-PESA account to M-Shwari account on 3/4/25 at 9:00 AM. M-PESA balance is Ksh1,000.00 .New M-Shwari saving account balance is Ksh2,500.00. Transaction cost Ksh.0.00' },
  { id: 'sms_mshwari_in', label: 'M-Shwari withdrawal', re: new RegExp(String.raw`${A}\s+transferred from M-?Shwari (?:account )?to M-?PESA`, 'i'), kind: 'savings_in', cat: 'savings_in', dir: 'in', party: 'M-Shwari',
    ex: 'QZS0000004 Confirmed. Ksh500.00 transferred from M-Shwari account to M-PESA account on 4/4/25 at 9:00 AM. M-Shwari balance is Ksh2,000.00 .M-PESA balance is Ksh1,500.00 .Transaction cost Ksh.0.00' },
  { id: 'sms_mshwari_loan', label: 'M-Shwari loan', re: new RegExp(String.raw`M-?Shwari loan of\s+${A}\s+has been (?:approved|disbursed|credited)|${A}\s+(?:M-?Shwari )?loan (?:has been )?(?:disbursed|credited)`, 'i'), kind: 'loan_in', cat: 'loan_in', dir: 'in', party: 'M-Shwari',
    ex: 'QZS0000005 Confirmed. Your M-Shwari loan of Ksh2,000.00 has been approved and credited to your M-PESA account on 5/4/25 at 9:00 AM. New M-PESA balance is Ksh3,500.00.' },
  { id: 'sms_mshwari_repay', label: 'M-Shwari loan repayment', re: new RegExp(String.raw`${A}\s+(?:has been )?(?:paid|transferred).*M-?Shwari loan|M-?Shwari loan repayment of\s+${A}`, 'i'), kind: 'loan_repay', cat: 'loan_repay', dir: 'out', party: 'M-Shwari',
    ex: 'QZS0000006 Confirmed. Ksh2,150.00 transferred from M-PESA account to pay your M-Shwari loan on 20/4/25 at 9:00 AM. M-PESA balance is Ksh1,350.00.' },
  { id: 'sms_lock_out', label: 'Lock Savings deposit', re: new RegExp(String.raw`${A}\s+transferred (?:from M-?PESA account )?to (?:M-?Shwari )?Lock Savings`, 'i'), kind: 'savings_out', cat: 'savings_out', dir: 'out', party: 'Lock Savings',
    ex: 'QZS0000007 Confirmed. Ksh1,000.00 transferred from M-PESA account to M-Shwari Lock Savings Account on 6/4/25 at 9:00 AM. M-PESA balance is Ksh500.00.' },
  { id: 'sms_kcb_out', label: 'KCB M-Pesa deposit', re: new RegExp(String.raw`${A}\s+transferred (?:from M-?PESA account )?to KCB M-?PESA`, 'i'), kind: 'savings_out', cat: 'savings_out', dir: 'out', party: 'KCB M-Pesa',
    ex: 'QZS0000008 Confirmed. Ksh800.00 transferred from M-PESA account to KCB M-PESA account on 7/4/25 at 9:00 AM. New M-PESA balance is Ksh700.00.' },
  { id: 'sms_kcb_in', label: 'KCB M-Pesa withdrawal', re: new RegExp(String.raw`${A}\s+transferred from KCB M-?PESA (?:account )?to M-?PESA`, 'i'), kind: 'savings_in', cat: 'savings_in', dir: 'in', party: 'KCB M-Pesa',
    ex: 'QZS0000009 Confirmed. Ksh800.00 transferred from KCB M-PESA account to M-PESA account on 8/4/25 at 9:00 AM. New M-PESA balance is Ksh1,500.00.' },
  { id: 'sms_kcb_loan', label: 'KCB M-Pesa loan', re: new RegExp(String.raw`KCB M-?PESA loan of\s+${A}`, 'i'), kind: 'loan_in', cat: 'loan_in', dir: 'in', party: 'KCB M-Pesa',
    ex: 'QZS0000010 Confirmed. Your KCB M-PESA loan of Ksh3,000.00 has been credited to your M-PESA account on 9/4/25 at 9:00 AM. New M-PESA balance is Ksh4,500.00.' },
  { id: 'sms_global_out', label: 'Send Money abroad', re: new RegExp(String.raw`${A}\s+sent to .+?(?:abroad|via M-?PESA Global|international)`, 'i'), kind: 'sent', cat: 'spend', dir: 'out', party: 'Abroad',
    ex: 'QZS0000011 Confirmed. Ksh2,500.00 sent to EXAMPLE ABROAD via M-PESA Global on 10/4/25 at 9:00 AM. New M-PESA balance is Ksh2,000.00. Transaction cost, Ksh30.00.' },
  { id: 'sms_bonga', label: 'Bonga points redemption', re: /redeemed\s+[\d,]+\s+Bonga points/i, kind: 'other', cat: 'other', dir: 'in', party: 'Bonga',
    ex: 'QZS0000012 Confirmed. You have redeemed 1000 Bonga points for Ksh100.00 on 11/4/25 at 9:00 AM. New M-PESA balance is Ksh2,100.00.' },
];

/** Example SMS in the generic shapes, refined by counterparty (invented values), with their expected category. */
export const SMS_GENERIC_EXAMPLES: { id: string; ex: string; cat: Category }[] = [
  { id: 'sms_recv_person', cat: 'person_in', ex: 'QZG0000001 Confirmed.You have received Ksh3,000.00 from EXAMPLE PARENT 0700000777 on 1/4/25 at 9:00 AM  New M-PESA balance is Ksh3,500.00.' },
  { id: 'sms_salary', cat: 'income', ex: 'QZG0000002 Confirmed.You have received Ksh30,000.00 from EXAMPLE EMPLOYER LTD on 1/4/25 at 9:05 AM  New M-PESA balance is Ksh33,500.00.' },
  { id: 'sms_hustler', cat: 'loan_in', ex: 'QZG0000003 Confirmed.You have received Ksh1,000.00 from HUSTLER FUND on 2/4/25 at 9:00 AM  New M-PESA balance is Ksh34,500.00.' },
  { id: 'sms_bet_win', cat: 'betting_in', ex: 'QZG0000004 Confirmed.You have received Ksh1,200.00 from EXAMPLE SPORTPESA on 2/4/25 at 9:10 AM  New M-PESA balance is Ksh35,700.00.' },
  { id: 'sms_remit', cat: 'person_in', ex: 'QZG0000005 Confirmed.You have received Ksh3,500.00 from WORLDREMIT on 2/4/25 at 9:20 AM  New M-PESA balance is Ksh39,200.00.' },
  { id: 'sms_bank_in', cat: 'self_in', ex: 'QZG0000006 Confirmed.You have received Ksh5,000.00 from EXAMPLE BANK on 2/4/25 at 9:30 AM  New M-PESA balance is Ksh44,200.00.' },
  { id: 'sms_mmf_in', cat: 'savings_in', ex: 'QZG0000007 Confirmed.You have received Ksh1,500.00 from ZIIDI MMF on 2/4/25 at 9:40 AM  New M-PESA balance is Ksh45,700.00.' },
  { id: 'sms_send', cat: 'spend', ex: 'QZG0000008 Confirmed. Ksh1,000.00 sent to EXAMPLE SIBLING 0700000666 on 3/4/25 at 9:00 AM. New M-PESA balance is Ksh44,687.00. Transaction cost, Ksh13.00.' },
  { id: 'sms_till', cat: 'spend', ex: 'QZG0000009 Confirmed. Ksh1,200.00 paid to EXAMPLE SUPERMARKET. on 3/4/25 at 9:10 AM.New M-PESA balance is Ksh43,487.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_kplc', cat: 'spend', ex: 'QZG0000010 Confirmed. Ksh500.00 sent to KPLC PREPAID for account 11112222 on 3/4/25 at 9:20 AM New M-PESA balance is Ksh42,987.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_bank', cat: 'self_out', ex: 'QZG0000011 Confirmed. Ksh4,000.00 sent to EXAMPLE BANK Paybill Account for account 0700000000 on 3/4/25 at 9:30 AM New M-PESA balance is Ksh38,987.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_hustler', cat: 'loan_repay', ex: 'QZG0000012 Confirmed. Ksh1,050.00 sent to HUSTLER FUND for account 0700000000 on 3/4/25 at 9:40 AM New M-PESA balance is Ksh37,937.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_lmm', cat: 'loan_repay', ex: 'QZG0000013 Confirmed. Ksh50.00 sent to LIPA MDOGO MDOGO for account 0700000000 on 3/4/25 at 9:50 AM New M-PESA balance is Ksh37,887.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_bet', cat: 'spend', ex: 'QZG0000014 Confirmed. Ksh100.00 sent to EXAMPLE BETIKA for account 0700000000 on 3/4/25 at 10:00 AM New M-PESA balance is Ksh37,787.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_mmf', cat: 'savings_out', ex: 'QZG0000015 Confirmed. Ksh1,500.00 sent to ZIIDI MMF for account 0700000000 on 3/4/25 at 10:10 AM New M-PESA balance is Ksh36,287.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_pb_sacco', cat: 'savings_out', ex: 'QZG0000016 Confirmed. Ksh2,000.00 sent to EXAMPLE SACCO for account SAVINGS-01 on 3/4/25 at 10:20 AM New M-PESA balance is Ksh34,287.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_withdraw', cat: 'spend', ex: 'QZG0000017 Confirmed.on 4/4/25 at 9:00 AMWithdraw Ksh1,500.00 from 123457 - EXAMPLE SHOP New M-PESA balance is Ksh32,758.00. Transaction cost, Ksh29.00.' },
  { id: 'sms_deposit', cat: 'self_in', ex: 'QZG0000018 Confirmed. On 4/4/25 at 10:00 AM Give Ksh2,000.00 cash to EXAMPLE AGENCIES New M-PESA balance is Ksh34,758.00.' },
  { id: 'sms_airtime', cat: 'spend', ex: 'QZG0000019 Confirmed.You bought Ksh99.00 of airtime on 4/4/25 at 11:00 AM.New M-PESA balance is Ksh34,659.00. Transaction cost, Ksh0.00.' },
  { id: 'sms_reversal', cat: 'reversal', ex: 'QZG0000020 Confirmed. Transaction QZG0000008 has been reversed. Your account balance is now Ksh35,659.00.' },
];
