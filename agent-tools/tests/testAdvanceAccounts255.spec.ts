/**
 * Task al1 (#255): which accounts of every verified chart hold costs or
 * income in advance. The list is exact, so a change to a chart can't move it
 * unseen. AL1_PRINT=1 prints what is left out, for a person to read.
 */
import { readFileSync, readdirSync } from 'fs';
import {
  AdvanceChartRow,
  advanceAccounts,
} from 'models/allocations/advanceAccounts';
import path from 'path';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const DIR = path.join(process.cwd(), 'fixtures', 'verified');

/** A chart file as rows; a number is its own field, as setup reads it. */
function rowsOf(file: string): AdvanceChartRow[] {
  const out: AdvanceChartRow[] = [];
  const walk = (node: Any, parent: string | null, root: string) => {
    for (const [name, v] of Object.entries(node) as [string, Any][]) {
      if (!v || typeof v !== 'object') continue;
      const rootType = v.rootType ?? root;
      out.push({
        name,
        accountNumber: v.accountNumber ?? null,
        parentAccount: parent,
        rootType,
        accountType: v.accountType ?? null,
        isGroup:
          Boolean(v.isGroup) ||
          Object.values(v).some((x) => x && typeof x === 'object'),
      });
      walk(v, name, rootType);
    }
  };
  // The Standard chart's file is the tree itself.
  const chart = JSON.parse(readFileSync(path.join(DIR, file), 'utf8'));
  walk(chart.tree ?? chart, null, '');
  return out;
}

const COSTS = 'Prepaid Expense';
const INCOME = 'Deferred Revenue';
const EXPECTED: Record<string, [string, string][]> = {
  'ae.json': [
    ['Deferred income', INCOME],
    ['Other Prepayments', COSTS],
    ['PrePaid Advertisement Expenses', COSTS],
    ['Prepaid Consultancy Fees', COSTS],
    ['Prepaid Employees Housing', COSTS],
    ['Prepaid Finance charge for Loans', COSTS],
    ['Prepaid Legal Fees', COSTS],
    ['Prepaid License Fees', COSTS],
    ['Prepaid Life Insurance', COSTS],
    ['Prepaid Maintenance', COSTS],
    ['Prepaid Medical Insurance', COSTS],
    ['Prepaid Office Rent', COSTS],
    ['Prepaid Other Insurance', COSTS],
    ['Prepaid Schooling Fees', COSTS],
    ['Prepaid Site Hosting Fees', COSTS],
    ['Prepaid Sponsorship Fees', COSTS],
    ['Unearned Income', INCOME],
  ],
  'ca.json': [
    ["Assurances payés d'avance", COSTS],
    ["Publicité payé d'avance", COSTS],
    ['Revenus perçus d’avance', INCOME],
  ],
  'ch.json': [
    ['1300-Paid Expenses for Next Fiscal Year', COSTS],
    ['2301-Accrued Income for Next Year', INCOME],
  ],
  'fr.json': [
    ["4816-Frais d'émission des emprunts", COSTS],
    ["486-Charges constatées d'avance", COSTS],
    ["487-Produits constatés d'avance", INCOME],
  ],
  'gt.json': [
    ['Cargos Diferidos', COSTS],
    ['Seguro Pagado Anticipadamente', COSTS],
  ],
  'hu.json': [
    [
      '3921. Értékpapírok, részesedések beszerzéséhez kapcsolódó bizományi díj, vásárolt vételi opció díjának elhatárolása',
      COSTS,
    ],
    ['3922. Többletkötelezettségek elhatárolása', COSTS],
    [
      '3923. Költségek, egyéb fizetett kamatok, egyéb ráfordítások elhatárolása',
      COSTS,
    ],
    ['4811. Befolyt, elszámolt bevételek elhatárolása', INCOME],
  ],
  'id.json': [['Biaya d Bayar di Muka', COSTS]],
  'in.json': [],
  'mx.json': [
    ['ALQUILERES 1', COSTS],
    ['PUBLICIDAD', COSTS],
    ['SEGURO PREPAGADOS', COSTS],
  ],
  'ni.json': [],
  'nl.json': [
    ['Vooruit ontvangen bedr.', INCOME],
    ['Vooruitbetaalde kosten', COSTS],
  ],
  'sg.json': [['Prepayments', COSTS]],
  'standardCOA.json': [],
  'us-hoa.json': [['Prepaid expenses', COSTS]],
  'us-nonprofit.json': [
    ['Deferred revenue', INCOME],
    ['Prepaid expenses', COSTS],
  ],
  'vn-tt99.json': [
    ['Chi phí chờ phân bổ', COSTS],
    ['Doanh thu chờ phân bổ', INCOME],
  ],
  'vn.json': [
    ['Chi phí trả trước', COSTS],
    ['Doanh thu chưa thực hiện', INCOME],
  ],
};

