/**
 * #235 round 1 (finance-architect via the lead): 03/TNDN's I1 is
 * E1 + E5 − G1 − G2 (the form's formula). get_cit_return has no E5 in the
 * books (0, in notFilled), so its answers don't move; this pins E5 in the
 * sum, so whoever fills E5 later can't leave it out. Made-up figures.
 */
import test from 'tape';
import { parseUnits, Units } from '../decimal';
import { citI1 } from '../tools/citReturn';

const v = (x: string) => parseUnits(x) as Units;

test('citI1: I1 = E1 + E5 − G1 − G2, E5 counted', (t) => {
  const base = { e1: v('400000000'), g1: v('10000000'), g2: v('210000000') };
  t.equal(
    citI1({ ...base, e5: v('0') }),
    v('180000000'),
    'E5 0: 400 − 10 − 210 = 180 million'
  );
  t.equal(
    citI1({ ...base, e5: v('25000000') }),
    v('205000000'),
    'E5 25 million: 400 + 25 − 10 − 210 = 205 million'
  );
  t.equal(
    citI1({ e1: v('0'), e5: v('0'), g1: v('5000000'), g2: v('0') }),
    v('-5000000'),
    'an overpayment carried in gives a negative I1 (overpaid)'
  );
  t.end();
});
