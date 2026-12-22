/**
 * Task vn12, piece 2 (issue 116): an opening counted once.
 *
 * - The move from Circular 132: either side of a balance when the caller
 *   says so, the parts of 1318 and 3318, cost and depreciation apart.
 * - Stock in the opening and received item by item too: found, and taken
 *   out by create_draft_opening_stock_offset; B01 holds it once, 3381 stays
 *   out of its opening column, and a difference stays on 3381.
 * - A second Opening Entry: refused in any country unless every live one is
 *   named; whoever approves sees what both hold, and signs the same thing.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { openingStock } from 'models/openings/openingStock';
import { ModelNameEnum } from 'models/types';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { openingBeside } from '../openings';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-opening-twice-012345';
const DAY = '2027-01-01';
const opened: Fyo[] = [];
let seq = 0;

async function company(
  country: string,
  organizationType?: string,
  start = DAY
) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Đầu Kỳ Mẫu (synthetic)',
    country,
    ...(organizationType ? { organizationType } : {}),
    fiscalYearStart: start,
    fiscalYearEnd: `${start.slice(0, 4)}-12-31`,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  if (organizationType === 'micro')
    await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          microTaxGroup: {
            vat: 'deduction',
            cit: 'taxableIncome',
            effectiveFrom: DAY,
          },
          approverId: 'Chủ DN Mẫu',
          approverKind: 'human',
          reason: 'group 4',
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    );
  return fyo;
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown> = {}) =>
  read(fyo, tool, {
    idempotencyKey: `opening-twice-${++seq}`,
    agentId: 'opening-agent',
    reason: 'opening test',
    ...input,
  });
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    const x = e as Any;
    return {
      code: x.code,
      reason: x.details?.reason ?? null,
      fields: (x.details?.issues ?? []).map((i: Any) => i.field),
      details: x.details,
      message: String(x.message),
    };
  }
  return null;
}
async function approve(
  fyo: Fyo,
  schemaName: string,
  name: string,
  action?: string
) {
  const { approval } = await write(fyo, 'request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
}
const submit = (fyo: Fyo, schemaName: string, name: string) =>
  write(fyo, 'submit_document', { schemaName, name });
async function post(fyo: Fyo, schemaName: string, name: string) {
  await approve(fyo, schemaName, name);
  await submit(fyo, schemaName, name);
}
async function cancel(fyo: Fyo, schemaName: string, name: string) {
  await approve(fyo, schemaName, name, 'cancel');
  await write(fyo, 'cancel_document', { schemaName, name });
}
const closeCheck = async (fyo: Fyo, toDate = '2027-01-31') =>
  (
    await read(fyo, 'get_period_close_check', {
      fromDate: toDate.slice(0, 8) + '01',
      toDate,
    })
  ).openingStock;
const opening = (fyo: Fyo, balances: Any[], date = DAY) =>
  write(fyo, 'create_draft_opening_from_tt132', { date, balances });
const x = (tt132: string, amount: number, more: Any = {}) => ({
  tt132,
  amount: String(amount),
  ...more,
});
const entry = (fyo: Fyo, lines: [string, number, string?][], more: Any = {}) =>
  write(fyo, 'create_draft_journal_entry', {
    date: DAY,
    entryType: 'Opening Entry',
    lines: lines.map(([account, v, party]) => ({
      account,
      ...(v > 0 ? { debit: String(v) } : { credit: String(-v) }),
      ...(party ? { party } : {}),
    })),
    ...more,
  });
/** A draft's lines as [account number, debit less credit]. */
async function linesOf(fyo: Fyo, name: string) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'debit', 'credit'],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  return rows.map((r) => [
    String(r.account).split(' - ')[0],
    Number(r.debit) - Number(r.credit),
  ]);
}
const b01 = async (fyo: Fyo) => {
  const f = await read(fyo, 'get_statutory_form', {
    form: 'VN-B01-DNSN',
    asOf: '2027-12-31',
  });
  const at = (code: string) => {
    const a = f.lines.find((l: Any) => l.code === code).amounts;
    return [Number(a.current), Number(a.opening)];
  };
  return { receivable: at('120'), stock: at('130'), payable: at('310') };
};
async function items(fyo: Fyo, names: string[]) {
  const income = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber: '5111' },
    })) as { name: string }[]
  )[0]?.name;
  for (const name of names)
    await write(fyo, 'create_item', {
      name,
      trackItem: true,
      for: 'Both',
      itemType: 'Product',
      tax: null,
      rate: '20000',
      ...(income ? { incomeAccount: income } : {}),
    });
}
const receive = (fyo: Fyo, rows: [string, number][], date = DAY) =>
  write(fyo, 'create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date,
    items: rows.map(([item, quantity]) => ({
      item,
      quantity: String(quantity),
      toLocation: 'Stores',
      rate: '20000',
    })),
  });

let A: Fyo;
let openingA: string;