test('every verified chart: exactly these accounts', (t) => {
  t.deepEqual(
    readdirSync(DIR)
      .filter((f) => f.endsWith('.json'))
      .sort(),
    Object.keys(EXPECTED).sort(),
    'every chart is listed'
  );
  for (const [file, expected] of Object.entries(EXPECTED)) {
    const rows = rowsOf(file);
    const found = advanceAccounts(rows, file.startsWith('vn'));
    t.deepEqual(
      [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      expected,
      file
    );
    if (process.env.AL1_PRINT)
      for (const a of rows)
        if (
          !a.isGroup &&
          !a.accountType &&
          ['Asset', 'Liability'].includes(a.rootType) &&
          !found.has(a.name)
        )
          console.log(`LEFT OUT ${file} ${a.rootType} | ${a.name}`);
  }
  t.end();
});

test('accounts a company adds or renames', (t) => {
  const row = (
    name: string,
    rootType: string,
    more: Partial<AdvanceChartRow> = {}
  ): AdvanceChartRow => ({ name, rootType, isGroup: false, ...more });
  const kind = (r: AdvanceChartRow, vn = false, rest: AdvanceChartRow[] = []) =>
    advanceAccounts([r, ...rest], vn).get(r.name) ?? null;
  for (const [r, want] of [
    [row('Prepaid rent', 'Asset'), COSTS],
    [row('Pre-paid rent', 'Asset'), COSTS],
    [row('Prepayment - office', 'Asset'), COSTS],
    [row('1200 - Prepaid expenses', 'Asset', { accountNumber: '1200' }), COSTS],
    [row('Prepaid expenses - 1200', 'Asset', { accountNumber: '1200' }), COSTS],
    [row('130-Prepaid Expenses', 'Asset'), COSTS],
    [row('Unearned revenue', 'Liability'), INCOME],
    [row('Deferred Income', 'Liability'), INCOME],
    [row('Prepaid rent', 'Expense'), null],
    [row('Prepaid assessments', 'Liability'), null],
    [row('Deferred revenue', 'Income'), null],
    [row('Deferred tax liabilities', 'Liability'), null],
    [row('Deferred income tax', 'Liability'), null],
    [row('Prepaid taxes', 'Asset'), null],
    [row('Prepaid PST', 'Asset'), null],
    [row('Prepaid HST', 'Asset'), null],
    [row('Prepaid QST', 'Asset'), null],
    [row('Prepaid Bank Guarantee', 'Asset'), null],
    [row('Prepaid deposit', 'Asset'), null],
    [row('Prepaid cards', 'Asset'), null],
    [row('Prepaid rent', 'Asset', { accountType: 'Receivable' }), null],
    [row('Prepaid', 'Asset', { isGroup: true }), null],
  ] as [AdvanceChartRow, string | null][])
    t.equal(
      kind(r),
      want,
      `${r.name} (${r.rootType}${r.accountType ? `, ${r.accountType}` : ''}${
        r.isGroup ? ', group' : ''
      }): ${want ?? 'no'}`
    );
  const renamed = row('Phí chờ chia', 'Asset', { accountNumber: '242' });
  t.equal(kind(renamed, true), COSTS, 'a renamed 242, by its code');
  t.equal(kind(renamed, false), null, 'but not outside those charts');
  const under = row('Bảo hiểm', 'Asset', { parentAccount: 'Phí chờ chia' });
  t.equal(
    kind(under, true, [{ ...renamed, isGroup: true }]),
    COSTS,
    'an account without a number under 242'
  );
  t.equal(
    kind(row('Taxes payés d’avance', 'Asset', { parentAccount: 'F' }), false, [
      row('F', 'Asset', { isGroup: true }),
    ]),
    null,
    'prepaid taxes in French'
  );
  t.end();
});
