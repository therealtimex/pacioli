/**
 * Pacioli #141 (task bg1, set2b item 5's follow-up): PayPal, Venmo and
 * Eventbrite exports (import_bank_statement's payment-app layouts) stop when
 * a row they read has text beyond the header's cells, as bank layouts and
 * mapped imports do (csvWidthProblem). An unquoted "2,345.67" splits into
 * "2" and "345.67": every cell after it shifts, and the gross read as 2.
 * These services write every row at the header's width and end rows in
 * empty columns, so an empty extra cell counts too (a split there pushes
 * out only an empty cell). Quoted amounts and summary rows that read
 * nothing stay as they were.
 *
 * Synthetic exports (rule 9): the fixtures in fixtures/payment-apps.
 */
import fs from 'fs';
import path from 'path';
import { parseCsv } from 'models/bank/csv';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parsePaymentApp, PaymentAppLayout } from '../imports/paymentApps';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const read = (name: string) =>
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'payment-apps', name),
    'utf8'
  );
const PAYPAL = read('paypal-synthetic.csv');
const VENMO = read('venmo-synthetic.csv');
const EVENTBRITE = read('eventbrite-synthetic.csv');

const parse = (layout: PaymentAppLayout, content: string) =>
  parsePaymentApp(layout, parseCsv(content), {
    currency: 'USD',
    decimals: 2,
  });

/** `content` with `from` replaced once (it must be there exactly once). */
function edit(content: string, from: string, to: string) {
  const at = content.indexOf(from);
  if (at < 0 || content.indexOf(from, at + 1) >= 0)
    throw new Error(`"${from}" is not in the fixture exactly once`);
  return content.slice(0, at) + to + content.slice(at + from.length);
}

const errorOf = (out: ReturnType<typeof parse>) =>
  'error' in out ? out.error : '';

/** What csvWidthProblem says, prefixed by the layout. */
function refusesWidth(
  t: test.Test,
  out: ReturnType<typeof parse>,
  layout: string,
  rows: [line: number, expected: number, found: number][]
) {
  const error = errorOf(out);
  t.ok(error.startsWith(`${layout}: CSV row `), `${layout}: refused: ${error}`);
  for (const [line, expected, found] of rows) {
    t.ok(
      error.includes(`row ${line}: expected ${expected} cells, found ${found}`),
      `row ${line}: ${expected} cells expected, ${found} found`
    );
    t.ok(
      error.includes(`dòng ${line}: cần ${expected} ô, có ${found} ô`),
      `row ${line}: in Vietnamese too`
    );
  }
  t.ok(error.includes('Nothing was imported'), 'nothing imported');
  t.ok(
    error.includes('Quote fields containing the delimiter with double quotes'),
    'the way out'
  );
}

test('the fixtures read as they are', (t) => {
  for (const [layout, content] of [
    ['paypal', PAYPAL],
    ['venmo', VENMO],
    ['eventbrite', EVENTBRITE],
  ] as const) {
    t.notOk('error' in parse(layout, content), `${layout}: read`);
  }
  t.end();
});

test('paypal: an unquoted 2,345.67 gross splits its row: refused', (t) => {
  const width = parseCsv(PAYPAL)[0].length;
  t.equal(width, 19, 'the header has 19 cells');
  const out = parse(
    'paypal',
    edit(PAYPAL, '"USD","60.00","-2.39"', '"USD",2,345.67,"-2.39"')
  );
  refusesWidth(t, out, 'paypal', [[2, 19, 20]]);
  // Two split rows are both named.
  const two = parse(
    'paypal',
    edit(
      edit(PAYPAL, '"USD","60.00","-2.39"', '"USD",2,345.67,"-2.39"'),
      '"USD","-500.00","0.00","-500.00"',
      '"USD",-1,500.00,"0.00",-1,500.00'
    )
  );
  refusesWidth(t, two, 'paypal', [
    [2, 19, 20],
    [7, 19, 21],
  ]);
  t.end();
});

test('paypal: a quoted 2,345.67 still reads; a row with an extra empty cell stops', (t) => {
  const quoted = parse(
    'paypal',
    edit(
      PAYPAL,
      '"USD","60.00","-2.39","57.61"',
      '"USD","2,345.67","-2.39","2,343.28"'
    )
  );
  t.notOk('error' in quoted, `quoted: read ${errorOf(quoted)}`);
  if (!('error' in quoted))
    t.equal(
      quoted.lines.find((l) => l.row === 2 && l.kind === 'Gross')?.amount,
      '2345.67',
      'the whole gross'
    );
  const padded = parse(
    'paypal',
    edit(PAYPAL, '"Workshop seat","","Credit"', '"Workshop seat","","Credit",,')
  );
  refusesWidth(t, padded, 'paypal', [[2, 19, 21]]);
  t.end();
});