test('the move from Circular 132: what it asks for instead of guessing', async (t) => {
  A = await company('Vietnam', 'micro');
  const lump = await refusal(opening(A, [x('1318', 100), x('3318', 100)]));
  t.deepEqual(
    [lump?.code, lump?.fields],
    ['VALIDATION_ERROR', ['balances[0].tt133', 'balances[1].tt133']],
    '1318 and 3318 as one lump: each asks for its parts'
  );
  t.ok(
    /loans 3411/.test(lump.message) && /prepaid costs 242/.test(lump.message),
    'the message names the parts'
  );
  const minus = await refusal(
    opening(A, [x('1111', 60), x('4118', -40), x('4111', 100)])
  );
  t.deepEqual(
    [minus?.fields, /side/.test(minus?.message ?? '')],
    [['balances[1].amount'], true],
    'a minus is not read as the other side: it asks for `side`'
  );
  const net = await refusal(opening(A, [x('211', 100), x('4111', 100)]));
  t.deepEqual(
    net?.fields,
    ['balances[0].accumulatedDepreciation'],
    '211 without its depreciation: asked for'
  );
  const others = await refusal(
    opening(A, [
      x('211', 100, { accumulatedDepreciation: '-5' }),
      x('211', 100, { accumulatedDepreciation: '5', side: 'credit' }),
      x('1111', 100, { accumulatedDepreciation: '5' }),
      x('1111', 0),
    ])
  );
  t.deepEqual(
    others?.fields,
    [
      'balances[0].accumulatedDepreciation',
      'balances[1].side',
      'balances[2].accumulatedDepreciation',
      'balances[3].amount',
    ],
    'a negative depreciation, 211 in credit, depreciation on cash, and 0: each refused'
  );
  const midMonth = await refusal(
    opening(
      A,
      [x('211', 100, { accumulatedDepreciation: '0' }), x('4111', 100)],
      '2027-01-05'
    )
  );
  t.deepEqual(
    midMonth?.fields,
    ['date'],
    'assets on 5 January: the register opens on a month’s last day'
  );
});

test('the move from Circular 132: both sides, the parts, and 211 as cost and depreciation', async (t) => {
  await write(A, 'create_party', { name: 'KH Nợ', role: 'Customer' });
  await write(A, 'create_party', { name: 'KH Trả Trước', role: 'Customer' });
  await write(A, 'create_party', { name: 'NCC Ứng Trước', role: 'Supplier' });
  const d = await opening(A, [
    x('1111', 50_000_000),
    x('1112', 30_000_000, { tt133: '1281' }),
    x('1311', 80_000_000, { party: 'KH Nợ' }),
    x('1311', 15_000_000, { party: 'KH Trả Trước', side: 'credit' }),
    x('1318', 20_000_000, { tt133: '141' }),
    x('1318', 12_000_000, { tt133: '242' }),
    x('1318', 8_000_000, { tt133: '331', party: 'NCC Ứng Trước' }),
    x('1521', 30_000_000),
    x('1526', 70_000_000),
    x('211', 240_000_000, { accumulatedDepreciation: '60000000' }),
    x('3318', 100_000_000, { tt133: '3411' }),
    x('33134', 5_000_000, { side: 'debit' }),
    x('4118', 40_000_000, { side: 'debit' }),
    x('4111', 470_000_000),
  ]);
  openingA = d.name;
  t.deepEqual(
    await linesOf(A, d.name),
    [
      ['1111', 50_000_000],
      ['1281', 30_000_000],
      ['131', 80_000_000],
      ['131', -15_000_000],
      ['141', 20_000_000],
      ['242', 12_000_000],
      ['331', 8_000_000],
      ['152', 30_000_000],
      ['1561', 70_000_000],
      ['2111', 300_000_000],
      ['2141', -60_000_000],
      ['3411', -100_000_000],
      ['3334', 5_000_000],
      ['4211', 40_000_000],
      ['4111', -470_000_000],
    ],
    'each on its side and account; 211’s 240 million opens as 300 of cost and 60 of depreciation'
  );
  const named = (q: string) =>
    d.tt132.lines
      .filter((l: Any) => l.questions.includes(q))
      .map((l: Any) => `${l.tt132} ${l.tt133}`);
  t.deepEqual(
    d.tt132.lines.filter((l: Any) => l.unusualSide).map((l: Any) => l.tt132),
    ['1311', '33134', '4118'],
    'the balances on their other side are named'
  );
  t.deepEqual(
    [named('Q-116-14'), named('Q-116-15')],
    [
      ['1311 131', '33134 3334', '4118 4211'],
      ['1318 141', '1318 242', '1318 331', '3318 3411'],
    ],
    'what to check with an accountant: the other sides, and the parts'
  );
  const todo = d.tt132.stillToDo.join('\n');
  t.ok(
    /create_draft_opening_stock_offset/.test(todo) &&
      /openingDate 2026-12-31/.test(todo) &&
      /300000000\.00/.test(todo) &&
      /60000000\.00/.test(todo),
    'still to do: the stock, and the assets with their date and totals'
  );
});

