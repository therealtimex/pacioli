/**
 * Pacioli (#109, agent r190; bookkeeper v0.4.8 S2): a sale paid partly with
 * loyalty points is still its full amount on 01/GTGT. Points are a way of
 * paying, so [32] takes the sale's net (100,000), never the net less the
 * points (99,500); [33] and 5111 were already right. The CIT side reads
 * revenue from 511 (B02-DNN line 10), which is checked here too.
 *
 * Rule 9: synthetic company, customer and item.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-vat-loyalty-0123456';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'vat-loyalty-agent', reason: 'VAT return loyalty test' };
let seq = 0;
const k = (label: string) => `vat-loyalty-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result;
}
async function read(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await run('submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length) throw new Error(JSON.stringify(out));
}
const PARTY = 'Công ty Khách Tích Điểm Mẫu';
const ITEM = 'Hàng tích điểm mẫu';
async function sale(date: string, extra: Record<string, unknown> = {}) {
  const d = await run('create_draft_sales_invoice', {
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 1, rate: '100000', tax: 'VAT-10-OUT' }],
    ...extra,
  });
  await post([{ schemaName: 'SalesInvoice', name: d.name }]);
  return d;
}
const ind = (r: Any, id: string) =>
  r.indicators.find((i: Any) => i.id === id)?.value;

test('setup: a customer in a loyalty program, with points from June', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', { name: PARTY, role: 'Customer' });
  await run('create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Product',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    tax: null,
    rate: '100000',
  });
  await run('create_loyalty_program', {
    name: 'Chương trình mẫu',
    fromDate: '2026-01-01',
    // Far end: upstream reads a customer's points as 0 once the program's
    // last day is before today, so a 2026 end failed from 2027-01-01.
    toDate: '2099-12-31',
    tiers: [{ name: 'Thành viên', pointsPerUnit: 0.01, minimumSpent: '0' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: accountName('6421'),
  });
  await run('set_customer_loyalty_program', {
    party: PARTY,
    program: 'Chương trình mẫu',
  });
  for (let i = 0; i < 5; i++) await sale('2026-06-10');
  const pts = (await read('get_customer_loyalty', { party: PARTY })).points;
  t.ok(pts >= 500, `points earned in June: ${String(pts)}`);
});

test('July: 100,000 + VAT 10,000, 500 of it paid by points: [32] 100,000', async (t) => {
  const d = await sale('2026-07-15', { redeemLoyaltyPoints: 500 });
  t.equal(d.grandTotal, '109500.00', '110,000 less 500 points × 1 đồng');
  const r = await read('get_vat_return', { period: '2026-07' });
  t.deepEqual(
    [ind(r, '32'), ind(r, '33'), ind(r, '27'), ind(r, '28')],
    ['100000.00', '10000.00', '100000.00', '10000.00'],
    '[32] the sale’s net, not less the points; [33] its VAT; [27]/[28] follow'
  );
  const list = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  t.deepEqual(
    [list.total.net, list.total.vat],
    ['100000', '10000'],
    'the sales list: the same net and VAT'
  );
  const csv = (
    await read('get_vat_invoice_list', {
      kind: 'sales',
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
      format: 'csv',
    })
  ).csv as string;
  t.deepEqual(
    csv
      .split('\n')
      .filter((l) => l.includes(d.name) || l.startsWith(',Tổng'))
      .map((l) => l.split(',').slice(7, 10)),
    [
      ['100000', '0.1', '10000'],
      ['100000', '', '10000'],
      ['100000', '', '10000'],
    ],
    'the Bảng kê CSV: the row, the 10% total and the grand total read 100,000'
  );
  const b02 = await read('get_statutory_form', {
    form: 'VN-B02-DNN',
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  t.equal(
    b02.lines.find((l: Any) => l.code === '10').amounts.current,
    '100000.00',
    'B02-DNN line 10 (03/TNDN’s and the CIT checks’ revenue): 100,000'
  );
});

test('verifier-2 r123 S2 1: a discount after tax on the points’ account isn’t added back with them', async (t) => {
  // 6421 is TT133's account for both a discount and the program's expense:
  // the ledger merges them into one row, so only the points' value may be
  // added back. #122: the 5,500 discount after tax carries 500 of VAT, so
  // it posts 5,000 and both sales read 95,000 at VAT 9,500; the points stay
  // a way of paying in Vietnam (H-122-3).
  await fyo.singles.AccountingSettings?.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('6421'),
  } as never);
  const made: Any[] = [];
  for (const points of [0, 500]) {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: PARTY,
      date: '2026-08-20',
      enableDiscounting: true,
      discountAfterTax: true,
      discountPercent: 5,
      ...(points
        ? {
            loyaltyProgram: 'Chương trình mẫu',
            redeemLoyaltyPoints: true,
            loyaltyPoints: points,
          }
        : {}),
      items: [
        { item: ITEM, rate: fyo.pesa(100000), quantity: 1, tax: 'VAT-10-OUT' },
      ],
    } as never);
    await doc.runFormulas();
    await doc.sync();
    made.push({ schemaName: 'SalesInvoice', name: doc.name });
  }
  await post(made);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit'],
    filters: { referenceName: made[1].name, reverted: false },
  })) as Any[];
  t.deepEqual(
    rows
      .filter((r) => r.account === accountName('6421'))
      .map((r) => String(Math.round(Number(r.debit)))),
    ['5500'],
    'the ledger: one 6421 row, the 5,000 discount before VAT + 500 points'
  );
  const list = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    made.map(
      (m) => list.rows.find((r: Any) => r.invoice === m.name)?.net ?? null
    ),
    ['95000', '95000'],
    'discount only and discount + points: both 95,000 (the points added back, the discount not)'
  );
  const r = await read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    [ind(r, '32'), ind(r, '33')],
    ['190000.00', '19000.00'],
    '[32] 2 × 95,000; [33] 2 × 9,500 (#122: VAT on the discounted price)'
  );
  await fyo.singles.AccountingSettings?.setAndSync({
    enableDiscounting: false,
  } as never);
});

test('verifier-2 r123b S3 1: a discount on 5111, the points on 6421: only the points added back', async (t) => {
  // TT133's commoner set-up: a sales discount lowers revenue (5111), the
  // points stay on the program's 6421. Both sales read 95,000 (#122).
  await fyo.singles.AccountingSettings?.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('5111'),
  } as never);
  const made: Any[] = [];
  for (const points of [0, 500]) {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: PARTY,
      date: '2026-09-20',
      enableDiscounting: true,
      discountAfterTax: true,
      discountPercent: 5,
      ...(points
        ? {
            loyaltyProgram: 'Chương trình mẫu',
            redeemLoyaltyPoints: true,
            loyaltyPoints: points,
          }
        : {}),
      items: [
        { item: ITEM, rate: fyo.pesa(100000), quantity: 1, tax: 'VAT-10-OUT' },
      ],
    } as never);
    await doc.runFormulas();
    await doc.sync();
    made.push({ schemaName: 'SalesInvoice', name: doc.name });
  }
  await post(made);
  const list = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-09-01',
    toDate: '2026-09-30',
  });
  t.deepEqual(
    made.map(
      (m) => list.rows.find((r: Any) => r.invoice === m.name)?.net ?? null
    ),
    ['95000', '95000'],
    'discount only and discount + points: both 95,000'
  );
  await fyo.singles.AccountingSettings?.setAndSync({
    enableDiscounting: false,
  } as never);
});

test('verifier-2 r123 S4 1: a sale posted before the account was stored reads its program’s', async (t) => {
  const [july] = (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'date'],
      filters: { redeemLoyaltyPoints: true },
    })) as Any[]
  ).filter((r) => String(r.date).startsWith('2026-07'));
  await fyo.db.update('SalesInvoice', {
    name: july.name,
    loyaltyExpenseAccount: null,
  });
  fyo.doc.removeFromCache('SalesInvoice', july.name);
  t.equal(
    (await fyo.doc.getDoc('SalesInvoice', july.name)).loyaltyExpenseAccount ??
      null,
    null,
    'the July sale now stores no account'
  );
  const list = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  t.equal(
    list.total.net,
    '100000',
    'no stored account: the program’s 6421, as the posting does; still 100,000'
  );
});

test('verifier-2 r123b S4 (agent r192): a round-off on the points’ account isn’t added back as points', async (t) => {
  // LedgerPosting merges rows by account, so a round-off debit on 6421
  // (round-off account = the program's account) lands in the points' row.
  // No VND sale here posts one (probed), so the posted rows stand in for
  // it: 1 đồng less on 131, 1 more on 6421, as makeRoundOffEntry leaves it.
  const d = await sale('2026-10-20', { redeemLoyaltyPoints: 500 });
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'account', 'debit'],
    filters: { referenceName: d.name },
  })) as Any[];
  const ar = rows.find((r) => String(r.account).startsWith('131'));
  const pts = rows.find((r) => String(r.account).startsWith('6421'));
  t.deepEqual(
    [Number(ar?.debit), Number(pts?.debit)],
    [109500, 500],
    'as posted: 131 109,500, 6421 the 500 points'
  );
  await runLedgerMigration(
    fyo,
    {
      name: 'test-round-off-on-points',
      reason: 'stand in for a round-off debit merged into the points row',
      by: 'test',
    },
    async (writer) => {
      await writer.update({ name: ar.name, debit: fyo.pesa(109499) });
      await writer.update({ name: pts.name, debit: fyo.pesa(501) });
    }
  );
  const list = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-10-01',
    toDate: '2026-10-31',
  });
  t.equal(
    list.rows.find((r: Any) => r.invoice === d.name)?.net,
    '99999',
    'AR 109,499 − VAT 10,000 + the 500 points: the round-off stays out, as on a sale whose round-off goes elsewhere'
  );
  // Put the rows back: the documents' check at close ties AR to them.
  await runLedgerMigration(
    fyo,
    {
      name: 'test-round-off-undo',
      reason: 'restore the posted rows',
      by: 'test',
    },
    async (writer) => {
      await writer.update({ name: ar.name, debit: fyo.pesa(109500) });
      await writer.update({ name: pts.name, debit: fyo.pesa(500) });
    }
  );
});

test('b122: H-122-3 open, a Vietnam sale’s points stay a way of paying; an invoice discount still lowers the VAT base', async (t) => {
  // Lead's L-1, amended 12-12: until the accountant answers H-122-3
  // (team/lead/questions-vn-accountant.md), points redeemed in Vietnam
  // leave the VAT base alone (agent r190), unlike every other country.
  const points = await sale('2026-11-20', { redeemLoyaltyPoints: 500 });
  const doc = (await fyo.doc.getDoc('SalesInvoice', points.name)) as Invoice;
  t.deepEqual(
    [
      doc.taxes!.map((r) => r.amount!.float),
      doc.grandTotal!.float,
      (await doc.loadTaxBase()).carve.loyalty.float,
    ],
    [[10000], 109500, 0],
    'VAT 10,000 on the full 100,000; 109,500 owed; the points carve nothing'
  );
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit'],
    filters: { referenceName: points.name, reverted: false },
  })) as Any[];
  t.deepEqual(
    rows
      .filter((r) => r.account === accountName('6421'))
      .map((r) => Number(r.debit)),
    [500],
    '6421: the whole 500 in points'
  );
  await fyo.singles.AccountingSettings?.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('5111'),
  } as never);
  const disc = fyo.doc.getNewDoc('SalesInvoice', {
    party: PARTY,
    date: '2026-11-21',
    enableDiscounting: true,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(10000),
    loyaltyProgram: 'Chương trình mẫu',
    redeemLoyaltyPoints: true,
    loyaltyPoints: 500,
    items: [
      { item: ITEM, rate: fyo.pesa(100000), quantity: 1, tax: 'VAT-10-OUT' },
    ],
  } as never) as Invoice;
  await disc.runFormulas();
  await disc.sync();
  await post([{ schemaName: 'SalesInvoice', name: disc.name }]);
  const r = await read('get_vat_return', { period: '2026-11' });
  t.deepEqual(
    [disc.grandTotal!.float, ind(r, '32'), ind(r, '33')],
    [98500, '190000.00', '19000.00'],
    'a 10,000 invoice discount: VAT 9,000 on 90,000, 98,500 owed; [32] 100,000 + 90,000, [33] 10,000 + 9,000'
  );
  await fyo.singles.AccountingSettings?.setAndSync({
    enableDiscounting: false,
  } as never);
});

closeTestFyo(fyo, __filename);
