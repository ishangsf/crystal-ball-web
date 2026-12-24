"""Independent reference vectors for the final five standard families."""
import json
from math import comb
from pathlib import Path
import scipy
import mpmath
from mpmath import mp
from scipy.stats import geom, hypergeom, pareto, gumbel_r, gumbel_l

mp.dps = 80
out = Path(__file__).resolve().parents[1] / 'artifacts/phase2-standard-20261217'
out.mkdir(parents=True, exist_ok=True)
rows = []
cases = {
    'geometric': [(1e-6,), (.01,), (.25,), (.5,), (.999999,), (1,)],
    'hypergeometric': [(30, 20, 40), (3, 7, 10), (5, 5, 10), (0, 4, 10),
                       (10, 4, 10), (200, 500, 1000), (49999, 49999, 99999), (45, 99990, 99999)],
    'pareto': [(1, .0501), (2, .5), (.01, 1), (10, 3), (2, 999999)],
    'maximum-extreme': [(0, 1), (-5, .25), (10, 4)],
    'minimum-extreme': [(0, 1), (-5, .25), (10, 4)],
}
for kind, sets in cases.items():
    for params in sets:
        exact = None
        if kind == 'geometric':
            p = params[0]
            model = geom(p)
        elif kind == 'hypergeometric':
            s, n, population = params
            model = hypergeom(population, s, n)
            if population <= 1000:
                lo, hi = max(0, n+s-population), min(s, n)
                denominator = comb(population, n)
                exact = [comb(s, k)*comb(population-s, n-k) for k in range(lo, hi+1)]
                assert sum(exact) == denominator
        elif kind == 'pareto':
            model = pareto(params[1], scale=params[0])
        else:
            model = (gumbel_r if kind == 'maximum-extreme' else gumbel_l)(loc=params[0], scale=params[1])
        for u in (1e-12, 1e-8, .0001, .025, .25, .5, .75, .975, .9999, 1-1e-8, 1-1e-12):
            raw = model.ppf(u) if kind != 'geometric' or p != 1 else 1
            x = float(raw)
            if kind == 'geometric':
                if p == 1:
                    x, density, cdf, upper = 1, 1, 1, 0
                else:
                    q = 1 - mp.mpf(p)
                    x = int(mp.ceil(mp.log1p(-mp.mpf(u)) / mp.log(q)))
                    assert q**x <= 1 - mp.mpf(u) < q**(x-1)
                    density, cdf, upper = float(p*q**(x-1)), float(1-q**x), float(q**x)
            elif exact is not None:
                total = 0
                num, den = u.as_integer_ratio()
                for offset, weight in enumerate(exact):
                    total += weight
                    if total*den >= denominator*num:
                        x = lo + offset
                        density, cdf, upper = weight/denominator, total/denominator, (denominator-total)/denominator
                        break
            else:
                if kind == 'hypergeometric':
                    def reached(k):
                        return model.sf(k) <= 1-u if u > .5 else model.cdf(k) >= u
                    while not reached(x):
                        x += 1
                    while reached(x-1):
                        x -= 1
                density = model.pmf(x) if kind == 'hypergeometric' else model.pdf(x)
                cdf, upper = model.cdf(x), model.sf(x)
            rows.append(dict(kind=kind, params=params, u=u, x=x, scipyPpf=raw,
                             density=density, cdf=cdf, upper=upper))
(out / 'reference.json').write_text(json.dumps(dict(scipy=scipy.__version__, mpmath=mpmath.__version__, rows=rows),
                                             allow_nan=False, indent=2) + '\n', encoding='utf-8')