test('venmo: an unquoted amount or balance with a comma: refused', (t) => {
  const width = parseCsv(VENMO)[2].length;
  t.equal(width, 23, 'the header has 23 cells');
  // Row 5 ends in two empty cells: the split pushes out only an empty one,
  // and used to read as an unreadable row with no way out.
  refusesWidth(
    t,
    parse('venmo', edit(VENMO, '+ $60.00', '+ $2,345.67')),
    'venmo',
    [[5, 23, 24]]
  );
  // The beginning balance row is read (its balance), so it is checked too;
  // it used to read as an opening balance of 1.00, with no refusal.
  refusesWidth(
    t,
    parse('venmo', edit(VENMO, ',$100.00,', ',$1,100.00,')),
    'venmo',
    [[4, 23, 24]]
  );
  t.end();
});

test('venmo: a quoted amount and a wide summary row that reads nothing still read', (t) => {
  const quoted = parse(
    'venmo',
    edit(edit(VENMO, '+ $60.00', '"+ $2,345.67"'), '+ $57.61', '"+ $2,343.28"')
  );
  t.notOk('error' in quoted, `quoted: read ${errorOf(quoted)}`);
  if (!('error' in quoted))
    t.equal(
      quoted.lines.find((l) => l.row === 5 && l.kind === 'Gross')?.amount,
      '2345.67',
      'the whole amount'
    );
  const footer = `${VENMO.trimEnd()}\n${Array<string>(23)
    .fill('')
    .join(',')},Statement notes (synthetic)\n`;
  t.notOk(
    'error' in parse('venmo', footer),
    'a summary row with no ID, date or balance: skipped as before'
  );
  t.end();
});

test('eventbrite: an unquoted gross or payout with a comma: refused', (t) => {
  const width = parseCsv(EVENTBRITE)[0].length;
  t.equal(width, 17, 'the header has 17 cells');
  // An order row ends in the four empty payout columns.
  refusesWidth(
    t,
    parse('eventbrite', edit(EVENTBRITE, ',60.00,4.98,', ',1,060.00,4.98,')),
    'eventbrite',
    [[2, 17, 18]]
  );
  refusesWidth(
    t,
    parse('eventbrite', edit(EVENTBRITE, ',50.00,Paid', ',1,050.00,Paid')),
    'eventbrite',
    [[5, 17, 18]]
  );
  t.end();
});

test('eventbrite: a quoted gross and a wide totals row still read', (t) => {
  const quoted = parse(
    'eventbrite',
    edit(EVENTBRITE, ',50.00,Paid', ',"1,050.00",Paid')
  );
  t.notOk('error' in quoted, `quoted: read ${errorOf(quoted)}`);
  if (!('error' in quoted))
    t.equal(
      quoted.lines.find((l) => l.row === 5)?.amount,
      '-1050.00',
      'the whole payout, out of Eventbrite'
    );
  const totals = `${EVENTBRITE.trimEnd()}\nTotal,,,,,,USD,60.00,,,,,,,,,,,signed off (synthetic)\n`;
  t.notOk(
    'error' in parse('eventbrite', totals),
    'a totals row with no order or payout: skipped as before'
  );
  t.end();
});

test('setup: United States company, a PayPal account', async () => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Example Workshops Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc('Account', {
      name: 'PayPal',
      parentAccount: 'Bank Accounts',
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Payment App Fees',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
});

test('import_bank_statement with layout paypal refuses the file and imports nothing', async (t) => {
  const before = await fyo.db.count('BankStatementLine');
  try {
    await invokeAgentTool(fyo, 'import_bank_statement', {
      idempotencyKey: 'width-141-bg1',
      agentId: 'bank-agent',
      reason: 'payment app width test',
      account: 'PayPal',
      layout: 'paypal',
      feeAccount: 'Payment App Fees',
      content: edit(PAYPAL, '"USD","60.00","-2.39"', '"USD",2,345.67,"-2.39"'),
    });
    t.fail('imported');
  } catch (e) {
    const err = e as Any;
    t.equal(err.code, 'VALIDATION_ERROR');
    t.equal(err.details?.field, 'content');
    t.ok(
      String(err.message).includes('row 2: expected 19 cells, found 20'),
      `the line and counts: ${String(err.message)}`
    );
  }
  t.equal(await fyo.db.count('BankStatementLine'), before, 'nothing imported');
});

test('cleanup', async () => {
  await fyo.close();
});