test('opening stock received item by item too: found, then taken out once', async (t) => {
  t.equal(
    (await refusal(write(A, 'create_draft_opening_stock_offset')))?.reason,
    'NO_STOCK_RECEIPTS',
    'no item received: the one total is right, nothing to take out'
  );
  await post(A, 'JournalEntry', openingA);
  await items(A, ['Gạo mẫu', 'Bột mẫu']);
  // On another day, or against an account of its own: not the opening's.
  const later = await receive(A, [['Gạo mẫu', 10]], '2027-01-02');
  t.equal(
    (await refusal(write(A, 'create_draft_opening_stock_offset')))?.reason,
    'NO_STOCK_RECEIPTS',
    'a receipt of 2 January is not the opening stock'
  );
  await write(A, 'discard_draft', {
    schemaName: 'StockMovement',
    name: later.name,
  });
  const r = await receive(A, [
    ['Gạo mẫu', 3500],
    ['Bột mẫu', 1250],
  ]);
  t.deepEqual(
    [
      r.openingStock.state,
      /still to come: in Vietnam, create_draft_opening_stock_offset/.test(
        r.openingStock.note
      ),
    ],
    ['twice', true],
    'the receipt’s own answer says the entry is still to come'
  );
  t.equal(
    await closeCheck(A),
    undefined,
    'a receipt not posted: the books count it once'
  );
  await post(A, 'StockMovement', r.name);
  t.deepEqual(
    [await closeCheck(A), await closeCheck(A, '2026-12-31')],
    [
      { state: 'twice', date: DAY, amount: '95000000.00', entries: [] },
      undefined,
    ],
    'the period check names it, not for a period before the opening'
  );
  const before = (await read(A, 'get_micro_status', { asOf: DAY })).opening;
  t.deepEqual(
    [
      before.stock.state,
      before.stock.countedTwice,
      before.stock.receipts[0].items.map((i: Any) => [i.item, i.value]),
    ],
    [
      'twice',
      '95000000.00',
      [
        ['Gạo mẫu', '70000000.00'],
        ['Bột mẫu', '25000000.00'],
      ],
    ],
    'get_micro_status: 95 million counted twice, item by item'
  );
  t.deepEqual(
    (await b01(A)).stock,
    [195_000_000, 100_000_000],
    'B01: 195 million of stock for 95 (the fault)'
  );
  const rowsBefore = await A.db.count(ModelNameEnum.AccountingLedgerEntry);
  const o = await write(A, 'create_draft_opening_stock_offset');
  t.deepEqual(
    await linesOf(A, o.name),
    [
      ['3381', 100_000_000],
      ['152', -30_000_000],
      ['1561', -70_000_000],
    ],
    'the draft: the opening’s whole stock out, through 3381'
  );
  t.deepEqual(
    [
      o.entryType,
      String(o.date).slice(0, 10),
      o.openingStock.leftOnReceiptAccount,
    ],
    ['Journal Entry', DAY, '5000000.00'],
    'a journal entry on the opening’s day; 5 million stays on 3381 and is named'
  );
  t.equal(
    await A.db.count(ModelNameEnum.AccountingLedgerEntry),
    rowsBefore,
    'nothing posted by drafting it'
  );
  t.equal(
    (await refusal(write(A, 'create_draft_opening_stock_offset')))?.reason,
    'NOTHING_LEFT',
    'a second one while it is a draft: refused'
  );
  t.deepEqual(
    [
      (await read(A, 'get_micro_status', { asOf: DAY })).opening.stock.state,
      await closeCheck(A),
    ],
    [
      'waiting',
      {
        state: 'waiting',
        date: DAY,
        amount: '95000000.00',
        entries: [o.name],
      },
    ],
    'until it posts the stock is still counted twice, and both say so'
  );
  t.ok(
    /left 5000000\.00 on 3381/.test(o.openingStock.note) &&
      /debit \(fewer goods/.test(o.openingStock.note) &&
      /doesn’t write it off/.test(o.openingStock.note),
    'the difference in words: which side, and not written off'
  );
  await post(A, 'JournalEntry', o.name);
  t.deepEqual(
    [
      (await read(A, 'get_micro_status', { asOf: DAY })).opening.stock.state,
      await closeCheck(A),
    ],
    ['once', undefined],
    'posted: counted once, and the period check is quiet'
  );
  const after = await b01(A);
  t.deepEqual(
    [after.stock, after.receivable[0] - after.receivable[1], after.payable],
    [
      [95_000_000, 100_000_000],
      5_000_000,
      [after.payable[1], after.payable[1]],
    ],
    'B01: 95 million of stock (100 at the opening), the 5 million among receivables, payables as opened'
  );
  const s2c = await read(A, 'get_accounting_book', {
    book: 'VN-S2c-DNSN',
    fromDate: DAY,
    toDate: '2027-01-31',
  });
  t.deepEqual(
    s2c.checks.map((k: Any) => k.ties),
    [true],
    'S2c ties to the stock accounts'
  );
});

test('after the entry posted: more items, then the entry cancelled', async (t) => {
  const more = await receive(A, [['Gạo mẫu', 500]]);
  t.deepEqual(
    [more.openingStock.leftOnReceiptAccount, more.openingStock.countedTwice],
    ['-5000000.00', '0.00'],
    '10 million more received: 105 for 100, 5 in credit on 3381, nothing counted twice'
  );
  t.ok(
    /credit \(more goods/.test(more.openingStock.note),
    'and the receipt’s answer says so'
  );
  const second = await refusal(write(A, 'create_draft_opening_stock_offset'));
  t.deepEqual(
    [second?.reason, /isn’t taken out again/.test(second?.message ?? '')],
    ['NOTHING_LEFT', true],
    'the opening’s stock isn’t taken out a second time'
  );
  await write(A, 'discard_draft', {
    schemaName: 'StockMovement',
    name: more.name,
  });
  const [{ name }] = (await read(A, 'get_micro_status', { asOf: DAY })).opening
    .stock.takenOutBy;
  await cancel(A, 'JournalEntry', name);
  t.equal(
    (await closeCheck(A))?.state,
    'twice',
    'the entry cancelled: counted twice again, and said so'
  );
  const again = await write(A, 'create_draft_opening_stock_offset');
  t.equal(
    (await linesOf(A, again.name))[0][1],
    100_000_000,
    'and it can be drafted again'
  );
  await post(A, 'JournalEntry', again.name);
});

test('the assets: the opening and the register agree on cost and on depreciation', async (t) => {
  const of = async () =>
    (await read(A, 'get_micro_status', { asOf: DAY })).opening.assets.map(
      (a: Any) => [a.what, a.opening, a.left, a.agrees]
    );
  t.deepEqual(
    await of(),
    [
      ['cost', '300000000.00', '300000000.00', false],
      ['depreciation', '60000000.00', '60000000.00', false],
    ],
    'before any asset is added: all of it is left'
  );
  const name = async (code: string) =>
    (
      (await A.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountNumber: code },
      })) as { name: string }[]
    )[0].name;
  await write(A, 'create_fixed_asset', {
    code: 'TS1',
    name: 'Xe mẫu',
    inServiceDate: '2025-01-01',
    cost: '300000000',
    usefulLifeMonths: 120,
    assetAccount: await name('2111'),
    accumulatedDepreciationAccount: await name('2141'),
    depreciationExpenseAccount: await name('6422'),
    openingDate: '2026-12-31',
    openingAccumulatedDepreciation: '60000000',
    remainingLifeMonths: 96,
  });
  t.deepEqual(
    await of(),
    [
      ['cost', '300000000.00', '0.00', true],
      ['depreciation', '60000000.00', '0.00', true],
    ],
    'with the asset: nothing left on either'
  );
});

