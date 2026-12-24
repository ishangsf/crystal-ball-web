"""Independent Poisson reference. Run with Python 3 from the repository root."""
import json
from decimal import Decimal, getcontext
from pathlib import Path

getcontext().prec = 70
probs = ['1e-12', '1e-6', '.001', '.01', '.1', '.5', '.9', '.99', '.999', '.999999', '.999999999999']
cases = []
for rate in [100, 500, 1000, 2000, 10000]:
    k = 0
    mass = total = Decimal(-rate).exp()
    for text in probs:
        p = float(text)
        while total < Decimal.from_float(p):
            k += 1
            mass *= Decimal(rate) / k
            total += mass
        cases.append(dict(lambdaValue=rate, probability=p, quantile=k, cdf=float(total)))
Path('artifacts/phase2-20261215/poisson.json').write_text(
    json.dumps(cases, indent=2) + '\n', encoding='utf-8')
