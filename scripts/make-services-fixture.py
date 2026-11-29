"""Synthetic 'heavy services' M-PESA statement: one invented person who uses every service in the coverage table.

Reads test/fixtures/services-examples.json (invented Details and amounts, dumped from src/lib/services.ts by
`DUMP_SERVICES=1 npx vitest run test/services.test.ts`) and lays them out over six months in the public statement
layout (reuses write() from make-statement-fixture.py). Monthly extras: salary, Fuliza draw + repay, Hustler Fund
repayment, a betting stake and a betting win, a Global remittance in. No real data is used.

python3 scripts/make-services-fixture.py  ->  test/fixtures/stmt-heavy.pdf (+ .json truth: receipt -> category, service)
"""
from __future__ import annotations
import importlib.util, json, random
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('msf', HERE / 'make-statement-fixture.py'); msf = importlib.util.module_from_spec(spec); spec.loader.exec_module(msf)
OUT = msf.OUT
ex = {x['id']: x for x in json.loads((OUT / 'services-examples.json').read_text())}

rng = random.Random(77)
book = msf.Book(rng, 150000.0, overdraft=False)
start, end = datetime(2025, 1, 1), datetime(2025, 6, 30, 23, 59)
truth = []
def put(when, sid, amount=None):
    e = ex[sid]; a = float(amount if amount is not None else e['amt'])
    rc = msf.receipt(rng, when)
    book.row(when, e['ex'], a if e['dir'] == 'in' else -a, rc=rc)
    truth.append(dict(receipt=rc, svc=sid, cat=e['cat']))

MONTHLY = [('salary', 30000), ('fuliza_draw', 400), ('fuliza_repay', 404), ('pb_hustler', 600), ('pb_bet', 200), ('b2c_bet', 900), ('global_in', 2500)]
once = [k for k in ex if k not in dict(MONTHLY)]
for m in range(6):
    base = datetime(2025, m + 1, 2, 8, 0)
    for i, (sid, a) in enumerate(MONTHLY):
        put(base + timedelta(days=i * 3, hours=i), sid, a)
    for j, sid in enumerate(once[m::6]):
        put(base + timedelta(days=1 + j * 2 % 24, hours=9 + j % 8, minutes=j * 7 % 60), sid)
book.rows.sort(key=lambda r: r['time'])
bal = 150000.0
for r in book.rows:  # recompute balances in time order
    bal = round(bal + r['amount'], 2); r['balance'] = bal
assert all(r['balance'] >= 0 for r in book.rows)
p = OUT / 'stmt-heavy.pdf'
msf.write('heavy', book.rows, start, end, p, False, True, 'SYNTHETIC HEAVY USER D', '0744***333')
(OUT / 'stmt-heavy.json').write_text(json.dumps(dict(rows=len(book.rows), services=len(ex), period=['2025-01-01', '2025-06-30'], salary=30000, truth=truth), indent=1))
print('heavy', len(book.rows), 'rows,', len(ex), 'services')
