/**
 * Issue 239 round 1: get_cash_bridge, from profit to the change in cash
 * (spec 05, 4.4; acceptance checks 1, 2, 3, 11, 13 and 14).
 *
 * Company A (Vietnam, VND, Circular 133), the spec's 6.1 in millions: an
 * Opening Entry dated 2026-10-31 (bank 300; customers K 150, L 120, M 80,
 * N 50; goods 250; equipment 300 less 60 depreciated; supplier G 300;
 * October's output VAT 8; capital 700; retained earnings 182), then
 * November: four sales (K 330, L 198, M 66, N 66 with 10% VAT) shipped at
 * cost 420; receipts K 260, L 153, M 81 (66 on its invoice, 15 of its
 * opening balance by a journal entry), N 56; goods bought from G 500 + VAT
 * 50, 480 paid; rent 20 (no VAT) billed and paid; salaries 60 accrued and
 * paid; depreciation 5; a used van bought from a person by a journal entry,
 * Dr 211 / Cr 112 200; a bank loan 150; October's VAT 8 paid; VAT set off
 * 50. Profit 95; cash 300 → 232.
 *
 * Beyond 6.1, and why it moves nothing else: the opening's goods are
 * received item by item on its day (25 of Z at 10) and taken out of the
 * opening once (create_draft_opening_stock_offset, issue 116), so 1561
 * holds 250 and the stock ledger the same; both are dated 2026-10-31,
 * before November, and 3381 nets to 0.
 *
 * A99: the same books on Circular 99. AH: a household (no B03 form). B3
 * (United States): a book-start Opening Entry inside November that brings
 * in 3,000 of cash and 2,000 of sales, a cash sale of 5,000, and a deposit
 * of 1,000 paid into a new account with no account type (so no rule
 * classifies it), on a file database for the HTTP check.
 *
 * The spec's §10 answers pinned here: the van is on B03 line 21 (cashLines
 * matches an entry's cash to the asset first); a typeless leaf under the
 * US chart's asset root is unclassified; B03-DN reads a single month on
 * Circular 99. All names and figures are made up (shared rule 9).
 */
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { BridgeStep, bridgeSentence, bridgeSteps } from '../finance/bridge';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-cash-bridge-239-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const M = 1e6;
const m = (n: number) => `${n * M}.00`;
const NOV = { fromDate: '2026-11-01', toDate: '2026-11-30' };

const opened: Fyo[] = [];

function books(fyo: Fyo, tag: string) {
  let seq = 0;
  const call = (tool: string, input: Record<string, unknown>) =>
    invokeAgentTool(fyo, tool, input);
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await call(tool, input)).result as Any;
  /** The error of a refused call, or null when it answered. */
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await call(tool, input);
      return null;
    } catch (e) {
      return e as Any;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `bridge-239-${tag}-${++seq}`,
      agentId: 'bridge-239',
      reason: 'issue 239 test',
      ...input,
    });
  const post = async (schemaName: string, name: string) => {
    const req = await write('request_batch_approval', {
      documents: [{ schemaName, name }],
    });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt ?? out));
  };
  const named = async (accountNumber: string) => {
    const [a] = await fyo.db.getAll('Account', {
      fields: ['name'],
      filters: { accountNumber },
    });
    if (!a) throw new Error(`no account ${accountNumber}`);
    return String(a.name);
  };
  type Line = [string, number, Record<string, unknown>?];
  /** A journal entry, a line per [account, amount (+ debit)], × `unit`. */
  const je = async (
    date: string,
    lines: Line[],
    entryType?: string,
    unit = M
  ) => {
    const d = await write('create_draft_journal_entry', {
      date,
      ...(entryType ? { entryType } : {}),
      lines: lines.map(([account, n, more]) => ({
        account,
        [n > 0 ? 'debit' : 'credit']: String(Math.abs(n) * unit),
        ...more,
      })),
    });
    await post('JournalEntry', d.name);
    return d.name as string;
  };
  return { fyo, read, write, refusal, post, named, je };
}
type Books = ReturnType<typeof books>;

async function vietnam(type: string, name: string): Promise<Books> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: name,
    currency: 'VND',
    organizationType: type,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  return books(fyo, type);
}