test('only some of the stock kept by item; the opening, the receipt and the offset together', async (t) => {
  const B = await company('Vietnam', 'micro');
  t.equal(
    (await refusal(write(B, 'create_draft_opening_stock_offset')))?.reason,
    'NO_OPENING_STOCK',
    'no opening: nothing to take out'
  );
  t.equal(
    (await read(B, 'get_micro_status', { asOf: DAY })).opening,
    null,
    'and no opening in the status'
  );
  const op = await opening(B, [
    x('1521', 30_000_000),
    x('1524', 9_000_000),
    x('1526', 70_000_000),
    x('4111', 109_000_000),
  ]);
  await items(B, ['Gạo mẫu']);
  const r = await receive(B, [['Gạo mẫu', 3500]]);
  // A line credited to an account of its own isn't the opening's stock.
  const [other] = (await B.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: '711' },
  })) as { name: string }[];
  const gift = await write(B, 'create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: DAY,
    items: [
      {
        item: 'Gạo mẫu',
        quantity: '10',
        toLocation: 'Stores',
        rate: '20000',
        account: other.name,
      },
    ],
  });
  t.equal(
    gift.openingStock,
    undefined,
    'a receipt against its own account says nothing of the opening'
  );
  const usual = await write(B, 'create_draft_opening_stock_offset');
  t.deepEqual(
    [await linesOf(B, usual.name), usual.openingStock.received],
    [
      [
        ['3381', 100_000_000],
        ['152', -30_000_000],
        ['1561', -70_000_000],
      ],
      '70000000.00',
    ],
    'by default not the work in progress; the receipt on its own account doesn’t count'
  );
  for (const [schemaName, name] of [
    ['JournalEntry', usual.name],
    ['StockMovement', gift.name],
  ])
    await write(B, 'discard_draft', { schemaName, name });
  const bad = await refusal(
    write(B, 'create_draft_opening_stock_offset', { accounts: ['155'] })
  );
  t.deepEqual(
    [bad?.code, /no stock on 155/.test(bad?.message ?? '')],
    ['VALIDATION_ERROR', true],
    'an account the opening has no stock on: refused'
  );
  const { batch } = await write(B, 'request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: op.name },
      { schemaName: 'StockMovement', name: r.name },
    ],
  });
  const beside = async () =>
    (
      (await describeBatch(B, (await getBatch(B, batch.id))!, {
        checkCurrent: true,
      })) as Any
    ).openingsBeside;
  t.deepEqual(
    await beside(),
    [
      {
        name: op.name,
        others: [],
        both: [],
        stock: {
          why: 'receipts',
          here: true,
          value: '70000000.00',
          receipts: [r.name],
        },
      },
    ],
    'the opening and the receipt in one batch: it warns about the opening'
  );
  const o = await write(B, 'create_draft_opening_stock_offset', {
    accounts: ['1561'],
  });
  t.deepEqual(
    [
      await linesOf(B, o.name),
      o.openingStock.state,
      o.openingStock.leftOnReceiptAccount,
    ],
    [
      [
        ['3381', 70_000_000],
        ['1561', -70_000_000],
      ],
      'waiting',
      '0.00',
    ],
    'only the goods: the materials and the work in progress stay as one total'
  );
  t.equal(
    await beside(),
    undefined,
    'with the offset drafted the stock is counted once: no warning'
  );
});

test('the amount is checked against the posted opening when the entry posts', async (t) => {
  const E = await company('Vietnam', 'tt133');
  const one = await entry(E, [
    ['1561', 70_000_000],
    ['4111', -70_000_000],
  ]);
  await items(E, ['Gạo mẫu']);
  const r = await receive(E, [['Gạo mẫu', 3500]]);
  const o = await write(E, 'create_draft_opening_stock_offset');
  await approvedEarlier(() => approve(E, 'JournalEntry', o.name));
  const tryIt = async () => {
    const x = await refusal(submit(E, 'JournalEntry', o.name));
    return [x?.reason, x?.message ?? ''];
  };
  let [reason, words] = await tryIt();
  t.deepEqual(
    [reason, /no posted opening/.test(words)],
    ['OPENING_STOCK_CHANGED', true],
    'the opening is still a draft: refused'
  );
  await post(E, 'JournalEntry', one.name);
  [reason, words] = await tryIt();
  t.deepEqual(
    [reason, /no item received/.test(words)],
    ['OPENING_STOCK_CHANGED', true],
    'the receipt is still a draft: refused'
  );
  await post(E, 'StockMovement', r.name);
  // The rest of the opening comes in with more goods on the same account.
  const two = await entry(
    E,
    [
      ['1561', 5_000_000],
      ['4111', -5_000_000],
    ],
    { besideOpening: [one.name] }
  );
  await post(E, 'JournalEntry', two.name);
  [reason, words] = await tryIt();
  t.deepEqual(
    [reason, /is 75,?000,?000.* now, not 70,?000,?000/.test(words)],
    ['OPENING_STOCK_CHANGED', true],
    `the opening holds more since: refused, not posted at the old figure (${words})`
  );
  t.equal(
    await E.db.count(ModelNameEnum.AccountingLedgerEntry, {
      filters: { referenceName: o.name },
    }),
    0,
    'nothing posted by the refusals'
  );
  await cancel(E, 'JournalEntry', two.name);
  await submit(E, 'JournalEntry', o.name);
  t.equal(
    await closeCheck(E),
    undefined,
    'that one cancelled, the approved entry posts: counted once'
  );
});

