"""Independent forward summation from P(X=0), using exact input floats."""
from decimal import Decimal, getcontext
import json
from pathlib import Path

getcontext().prec = 85
rows = []
for n, probability in [(1, .3), (2, .5), (10, .5), (25, .04), (240, .8),
                       (1000, .23), (10000, .5), (100000, .000001),
                       (100000, .372), (100000, .99999)]:
    p = Decimal.from_float(probability)
    q = 1 - p
    mass = q ** n
    cdf = Decimal(0)
    targets = iter([1e-15, 1e-10, .0001, .025, .25, .5, .75, .975, .9999, 1-1e-10, 1-1e-15])
    target = next(targets)
    for k in range(n + 1):
        cdf += mass
        while target is not None and cdf >= Decimal.from_float(target):
            rows.append(dict(n=n, p=probability, u=target, k=k, pmf=float(mass),
                             cdf=float(cdf), upper=float(max(0, 1 - cdf))))
            target = next(targets, None)
        if target is None:
            break
        mass = mass * (n - k) * p / ((k + 1) * q)
    assert target is None
output = Path(__file__).resolve().parents[1] / 'artifacts/phase2-binomial-20261217/reference.json'
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(rows, indent=2) + '\n', encoding='utf8')