/** The spec's 6.1, on Circular 133 or 99. */
async function companyA(h: Books, t99: boolean) {
  const { fyo, write, post, named, je } = h;
  const expense = await named(t99 ? '6427' : '6422');
  for (const [name, account] of [
    ['VAT 10% bán mẫu', '33311'],
    ['VAT 10% mua mẫu', '1331'],
    ['Không thuế mẫu', '1331'],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [
          {
            account: await named(account),
            rate: name.startsWith('VAT') ? 10 : 0,
          },
        ],
      })
      .sync();
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  for (const name of ['Khách K', 'Khách L', 'Khách M', 'Khách N'])
    await write('create_party', { name, role: 'Customer' });
  for (const name of ['NCC G', 'Chủ nhà H'])
    await write('create_party', { name, role: 'Supplier' });
  for (const name of ['Hàng X', 'Hàng Z'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: await named('5111'),
      tax: null,
      trackItem: true,
    });
  await write('create_item', {
    name: 'Thuê nhà',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: await named('5111'),
    expenseAccount: expense,
    tax: null,
  });
  const asset = t99 ? '211' : '2111';
  await je(
    '2026-10-31',
    [
      ['1121', 300],
      ['131', 150, { party: 'Khách K' }],
      ['131', 120, { party: 'Khách L' }],
      ['131', 80, { party: 'Khách M' }],
      ['131', 50, { party: 'Khách N' }],
      ['1561', 250],
      [asset, 300],
      ['2141', -60],
      ['331', -300, { party: 'NCC G' }],
      ['33311', -8],
      [t99 ? '41111' : '4111', -700],
      ['4211', -182],
    ],
    'Opening Entry'
  );
  const mr = await write('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-10-31',
    items: [
      {
        item: 'Hàng Z',
        quantity: '25',
        toLocation: 'Stores',
        rate: String(10 * M),
      },
    ],
  });
  await post('StockMovement', mr.name);
  const off = await write('create_draft_opening_stock_offset', {});
  await post('JournalEntry', off.name);

  const goods = [
    { item: 'Hàng X', quantity: 70, rate: String(7 * M) },
    { item: 'Hàng Z', quantity: 1, rate: String(10 * M) },
  ];
  const bill = await write('create_draft_purchase_invoice', {
    party: 'NCC G',
    date: '2026-11-02',
    items: goods.map((g) => ({ ...g, tax: 'VAT 10% mua mẫu' })),
  });
  await post('PurchaseInvoice', bill.name);
  const receipt = await write('create_draft_purchase_receipt', {
    party: 'NCC G',
    date: '2026-11-02',
    items: goods.map((g) => ({ ...g, location: 'Stores' })),
  });
  await post('PurchaseReceipt', receipt.name);
  const sales: Record<string, string> = {};
  for (const [party, quantity, date] of [
    ['Khách K', 30, '2026-11-05'],
    ['Khách L', 18, '2026-11-06'],
    ['Khách M', 6, '2026-11-07'],
    ['Khách N', 6, '2026-11-08'],
  ] as const) {
    const sale = await write('create_draft_sales_invoice', {
      party,
      date,
      items: [
        {
          item: 'Hàng X',
          quantity,
          rate: String(10 * M),
          tax: 'VAT 10% bán mẫu',
        },
      ],
    });
    await post('SalesInvoice', sale.name);
    sales[party] = sale.name;
    const shipment = await write('create_draft_shipment', {
      party,
      date,
      items: [{ item: 'Hàng X', quantity, location: 'Stores' }],
    });
    await post('Shipment', shipment.name);
  }
  let ref = 0;
  const pay = async (
    invoiceType: string,
    invoice: string,
    n: number,
    date: string
  ) => {
    const p = await write('create_draft_payment', {
      invoiceType,
      invoice,
      amount: String(n * M),
      date,
      cashAccount: await named('1121'),
      paymentMethod: 'Bank',
      referenceId: `UNC-239-${++ref}`,
      clearanceDate: date,
    });
    await post('Payment', p.payment.name);
  };
  const rent = await write('create_draft_purchase_invoice', {
    party: 'Chủ nhà H',
    date: '2026-11-01',
    items: [
      {
        item: 'Thuê nhà',
        quantity: 1,
        rate: String(20 * M),
        tax: 'Không thuế mẫu',
      },
    ],
  });
  await post('PurchaseInvoice', rent.name);
  await pay('PurchaseInvoice', rent.name, 20, '2026-11-01');
  await je('2026-11-10', [
    ['1121', 150],
    ['3411', -150],
  ]);
  // The van: bought from a person, no bill; the contract is its source.
  await je('2026-11-15', [
    [asset, 200],
    ['1121', -200],
  ]);
  await pay('SalesInvoice', sales['Khách K'], 260, '2026-11-20');
  await je('2026-11-20', [
    ['33311', 8],
    ['1121', -8],
  ]);
  await pay('SalesInvoice', sales['Khách L'], 153, '2026-11-21');
  await pay('SalesInvoice', sales['Khách M'], 66, '2026-11-22');
  await je('2026-11-22', [
    ['1121', 15],
    ['131', -15, { party: 'Khách M' }],
  ]);
  await pay('SalesInvoice', sales['Khách N'], 56, '2026-11-23');
  await pay('PurchaseInvoice', bill.name, 480, '2026-11-24');
  await je('2026-11-30', [
    [expense, 60],
    ['3341', -60],
  ]);
  await je('2026-11-30', [
    ['3341', 60],
    ['1121', -60],
  ]);
  await je('2026-11-30', [
    [expense, 5],
    ['2141', -5],
  ]);
  await je('2026-11-30', [
    ['33311', 50],
    ['1331', -50],
  ]);
}

/** Every table's row count (singles are values, not rows). */
async function rowCounts(fyo: Fyo) {
  const out: Record<string, number> = {};
  for (const [name, schema] of Object.entries(fyo.schemaMap))
    if (schema && !schema.isSingle) out[name] = await fyo.db.count(name);
  return out;
}

/** A bridge as compared across charts: its figures, not account names. */
const shape = (b: Any) => ({
  start: b.start,
  end: b.end,
  cash: b.cash,
  ties: b.ties,
  steps: b.steps.map((x: Any) => [
    x.kind,
    x.section,
    x.line,
    x.label,
    x.amount,
    x.accounts.map((a: Any) => a.amount),
  ]),
  sentence: b.sentence,
});

/**
 * Lead (12-19): each figure an owner sentence says, grouped as its
 * language groups it, is an amount the same answer gives as typed (sign
 * aside). Every `sentence` in the answer ({ en, vi, parts }) is read; the
 * labels its parts give (an account, a party, a document) are names, not
 * figures, so they are taken out of its words first.
 */
function untypedFigures(b: Any): { said: number; untyped: string[] } {
  const typed = new Set<string>();
  const sentences: Any[] = [];
  const norm = (v: string) => {
    const [int, frac = ''] = v.replace(/^[-+−]/, '').split('.');
    const f = frac.replace(/0+$/, '');
    return `${int}${f ? `.${f}` : ''}`;
  };
  const walk = (key: string, value: unknown) => {
    if (
      key === 'sentence' &&
      value &&
      typeof (value as Any).en === 'string' &&
      typeof (value as Any).vi === 'string'
    ) {
      sentences.push(value);
      walk('parts', (value as Any).parts);
      return;
    }
    if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value))
      typed.add(norm(value));
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(k, v);
  };
  walk('', b);
  const all: string[][] = [];
  for (const x of sentences) {
    const names: string[] = [];
    // v49 S4-2: only the names its parts give (label, party), never any
    // other text a part might hold.
    const collect = (v: unknown, key = '') => {
      if (typeof v === 'string') {
        if (key === 'label' || key === 'party') names.push(v);
      } else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) collect(x, k);
    };
    collect(x.parts);
    const strip = (words: string) =>
      names
        .sort((p, q) => q.length - p.length)
        .reduce((w, n) => w.split(n).join(' '), words);
    all.push(
      ...(strip(x.en).match(/\d{1,3}(,\d{3})*(\.\d+)?/g) ?? []).map(
        (y: string) => [y, y.replace(/,/g, '')]
      ),
      ...(strip(x.vi).match(/\d{1,3}(\.\d{3})*(,\d+)?/g) ?? []).map(
        (y: string) => [y, y.replace(/\./g, '').replace(',', '.')]
      )
    );
  }
  return {
    said: all.length,
    untyped: all
      .filter(([, plain]) => !typed.has(norm(plain)))
      .map(([said]) => said),
  };
}