test('the opening changed after its stock was taken out: said, with the way out', async (t) => {
  const G = await company('Vietnam', 'micro');
  const open = async (amount: number, account = '1561', more: Any = {}) => {
    const { name } = await entry(
      G,
      [
        [account, amount],
        ['4111', -amount],
      ],
      more
    );
    await post(G, 'JournalEntry', name);
    return name as string;
  };
  const ledger = async (code: string) => {
    const tb = await read(G, 'get_trial_balance', {
      fromDate: DAY,
      toDate: '2027-01-31',
    });
    const a = tb.accounts.find((l: Any) => l.account.startsWith(code));
    return Number(a?.closingDebit ?? 0) - Number(a?.closingCredit ?? 0);
  };
  const standing = async () =>
    (await read(G, 'get_micro_status', { asOf: DAY })).opening?.stock;
  let one = await open(100_000_000);
  await items(G, ['Gạo mẫu']);
  const r = await receive(G, [['Gạo mẫu', 4750]]);
  await post(G, 'StockMovement', r.name);
  let o = (await write(G, 'create_draft_opening_stock_offset')).name as string;
  await post(G, 'JournalEntry', o);
  t.equal(await ledger('1561'), 95_000_000, 'the stock is the items');

  const isChanged = async (stockIs: number, label: string) => {
    const s = await standing();
    const c = await closeCheck(G);
    const x = await refusal(write(G, 'create_draft_opening_stock_offset'));
    t.deepEqual(
      [
        await ledger('1561'),
        s?.state,
        c?.state,
        c?.entries,
        c?.date,
        new RegExp(`cancel ${o}`).test(s?.note ?? ''),
        s?.note === c?.note,
        x?.reason,
      ],
      [stockIs, 'changed', 'changed', [o], DAY, true, true, 'OPENING_CHANGED'],
      label
    );
    return s;
  };
  await cancel(G, 'JournalEntry', one);
  let s = await isChanged(-5_000_000, 'the opening cancelled: no opening left');
  t.ok(
    /100000000\.00 is taken out and the opening holds 0\.00/.test(s.note),
    'both figures'
  );
  one = await open(120_000_000);
  s = await isChanged(115_000_000, 'made again at 120 million');
  t.notOk(/left \d/.test(s.note), 'no word of a difference on 3381 meanwhile');
  await cancel(G, 'JournalEntry', one);
  one = await open(80_000_000);
  await isChanged(75_000_000, 'made again at 80 million');
  await cancel(G, 'JournalEntry', one);
  one = await open(100_000_000, '152');
  await isChanged(-5_000_000, 'made again on another stock account');
  await cancel(G, 'JournalEntry', one);
  one = await open(100_000_000, '1561', { date: '2027-01-02' });
  t.equal(
    (await standing())?.takenOutBy[0]?.name,
    o,
    'made again on another day: the entry is still found'
  );
  await cancel(G, 'JournalEntry', one);
  one = await open(100_000_000);
  t.deepEqual(
    [await ledger('1561'), (await standing()).state, await closeCheck(G)],
    [95_000_000, 'once', undefined],
    'made again at the same figure: right as it is'
  );
  const two = await open(30_000_000, '1561', { besideOpening: [one] });
  await isChanged(125_000_000, '30 million more in a second opening');

  // The way out: cancel it, draft it again.
  await cancel(G, 'JournalEntry', o);
  o = (await write(G, 'create_draft_opening_stock_offset')).name;
  t.deepEqual(
    (await linesOf(G, o))[0],
    ['3381', 130_000_000],
    'drafted again, for both openings'
  );
  // The second one goes before it posts: the draft can't post any more.
  await cancel(G, 'JournalEntry', two);
  const c = await closeCheck(G);
  t.deepEqual(
    [c.state, c.entries, new RegExp(`discard ${o}`).test(c.note)],
    ['changed', [o], true],
    'a draft that no longer fits is named, to be discarded'
  );
  await write(G, 'discard_draft', { schemaName: 'JournalEntry', name: o });
  o = (await write(G, 'create_draft_opening_stock_offset')).name;
  await post(G, 'JournalEntry', o);
  t.deepEqual(
    [await ledger('1561'), (await standing()).state],
    [95_000_000, 'once'],
    'and the stock is the items again'
  );
  // The items' receipt cancelled: all of it is left on 3381, and said.
  await cancel(G, 'StockMovement', r.name);
  s = await standing();
  t.deepEqual(
    [s.state, s.leftOnReceiptAccount, /left 100000000\.00 on/.test(s.note)],
    ['once', '100000000.00', true],
    'no items any more: the whole amount is named on 3381'
  );
});

test('stock taken out by hand is never called changed, nor taken out again', async (t) => {
  const I = await company('Vietnam', 'micro');
  const one = await entry(I, [
    ['1561', 100_000_000],
    ['4111', -100_000_000],
  ]);
  await post(I, 'JournalEntry', one.name);
  await items(I, ['Gạo mẫu']);
  const r = await receive(I, [['Gạo mẫu', 4750]]);
  await post(I, 'StockMovement', r.name);
  const byHand = async (lines: [string, number][]) => {
    const { name } = await entry(I, lines, { entryType: 'Journal Entry' });
    await post(I, 'JournalEntry', name);
    return name as string;
  };
  // 95 million back, and the missing 5 million written off apart.
  await byHand([
    ['3381', 95_000_000],
    ['1561', -95_000_000],
  ]);
  await byHand([
    ['6422', 5_000_000],
    ['1561', -5_000_000],
  ]);
  const s = (await read(I, 'get_micro_status', { asOf: DAY })).opening.stock;
  t.deepEqual(
    [s.state, s.note, await closeCheck(I)],
    ['once', null, undefined],
    'the books are right: nothing to say, in the status or at Month end'
  );
  t.equal(
    (await refusal(write(I, 'create_draft_opening_stock_offset')))?.reason,
    'NOTHING_LEFT',
    'and the tool drafts nothing more'
  );
});

