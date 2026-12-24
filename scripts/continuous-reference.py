"""Generate independent Gamma and BetaPERT vectors using SciPy, outside production."""
import json
from pathlib import Path
import scipy
import mpmath
from mpmath import mp

mp.dps = 70
from scipy.stats import gamma, beta

out = Path(__file__).resolve().parents[1] / 'artifacts/phase2-continuous-20261217'
out.mkdir(parents=True, exist_ok=True)
rows = []


def add(distribution, params, model):
    for p in (1e-12, 1e-8, .0001, .025, .25, .5, .75, .975, .9999, 1-1e-8, 1-1e-12):
        x = model.ppf(p)
        row = dict(kind=distribution, params=params, p=p, x=x,
                   density=model.pdf(x), cdf=model.cdf(x), upper=model.sf(x))
        if distribution == 'beta-pert':
            low, mode, high = map(mp.mpf, params)
            z = (mp.mpf(float(x)) - low) / (high - low)
            a = 1 + 4 * (mode - low) / (high - low)
            row['scipyDensity'] = row['density']
            row['density'] = float(z**(a-1) * (1-z)**(5-a) / mp.beta(a, 6-a) / (high-low))
        rows.append(row)


for location, scale, shape in [(0, 1, .0501), (0, .1, .3), (0, 2, .5), (0, 3, 1),
                               (-4, 2, 2.5), (40, .25, 20), (0, 1, 99999),
                               (0, 1, 100000), (0, 2, 999999)]:
    add('gamma', [location, scale, shape], gamma(shape, loc=location, scale=scale))
for low, mode, high in [(0, 0, 1), (0, 1, 1), (0, .5, 1), (-2, 1, 10), (3, 13, 14)]:
    width = high - low
    a = 1 + 4 * (mode - low) / width
    add('beta-pert', [low, mode, high], beta(a, 6 - a, loc=low, scale=width))
(out / 'reference.json').write_text(json.dumps(dict(scipy=scipy.__version__, mpmath=mpmath.__version__, rows=rows),
                                             allow_nan=False, indent=2) + '\n', encoding='utf-8')