const SENTENCE_EN =
  'Profit was 95,000,000, but cash fell 68,000,000: equipment bought 200,000,000; loans brought in 150,000,000; customers owe 110,000,000 more; stock rose 80,000,000; other steps together +77,000,000.';
const SENTENCE_VI =
  'Lợi nhuận 95.000.000, nhưng tiền giảm 68.000.000: mua tài sản cố định 200.000.000; vay thêm 150.000.000; khách hàng nợ thêm 110.000.000; hàng tồn kho tăng 80.000.000; các bước khác cộng lại +77.000.000.';

let A: Books;
let A99: Books;

test('setup: companies A (Circular 133) and A99 (Circular 99)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  A = await vietnam('tt133', 'Công ty Cầu Tiền Mẫu');
  await companyA(A, false);
  A99 = await vietnam('tt99', 'Công ty Cầu Tiền Chín Chín Mẫu');
  await companyA(A99, true);
  t.pass('both companies hold 6.1');
});

test("A's balance sheets balance, as the spec re-adds them", async (t) => {
  const bs = async (date: string) => {
    const b = await A.read('get_balance_sheet', { date });
    return [b.asset.total, b.liability.total, b.equity.total, b.balanced].map(
      (v: Any) => (typeof v === 'boolean' ? v : Number(v) / M)
    );
  };
  t.deepEqual(
    await bs('2026-11-30'),
    [1507, 530, 977, true],
    'closing: assets 1,507 = payables 370 + VAT 10 + loan 150 + capital 700 + retained 277'
  );
  t.deepEqual(
    await bs('2026-10-31'),
    [1190, 308, 882, true],
    'opening: 1,190 = 1,190'
  );
});

test('check 1: the bridge is the statement, step by step (A)', async (t) => {
  const before = await rowCounts(A.fyo);
  const b = await A.read('get_cash_bridge', NOV);
  const cf = await A.read('get_cash_flow_statement', {
    ...NOV,
    periodicity: 'none',
  });
  const fromStatement = (section: string, lines: Any[]) =>
    lines.map((l: Any) => ({
      kind: 'step',
      section,
      line: l.line,
      label: l.label,
      amount: l.total,
      accounts: l.accounts.map((a: Any) => ({
        account: a.account,
        label: a.label,
        amount: a.total,
      })),
    }));
  t.deepEqual(
    b.steps,
    [
      ...fromStatement('adjustments', cf.operating.adjustments),
      ...fromStatement('workingCapital', cf.operating.workingCapital),
      {
        kind: 'subtotal',
        section: 'operating',
        line: 'operating',
        label: 'Net cash from operating activities',
        amount: cf.operating.total.total,
        accounts: [],
      },
      ...fromStatement('investing', cf.investing.lines),
      ...fromStatement('financing', cf.financing.lines),
    ],
    "the steps are the statement's lines, in order, with their accounts and signs"
  );
  t.deepEqual(
    b.steps.map((x: Any) => [
      x.line,
      Number(x.amount) / M,
      x.accounts.map((a: Any) => [
        String(a.account).split(' ')[0],
        Number(a.amount) / M,
      ]),
    ]),
    [
      ['depreciation', 5, [['2141', 5]]],
      ['receivables', -110, [['131', -110]]],
      ['inventories', -80, [['1561', -80]]],
      ['payables', 70, [['331', 70]]],
      ['taxes', 2, [['33311', 2]]],
      ['operating', -18, []],
      ['fixedAssets', -200, [['2111', -200]]],
      ['borrowings', 150, [['3411', 150]]],
    ],
    "6.1's bridge, in millions: the van on fixed assets, the loan on borrowings"
  );
  t.deepEqual(
    [b.start.amount, b.end.amount],
    [m(95), m(-68)],
    'start 95,000,000, end −68,000,000'
  );
  t.deepEqual(
    [b.ties.steps, b.ties.cash, b.ties.difference],
    [true, true, '0.00'],
    'the steps add up to the end, exactly; the cash ties'
  );
  t.deepEqual(
    b.cash,
    { opening: m(300), openingBalances: null, closing: m(232) },
    'opening 300, no openingBalances line, closing 232'
  );
  t.deepEqual(
    [b.reconciles, b.tiesOut],
    [true, cf.tiesOut],
    "reconciles, as the statement's"
  );
  t.equal(b.startDiffers, null, 'no opening inside November');
  t.equal(b.sentence.en, SENTENCE_EN, "the sentence, exactly 6.1's");
  t.equal(b.sentence.vi, SENTENCE_VI, 'and in Vietnamese');
  t.deepEqual(
    untypedFigures(b),
    { said: 14, untyped: [] },
    'each of its 14 figures (7 en, 7 vi) is an amount the answer gives as typed'
  );
  t.deepEqual(
    b.sentence.parts.map((p: Any) => [p.kind, p.line ?? null, p.amount]),
    [
      ['start', null, m(95)],
      ['end', null, m(-68)],
      ['step', 'fixedAssets', m(-200)],
      ['step', 'borrowings', m(150)],
      ['step', 'receivables', m(-110)],
      ['step', 'inventories', m(-80)],
      ['rest', null, m(77)],
    ],
    'its parts: 95 − 200 + 150 − 110 − 80 + 77 = −68'
  );
  t.deepEqual(
    b.sentence.parts.map((p: Any) => p.wordKey ?? null),
    [
      null,
      null,
      'fixedAssets:-',
      'borrowings:+',
      'receivables:-',
      'inventories:-',
      null,
    ],
    'the word keys, per line and sign'
  );
  t.deepEqual(await rowCounts(A.fyo), before, 'nothing was written');
});