test('part taken out by hand, the rest by the tool: whole', async (t) => {
  const K = await company('Vietnam', 'micro');
  const open = async (amount: number) => {
    const { name } = await entry(K, [
      ['1561', amount],
      ['4111', -amount],
    ]);
    await post(K, 'JournalEntry', name);
    return name as string;
  };
  const one = await open(100_000_000);
  await items(K, ['Gạo mẫu']);
  const some = await receive(K, [['Gạo mẫu', 1500]]);
  await post(K, 'StockMovement', some.name);
  const hand = await entry(
    K,
    [
      ['3381', 30_000_000],
      ['1561', -30_000_000],
    ],
    { entryType: 'Journal Entry' }
  );
  await post(K, 'JournalEntry', hand.name);
  const rest = await receive(K, [['Gạo mẫu', 3500]]);
  await post(K, 'StockMovement', rest.name);
  const o = await write(K, 'create_draft_opening_stock_offset');
  t.deepEqual(
    [await linesOf(K, o.name), o.openingStock.state],
    [
      [
        ['3381', 70_000_000],
        ['1561', -70_000_000],
      ],
      'waiting',
    ],
    'the tool takes out the other 70 million'
  );
  await post(K, 'JournalEntry', o.name);
  const stock = async () =>
    (await read(K, 'get_micro_status', { asOf: DAY })).opening.stock;
  t.deepEqual(
    [(await stock()).state, (await stock()).note, await closeCheck(K)],
    ['once', null, undefined],
    'together the whole opening: the books are right, and nothing is said'
  );
  // The opening changes: the note gives all that is taken out.
  await cancel(K, 'JournalEntry', one);
  await open(120_000_000);
  const s = await stock();
  t.ok(
    s.state === 'changed' &&
      /100000000\.00 is taken out and the opening holds 120000000\.00/.test(
        s.note
      ) &&
      s.note.includes(`cancel ${o.name}`) &&
      !s.note.includes(hand.name),
    `made again at 120 million: both figures, and only the tool’s entry to cancel (${s.note})`
  );
  t.deepEqual(
    (await closeCheck(K))?.entries,
    [o.name],
    'Month end names only the tool’s entry, not the one made by hand'
  );
  await cancel(K, 'JournalEntry', o.name);
  const right = await write(K, 'create_draft_opening_stock_offset');
  await post(K, 'JournalEntry', right.name);
  t.deepEqual(
    [(await linesOf(K, right.name))[0], (await stock()).state],
    [['3381', 90_000_000], 'once'],
    'done as told: the rest, and no warning again'
  );
});

test('one account taken out by hand, another by the tool', async (t) => {
  const N = await company('Vietnam', 'micro');
  const one = await entry(N, [
    ['152', 30_000_000],
    ['1561', 70_000_000],
    ['4111', -100_000_000],
  ]);
  await post(N, 'JournalEntry', one.name);
  await items(N, ['Gạo mẫu', 'Bột mẫu']);
  const r = await receive(N, [
    ['Bột mẫu', 1500],
    ['Gạo mẫu', 3500],
  ]);
  await post(N, 'StockMovement', r.name);
  const hand = await entry(
    N,
    [
      ['3381', 30_000_000],
      ['152', -30_000_000],
    ],
    { entryType: 'Journal Entry' }
  );
  await post(N, 'JournalEntry', hand.name);
  const o = await write(N, 'create_draft_opening_stock_offset');
  t.deepEqual(
    await linesOf(N, o.name),
    [
      ['3381', 70_000_000],
      ['1561', -70_000_000],
    ],
    'only the account that still holds the opening’s stock'
  );
  await post(N, 'JournalEntry', o.name);
  t.deepEqual(
    [
      (await read(N, 'get_micro_status', { asOf: DAY })).opening.stock.state,
      await closeCheck(N),
    ],
    ['once', undefined],
    'posted: counted once'
  );
});

test('a second opening still a draft changes nothing yet', async (t) => {
  const J = await company('Vietnam', 'micro');
  const one = await entry(J, [
    ['1561', 100_000_000],
    ['4111', -100_000_000],
  ]);
  await post(J, 'JournalEntry', one.name);
  await items(J, ['Gạo mẫu']);
  const r = await receive(J, [['Gạo mẫu', 5000]]);
  await post(J, 'StockMovement', r.name);
  const o = await write(J, 'create_draft_opening_stock_offset');
  const two = await entry(
    J,
    [
      ['1561', 30_000_000],
      ['4111', -30_000_000],
    ],
    { besideOpening: [one.name] }
  );
  const state = async () =>
    (await read(J, 'get_micro_status', { asOf: DAY })).opening.stock.state;
  t.deepEqual(
    [await state(), (await closeCheck(J))?.state],
    ['waiting', 'waiting'],
    'the entry still fits the books as posted: it waits, it isn’t stale'
  );
  await post(J, 'JournalEntry', o.name);
  t.deepEqual(
    [await state(), await closeCheck(J)],
    ['once', undefined],
    'posted: the stock is right, and both say so'
  );
  t.equal(
    (await refusal(write(J, 'create_draft_opening_stock_offset')))?.reason,
    'NOTHING_LEFT',
    'nothing is drafted for an opening not posted yet'
  );
  await post(J, 'JournalEntry', two.name);
  t.deepEqual(
    [await state(), (await closeCheck(J))?.state],
    ['changed', 'changed'],
    'once that one posts, the stock is wrong, and both say so'
  );
  // Put right as it says.
  await cancel(J, 'JournalEntry', o.name);
  const again = await write(J, 'create_draft_opening_stock_offset');
  await post(J, 'JournalEntry', again.name);
  t.equal(await state(), 'once', 'cancelled and drafted again: counted once');
});

