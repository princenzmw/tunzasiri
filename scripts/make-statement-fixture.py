"""Synthetic Safaricom M-PESA full statement PDFs (fictional people, numbers and businesses).

Copies the public layout of the real statement as closely as public knowledge allows:
- every page repeats a header block (customer name, mobile number, email, statement period, request date);
- page 1 has a SUMMARY table (TRANSACTION TYPE / PAID IN / PAID OUT) that must never be read as rows;
- DETAILED STATEMENT table: Receipt No. | Completion Time | Details | Transaction Status | Paid In | Withdrawn | Balance,
  header repeated on every page, rows newest first, Details wrapping over 2-3 lines, Withdrawn negative ("-1,000.00");
- charge rows are separate rows with the same receipt and their own balance; Fuliza draws ("OverDraft of Credit Party")
  share the receipt of the payment they fund; failed rows leave the balance unchanged; reversals; same-second ties;
- footer on every page: disclaimer, verification code line and "Page x of y".

python3 scripts/make-statement-fixture.py   ->  test/fixtures/stmt-student.pdf, stmt-renter.pdf (+ .json truth)
"""
from __future__ import annotations
import json, random, string, sys
from datetime import datetime, timedelta
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Table, TableStyle, Spacer
from reportlab.lib.units import mm

OUT = Path(__file__).resolve().parent.parent / 'test' / 'fixtures'

def receipt(rng: random.Random, when: datetime) -> str:
    # Real receipts are 10 characters, letters first; the leading letters move with the date.
    return 'T' + 'ABCDEFGHJKLM'[when.month - 1] + ''.join(rng.choices(string.ascii_uppercase + string.digits, k=8))

def masked(rng):
    return f"07{rng.randint(10,99)}****{rng.randint(100,999)}"

FIRST = ['JOHN', 'MARY', 'BRIAN', 'FAITH', 'KEVIN', 'GRACE', 'PETER', 'JANE', 'DENNIS', 'MERCY', 'COLLINS', 'SHARON', 'ALLAN', 'IVY', 'MOSES']
LAST = ['KAMAU', 'OTIENO', 'WANJIKU', 'MUTUA', 'CHEBET', 'ODHIAMBO', 'NJERI', 'KIPRONO', 'AKINYI', 'MWANGI', 'WAFULA', 'NYAMBURA']
TILLS = ['NAIVAS SUPERMARKET THIKA ROAD', 'QUICKMART KASARANI', 'JAVA HOUSE GARDEN CITY', 'CHICKEN INN ROASTERS', 'GOODLIFE PHARMACY', 'MAMA OLIECH RESTAURANT', 'CARREFOUR TWO RIVERS', 'SHELL ROYSAMBU SERVICE STATION', 'STUDENT CENTRE CAFETERIA']
PAYBILLS = [('888880', 'KPLC PREPAID', '3718452'), ('4141', 'NAIROBI WATER', '88213'), ('247247', 'Equity Paybill Account', '0712345678'), ('400222', 'Safaricom Home Fibre', '81122'), ('891300', 'NETFLIX KE', 'SUBS')]
AGENTS = ['MAMA PIMA AGENCIES', 'ROYSAMBU MPESA SHOP', 'KASARANI COMMUNICATIONS']

class Book:
    def __init__(self, rng, start_bal, overdraft=True):
        self.rng = rng; self.bal = start_bal; self.rows = []; self.fuliza = 0.0; self.overdraft = overdraft
    def row(self, when, details, amount, status='Completed', rc=None):
        """amount > 0 paid in, < 0 withdrawn. Failed rows keep the balance."""
        if status == 'Completed':
            self.bal = round(self.bal + amount, 2)
            assert self.bal >= -0.001, (details, amount, self.bal)
        self.rows.append(dict(receipt=rc, time=when, details=details, status=status, amount=amount, balance=self.bal))
    def pay(self, when, details, amount, fee=0.0, fee_label=None):
        rc = receipt(self.rng, when)
        need = amount + fee - self.bal
        if need > 0 and not self.overdraft: return None  # no Fuliza: the payment simply isn't made
        if need > 0:  # Fuliza covers the gap: a draw row with the SAME receipt, before the payment
            draw = round(need, 2); self.fuliza = round(self.fuliza + draw * 1.01, 2)
            self.row(when, 'OverDraft of Credit Party', draw, rc=rc)
        self.row(when, details, -amount, rc=rc)
        if fee: self.row(when, fee_label, -fee, rc=rc)
        return rc
    def receive(self, when, details, amount):
        rc = receipt(self.rng, when)
        self.row(when, details, amount, rc=rc)
        if self.fuliza > 0:  # Fuliza is repaid automatically from the next money in
            rep = round(min(self.fuliza, self.bal), 2)
            if rep > 0:
                self.row(when + timedelta(seconds=1), 'OD Loan Repayment to 232323 - M-PESA Overdraw', -rep, rc=receipt(self.rng, when))
                self.fuliza = round(self.fuliza - rep, 2)

