/**
 * #92: import_bank_statement layouts for PayPal, Venmo and Eventbrite
 * (gross, fee, net, payouts), and the Zelle party for suggest_matches, in a
 * United States company. All data is synthetic (shared rule 9): the files in
 * fixtures/payment-apps carry made-up names, ids and amounts under the
 * services' documented column headers.
 */
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseCsv } from 'models/bank/csv';
import {
  parseAppDate,
  parsePaymentApp,
  parsePaypal,
  zelleCounterparty,
} from '../imports/paymentApps';
import { invokeAgentTool } from '../invoke';

const fyo = getTestFyo();
const read = (name: string) =>
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'payment-apps', name),
    'utf8'
  );
const PAYPAL = read('paypal-synthetic.csv');
const PAYPAL_FX = read('paypal-fx-synthetic.csv');
const PAYPAL_FOREIGN = read('paypal-foreign-synthetic.csv');
const VENMO = read('venmo-synthetic.csv');
const EVENTBRITE = read('eventbrite-synthetic.csv');
const who = { agentId: 'bank-agent', reason: 'payment app import test' };
let seq = 0;
const k = (label: string) => `apps-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
async function tool(
  name: string,
  input: Record<string, unknown>
): Promise<Any> {
  return (
    await invokeAgentTool(fyo, name, {
      ...(name.startsWith('import') ? { idempotencyKey: k(name), ...who } : {}),
      ...input,
    })
  ).result;
}
async function refusal(
  name: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await tool(name, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}
async function linesOf(account: string): Promise<Any[]> {
  return (await tool('list_unreconciled_bank_lines', { account })).lines;
}
const KIND_ORDER = ['Gross', 'Transfer', 'Fee'];
/**
 * Lines as [kind, amount, reference, counterAccount], in the export's order:
 * by date and reference, then gross/transfer before fees, the fees by amount
 * (lines of one row share a date; their own order is their hash's).
 */
const pick = (lines: Any[]) =>
  [...lines]
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        String(a.reference).localeCompare(String(b.reference)) ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        Math.abs(Number(b.amount)) - Math.abs(Number(a.amount))
    )
    .map((l) => [l.kind, l.amount, l.reference, l.counterAccount ?? null]);

async function account(
  name: string,
  parentAccount: string,
  accountType: string
) {
  const rootType = await fyo.getValue('Account', parentAccount, 'rootType');
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType,
      isGroup: false,
      accountType,
    })
    .sync();
}

test('payment app amounts keep spaces until grouping is checked', (t) => {
  for (const [layout, content, line] of [
    ['paypal', PAYPAL, 2],
    ['venmo', VENMO, 5],
    ['eventbrite', EVENTBRITE, 2],
  ] as const) {
    const grid = parseCsv(content.replace('60.00', '6 0.00'));
    const result = parsePaymentApp(layout, grid, {
      currency: 'USD',
      decimals: 2,
    });
    t.ok(
      'error' in result && result.error.includes('row ' + line + ':'),
      layout
    );
  }
  t.end();
});

test('setup: United States company, app and bank accounts', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Example Workshops Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await account('PayPal', 'Bank Accounts', 'Bank');
  await account('PayPal Two', 'Bank Accounts', 'Bank');
  await account('PayPal Three', 'Bank Accounts', 'Bank');
  await account('PayPal Four', 'Bank Accounts', 'Bank');
  await account('Venmo', 'Bank Accounts', 'Bank');
  await account('Eventbrite', 'Bank Accounts', 'Bank');
  await account('Checking', 'Bank Accounts', 'Bank');
  await account('Payment App Fees', 'Indirect Expenses', '');
  await account('Fee Tax', 'Indirect Expenses', '');
  t.equal(fyo.singles.SystemSettings?.currency, 'USD');
});

// v2 (agent-dev reading P1): the statement's opening and closing come from
// the oldest and newest rows, whichever way the export lists them, also when
// every row is on one day. Opening 100.00; +10.00 at 09:00, +20.00 at 15:00.
const HEAD =
  '"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID","Balance"';
const row = (
  date: string,
  time: string,
  id: string,
  net: string,
  balance: string
) =>
  `"${date}","${time}","PST","Example Customer","Express Checkout Payment","Completed","USD","${net}","0.00","${net}","${id}","${balance}"`;
function balancesOf(lines: string[]) {
  const r = parsePaypal(parseCsv([HEAD, ...lines].join('\n')), {
    currency: 'USD',
    decimals: 2,
  });
  if ('error' in r) throw new Error(r.error);
  return [r.openingBalance, r.closingBalance, r.balanceNote];
}
test('paypal balances: oldest first or newest first, one day or several', (t) => {
  const a = row(
    '01/05/2026',
    '09:00:00',
    '5EE00000000000001',
    '10.00',
    '110.00'
  );
  const b = row(
    '01/05/2026',
    '15:00:00',
    '5EE00000000000002',
    '20.00',
    '130.00'
  );
  const c = row(
    '01/06/2026',
    '08:00:00',
    '5EE00000000000003',
    '-5.00',
    '125.00'
  );
  t.deepEqual(
    balancesOf([a, b]),
    ['100.00', '130.00', null],
    'one day, oldest first'
  );
  t.deepEqual(
    balancesOf([b, a]),
    ['100.00', '130.00', null],
    'one day, newest first'
  );
  t.deepEqual(
    balancesOf([a, b, c]),
    ['100.00', '125.00', null],
    'several days, oldest first'
  );
  t.deepEqual(
    balancesOf([c, b, a]),
    ['100.00', '125.00', null],
    'several days, newest first'
  );
  const noTime = (line: string) => line.replace(/"\d\d:\d\d:\d\d"/, '""');
  t.deepEqual(
    balancesOf([noTime(b), noTime(a)]),
    ['100.00', '130.00', null],
    'one day, newest first, no times: the running balance tells the order'
  );
  const odd = row(
    '01/05/2026',
    '09:00:00',
    '5EE00000000000004',
    '20.00',
    '999.00'
  );
  const [open, close, note] = balancesOf([noTime(odd), noTime(a)]);
  t.deepEqual(
    [open, close, typeof note],
    [null, null, 'string'],
    'neither the balances nor the times tell the order: no balances, and a note says why'
  );
  t.end();
});

test('dates and Zelle names', (t) => {
  t.deepEqual(
    [
      parseAppDate('01/05/2026', 'MM/DD/YYYY'),
      parseAppDate('05/01/2026', 'DD/MM/YYYY'),
      parseAppDate('2026-02-03T15:04:05', 'MM/DD/YYYY'),
      parseAppDate('Mar 1, 2026', 'MM/DD/YYYY'),
      parseAppDate('13/01/2026', 'MM/DD/YYYY'),
    ],
    ['2026-01-05', '2026-01-05', '2026-02-03', '2026-03-01', null]
  );
  t.deepEqual(
    [
      'Zelle payment from Example Customer D Conf# ab12cd34',
      'ZELLE TO EXAMPLE SUPPLIER E ON 01/13 REF # PP0X1Y2Z',
      'Zelle Transfer Conf# 7h3k9q; Example Customer F',
      'Zelle payment to Example Supplier E JPM99x1a2b',
      'Zelle credit from Example Customer G 1234567',
      'ACH deposit Example Payroll',
    ].map(zelleCounterparty),
    [
      'Example Customer D',
      'EXAMPLE SUPPLIER E',
      'Example Customer F',
      'Example Supplier E',
      'Example Customer G',
      null,
    ],
    'the counterparty patterns US banks use'
  );
  t.end();
});

test('paypal: the issue example, a refund, pending/denied/memo rows, a payout', async (t) => {
  const noFee = await refusal('import_bank_statement', {
    account: 'PayPal',
    layout: 'paypal',
    content: PAYPAL,
  });
  t.deepEqual(
    [noFee.code, noFee.details?.field],
    ['VALIDATION_ERROR', 'feeAccount'],
    'fees and no fee account: refused, naming feeAccount'
  );
  t.equal((await linesOf('PayPal')).length, 0, 'nothing imported');

  const dry = await tool('import_bank_statement', {
    account: 'PayPal',
    layout: 'paypal',
    content: PAYPAL,
    feeAccount: 'Payment App Fees',
    transferAccount: 'Checking',
    dryRun: true,
  });
  t.equal(dry.dryRun, true);
  t.equal((await linesOf('PayPal')).length, 0, 'dryRun imports nothing');

  const r = await tool('import_bank_statement', {
    account: 'PayPal',
    layout: 'paypal',
    content: PAYPAL,
    feeAccount: 'Payment App Fees',
    transferAccount: 'Checking',
  });
  t.deepEqual(
    [
      r.created,
      r.rows.imported,
      r.rows.skipped.pending,
      r.rows.skipped.denied,
      r.rows.skipped.memo,
      r.rows.skipped.held,
    ],
    [5, 3, [3], [5], [6], []],
    'three rows imported as five lines; pending, denied and memo rows counted by row'
  );
  t.deepEqual(r.totals, {
    gross: '40.00',
    fees: '-1.80',
    transfers: '-500.00',
    net: '-461.80',
  });
  t.deepEqual(
    [r.openingBalance, r.closingBalance],
    ['500.00', '38.20'],
    "balances from PayPal's Balance column"
  );
  t.deepEqual(
    [r.feeAccount, r.feeAccountSource, r.transferAccount],
    ['Payment App Fees', 'given', 'Checking']
  );
  t.equal(r.postedToLedger, false);
  const lines = await linesOf('PayPal');
  t.deepEqual(
    pick(lines),
    [
      ['Gross', '60.00', '1AA00000000000001', null],
      ['Fee', '-2.39', '1AA00000000000001', 'Payment App Fees'],
      ['Gross', '-20.00', '1AA00000000000003', null],
      ['Fee', '0.59', '1AA00000000000003', 'Payment App Fees'],
      ['Transfer', '-500.00', '1AA00000000000006', 'Checking'],
    ],
    'the example: 60.00 gross and 2.39 fee, 57.61 on PayPal; the refund with its sign and the fee returned; the payout a transfer'
  );
  const byRef = (ref: string, kind: string) =>
    lines.find((l) => l.reference === ref && l.kind === kind);
  t.equal(
    byRef('1AA00000000000001', 'Gross').counterparty,
    'Example Customer A',
    'the name in the export'
  );

  // The example's fee line drafts to the fee account without `account`.
  const fee = await tool('create_draft_from_bank_line', {
    idempotencyKey: k('fee'),
    ...who,
    line: byRef('1AA00000000000001', 'Fee').name,
    type: 'JournalEntry',
  });
  const rows = fee.draft.accounts ?? fee.draft.rows ?? fee.draft.lines;
  t.ok(
    JSON.stringify(rows).includes('Payment App Fees'),
    'the fee draft books 2.39 to the fee account'
  );

  // Re-import: every row is already there.
  const again = await tool('import_bank_statement', {
    account: 'PayPal',
    layout: 'paypal',
    content: PAYPAL,
  });
  t.deepEqual(
    [again.created, again.rows.duplicateRows, again.feeAccountSource],
    [0, [2, 4, 7], 'remembered'],
    'nothing doubled; the rows counted as duplicates; the fee account remembered'
  );
  t.equal((await linesOf('PayPal')).length, 5);
});

test('paypal: another currency', async (t) => {
  const foreign = await refusal('import_bank_statement', {
    account: 'PayPal Two',
    layout: 'paypal',
    content: PAYPAL_FOREIGN,
    feeAccount: 'Payment App Fees',
  });
  t.deepEqual(
    [
      foreign.code,
      foreign.details?.field,
      foreign.details?.bankCode,
      foreign.details?.rows,
    ],
    ['VALIDATION_ERROR', 'content', 'BANK_CURRENCY_MISMATCH', [3, 4]],
    'GBP rows without conversion rows: refused with their row numbers'
  );
  t.equal((await linesOf('PayPal Two')).length, 0, 'nothing imported');

  const fx = await tool('import_bank_statement', {
    account: 'PayPal Two',
    layout: 'paypal',
    content: PAYPAL_FX,
  });
  t.deepEqual(
    fx.converted,
    [
      {
        row: 2,
        transactionId: '2BB00000000000001',
        from: 'EUR 48.00',
        to: 'USD 51.84',
        rate: '1.080000',
      },
    ],
    "converted at the export's own figures, and said so"
  );
  t.equal(
    fx.feeAccountSource,
    'remembered',
    'the paypal fee account is remembered across accounts'
  );
  t.deepEqual(
    pick(await linesOf('PayPal Two')).map((l) => l.slice(0, 2)),
    [
      ['Gross', '54.00'],
      ['Fee', '-2.16'],
    ],
    'gross at the rate; the movement is exactly the conversion (51.84)'
  );
});

// v3 (agent-dev N1): an overlapping re-export makes a statement of its new
// rows only, so its balances are the ones around those rows. Opening 140.00;
// -40.00 on 02/01, +10.00 and +20.00 on 02/02, +5.00 on 02/03.
test('paypal: an overlapping re-export takes the balances around its new rows', async (t) => {
  const z = row(
    '02/01/2026',
    '09:00:00',
    '3CC00000000000000',
    '-40.00',
    '100.00'
  );
  const a = row(
    '02/02/2026',
    '09:00:00',
    '3CC00000000000001',
    '10.00',
    '110.00'
  );
  const b = row(
    '02/02/2026',
    '12:00:00',
    '3CC00000000000002',
    '20.00',
    '130.00'
  );
  const c = row(
    '02/03/2026',
    '09:00:00',
    '3CC00000000000003',
    '5.00',
    '135.00'
  );
  const load = (account: string, rows: string[]) =>
    tool('import_bank_statement', {
      account,
      layout: 'paypal',
      content: [HEAD, ...rows].join('\n'),
    });
  const stored = async (statement: string) => {
    const s = (await fyo.db.get('BankStatement', statement, [
      'openingBalance',
      'closingBalance',
      'hasBalances',
    ])) as Any;
    const money = (v: Any) =>
      (v && typeof v === 'object' ? v : fyo.pesa(v ?? 0)).round(2);
    return [money(s.openingBalance), money(s.closingBalance), !!s.hasBalances];
  };
  const shape = (r: Any) => [
    r.created,
    r.rows.duplicateRows,
    r.openingBalance,
    r.closingBalance,
    r.balanceNote,
  ];

  const first = await load('PayPal Three', [a, b]);
  t.deepEqual(
    shape(first),
    [2, [], '100.00', '130.00', null],
    'the first file'
  );

  const later = await load('PayPal Three', [a, b, c]);
  t.deepEqual(
    shape(later),
    [1, [2, 3], '130.00', '135.00', null],
    "newer rows added: the statement runs 130.00 to 135.00, not from the file's 100.00"
  );
  t.deepEqual(
    await stored(later.statement),
    ['130.00', '135.00', true],
    'stored so'
  );

  const earlier = await load('PayPal Three', [c, b, a, z]);
  t.deepEqual(
    shape(earlier),
    [1, [2, 3, 4], '140.00', '100.00', null],
    "an older row added, newest first: 140.00 to 100.00, not to the file's 135.00"
  );
  t.deepEqual(await stored(earlier.statement), ['140.00', '100.00', true]);

  await load('PayPal Four', [b]);
  const gap = await load('PayPal Four', [a, b, c]);
  t.deepEqual(
    shape(gap).slice(0, 4),
    [2, [3], null, null],
    'new rows on both sides of an imported one: no balances'
  );
  t.match(
    gap.balanceNote,
    /rows 3 were imported before/,
    'and the note says why'
  );
  t.deepEqual(await stored(gap.statement), ['0.00', '0.00', false]);
});

test('venmo: business statement', async (t) => {
  const r = await tool('import_bank_statement', {
    account: 'Venmo',
    layout: 'venmo',
    content: VENMO,
    feeAccount: 'Payment App Fees',
    transferAccount: 'Checking',
  });
  t.deepEqual(
    [
      r.rows.imported,
      r.rows.skipped.pending,
      r.rows.skipped.notBalance,
      r.feeAccountSource,
    ],
    [3, [8], [7], 'given'],
    'a pending row and a card-funded payment are not imported'
  );
  t.deepEqual([r.openingBalance, r.closingBalance], ['100.00', '47.61']);
  t.deepEqual(
    pick(await linesOf('Venmo')).map((l) => l.slice(0, 2)),
    [
      ['Gross', '60.00'],
      ['Fee', '-2.39'],
      ['Gross', '-10.00'],
      ['Transfer', '-98.25'],
      ['Fee', '-1.75'],
    ],
    'the instant transfer: 98.25 reaches the bank, 1.75 fee'
  );
  t.deepEqual(r.totals.net, '-52.39', '100.00 + net = 47.61');

  // Task 92 v3 S4 (verifier v3 note 1): an overlapping re-export, the same
  // file with one newer row. Venmo gives no balance per row, so the new
  // statement takes no balances, and the note says why.
  const rows = VENMO.split('\n');
  const end = rows.findIndex((l) => l.startsWith(',,,,,,,,,,,,,,,,,,$47.61'));
  const again = await tool('import_bank_statement', {
    account: 'Venmo',
    layout: 'venmo',
    content: [
      ...rows.slice(0, end),
      ',4000000000000000006,2026-02-08T09:00:00,Payment,Complete,Workshop seat,Example Customer F,Example Business,+ $20.00,,,- $0.88,+ $19.12,,,,Venmo balance,,,,Venmo,,',
      ...rows.slice(end),
    ].join('\n'),
  });
  t.deepEqual(
    [
      again.created,
      again.rows.imported,
      again.rows.duplicateRows,
      again.feeAccountSource,
      again.openingBalance,
      again.closingBalance,
    ],
    [2, 1, [5, 6, 9], 'remembered', null, null],
    'the new row only (gross and fee); the three imported rows counted as duplicates; no balances'
  );
  t.match(
    again.balanceNote,
    /rows 5, 6, 9 were imported before/,
    'the note names the rows imported before'
  );
  const stored = (await fyo.db.get('BankStatement', again.statement, [
    'hasBalances',
  ])) as Any;
  t.equal(!!stored.hasBalances, false, 'stored without balances');
  t.deepEqual(
    pick(await linesOf('Venmo'))
      .map((l) => l.slice(0, 2))
      .slice(-2),
    [
      ['Gross', '20.00'],
      ['Fee', '-0.88'],
    ],
    'the new row: 20.00 gross, 0.88 fee'
  );
});

test('eventbrite: orders, both fees, tax on fees, payout, reserve', async (t) => {
  const r = await tool('import_bank_statement', {
    account: 'Eventbrite',
    layout: 'eventbrite',
    content: EVENTBRITE,
    feeAccount: 'Payment App Fees',
    feeTaxAccount: 'Fee Tax',
    transferAccount: 'Checking',
  });
  t.deepEqual(
    [r.rows.imported, r.rows.skipped.pending, r.reserveHeld, r.feeTaxAccount],
    [4, [6], '2.73', 'Fee Tax'],
    'the scheduled payout is pending; 2.73 stays on the account'
  );
  const lines = pick(await linesOf('Eventbrite'));
  t.deepEqual(
    lines.slice(0, 4),
    [
      ['Gross', '60.00', '9000000001', null],
      ['Fee', '-4.98', '9000000001', 'Payment App Fees'],
      ['Fee', '-1.89', '9000000001', 'Payment App Fees'],
      ['Fee', '-0.40', '9000000001', 'Fee Tax'],
    ],
    'gross, Eventbrite service fee, processing fee, tax on fees: each its own line'
  );
  t.deepEqual(
    lines[lines.length - 1],
    ['Transfer', '-50.00', '5000000001', 'Checking'],
    'the payout'
  );
  t.equal(r.totals.net, '2.73');

  // v3 (agent-dev N2): the tax on fees went to Fee Tax. Made the newest fee
  // line (lines of one import share their created time), the fee account
  // remembered is still the fee account.
  const tax = (await linesOf('Eventbrite')).find(
    (l: Any) => l.counterAccount === 'Fee Tax'
  );
  await fyo.db.update('BankStatementLine', {
    name: tax.name,
    created: new Date('2099-01-01T00:00:00Z'),
  });
  const again = await tool('import_bank_statement', {
    account: 'Eventbrite',
    layout: 'eventbrite',
    content: EVENTBRITE,
    dryRun: true,
  });
  t.deepEqual(
    [again.feeAccount, again.feeAccountSource],
    ['Payment App Fees', 'remembered'],
    'remembered: the fee account, not the tax-on-fees account'
  );
});

test('zelle: the counterparty feeds suggest_matches', async (t) => {
  await fyo.doc
    .getNewDoc('Party', { name: 'Example Customer D', role: 'Customer' })
    .sync();
  await tool('import_bank_statement', {
    account: 'Checking',
    content:
      'date,amount,description\n2026-01-12,75.00,Zelle payment from Example Customer D Conf# ab12cd34\n',
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
  const [line] = (await linesOf('Checking')).filter(
    (l: Any) => l.amount === '75.00'
  );
  const s = await tool('suggest_matches', { line: line.name });
  t.deepEqual(
    [s.counterparty, s.partyMatch, s.suggestedDraft],
    [
      'Example Customer D',
      'Example Customer D',
      { type: 'Payment', party: 'Example Customer D' },
    ]
  );

  // v3 (agent-dev N3): the party is looked up by the name's longest word
  // first; a name that differs only by accents still matches.
  await fyo.doc
    .getNewDoc('Party', { name: 'José García-López', role: 'Customer' })
    .sync();
  await tool('import_bank_statement', {
    account: 'Checking',
    content:
      'date,amount,description\n2026-01-13,42.00,Zelle payment from JOSE GARCIA LOPEZ Conf# ab12cd36\n2026-01-13,43.00,Zelle payment from Example Customer Zed Conf# ab12cd35\n',
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
  const byAmount = async (amount: string) =>
    (await linesOf('Checking')).find((l: Any) => l.amount === amount);
  const accented = await tool('suggest_matches', {
    line: (await byAmount('42.00')).name,
  });
  t.deepEqual(
    [accented.counterparty, accented.partyMatch],
    ['JOSE GARCIA LOPEZ', 'José García-López'],
    'case, accents and the hyphen ignored'
  );
  const none = await tool('suggest_matches', {
    line: (await byAmount('43.00')).name,
  });
  t.deepEqual(
    [none.counterparty, none.partyMatch, none.suggestedDraft],
    ['Example Customer Zed', null, null],
    'no party of that name: none'
  );
});

test('cleanup: United States', async () => {
  await fyo.close();
});
