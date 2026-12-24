"""SciPy vectors for total trials to success, Student's t and logistic."""
from pathlib import Path
import json
import scipy
import mpmath
from mpmath import mp
from scipy.stats import nbinom, t, logistic

mp.dps = 80


def check_discrete(model, probability, r, u, guess):
    # P(T > k) equals the probability of fewer than r successes in k trials.
    if r <= 50:
        p = mp.mpf(probability)

        def reached(k):
            if k < r:
                return False
            term = (1 - p) ** k
            total = term
            for j in range(1, r):
                term *= (k - j + 1) * p / (j * (1 - p))
                total += term
            return total <= 1 - mp.mpf(u)
    else:
        def reached(k):
            return model.sf(k) <= 1 - u if u > .5 else model.cdf(k) >= u

    x = int(guess)
    while not reached(x):
        x += 1
    while reached(x - 1):
        x -= 1
    assert reached(x) and not reached(x - 1)
    return x


out = Path(__file__).resolve().parents[1] / 'artifacts/phase2-count-20261217'
out.mkdir(parents=True, exist_ok=True)
rows = []
for kind, sets in [
    ('negative-binomial', [(.5, 1), (.5, 2), (.25, 5), (.9, 30), (.01, 50),
                           (.001, 1000), (.45, 999999), (.999999, 999999), (1e-6, 4)]),
    ('student-t', [(0, 1, 1), (-4, 2, 2), (0, 1, 3), (3, 1.5, 5), (10, .5, 15), (0, 1, 30)]),
    ('logistic', [(0, 1), (3, .2), (-5, 100)])
]:
    for params in sets:
        if kind == 'negative-binomial':
            probability, r = params
            # nbinom counts failures. Shift by the required number of successes.
            model = nbinom(r, probability, loc=r)
        elif kind == 'student-t':
            model = t(params[2], loc=params[0], scale=params[1])
        else:
            model = logistic(loc=params[0], scale=params[1])
        for u in (1e-12, 1e-8, .0001, .025, .25, .5, .75, .975, .9999, 1-1e-8, 1-1e-12):
            raw = model.ppf(u)
            x = check_discrete(model, probability, r, u, raw) if kind == 'negative-binomial' else raw
            density = model.pmf(x) if kind == 'negative-binomial' else model.pdf(x)
            rows.append(dict(kind=kind, params=params, u=u, x=x, scipyPpf=raw, density=density,
                             cdf=model.cdf(x), upper=model.sf(x)))
(out / 'reference.json').write_text(json.dumps(dict(scipy=scipy.__version__, mpmath=mpmath.__version__, rows=rows),
                                             allow_nan=False, indent=2) + '\n', encoding='utf-8')
