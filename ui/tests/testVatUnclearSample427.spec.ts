/**
 * Issue 427: the gallery's sample of what can't be told of old returns has the
 * server's own words. WRITE=1 makes the sample again.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { parseUnits, ZERO } from '../../agent-tools/decimal';
import { unclearIssues } from '../../agent-tools/vat/filedIssues';

const FILE = path.resolve(__dirname, '../gallery/sample/vatUnclear427.ts');
const u = (x: number) => parseUnits(x) ?? ZERO;
const late = (left: number, later: number) => ({
  ...{ left: u(left), later: u(later), open: [] },
  ...{ isCredit: false, isCounted: false },
});

test('issue 427: the sample has the words of the server', (t) => {
  const beside = { of: 'in22/2026-08', shown: u(320e6), filed: u(230e6) };
  const its = {
    unclear: unclearIssues({
      vat: [
        { period: '2026-07', vat: u(90e6), why: 'unrecorded' },
        { period: '2026-08', vat: u(60e6), why: 'unclear' },
        { period: '2026-09', vat: u(50e6), why: 'said' },
      ],
      in22: [{ ...beside, period: '2026-08', beside: 1 }],
    }),
    wrong: unclearIssues({
      vat: [{ period: '2026-06', vat: u(90e6), why: 'before' }],
      in22: [{ ...beside, period: '2026-08', isWrong: true }],
    }),
    papers: unclearIssues({
      vat: [
        { period: '2026-06', why: 'before', documents: ['SINV-1001'] },
        { period: '2026-07', why: 'unrecorded', documents: ['SINV-1002'] },
        {
          ...{ period: '2026-08', why: 'unclear' },
          documents: ['SINV-1003', 'SINV-1004'],
        },
        { period: '2026-09', why: 'gap', record: '2026-10', documents: [] },
        {
          ...{ period: '2026-10', why: 'cancelled' },
          ...{ documents: ['SINV-1005'], bills: ['PINV-1001'] },
        },
        { period: '2026-11', why: 'bills', bills: ['PINV-1002'] },
      ],
      in22: [
        { ...beside, period: '2026-10', isWrong: true, isCancelled: true },
      ],
    }),
    // Issue 444.
    late: unclearIssues({
      vat: [
        {
          ...{ period: '2026-08', why: 'late' },
          documents: ['SINV-1006', 'PINV-1003'],
          late: late(40e6, 0),
        },
        {
          ...{ period: '2026-09', why: 'late', documents: ['SINV-1007'] },
          late: late(0, 25e6),
        },
      ],
      in22: [],
    }),
  };
  const now = JSON.stringify(its, null, 2);
  if (process.env.WRITE)
    fs.writeFileSync(
      FILE,
      `/** Made by ui/tests/testVatUnclearSample427.spec.ts. */\nexport const UNCLEAR: Record<'unclear' | 'wrong' | 'papers' | 'late', unknown> = ${now};\n`
    );
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { UNCLEAR } = require(FILE) as { UNCLEAR: unknown };
  t.deepEqual(UNCLEAR, JSON.parse(now));
  t.end();
});