test('the opening inside the range: its cash on its own line (A, October and November)', async (t) => {
  const b = await A.read('get_cash_bridge', {
    fromDate: '2026-10-01',
    toDate: '2026-11-30',
  });
  t.deepEqual(
    b.cash,
    { opening: '0.00', openingBalances: m(300), closing: m(232) },
    'opening 0, openingBalances 300 (the Opening Entry of 2026-10-31), closing 232'
  );
  t.deepEqual(
    [b.start.amount, b.end.amount, b.ties.steps, b.ties.cash],
    [m(95), m(-68), true, true],
    'the same steps: the opening is no movement'
  );
  t.equal(
    b.startDiffers,
    null,
    'it brings in no income or expense: the start is the P&L figure'
  );
});

test('check 2: the b03 view (A, VN-B03-DNN)', async (t) => {
  const before = await rowCounts(A.fyo);
  const b = await A.read('get_cash_bridge', { ...NOV, view: 'b03' });
  const form = await A.read('get_statutory_form', {
    form: 'VN-B03-DNN',
    ...NOV,
  });
  const amount = (c: string) =>
    Number(b.b03.lines.find((l: Any) => l.code === c).amount) / M;
  const codes = [
    ['01', 95],
    ['02', 5],
    ['03', 5],
    ['09', -118],
    ['10', -110],
    ['11', -80],
    ['12', 72],
    ['20', -18],
    ['21', -200],
    ['30', -200],
    ['33', 150],
    ['40', 150],
    ['50', -68],
    ['60', 300],
    ['61', 0],
    ['70', 232],
  ];
  t.deepEqual(
    codes.map(([c]) => [c, amount(c as string)]),
    codes,
    "6.1's B03 codes; the van on 21 (§10 item 1), the loan on 33"
  );
  const printed = form.lines.filter((l: Any) => !l.checkOnly);
  t.deepEqual(
    b.b03.lines.map((l: Any) => [l.code, l.label, l.amount]),
    printed.map((l: Any) => [l.code, l.label, l.amounts.current]),
    "every code, label and amount is get_statutory_form's (no check line)"
  );
  t.deepEqual(
    b.b03.lines.map((l: Any) => l.trace),
    printed.map((l: Any) =>
      l.trace
        .filter((x: Any) => x.column === 'current')
        .map(({ column: _c, ...rest }: Any) => rest)
    ),
    'with its trace, for this period'
  );
  const twelve = b.b03.lines.find((l: Any) => l.code === '12');
  t.deepEqual(
    twelve.trace[0].cashFlowTerms[0].parts.map((p: Any) => [
      p.line,
      String(p.account).split(' ')[0],
      Number(p.amount) / M,
    ]),
    [
      ['payables', '331', 70],
      ['taxes', '33311', 2],
    ],
    "12 is the statement's payables +70 and taxes +2"
  );
  t.deepEqual(
    [b.b03.form.id, b.b03.form.status, b.b03.form.statusNote],
    [form.form.id, 'preview', form.form.statusNote],
    'the form, its status (preview) and its note are carried'
  );
  t.ok(
    /preview/.test(b.b03.form.words.en) &&
      /xem trước/.test(b.b03.form.words.vi),
    'and the owner is told it is a preview'
  );
  t.deepEqual(
    Object.values(b.b03.ties).map((x: Any) => x.ties),
    [true, true, true, true],
    '50 = netCashFromActivities; 50 + 61 = netChange; 60 = opening; 70 = 50 + 60 + 61'
  );
  t.deepEqual(
    b.b03.checks.map((c: Any) => [c.id, c.ties]),
    form.checks.map((c: Any) => [c.id, c.ties]),
    "the form's own checks"
  );
  t.ok(
    /profit before tax/.test(b.b03.differences.en) &&
      /lợi nhuận trước thuế/.test(b.b03.differences.vi),
    'the differences from the statement view, stated'
  );
  t.equal(
    b.sentence.en,
    SENTENCE_EN,
    "the sentence stays the statement view's"
  );
  t.deepEqual(await rowCounts(A.fyo), before, 'nothing was written');
});

test('check 3: Circular 99 (A99), one month of VN-B03-DN', async (t) => {
  const b = await A99.read('get_cash_bridge', { ...NOV, view: 'b03' });
  const a = await A.read('get_cash_bridge', NOV);
  t.equal(b.b03.form.id, 'VN-B03-DN', "Circular 99's own form");
  const amount = (c: string) =>
    Number(b.b03.lines.find((l: Any) => l.code === c).amount) / M;
  t.deepEqual(
    ['20', '30', '40', '50', '60', '70'].map(amount),
    [-18, -200, 150, -68, 300, 232],
    'operating −18, investing −200, financing +150, 50 −68, opening 300, closing 232 (§10 item 4)'
  );
  t.deepEqual(
    Object.values(b.b03.ties).map((x: Any) => x.ties),
    [true, true, true, true],
    'the ties hold'
  );
  const { b03: _b03, view: _view, ...statement } = b;
  const { view: _aView, ...fromA } = a;
  t.deepEqual(
    shape(statement),
    shape(fromA),
    "the statement view is A's, figure for figure"
  );
});