test('refused for a second opening still a draft: the refusal names it', async (t) => {
  const Q = await company('Vietnam', 'micro');
  const one = await entry(Q, [
    ['1561', 100_000_000],
    ['4111', -100_000_000],
  ]);
  await post(Q, 'JournalEntry', one.name);
  await items(Q, ['Gạo mẫu']);
  await post(Q, 'StockMovement', (await receive(Q, [['Gạo mẫu', 4750]])).name);
  const two = await entry(
    Q,
    [
      ['1561', 100_000_000],
      ['4111', -100_000_000],
    ],
    { besideOpening: [one.name] }
  );
  const o = await write(Q, 'create_draft_opening_stock_offset');
  await approvedEarlier(() => approve(Q, 'JournalEntry', o.name));
  const x = await refusal(submit(Q, 'JournalEntry', o.name));
  t.equal(x?.reason, 'OPENING_STOCK_CHANGED', 'both openings in it: refused');
  t.ok(
    (x?.message ?? '').includes(
      `${
        two.name as string
      }, an opening that is still a draft, is counted in this amount: post or discard that one first.`
    ),
    x?.message
  );
  // A draft this amount does not count is not named.
  await write(Q, 'discard_draft', {
    schemaName: 'JournalEntry',
    name: two.name,
  });
  const small = await entry(
    Q,
    [
      ['1561', 30_000_000],
      ['4111', -30_000_000],
    ],
    { besideOpening: [one.name] }
  );
  const y = await refusal(submit(Q, 'JournalEntry', o.name));
  t.deepEqual(
    [
      y?.reason,
      /still a draft/.test(y?.message ?? ''),
      /draft it again\.$/.test(y?.message ?? ''),
    ],
    ['OPENING_STOCK_CHANGED', false, true],
    'another amount: only said to draft it again'
  );
  // As it says: both drafts discarded, drafted again, posted.
  for (const name of [o.name, small.name])
    await write(Q, 'discard_draft', { schemaName: 'JournalEntry', name });
  const last = await write(Q, 'create_draft_opening_stock_offset');
  await post(Q, 'JournalEntry', last.name);
  t.equal(
    (await read(Q, 'get_micro_status', { asOf: DAY })).opening.stock.state,
    'once',
    'the stock is counted once'
  );
});

test('items received on another day than the opening', async (t) => {
  const H = await company('Vietnam', 'tt133');
  const one = await entry(H, [
    ['1561', 100_000_000],
    ['4111', -100_000_000],
  ]);
  await post(H, 'JournalEntry', one.name);
  await items(H, ['Gạo mẫu']);
  const none = await refusal(write(H, 'create_draft_opening_stock_offset'));
  t.ok(
    none?.reason === 'NO_STOCK_RECEIPTS' &&
      !/counted once|another day/.test(none.message),
    'nothing received: no word that it is counted once'
  );
  const late = await receive(H, [['Gạo mẫu', 5000]], '2027-01-02');
  t.ok(
    /receive them dated 2027-01-01/.test(late.openingStockNote),
    'the receipt’s own answer asks for the opening’s day'
  );
  await post(H, 'StockMovement', late.name);
  const x = await refusal(write(H, 'create_draft_opening_stock_offset'));
  t.ok(
    x?.reason === 'NO_STOCK_RECEIPTS' &&
      x.message.includes(`${late.name} of 2027-01-02 was received`) &&
      /counted twice: cancel it and receive it again dated 2027-01-01/.test(
        x.message
      ),
    `the receipt is named, with what to do (${x?.message})`
  );
  // Doing what it says: the stock is counted once.
  await cancel(H, 'StockMovement', late.name);
  const right = await receive(H, [['Gạo mẫu', 5000]]);
  await post(H, 'StockMovement', right.name);
  const o = await write(H, 'create_draft_opening_stock_offset');
  await post(H, 'JournalEntry', o.name);
  const after = await openingStock(H);
  t.deepEqual(
    [after?.state, after?.twice.float, after?.difference.float],
    ['once', 0, 0],
    'received again on the opening’s day and taken out: counted once'
  );
});

test('an opening on the last day of the year before: both movements in that year', async (t) => {
  const F = await company('Vietnam', 'tt133', '2026-01-01');
  const eve = '2026-12-31';
  const op = await entry(
    F,
    [
      ['1561', 100_000_000],
      ['4111', -100_000_000],
    ],
    { date: eve }
  );
  await items(F, ['Gạo mẫu']);
  const r = await receive(F, [['Gạo mẫu', 4750]], eve);
  const o = await write(F, 'create_draft_opening_stock_offset');
  t.equal(String(o.date).slice(0, 10), eve, 'the entry is on the same day');
  const { batch } = await write(F, 'request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: op.name },
      { schemaName: 'StockMovement', name: r.name },
      { schemaName: 'JournalEntry', name: o.name },
    ],
  });
  await decideBatch(
    F,
    batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  const posted = await write(F, 'submit_batch', { batchId: batch.id });
  t.equal(posted.complete, true, 'the three post together, in order');
  const tb = await read(F, 'get_trial_balance', {
    fromDate: DAY,
    toDate: '2027-01-31',
  });
  const of = (code: string) => {
    const x = tb.accounts.find((l: Any) => l.account.startsWith(code));
    return [x?.openingDebit, x?.debit, x?.credit].map(Number);
  };
  t.deepEqual(
    [of('1561'), of('3381')],
    [
      [95_000_000, 0, 0],
      [5_000_000, 0, 0],
    ],
    'the new year opens with the items only, 5 million on 3381, and no movement'
  );
});