def send_fee(a):
    return 0 if a <= 100 else 7 if a <= 500 else 13 if a <= 1000 else 23 if a <= 1500 else 33 if a <= 2500 else 53 if a <= 3500 else 57 if a <= 5000 else 78 if a <= 7500 else 90 if a <= 10000 else 100
def wd_fee(a):
    return 29 if a <= 2500 else 52 if a <= 5000 else 69 if a <= 10000 else 112

def simulate(persona: str, seed: int):
    rng = random.Random(seed)
    if persona == 'student':
        start, end = datetime(2026, 1, 28, 0, 0, 0), datetime(2026, 11, 28, 23, 59, 59)
        book = Book(rng, 1240.50)
    elif persona == 'saver':  # first job, no loans of any kind, no rent history: a first-time renter
        start, end = datetime(2026, 8, 1), datetime(2026, 10, 31, 23, 59, 59)
        book = Book(rng, 6400.00, overdraft=False)
    else:
        start, end = datetime(2026, 5, 1), datetime(2026, 10, 31, 23, 59, 59)
        book = Book(rng, 3820.00)
    people = [f"{rng.choice(FIRST)} {rng.choice(LAST)}" for _ in range(40)]
    landlord = 'SAMUEL NDUNG U'  # fictional landlord, paid by send money
    day = start
    evs = []
    while day <= end:
        d = day.day
        if persona == 'student':
            if d == 2: evs.append((day.replace(hour=10, minute=12, second=5), 'income', ('Business Payment from 3036229 - USIU-A MEAL ALLOWANCE via API. Original conversation ID is AG_2026' + ''.join(rng.choices(string.digits, k=8)), 20000.0)))
            if d in (9, 21): evs.append((day.replace(hour=17, minute=20, second=9), 'withdraw', None))
            if d == 15: evs.append((day.replace(hour=19, minute=2, second=30), 'family', None))
            if d == 6: evs.append((day.replace(hour=14, minute=3, second=41), 'income', ('Business Payment from 512900 - MASTERCARD FOUNDATION SCHOLARS PROGRAM via API. Original conversation ID is AG_2026' + ''.join(rng.choices(string.digits, k=8)), 15000.0)))
        elif persona == 'saver':
            if d == 25: evs.append((day.replace(hour=11, minute=4, second=2), 'income', ('Salary Payment from 600777 - TWIGA BRIGHT LTD via API. Original conversation ID is AG_2026' + ''.join(rng.choices(string.digits, k=8)), 45000.0)))
            if d in (10, 26): evs.append((day.replace(hour=17, minute=20, second=9), 'withdraw', None))
        else:
            if d == 28: evs.append((day.replace(hour=9, minute=0, second=12), 'income', ('Salary Payment from 600123 - KIBO DESIGN STUDIO LTD via API. Original conversation ID is AG_2026' + ''.join(rng.choices(string.digits, k=8)), 52000.0 + rng.choice([0, 0, 1500]))))
            if d == 1: evs.append((day.replace(hour=8, minute=30, second=0), 'rent', None))
        for _ in range(rng.choice([1, 2, 2, 3, 3, 4]) if persona == 'student' else rng.randint(1, 4)):
            evs.append((day.replace(hour=rng.randint(6, 22), minute=rng.randint(0, 59), second=rng.randint(0, 59)), rng.choices(['till', 'send', 'recv', 'paybill', 'airtime', 'withdraw', 'deposit', 'pochi', 'mshwari'], [30, 18, 9, 5, 10, 6, 2, 6, 3] if persona != 'saver' else [30, 18, 6, 5, 10, 6, 2, 6, 0])[0], None))
        day += timedelta(days=1)
    evs.sort(key=lambda e: e[0])
    # a same-second tie group and a failed row and a reversal, mid statement
    for when, kind, data in evs:
        b = book
        if kind == 'income': b.receive(when, data[0], data[1])
        elif kind == 'rent': b.pay(when, f"Customer Transfer to - {masked(rng)} {landlord}", 15000.0, send_fee(15000), 'Customer Transfer of Funds Charge')
        elif kind == 'family': b.pay(when, f"Customer Transfer to - {masked(rng)} ROSE AKINYI", 6000.0, send_fee(6000), 'Customer Transfer of Funds Charge')
        elif kind == 'till':
            a = float(rng.choice([50, 80, 120, 150, 200, 250, 340, 450, 600, 850]))
            b.pay(when, f"Merchant Payment Online to {rng.randint(100000, 999999)} - {rng.choice(TILLS)}", a)
        elif kind == 'send':
            a = float(rng.choice([100, 200, 300, 500, 700, 1000, 1500]))
            sent = b.pay(when, f"Customer Transfer to - {masked(rng)} {rng.choice(people)}", a, send_fee(a), 'Customer Transfer of Funds Charge')
            if rng.random() < 0.012 and sent:  # sent to the wrong number, reversed a few minutes later (own receipt)
                b.row(when + timedelta(seconds=40), 'Reversal', a, rc=receipt(rng, when))
        elif kind == 'pochi':
            a = float(rng.choice([50, 100, 150, 200, 300]))
            b.pay(when, f"Customer Payment to Small Business to - {masked(rng)} {rng.choice(people)}", a)
        elif kind == 'recv': b.receive(when, f"Funds received from - {masked(rng)} {rng.choice(people)}", float(rng.choice([100, 200, 300, 500, 1000, 1500])))
        elif kind == 'paybill':
            n, name, acc = rng.choice(PAYBILLS); a = float(rng.choice([200, 500, 1000, 1500, 2999]))
            b.pay(when, f"Pay Bill Online to {n} - {name} Acc. {acc}", a, 0 if a < 1000 else 13, 'Pay Bill Charge')
        elif kind == 'airtime': b.pay(when, rng.choice(['Airtime Purchase', 'Buy Bundles Online']), float(rng.choice([20, 50, 99, 100, 250])))
        elif kind == 'withdraw':
            if b.bal > 1500:
                a = float(min(rng.choice([500, 1000, 2000, 3000]), int(b.bal * 0.6) // 100 * 100))
                if a >= 100: b.pay(when, f"Customer Withdrawal At Agent Till {rng.randint(100000, 999999)} - {rng.choice(AGENTS)}", a, wd_fee(a), 'Withdrawal Charge')
        elif kind == 'deposit': b.receive(when, f"Deposit of Funds at Agent Till {rng.randint(100000, 999999)} - {rng.choice(AGENTS)}", float(rng.choice([500, 1000, 2000])))
        elif kind == 'mshwari':
            if b.bal > 2500: b.pay(when, 'M-Shwari Deposit', 1000.0)
            else:
                rc = receipt(rng, when); b.row(when, 'M-Shwari Withdraw', 500.0, rc=rc)
    # special rows inserted chronologically: failed send, reversal, same-second triple
    rows = book.rows
    for i in range(1, len(rows)):  # the statement is chronological: a row is never earlier than the one before it
        if rows[i]['time'] < rows[i - 1]['time']: rows[i]['time'] = rows[i - 1]['time']
    k = len(rows) // 2
    t = rows[k]['time']
    failed = dict(receipt=receipt(rng, t), time=t + timedelta(seconds=3), details=f"Customer Transfer to - {masked(rng)} {people[0]}", status='Failed', amount=-800.0, balance=rows[k]['balance'])
    rows.insert(k + 1, failed)
    return rows, start, end, book

def fmt(x):
    return f"{x:,.2f}"

TOTAL = ['?']
def write(persona, rows, start, end, path, zero_fill: bool, wrap_time: bool, name, phone):
    styles = ParagraphStyle('c', fontName='Helvetica', fontSize=6.6, leading=8)
    hdr = ParagraphStyle('h', fontName='Helvetica-Bold', fontSize=6.6, leading=8)
    newest_first = list(reversed(rows))
    data = [[Paragraph(h, hdr) for h in ['Receipt No.', 'Completion Time', 'Details', 'Transaction Status', 'Paid In', 'Withdrawn', 'Balance']]]
    for r in newest_first:
        a = r['amount']
        paid = fmt(a) if a > 0 else ('0.00' if zero_fill else '')
        wd = fmt(a) if a < 0 else ('0.00' if zero_fill else '')
        tm = r['time'].strftime('%Y-%m-%d %H:%M:%S')
        data.append([r['receipt'], Paragraph(tm, styles) if wrap_time else tm, Paragraph(r['details'], styles), r['status'], paid, wd, fmt(r['balance'])])
    widths = [21*mm, (19 if wrap_time else 27)*mm, 66*mm, 19*mm, 18*mm, 18*mm, 19*mm]
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([('FONT', (0, 0), (-1, -1), 'Helvetica', 6.6), ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('ALIGN', (4, 1), (6, -1), 'RIGHT'),
                           ('GRID', (0, 0), (-1, -1), 0.3, colors.grey), ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e8f5e9')), ('TOPPADDING', (0, 0), (-1, -1), 1.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5)]))
    period = f"{start.strftime('%d %b %Y')} - {end.strftime('%d %b %Y')}"
    tin = sum(r['amount'] for r in rows if r['amount'] > 0 and r['status'] == 'Completed')
    tout = -sum(r['amount'] for r in rows if r['amount'] < 0 and r['status'] == 'Completed')
    summ = Table([['TRANSACTION TYPE', 'PAID IN', 'PAID OUT'], ['SEND MONEY', '0.00', fmt(tout * 0.3)], ['RECEIVED MONEY', fmt(tin * 0.8), '0.00'], ['AGENT DEPOSIT', fmt(tin * 0.05), '0.00'], ['AGENT WITHDRAWAL', '0.00', fmt(tout * 0.1)],
                  ['LIPA NA M-PESA (PAYBILL)', '0.00', fmt(tout * 0.2)], ['LIPA NA M-PESA (BUY GOODS)', '0.00', fmt(tout * 0.3)], ['OTHERS', fmt(tin * 0.15), fmt(tout * 0.1)], ['TOTAL:', fmt(tin), fmt(tout)]], colWidths=[60*mm, 35*mm, 35*mm])
    summ.setStyle(TableStyle([('FONT', (0, 0), (-1, -1), 'Helvetica', 7), ('FONT', (0, 0), (-1, 0), 'Helvetica-Bold', 7), ('GRID', (0, 0), (-1, -1), 0.3, colors.grey), ('ALIGN', (1, 0), (-1, -1), 'RIGHT')]))
    W, H = A4
    def on_page(c, doc):
        c.saveState()
        c.setFont('Helvetica-Bold', 11); c.drawString(15*mm, H - 14*mm, 'M-PESA STATEMENT')
        c.setFont('Helvetica', 7.5)
        for i, (k, v) in enumerate([('Customer Name:', name), ('Mobile Number:', phone), ('Email Address:', 'synthetic.user@example.com'), ('Statement Period:', period), ('Request Date:', end.strftime('%d %b %Y'))]):
            c.drawString(15*mm, H - (20 + i * 4)*mm, k); c.drawString(45*mm, H - (20 + i * 4)*mm, v)
        c.setFont('Helvetica', 6)
        c.drawString(15*mm, 14*mm, 'Disclaimer: This record is produced for your information only and is not an official confirmation of transactions. (SYNTHETIC TEST FILE)')
        c.drawString(15*mm, 10*mm, 'Statement Verification Code: SYN-' + str(abs(hash(persona)) % 10**8))
        c.drawRightString(W - 15*mm, 10*mm, f'Page {doc.page} of {TOTAL[0]}')
        c.restoreState()
    doc = BaseDocTemplate(str(path), pagesize=A4, leftMargin=12*mm, rightMargin=12*mm, topMargin=44*mm, bottomMargin=20*mm, title='M-PESA STATEMENT (synthetic)')
    doc.addPageTemplates([PageTemplate(frames=[Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='f')], onPage=on_page)])
    sec = ParagraphStyle('s', fontName='Helvetica-Bold', fontSize=8, leading=10)
    import copy
    story = lambda: [Paragraph('SUMMARY', sec), copy.deepcopy(summ), Spacer(1, 4*mm), Paragraph('DETAILED STATEMENT', sec), copy.deepcopy(t)]
    doc.build(story()); TOTAL[0] = str(doc.page)
    doc.build(story())
    # second pass to fill "Page x of y"
    import re
    raw = path.read_bytes()
    pages = raw.count(b'/Type /Page\n') or raw.count(b'/Type /Page ')
    return pages

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for persona, seed, zero, wrapt, name, phone in [('student', 11, False, False, 'SYNTHETIC STUDENT A', '0712***678'), ('renter', 23, True, True, 'SYNTHETIC RENTER B', '0722***111'), ('saver', 37, False, True, 'SYNTHETIC SAVER C', '0733***222')]:
        rows, start, end, book = simulate(persona, seed)
        p = OUT / f'stmt-{persona}.pdf'
        write(persona, rows, start, end, p, zero, wrapt, name, phone)
        done = [r for r in rows if r['status'] == 'Completed']
        truth = dict(rows=len(rows), completed=len(done), failed=len(rows) - len(done), receipts=len({r['receipt'] for r in rows}),
                     charges=sum(1 for r in done if r['details'].endswith('Charge')), fuliza_draws=sum(1 for r in done if r['details'] == 'OverDraft of Credit Party'),
                     first_balance=done[0]['balance'], last_balance=done[-1]['balance'], period=[start.strftime('%Y-%m-%d'), end.strftime('%Y-%m-%d')],
                     income_b2c=sum(r['amount'] for r in done if r['details'].startswith(('Business Payment', 'Salary Payment'))))
        (OUT / f'stmt-{persona}.json').write_text(json.dumps(truth, indent=1))
        print(persona, truth)

if __name__ == '__main__':
    main()