test('check 3: the refusals (AH, a household; NOT_VN in B3 below)', async (t) => {
  const AH = await vietnam('household', 'Hộ Kinh Doanh Cầu Tiền Mẫu');
  const form = await AH.refusal('get_statutory_form', {
    form: 'VN-B03-DNN',
    ...NOV,
  });
  t.equal(
    form?.details?.reason,
    'FORM_NOT_FOR_ORGANIZATION_TYPE',
    'get_statutory_form refuses B03-DNN for a household'
  );
  const err = await AH.refusal('get_cash_bridge', { ...NOV, view: 'b03' });
  t.deepEqual(
    [
      err?.code,
      err?.details?.reason,
      err?.details?.formReason,
      err?.details?.organizationType,
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'NO_B03_FORM',
      'FORM_NOT_FOR_ORGANIZATION_TYPE',
      'household',
    ],
    'b03 on a household: NO_B03_FORM, naming why'
  );
  const statement = await AH.read('get_cash_bridge', NOV);
  t.deepEqual(
    [
      statement.start.amount,
      statement.steps.map((x: Any) => [x.kind, x.amount]),
      statement.end.amount,
    ],
    ['0.00', [['subtotal', '0.00']], '0.00'],
    'the statement view still answers, with nothing to explain'
  );
  t.equal(
    statement.sentence.en,
    'Profit was 0, and cash did not change.',
    'and says so'
  );
});

/* ---------------------------------------------- round 2 on A (6.1) */

test('round 2, check 4: receivables by customer, by document and as a step (A)', async (t) => {
  const byParty = await A.read('explain_change', {
    subject: '131',
    ...NOV,
    dimension: 'party',
    top: 3,
  });
  t.deepEqual(
    [
      byParty.current,
      byParty.base,
      byParty.change,
      byParty.percent,
      byParty.favourable,
    ],
    [m(510), m(400), m(110), '27.5', null],
    'balance 400 on 31 October (the Opening Entry) to 510: +110, 27.5%, favourable null'
  );
  t.deepEqual(
    byParty.against,
    {
      base: 'previousPeriod',
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      budget: null,
      note: null,
    },
    'against October, as get_profit_and_loss compares'
  );
  t.deepEqual(
    byParty.drivers.map((d: Any) => [
      d.key,
      d.current,
      d.base,
      d.change,
      d.percent,
      d.flag,
    ]),
    [
      ['Khách K', m(220), m(150), m(70), '46.7', null],
      ['Khách L', m(165), m(120), m(45), '37.5', null],
      ['Khách M', m(65), m(80), m(-15), '-18.8', null],
    ],
    'K +70 (46.7%), L +45 (37.5%), M −15 (−18.8%)'
  );
  t.deepEqual(
    byParty.rest,
    { amount: m(10), count: 1, ups: m(10), downs: '0.00' },
    'the rest: N +10 (count 1, ups 10, downs 0)'
  );
  t.deepEqual(
    [byParty.ups, byParty.downs, byParty.ties],
    [m(125), m(-15), { drivers: true, upsAndDowns: true }],
    'ups 125, downs −15; top + rest = ups + downs = 110'
  );
  t.deepEqual(
    [
      byParty.worthExplaining.value,
      byParty.worthExplaining.percentTest,
      byParty.worthExplaining.amountTest,
      byParty.worthExplaining.thresholds,
    ],
    [
      true,
      true,
      true,
      {
        percent: '10',
        share: '1',
        amount: m(6),
        from: 'income',
        income: m(600),
        expense: m(505),
        floor: m(1),
      },
    ],
    'worth explaining: the threshold is 1% of 600 (income, against 505 of expense): 6,000,000'
  );
  t.equal(
    byParty.worthExplaining.sentence.en,
    "We explain a change when it is at least 10% and at least VND 6,000,000 (1% of this period's income).",
    'the rule in words, with its figures'
  );
  t.equal(
    byParty.sentence.en,
    '131 - Phải thu của khách hàng rose 110,000,000 (27.5%) on October: Khách K +70,000,000; Khách L +45,000,000; Khách M −15,000,000; the rest +10,000,000.',
    'the sentence: the change, its percent, the top 3 and the rest'
  );
  t.equal(
    byParty.sentence.vi,
    '131 - Phải thu của khách hàng tăng 110.000.000 (27,5%) so với tháng trước: Khách K +70.000.000; Khách L +45.000.000; Khách M −15.000.000; phần còn lại +10.000.000.',
    'and in Vietnamese'
  );
  t.deepEqual(
    untypedFigures(byParty).untyped,
    [],
    'each figure said is typed in the answer'
  );

  const forK = await A.read('explain_change', {
    subject: '131',
    ...NOV,
    dimension: 'document',
    party: 'Khách K',
  });
  t.deepEqual(
    forK.drivers.map((d: Any) => [
      d.referenceType,
      d.change,
      d.current,
      d.base,
      d.flag,
    ]),
    [
      ['SalesInvoice', m(330), null, null, null],
      ['Payment', m(-260), null, null, null],
    ],
    "K's +70 opens to its November invoice (330) less its receipt (260)"
  );
  t.deepEqual(
    [forK.change, forK.current, forK.base, forK.filters],
    [m(70), m(220), m(150), { party: 'Khách K' }],
    "summing to +70, with no Opening Entry among them (it posts on the base's last day)"
  );

  const [inv, pay] = forK.drivers;
  t.equal(
    forK.sentence.en,
    `131 - Phải thu của khách hàng for Khách K rose 70,000,000 (46.7%) on October: ${inv.label} +330,000,000; ${pay.label} −260,000,000.`,
    "v49 S3-1: the sentence names the filter, so K's +70 is never read as the account's +110"
  );
  t.equal(
    forK.sentence.vi,
    `131 - Phải thu của khách hàng của Khách K tăng 70.000.000 (46,7%) so với tháng trước: ${inv.label} +330.000.000; ${pay.label} −260.000.000.`,
    'and in Vietnamese'
  );
  const step = await A.read('explain_change', {
    subject: 'step:receivables',
    ...NOV,
    dimension: 'party',
  });
  t.deepEqual(
    step.drivers.map((d: Any) => [d.key, d.change]),
    [
      ['Khách K', m(-70)],
      ['Khách L', m(-45)],
      ['Khách M', m(15)],
      ['Khách N', m(-10)],
      ['statementMoves', '0.00'],
    ],
    'the receivables step by customer, in cash-effect sign: K −70, L −45, M +15, N −10, statementMoves 0'
  );
  t.deepEqual(
    [
      step.change,
      step.current,
      step.base,
      step.percent,
      step.statementMoves,
      step.subject.accounts,
    ],
    [m(-110), m(-110), null, null, '0.00', [await A.named('131')]],
    'total −110: the step itself, on its accounts'
  );
  t.deepEqual(
    [step.worthExplaining.value, step.worthExplaining.percentTest],
    [true, null],
    'a step has no base: only the amount test applies'
  );
  t.deepEqual(
    untypedFigures(step).untyped,
    [],
    'each figure said is typed in the answer'
  );

  const span = await A.read('explain_change', {
    subject: 'step:receivables',
    fromDate: '2026-10-01',
    toDate: '2026-11-30',
    dimension: 'document',
    top: 20,
  });
  t.deepEqual(
    [
      span.change,
      span.statementMoves,
      span.drivers.some(
        (d: Any) => d.referenceType === 'JournalEntry' && d.change === m(-400)
      ),
    ],
    [m(-110), '0.00', false],
    'October–November: the Opening Entry inside the range is no key (it is no movement), so nothing is left to statementMoves'
  );
  const year = await A.refusal('explain_change', {
    subject: 'step:receivables',
    ...NOV,
    base: 'previousYear',
  });
  t.equal(
    year?.details?.reason,
    'STEP_NEEDS_PREVIOUS_PERIOD',
    'a step against last year is refused'
  );
  const centre = await A.refusal('explain_change', {
    subject: 'step:receivables',
    ...NOV,
    dimension: 'costCenter',
  });
  t.equal(
    centre?.details?.reason,
    'DIMENSION_NOT_ON_BALANCE_SHEET',
    'and by cost centre'
  );
});