for (const [country, cash, capital, receivable] of [
  ['United States', 'Cash', 'Capital Stock', 'Debtors'],
  ['Vietnam', '1111', '4111', '131'],
] as const)
  test(`${country}: a second opening entry only beside every live one, and what its approver sees`, async (t) => {
    const C = await company(
      country,
      country === 'Vietnam' ? 'tt133' : undefined
    );
    const capitalName = (
      (await C.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber'],
        filters: { rootType: 'Equity', isGroup: false },
      })) as { name: string; accountNumber: string | null }[]
    ).find((a) => a.name === capital || a.accountNumber === capital)?.name;
    const eq = capitalName ?? capital;
    for (const name of ['Mẫu A', 'Mẫu B'])
      await write(C, 'create_party', { name, role: 'Customer' });
    const none = await refusal(
      entry(
        C,
        [
          [cash, 100],
          [eq, -100],
        ],
        { besideOpening: ['JV-9'] }
      )
    );
    t.deepEqual(
      [none?.code, /there is none/.test(none?.message ?? '')],
      ['VALIDATION_ERROR', true],
      'naming one when there is none: refused'
    );
    const plain = await refusal(
      entry(
        C,
        [
          [cash, 100],
          [eq, -100],
        ],
        {
          entryType: 'Journal Entry',
          besideOpening: ['JV-9'],
        }
      )
    );
    t.equal(
      plain?.code,
      'VALIDATION_ERROR',
      'besideOpening on another kind of entry: refused'
    );
    const first = await entry(C, [
      [cash, 100],
      [receivable, 40, 'Mẫu A'],
      [eq, -140],
    ]);
    const second = await refusal(
      entry(C, [
        [cash, 100],
        [eq, -100],
      ])
    );
    t.deepEqual(
      [
        second?.code,
        second?.reason,
        second?.details.document,
        second?.details.documentDate,
      ],
      ['CONFLICT', 'OPENING_EXISTS', first.name, DAY],
      'a second one, the first a draft: refused, naming it and its day'
    );
    t.ok(
      /stop here/.test(second.message) &&
        /cancel it/.test(second.message) &&
        second.message.includes(`besideOpening: ["${first.name}"]`),
      'and says the three ways on'
    );
    const late = await refusal(
      entry(
        C,
        [
          [cash, 100],
          [eq, -100],
        ],
        { date: '2027-03-01' }
      )
    );
    t.equal(late?.reason, 'OPENING_EXISTS', 'a later day: the same');
    await post(C, 'JournalEntry', first.name);
    const beside = await entry(
      C,
      [
        [cash, 10],
        [cash, 15],
        [receivable, 40, 'Mẫu A'],
        [receivable, 5, 'Mẫu B'],
        [eq, -70],
      ],
      { besideOpening: [first.name] }
    );
    const third = await refusal(
      entry(
        C,
        [
          [cash, 1],
          [eq, -1],
        ],
        { besideOpening: [first.name] }
      )
    );
    t.deepEqual(
      [third?.reason, third?.details.document],
      ['OPENING_EXISTS', beside.name],
      'two live ones: both are named, or it is refused with the missing one'
    );

    const { approval } = await write(C, 'request_approval', {
      schemaName: 'JournalEntry',
      name: beside.name,
    });
    const shown = (await describeApproval(
      C,
      (await getApproval(C, approval.id))!
    )) as Any;
    t.deepEqual(
      shown.openingBeside.others.map((o: Any) => [o.name, o.submitted]),
      [[first.name, true]],
      'the approver sees the other entry'
    );
    t.deepEqual(
      shown.openingBeside.both
        .map((b: Any) => [b.party, b.here, b.there])
        .sort((a: Any, b: Any) => Number(a[1]) - Number(b[1])),
      [
        [null, '-70.00', '-140.00'],
        [null, '25.00', '100.00'],
        ['Mẫu A', '40.00', '40.00'],
      ],
      'each account and party in both, its lines added up; Mẫu B is only in this one'
    );
    t.equal(shown.openingBeside.stock, null, 'no stock: no stock line');
    t.deepEqual(
      [shown.effectiveStatus, shown.contentHash === shown.currentContentHash],
      ['pending', true],
      'what is signed is the entry alone: still pending and current'
    );
    t.notOk(
      JSON.stringify(shown.snapshot).includes('openingBeside'),
      'the warning is not in what is signed'
    );
    await post(C, 'JournalEntry', beside.name);
    const posted = (await describeApproval(
      C,
      (await getApproval(C, approval.id))!
    )) as Any;
    t.deepEqual(
      [
        posted.openingBeside,
        await openingBeside(
          C,
          await C.doc.getDoc(ModelNameEnum.JournalEntry, beside.name)
        ),
      ],
      [undefined, null],
      'once posted: no warning'
    );
    // Cancelled ones aren't live: both go, and an opening starts again.
    for (const name of [beside.name, first.name])
      await cancel(C, 'JournalEntry', name);
    const again = await entry(C, [
      [cash, 100],
      [eq, -100],
    ]);
    t.equal(
      again.entryType,
      'Opening Entry',
      'with both cancelled, a new opening needs no name'
    );
  });

test('a warning whichever came first, none for nothing in both, and stock in both', async (t) => {
  const D = await company('Vietnam', 'tt133');
  const one = await entry(D, [
    ['1561', 100],
    ['4111', -100],
  ]);
  const doc = (name: string) => D.doc.getDoc(ModelNameEnum.JournalEntry, name);
  t.equal(
    await openingBeside(D, await doc(one.name)),
    null,
    'alone, its stock not received by item: nothing to say'
  );
  const two = await entry(
    D,
    [
      ['1121', 70],
      ['3411', -70],
    ],
    { besideOpening: [one.name] }
  );
  const apart = await openingBeside(D, await doc(two.name));
  t.deepEqual(
    [apart?.others.map((o) => o.name), apart?.both, apart?.stock],
    [[one.name], [], null],
    'no account in both: the other one named, nothing shared'
  );
  t.deepEqual(
    (await openingBeside(D, await doc(one.name)))?.others.map((o) => o.name),
    [two.name],
    'the first one, still a draft, sees the one that came later'
  );
  const three = await entry(
    D,
    [
      ['152', 5],
      ['4112', -5],
    ],
    { besideOpening: [one.name, two.name] }
  );
  const stock = await openingBeside(D, await doc(three.name));
  t.deepEqual(
    [stock?.both, stock?.stock],
    [[], { why: 'openings', entries: [one.name] }],
    'stock in two openings, on different accounts: it may be the same stock'
  );
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
