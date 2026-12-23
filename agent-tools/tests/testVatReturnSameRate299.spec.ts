/**
 * Issue 299: two lines on one sale, on different tax templates: each keeps its
 * own value and tax. The clear line's is all that [28] holds; the other is
 * named, or isn't VAT. Synthetic TT133 company, from the
 * verifier's cases.
 */
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { M, sameRateSetup, sell } from './sameRateSales299';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

test('299: setup', async (t) => {
  await sameRateSetup(fyo);
  t.pass('ready');
});

// The clear line, 10,000,000; the other, 20,000,000; the VAT of the first.
const CASES: [string, string, number][] = [
  ['VAT-10-OUT', 'Charge10', 1],
  ['Own10', 'Charge10', 1],
  ['VAT-5-OUT', 'Two', 0.5],
  ['Own5', 'Two', 0.5],
  ['Held5', 'Two', 0.5],
  ['Held5', 'Charge5', 0.5],
  // Another rate: the VAT was right, the value wasn't.
  ['VAT-5-OUT', 'Charge10', 0.5],
  ['VAT-10-OUT', 'Less10', 1],
];
for (const [i, [clear, other, vat]] of CASES.entries())
  test(`299: ${clear} beside ${other}`, async (t) => {
    // Two years from July 2026: a fiscal year is made when it is needed.
    const n = 6 + i;
    const month = `${2026 + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(
      2,
      '0'
    )}`;
    await sell(fyo, `${month}-05`, [clear, 10], [other, 20]);
    const r = (
      (await invokeAgentTool(fyo, 'get_vat_return', { period: month })) as Any
    ).result;
    const value = (id: string) =>
      Number(r.indicators.find((x: Any) => x.id === id).value) / M;
    t.deepEqual([value('27'), value('28')], [10, vat]);
    const list = await getVatInvoiceList(fyo, {
      kind: 'sales',
      fromDate: `${month}-01`,
      toDate: `${month}-28`,
    });
    const at0 = list.rows.find((x) => x.rate !== other)!;
    t.deepEqual([Number(at0.net) / M, Number(at0.vat) / M], [10, vat]);
  });

test('299: whatever the amounts and rates, each line has its own', async (t) => {
  for (const [month, lines, net, vat] of [
    // The larger line had the VAT wrong at another rate too: 1.5.
    [
      '2028-03',
      [
        ['VAT-10-OUT', 20],
        ['Charge5', 10],
      ],
      20,
      2,
    ],
    [
      '2028-04',
      [
        ['VAT-5-OUT', 20],
        ['Less10', 10],
      ],
      20,
      1,
    ],
    // Held VAT and a charge that come to nothing on 3388.
    [
      '2028-05',
      [
        ['Held5', 20],
        ['Less10', 10],
      ],
      20,
      1,
    ],
  ] as [string, [string, number][], number, number][]) {
    await sell(fyo, `${month}-05`, ...lines);
    const r = (
      (await invokeAgentTool(fyo, 'get_vat_return', {
        period: month,
        carriedForwardIn: '0',
      })) as Any
    ).result;
    t.deepEqual(
      ['27', '28'].map(
        (id) => Number(r.indicators.find((i: Any) => i.id === id).value) / M
      ),
      [net, vat],
      lines.map((l) => l.join(' ')).join(' beside ')
    );
  }
});

test('299: lines of two templates on one tax row keep their own', async (t) => {
  await sell(fyo, '2027-04-05', ['Own5', 10], ['VAT-5-OUT', 20]);
  const list = await getVatInvoiceList(fyo, {
    kind: 'sales',
    fromDate: '2027-04-01',
    toDate: '2027-04-30',
  });
  t.deepEqual(
    list.rows.map((r) => [r.ownTemplate, Number(r.net) / M, Number(r.vat) / M]),
    [
      ['Own5', 10, 0.5],
      [undefined, 20, 1],
    ]
  );
});

closeTestFyo(fyo, __filename);