test('v48 S4-1 and S4-2: b03 with the opening inside the range, both circulars (A, A99, October and November)', async (t) => {
  for (const [h, form, check] of [
    [A, 'VN-B03-DNN', 'opening-cash-equals-b01a'],
    [A99, 'VN-B03-DN', 'opening-cash-equals-b01'],
  ] as const) {
    const b = await h.read('get_cash_bridge', {
      fromDate: '2026-10-01',
      toDate: '2026-11-30',
      view: 'b03',
    });
    const amount = (c: string) =>
      b.b03.lines.find((l: Any) => l.code === c).amount;
    t.equal(b.b03.form.id, form, form);
    t.deepEqual(
      [amount('60'), b.cash.opening, b.cash.openingBalances],
      [m(300), '0.00', m(300)],
      `${form}: 60 = openingCash 0 + openingBalances 300`
    );
    t.deepEqual(
      Object.values(b.b03.ties).map((x: Any) => x.ties),
      [true, true, true, true],
      `${form}: every tie holds`
    );
    const own = b.b03.checks.find((c: Any) => c.id === check);
    t.deepEqual(
      [own.ties, own.explained?.reason, own.explained?.amount],
      [false, 'OPENING_INSIDE_RANGE', m(300)],
      `${form}: the form's own ${check} is off by the 300 brought in, and says why`
    );
    t.equal(
      own.explained.sentence.en,
      "Opening cash (60) includes 300,000,000 brought in by an opening entry inside the range; the opening balance sheet at the range's start does not hold it yet, so this check is off by that amount. That is expected, not an error.",
      `${form}: in words for the owner`
    );
    t.deepEqual(
      untypedFigures(b).untyped,
      [],
      `${form}: each figure said is typed`
    );
    const nov = await h.read('get_cash_bridge', { ...NOV, view: 'b03' });
    const same = nov.b03.checks.find((c: Any) => c.id === check);
    t.deepEqual(
      [same.ties, same.explained],
      [true, null],
      `${form}: November alone: the check holds and needs no words`
    );
  }
});

test('check 14: the same bytes in Ho Chi Minh City and Los Angeles (A)', async (t) => {
  const tz = process.env.TZ;
  const out: string[] = [];
  try {
    for (const zone of ['Asia/Ho_Chi_Minh', 'America/Los_Angeles']) {
      process.env.TZ = zone;
      out.push(
        JSON.stringify([
          await A.read('get_cash_bridge', NOV),
          await A.read('get_cash_bridge', { ...NOV, view: 'b03' }),
          await A.read('get_cash_bridge', {
            fromDate: '2026-10-01',
            toDate: '2026-11-30',
          }),
          await A.read('explain_change', {
            subject: '131',
            ...NOV,
            dimension: 'party',
          }),
          await A.read('explain_change', {
            subject: 'step:receivables',
            ...NOV,
            dimension: 'document',
          }),
        ])
      );
    }
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
  t.equal(out[0], out[1], 'identical bytes');
  t.ok(out[0].includes(SENTENCE_EN), 'with the sentence');
});

test('a line the reporting pack names its own way is said by its label (US nonprofit)', async (t) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Bridge Food Pantry (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  const h = books(fyo, 'np');
  const leaf = async (filters: Record<string, unknown>) => {
    const [a] = await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, ...filters },
      orderBy: 'name',
      order: 'asc',
    });
    return String(a.name);
  };
  const cash = await leaf({ accountType: 'Bank' });
  const revenue = await leaf({ rootType: 'Income' });
  const [group] = await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType: 'Equity' },
    orderBy: 'name',
    order: 'asc',
  });
  const gifts = 'Board Member Gifts (synthetic)';
  await fyo.doc
    .getNewDoc('Account', {
      name: gifts,
      parentAccount: String(group.name),
      rootType: 'Equity',
      isGroup: false,
    })
    .sync();
  await h.write('set_statement_classification', {
    statement: 'equity',
    account: gifts,
    component: 'capital',
    movement: 'contributions',
  });
  await h.je(
    '2026-11-05',
    [
      [cash, 500],
      [gifts, -500],
    ],
    undefined,
    1
  );
  await h.je(
    '2026-11-06',
    [
      [cash, 300],
      [revenue, -300],
    ],
    undefined,
    1
  );
  const b = await h.read('get_cash_bridge', NOV);
  t.deepEqual(
    b.steps
      .filter((x: Any) => x.kind === 'step')
      .map((x: Any) => [x.line, x.label, x.amount]),
    [
      [
        'ownerContributions',
        'Entries made directly to net assets: increases',
        '500.00',
      ],
    ],
    "the pack's own label for owner contributions"
  );
  t.equal(
    b.start.label,
    'Change in net assets',
    "the start, in the pack's words"
  );
  t.deepEqual(
    b.sentence.parts.map((p: Any) => p.wordKey ?? null),
    [null, null, 'label'],
    'the step is said by its label, not the fixed words'
  );
  t.equal(
    b.sentence.en,
    'Net assets grew 300, and cash rose 800: Entries made directly to net assets: increases: +500.',
    'en: "label: +X"'
  );
  t.deepEqual(
    untypedFigures(b).untyped,
    [],
    'its figures are typed amounts too'
  );
  t.equal(
    b.sentence.vi,
    'Tài sản thuần tăng 300, và tiền tăng 800: Entries made directly to net assets: increases: +500.',
    'vi: the label as the statement gives it'
  );
});

test('the exchange effect on cash is its own step, after not classified', (t) => {
  const f = (total: string) => ({ total });
  const line = (key: string, label: string, total: string) => ({
    line: key,
    label,
    total,
    accounts: [{ account: `${key} account`, label: key, total }],
  });
  const steps = bridgeSteps({
    currency: 'VND',
    operating: {
      netProfit: f('10.00'),
      adjustments: [
        line(
          'unrealisedExchangeOnCash',
          'Unrealised exchange differences on cash',
          '2.00'
        ),
      ],
      workingCapital: [],
      total: f('12.00'),
    },
    investing: { lines: [], total: f('0.00') },
    financing: {
      lines: [line('borrowings', 'Borrowings', '5.00')],
      total: f('5.00'),
    },
    unclassified: {
      accounts: [{ account: 'Suspense', label: 'Suspense', total: '-1.00' }],
      total: f('-1.00'),
    },
    netCashFromActivities: f('16.00'),
    exchangeEffect: f('-2.00'),
    netChange: f('14.00'),
    openingCash: f('0.00'),
    openingBalances: f('0.00'),
    closingCash: f('14.00'),
    reconciles: true,
    tiesOut: { amounts: [true], total: true },
    basis: {},
  });
  t.deepEqual(
    steps.map((x) => [x.kind, x.line, x.amount]),
    [
      ['step', 'unrealisedExchangeOnCash', '2.00'],
      ['subtotal', 'operating', '12.00'],
      ['step', 'borrowings', '5.00'],
      ['step', 'unclassified', '-1.00'],
      ['step', 'exchangeEffect', '-2.00'],
    ],
    'the statement order; 10 + 2 + 5 − 1 − 2 = 14'
  );
  t.equal(
    bridgeSentence({
      start: '10.00',
      end: '14.00',
      steps,
      reconciles: true,
      difference: '0.00',
    }).en,
    'Profit was 10, and cash rose 14: loans brought in 5; unrealised exchange losses on cash added back 2; exchange rates took off cash 2; Not classified: −1.',
    'each in its words'
  );
  t.end();
});

test('the sentence on its own: a loss, ties, the rest, a statement that does not tie', (t) => {
  const step = (line: string, label: string, amount: string): BridgeStep => ({
    kind: 'step',
    section: 'workingCapital',
    line,
    label,
    amount,
    accounts: [],
  });
  const steps = [
    step('receivables', 'Trade receivables', '30.00'),
    step('inventories', 'Inventories', '-30.00'),
    {
      kind: 'subtotal' as const,
      section: 'operating' as const,
      line: 'operating',
      label: 'Net cash from operating activities',
      amount: '-1000.00',
      accounts: [],
    },
    step('payables', 'Trade payables', '-20.00'),
    step('borrowings', 'Borrowings', '20.00'),
    step('taxes', 'Taxes', '-5.50'),
    step('distributions', 'Draws and dividends paid', '-1.25'),
  ];
  const out = bridgeSentence({
    start: '-100.00',
    end: '-106.75',
    steps,
    reconciles: true,
    difference: '0.00',
  });
  t.equal(
    out.en,
    'There was a loss of 100, and cash fell 106.75: customers paid down 30; stock rose 30; suppliers were paid down 20; loans brought in 20; other steps together −6.75.',
    'en: equal sizes keep their order, the subtotal is no step, decimals only when there are some'
  );
  t.equal(
    out.vi,
    'Lỗ 100, và tiền giảm 106,75: khách hàng trả bớt nợ 30; hàng tồn kho tăng 30; trả bớt nợ nhà cung cấp 20; vay thêm 20; các bước khác cộng lại −6,75.',
    'vi: the same, in its own separators'
  );
  t.deepEqual(
    out.parts.slice(-1),
    [{ kind: 'rest', amount: '-6.75', count: 2 }],
    'the rest: two steps, exact'
  );
  const notTied = bridgeSentence({
    start: '50.00',
    end: '-20.00',
    steps: [step('payables', 'Trade payables', '-70.00')],
    reconciles: false,
    difference: '-3.00',
  });
  t.equal(
    notTied.en,
    'The cash flow statement does not tie out (difference −3), so these steps do not explain all of the cash. Profit was 50, but cash fell 20: suppliers were paid down 70.',
    'when the statement does not tie out, the sentence leads with it'
  );
  t.ok(
    notTied.vi.startsWith(
      'Báo cáo lưu chuyển tiền tệ không khớp (chênh lệch −3)'
    ),
    'in Vietnamese too'
  );
  t.deepEqual(
    notTied.parts[0],
    { kind: 'notTied', amount: '-3.00' },
    'and its first part says so'
  );
  const loss = bridgeSentence({
    start: '-10.00',
    end: '5.00',
    steps: [step('borrowings', 'Borrowings', '15.00')],
    reconciles: true,
    difference: '0.00',
  });
  t.equal(
    loss.en,
    'There was a loss of 10, but cash rose 5: loans brought in 15.',
    'a loss and more cash: "but"'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* B3: United States, not classified, an opening inside November, HTTP  */
/* ------------------------------------------------------------------ */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge239-'));
const dbPath = path.join(tmp, 'b3.books.db');
const TOKEN = 'bridge-239-agent-token';
const DEPOSITS = 'Deposits Paid (synthetic)';
let server: RunningServer | undefined;

test('check 11: an account no rule classifies is its own step (B3)', async (t) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Bridge Three Roasters (synthetic)',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(dbPath, options, fyo);
  const h = books(fyo, 'b3');
  for (const [name, parent] of [
    [DEPOSITS, 'Application of Funds (Assets)'],
    ['Owner Capital (synthetic)', 'Equity'],
  ]) {
    const rootType = await fyo.getValue('Account', parent, 'rootType');
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount: parent,
        rootType,
        isGroup: false,
      })
      .sync();
  }
  const pre = await h.read('get_cash_flow_statement', {
    ...NOV,
    periodicity: 'none',
  });
  t.ok(
    pre.basis.unclassified.includes(DEPOSITS),
    'the new leaf, with no account type, is unclassified on the US chart (§10 item 2)'
  );
  // The books start on 2026-11-02, with October's sales in the opening.
  await h.je(
    '2026-11-02',
    [
      ['Cash', 3000],
      ['Sales', -2000],
      ['Owner Capital (synthetic)', -1000],
    ],
    'Opening Entry',
    1
  );
  await h.je(
    '2026-11-03',
    [
      ['Cash', 5000],
      ['Sales', -5000],
    ],
    undefined,
    1
  );
  await h.je(
    '2026-11-25',
    [
      [DEPOSITS, 1000],
      ['Cash', -1000],
    ],
    undefined,
    1
  );
  const b = await h.read('get_cash_bridge', NOV);
  t.deepEqual(
    b.steps
      .filter((x: Any) => x.kind === 'step')
      .map((x: Any) => [
        x.section,
        x.line,
        x.label,
        x.amount,
        x.accounts.map((a: Any) => [a.account, a.amount]),
      ]),
    [
      [
        'unclassified',
        'unclassified',
        'Not classified',
        '-1000.00',
        [[DEPOSITS, '-1000.00']],
      ],
    ],
    'a "not classified" step of −1,000, with its account, folded into nothing'
  );
  t.deepEqual(
    [b.start.amount, b.end.amount, b.ties.steps, b.ties.cash, b.reconciles],
    ['5000.00', '4000.00', true, true, true],
    'start 5,000 − 1,000 = end 4,000, exactly'
  );
  t.deepEqual(
    b.cash,
    { opening: '0.00', openingBalances: '3000.00', closing: '7000.00' },
    'the opening brings in 3,000 of cash: 0 + 3,000 + 4,000 = 7,000'
  );
  t.deepEqual(
    [
      b.startDiffers?.openingEntries.map((o: Any) => o.date),
      b.startDiffers?.profitAndLossNetProfit,
      b.startDiffers?.bridgeStart,
    ],
    [['2026-11-02'], '7000.00', '5000.00'],
    "the opening's 2,000 of sales: the P&L counts it, the start does not, and the bridge says so"
  );
  t.ok(
    /books start inside this range/.test(b.startDiffers?.words.en) &&
      /7000\.00/.test(b.startDiffers?.words.en),
    'in words'
  );
  t.equal(
    b.sentence.en,
    'Profit was 5,000, and cash rose 4,000: Not classified: −1,000.',
    'the sentence says the unclassified step by its label'
  );
  t.deepEqual(
    untypedFigures(b).untyped,
    [],
    'its figures are typed amounts too'
  );
  t.equal(
    b.sentence.vi,
    'Lợi nhuận 5.000, và tiền tăng 4.000: Chưa phân loại: −1.000.',
    'and in Vietnamese'
  );
  const err = await h.refusal('get_cash_bridge', { ...NOV, view: 'b03' });
  t.deepEqual(
    [err?.code, err?.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOT_VN'],
    'b03 outside Vietnam: NOT_VN'
  );
  await fyo.close();
});

const sha = () =>
  ['', '-wal']
    .map((x) => dbPath + x)
    .filter((f) => fs.existsSync(f))
    .map(
      (f) =>
        `${path.basename(f)}:${createHash('sha256')
          .update(fs.readFileSync(f))
          .digest('hex')}`
    )
    .join(' ');

test('check 13 over HTTP: the route and its /finance/cash-bridge alias write nothing (B3)', async (t) => {
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_AGENT_TOOL_TOKEN = TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Bridge Three Roasters (synthetic)',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any,
  });
  const live = getFyo();
  const before = { files: sha(), rows: await rowCounts(live) };
  const call = async (route: string) => {
    const res = await fetch(`${server!.url}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(NOV),
    });
    return { status: res.status, body: (await res.json()) as Any };
  };
  const named = await call('/api/agent-tools/get_cash_bridge');
  const alias = await call('/api/agent-tools/finance/cash-bridge');
  t.deepEqual([named.status, alias.status], [200, 200], 'both paths answer');
  t.deepEqual(alias.body, named.body, 'the alias is the same tool');
  t.equal(
    (named.body.result ?? named.body).end?.amount,
    '4000.00',
    'the figures, over HTTP'
  );
  t.deepEqual(await rowCounts(live), before.rows, 'no rows added');
  t.equal(
    sha(),
    before.files,
    'the database and its WAL are byte for byte the same'
  );
});

test('cleanup', async () => {
  await server?.close();
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const f of opened) await f.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
