/**
 * Issue 287, part 2b (task wo1): posted purchases whose VAT isn't where the
 * company's VAT method puts it. The list names them with what is left to
 * move, becomes empty when that was moved, and changes nothing by itself.
 * Before a method is saved, the owner is told what it would change.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { inputVatChange, purchaseVatCheck } from '../purchaseVatCheck';
import {
  Any,
  closeAll,
  Company,
  group,
  JE,
  LINE,
  make,
  PI,
  TOKEN,
} from './vatCompany287';
import { handleApprovalsRequest } from '../approverHttp';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { setPeriodLock } from 'models/closing/periodLock';
import { withReturnReason } from 'tests/helpers';

const method = (value: string, effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: value, effectiveFrom },
});
/** `accounts`: what each line is for, when that isn't the item's own. */
const billed = async (c: Company, more: Any = {}, accounts: string[] = []) => {
  const draft = await c.bill(more);
  if (accounts.length) {
    const doc = (await c.doc(PI, draft.name)) as Any;
    for (const [i, code] of accounts.entries())
      if (code) await doc.items[i].set('account', c.acc(code));
    await doc.sync();
  }
  await c.post(PI, draft.name);
  return draft.name as string;
};
const entry = async (c: Company, date: string, lines: Any[], links?: Any) => {
  const draft = await c.write('create_draft_journal_entry', {
    date,
    lines,
    ...(links ? { links } : {}),
  });
  await c.post(JE, draft.name);
  return draft.name as string;
};
const check = (c: Company) => c.read('get_purchase_vat_check');
const short = (list: Any) =>
  list.rows.map((r: Any) => [r.name, r.kinds.join('+'), Number(r.amount)]);
const settings = async (c: Company, query: Any = {}) => {
  const r = (await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'settings',
      query,
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;
  return { status: r.status, ...r.payload };
};

test('#287 2b: what was posted to 133 is listed once the method is direct', async (t) => {
  const c = await make('tt133');
  const service = await billed(c);
  const asset = await billed(c, { date: '2026-08-06' }, ['2111']);
  const prepaid = await billed(
    c,
    { date: '2026-08-07', items: [LINE, { ...LINE, item: 'Hàng' }] },
    ['', '242']
  );
  const own = await entry(c, '2026-08-08', [
    { account: c.acc('6422'), debit: '500000' },
    { account: c.acc('1331'), debit: '50000' },
    { account: c.acc('1111'), credit: '550000' },
  ]);
  const before = await check(c);
  t.deepEqual([before.toCost.rows, before.toDeduct.rows], [[], []]);
  t.notOk(before.steps, 'nothing to say');
  t.ok(/focus=vat-method/.test(before.vatMethod.missing), 'what to ask');

  await c.set(method('direct'));
  const ledger = await c.fyo.db.getAllRaw('AccountingLedgerEntry', {});
  const now = await check(c);
  t.deepEqual(short(now.toCost), [
    [service, 'cost', 100000],
    [asset, 'asset', 100000],
    [prepaid, 'cost+prepaid', 200000],
    [own, 'entry', 50000],
  ]);
  t.equal(Number(now.toCost.total), 450000);
  t.equal(now.vatMethod.method, 'direct');
  t.equal(Number(now.balance133), 450000);
  t.equal(now.toCost.rows[0].party, 'NCC');
  t.equal(
    !!now.steps.earlierYear,
    now.vatMethod.asOf > '2026-12-31',
    'said only when one is from an earlier year'
  );
  t.deepEqual(
    Object.keys(now.steps.byKind).sort(),
    ['asset', 'cost', 'entry', 'goods', 'prepaid'],
    'goods too: an entry may be for them'
  );
  t.ok(
    /sold or used since it was posted\? With one yes.* If all four are no: cancel the bill/.test(
      now.steps.first
    ),
    'the question about a sale comes before the cancel (issue 330)'
  );
  t.deepEqual(
    await c.fyo.db.getAllRaw('AccountingLedgerEntry', {}),
    ledger,
    'nothing is posted by it'
  );
  const file = await c.read('get_purchase_vat_check', { format: 'csv' });
  t.equal(file.rowCount, 4);
  t.ok(file.csv.includes(`2026-08-05,${service},NCC,`), file.csv);

  // The day is the bill's own invoice date.
  await c.set(method('deduction'));
  await c.set(method('direct', '2026-08-01'));
  t.equal((await check(c)).toCost.rows.length, 4);
  await c.set(method('deduction', '2026-08-01'));
  t.deepEqual((await check(c)).toCost.rows, [], 'put right: none');
});

test('#287 2b: what was moved comes off, by the entry linked to it', async (t) => {
  const c = await make('tt133');
  const one = await billed(c);
  const two = await billed(c, { date: '2026-08-06' });
  const own = await entry(c, '2026-08-08', [
    { account: c.acc('6422'), debit: '500000' },
    { account: c.acc('1331'), debit: '50000' },
    { account: c.acc('1111'), credit: '550000' },
  ]);
  await c.set(method('direct'));
  const move = (amount: string, links?: Any) =>
    entry(
      c,
      '2026-09-01',
      [
        { account: c.acc('6422'), debit: amount },
        { account: c.acc('1331'), credit: amount },
      ],
      links
    );
  await move('40000', [{ schemaName: PI, name: one }]);
  t.deepEqual(short((await check(c)).toCost), [
    [one, 'cost', 60000],
    [two, 'cost', 100000],
    [own, 'entry', 50000],
  ]);
  await move('30000');
  const now = await check(c);
  t.equal(Number(now.toCost.total), 210000, 'one linked to nothing is not');
  t.equal(Number(now.balance133), 180000, 'and the balance says so');
  const last = await move('210000', [
    { schemaName: PI, name: one },
    { schemaName: PI, name: two },
    { schemaName: JE, name: own },
  ]);
  t.deepEqual((await check(c)).toCost.rows, [], 'empty');
  await c.post(JE, last, 'cancel');
  t.equal((await check(c)).toCost.rows.length, 3, 'its cancel brings it back');
});

test('#287 2b: a debit note counts with its bill', async (t) => {
  const c = await make('tt133', undefined, false);
  const draft = await c.bill({ items: [{ ...LINE, quantity: 4 }] });
  const bill = (await c.doc(PI, draft.name)) as Any;
  await bill.submit();
  const note = withReturnReason(await bill.getReturnDoc()) as Any;
  await note.items[0].set('quantity', -1);
  await note.sync();
  await note.submit();
  await c.set(method('direct'));
  const [row] = (await check(c)).toCost.rows;
  t.deepEqual(
    [row.name, Number(row.amount), row.notes],
    [bill.name, 300000, [note.name]]
  );
  await (await c.doc(PI, note.name)).cancel();
  t.equal(Number((await check(c)).toCost.total), 400000);
});

test('#287 2b: goods taken out and brought in again at the price with VAT', async (t) => {
  const c = await make('tt133', undefined, false);
  const { fyo, location } = c;
  const post = async (schemaName: string, head: Any, row: Any) => {
    const d = fyo.doc.getNewDoc(schemaName, head) as Any;
    await d.append('items', row);
    await d.sync();
    await d.submit();
    return d;
  };
  const goods = { item: 'Hàng', quantity: 10, rate: 100000 };
  await post(
    'PurchaseReceipt',
    { party: 'NCC', date: new Date('2026-08-01T12:00:00') },
    { ...goods, location }
  );
  const draft = await c.bill({
    items: [{ ...goods, rate: '100000', tax: 'VAT-10-IN' }],
  });
  await (await c.doc(PI, draft.name)).submit();
  await c.set(method('direct'));
  t.deepEqual(short((await check(c)).toCost), [[draft.name, 'goods', 100000]]);
  const at = { item: 'Hàng', quantity: 10, account: c.acc('1331') };
  await post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: new Date('2026-09-01T10:00:00') },
    { ...at, fromLocation: location, rate: 100000 }
  );
  await post(
    'StockMovement',
    { movementType: 'MaterialReceipt', date: new Date('2026-09-01T11:00:00') },
    { ...at, toLocation: location, rate: 110000 }
  );
  const now = await check(c);
  t.deepEqual(now.toCost.rows, [], 'empty');
  t.equal(Number(now.balance133), 0);

  // Another receipt, billed on two days: the oldest bill's VAT comes off first.
  await c.set(method('deduction'));
  const names: string[] = [];
  for (const [day, quantity] of [
    ['2026-09-05', 6],
    ['2026-09-08', 4],
  ] as const) {
    await post(
      'PurchaseReceipt',
      { party: 'NCC', date: new Date(`${day}T09:00:00`) },
      { ...goods, quantity, location }
    );
    const d = await c.bill({
      date: day,
      items: [{ ...goods, quantity, rate: '100000', tax: 'VAT-10-IN' }],
    });
    await (await c.doc(PI, d.name)).submit();
    names.push(d.name);
  }
  await c.set(method('direct'));
  for (const [movementType, place, rate] of [
    ['MaterialIssue', 'fromLocation', 100000],
    // What went out first cost 110,000 each: 60,000 more comes back.
    ['MaterialReceipt', 'toLocation', 120000],
  ] as const)
    await post(
      'StockMovement',
      { movementType, date: new Date('2026-09-10T10:00:00') },
      { ...at, quantity: 6, [place]: location, rate }
    );
  t.deepEqual(short((await check(c)).toCost), [[names[1], 'goods', 40000]]);
});

test('#287 2b: the invoice’s own date counts, opening balances don’t, a closed month is said', async (t) => {
  const c = await make('tt133', undefined, false);
  const july = await c.bill({ date: '2026-08-05', invoiceDate: '2026-07-31' });
  await (await c.doc(PI, july.name)).submit();
  const august = await c.bill({ date: '2026-08-06' });
  await (await c.doc(PI, august.name)).submit();
  const opening = c.fyo.doc.getNewDoc(JE, {
    entryType: 'Opening Entry',
    date: new Date('2026-08-07T12:00:00'),
  }) as Any;
  await opening.append('accounts', { account: c.acc('1331'), debit: 70000 });
  await opening.append('accounts', { account: c.acc('1111'), credit: 70000 });
  await opening.sync();
  await opening.submit();
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(short((await check(c)).toCost), [[august.name, 'cost', 100000]]);
  await c.set(method('direct'));
  await setPeriodLock(c.fyo, {
    lockDate: '2026-07-31',
    approverId: 'chu',
    approverKind: 'human',
    reason: 'July is done',
  });
  t.deepEqual(
    (await check(c)).toCost.rows.map((r: Any) => [r.name, r.date, r.closed]),
    [
      [july.name, '2026-07-31', true],
      [august.name, '2026-08-06', false],
    ]
  );
});

test('#287 2b: a bill posted while the wrong method was saved', async (t) => {
  const c = await make('tt133', method('direct'));
  const wrong = await billed(c);
  t.deepEqual((await check(c)).toDeduct.rows, []);
  await c.set(method('deduction'));
  const now = await check(c);
  t.deepEqual(short(now.toDeduct), [[wrong, 'cost', 100000]]);
  t.ok(
    /^Ask the owner first: .*sold or used since it was posted\? With one yes.* If all four are no: cancel each bill and record it again/.test(
      now.stepsToDeduct
    ),
    'the questions come first, also when it is the only list'
  );
  t.notOk(now.steps);
  t.deepEqual(now.toCost.rows, []);
  t.deepEqual(
    await inputVatChange(c.fyo, '2026-12-31'),
    {},
    'a wrong save is no start: its VAT can be deducted'
  );
  await c.post(PI, wrong, 'cancel');
  await billed(c);
  t.deepEqual((await check(c)).toDeduct.rows, [], 'recorded again: gone');
  t.deepEqual(await c.balances('1331'), { 1331: 100000 });
});

test('#287 2b: goods revalued come off the bill of the day that counts', async (t) => {
  const c = await make('tt133', undefined, false);
  const { fyo, location } = c;
  const post = async (schemaName: string, head: Any, row: Any) => {
    const d = fyo.doc.getNewDoc(schemaName, head) as Any;
    await d.append('items', row);
    await d.sync();
    await d.submit();
  };
  const goods = { item: 'Hàng', quantity: 10, rate: 100000 };
  const bought = async (day: string) => {
    await post(
      'PurchaseReceipt',
      { party: 'NCC', date: new Date(`${day}T09:00:00`) },
      { ...goods, location }
    );
    const d = await c.bill({
      date: day,
      items: [{ ...goods, rate: '100000', tax: 'VAT-10-IN' }],
    });
    await (await c.doc(PI, d.name)).submit();
    return d.name as string;
  };
  const july = await bought('2026-07-10');
  const august = await bought('2026-08-10');
  const preview = async (from: string) =>
    (await settings(c, { vatMethod: 'direct', vatMethodFrom: from })).settings
      .vatMethodPreview.purchases.count;
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(short((await check(c)).toCost), [[august, 'goods', 100000]]);
  const revalue = async (from: number, to: number, time: string) => {
    for (const [movementType, place, rate] of [
      ['MaterialIssue', 'fromLocation', from],
      ['MaterialReceipt', 'toLocation', to],
    ] as const)
      await post(
        'StockMovement',
        { movementType, date: new Date(`2026-09-10T${time}`) },
        { ...goods, account: c.acc('1331'), [place]: location, rate }
      );
  };
  await revalue(100000, 104000, '10:00:00');
  t.deepEqual(short((await check(c)).toCost), [[august, 'goods', 60000]]);
  t.equal(await preview('2026-07-01'), 1, 'August’s share stays August’s');
  // First in, first out: these ten are the other lot, at 100,000.
  await revalue(100000, 106000, '11:00:00');
  const now = await check(c);
  t.deepEqual(now.toCost.rows, [], 'July’s bill was deducted: not its goods');
  t.equal(Number(now.balance133), 100000);
  t.equal(await preview('2026-07-01'), 1, `${july} would be, and only it`);
});

test('#287 2b: a bill in the cost leaves by the entry linked to it', async (t) => {
  const c = await make('tt133', method('direct', '2026-01-01'));
  const july = await billed(c, { date: '2026-07-10' });
  const august = await billed(c, { date: '2026-08-10' });
  // Direct from August only: July's VAT can be deducted.
  await c.set(method('deduction'));
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(short((await check(c)).toDeduct), [[july, 'cost', 100000]]);
  const back = (amount: string, bill: string) =>
    entry(
      c,
      '2026-08-20',
      [
        { account: c.acc('1331'), debit: amount },
        { account: c.acc('6422'), credit: amount },
      ],
      [{ schemaName: PI, name: bill }]
    );
  await back('30000', july);
  let now = await check(c);
  t.deepEqual(short(now.toDeduct), [[july, 'cost', 70000]]);
  t.deepEqual(now.toCost.rows, [], 'August’s entry is about July');
  const last = await back('70000', july);
  now = await check(c);
  t.deepEqual([now.toDeduct.rows, now.toCost.rows], [[], []], 'both empty');
  await c.post(JE, last, 'cancel');
  t.equal(Number((await check(c)).toDeduct.total), 70000);
  // The same for a bill whose VAT belongs in its cost is wrong.
  const wrong = await back('100000', august);
  t.deepEqual(short((await check(c)).toCost), [[wrong, 'entry', 100000]]);
});

test('#287 2b: a tax group from an earlier day, and other countries', async (t) => {
  const c = await make('micro');
  const bill = await billed(c);
  t.deepEqual((await check(c)).toCost.rows, [], 'no group yet: not known');
  await c.set(group(1));
  t.deepEqual(short((await check(c)).toCost), [[bill, 'cost', 100000]]);
  const system = c.fyo.singles.SystemSettings as Any;
  system.countryCode = 'de';
  t.equal(await purchaseVatCheck(c.fyo), null);
  system.countryCode = 'vn';
});

test('#287 2b: before it is saved, what a method would change', async (t) => {
  const c = await make('tt133');
  await billed(c, { date: '2026-07-10' });
  await billed(c);
  const ask = async (vatMethod: string, vatMethodFrom: string) =>
    (await settings(c, { vatMethod, vatMethodFrom })).settings
      ?.vatMethodPreview;
  const today = (await settings(c)).settings.vatMethod.asOf as string;
  const until = (from: string) => {
    const out: string[] = [];
    for (let i = 0; ; i++) {
      const m = new Date(Date.UTC(2026, Number(from.slice(5)) - 1 + i, 1))
        .toISOString()
        .slice(0, 7);
      if (m > today.slice(0, 7)) return out;
      out.push(m);
    }
  };
  const all = await ask('direct', '2026-01-01');
  t.deepEqual(all.months, until('2026-07'), 'from the first return there is');
  t.deepEqual([all.purchases.count, Number(all.purchases.vat)], [2, 200000]);
  const some = await ask('direct', '2026-08-01');
  t.deepEqual(some.months, until('2026-08'));
  t.equal(some.purchases.count, 1);
  const none = await ask('deduction', '2026-01-01');
  t.deepEqual(
    [none.months, none.purchases.count],
    [[], 0],
    'deduction: as it is made now'
  );
  t.equal(
    (await settings(c)).settings.vatMethod.method,
    null,
    'nothing is saved by asking'
  );
  const odd = await settings(c, {
    vatMethod: 'direct',
    vatMethodFrom: '2026-08-15',
  });
  t.notEqual(odd.status, 200);

  // A later change keeps its own days.
  await c.set(method('deduction', '2026-08-01'));
  t.deepEqual((await ask('direct', '2026-07-01')).months, ['2026-07']);
});

test('#287 2b: stopping leaves what the last return carried forward', async (t) => {
  const c = await make('tt133', method('deduction'));
  await billed(c, {
    date: '2026-07-10',
    items: [{ ...LINE, rate: '5000000' }],
  });
  await entry(c, '2026-07-20', [
    { account: c.acc('1111'), debit: '4400000' },
    { account: c.acc('5113'), credit: '4000000' },
    { account: c.acc('33311'), credit: '400000' },
  ]);
  t.deepEqual(await inputVatChange(c.fyo, '2026-12-31'), {});
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(await inputVatChange(c.fyo, '2026-07-31'), {}, 'not yet');
  t.deepEqual(
    await inputVatChange(c.fyo, '2026-12-31'),
    { left: { date: '2026-07-31', amount: '100000.00' } },
    '500,000 on 1331 less 400,000 on 33311'
  );
  await entry(c, '2026-08-01', [
    { account: c.acc('33311'), debit: '400000' },
    { account: c.acc('1331'), credit: '400000' },
  ]);
  t.equal(
    (await inputVatChange(c.fyo, '2026-12-31')).left?.amount,
    '100000.00',
    'what was left on that day, whatever is entered after it'
  );
  await entry(c, '2026-08-01', [
    { account: c.acc('6422'), debit: '100000' },
    { account: c.acc('1331'), credit: '100000' },
  ]);
  t.deepEqual(await inputVatChange(c.fyo, '2026-12-31'), {}, 'moved: gone');

  await c.set(method('deduction', '2026-10-01'));
  t.deepEqual(await inputVatChange(c.fyo, '2026-12-31'), {
    startedOn: '2026-10-01',
  });
});

test('#287 2b: a request the owner’s own change made out of date', async (t) => {
  const c = await make('tt133');
  const draft = await c.bill();
  const ask = async () =>
    (
      await c.write('request_approval', {
        schemaName: PI,
        name: draft.name,
      })
    ).approval.id as string;
  const approve = async (id: string) => {
    try {
      await decideApproval(
        c.fyo,
        id,
        {
          decision: 'approve',
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'ok',
        },
        TOKEN
      );
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const first = await ask();
  await c.set(method('direct'));
  const seen = await c.read('get_approval', { id: first });
  t.equal(seen.vatInCost?.who, 'direct', 'so its page names the method');
  t.ok(seen.postsDifferently?.vatInCost);
  const refused = await approve(first);
  t.ok(
    /VAT method or tax group in Settings was changed/.test(refused),
    refused
  );
  t.deepEqual(await c.balances('1331', '6422'), { 1331: 0, 6422: 0 });

  const second = await ask();
  await c.set(method('deduction'));
  const back = await c.read('get_approval', { id: second });
  t.ok(back.postsDifferently?.vatDeducted, 'the other way round');
  const again = await approve(second);
  t.ok(/can now deduct this bill's VAT/.test(again), again);
  t.equal(await approve(await ask()), '', 'asked again: it posts');

  // In a batch: approved while direct, and the method changed since.
  const other = await c.bill({ date: '2026-08-06' });
  await c.set(method('direct'));
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: other.name }],
  });
  await decideBatch(
    c.fyo,
    batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  await c.set(method('deduction'));
  const stopped = await c
    .write('submit_document', { schemaName: PI, name: other.name })
    .then(
      () => '',
      (e: Error) => e.message
    );
  t.ok(/can now deduct this bill's VAT/.test(stopped), stopped);
  const state = await c.read('get_batch_approval', {
    id: batch.id,
    checkCurrent: true,
  });
  t.equal(state.staleBecause, 'posts its VAT to be deducted');
  const gone = await c.discard(other.name);
  t.deepEqual(
    gone.lapsed.map((x: Any) => [x.id, x.kind]),
    [[batch.id, 'batch']],
    'the batch that can no longer post it lapses, and is named'
  );
  t.equal(
    await c.fyo.db.exists(PI, other.name),
    false,
    'the draft can be discarded'
  );
});

test('#287 2b: what is held until payment counts, as in [22]', async (t) => {
  const c = await make('tt133', method('deduction'));
  const HELD = 'Chờ trả 10';
  await c.fyo.doc
    .getNewDoc('Tax', {
      name: HELD,
      details: [
        {
          account: c.acc('1388'),
          rate: 10,
          payment_account: c.acc('1331'),
        },
      ],
    })
    .sync();
  const held = await billed(c, {
    date: '2026-07-10',
    items: [{ ...LINE, tax: HELD }],
  });
  t.deepEqual(await c.balances('1331', '1388'), { 1331: 0, 1388: 100000 });
  const next = await c.read('get_vat_return', { period: '2026-08' });
  const line22 = next.indicators.find((i: Any) => i.id === '22');
  t.equal(Number(line22.value), 100000);
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(await inputVatChange(c.fyo, '2026-12-31'), {
    left: { date: '2026-07-31', amount: '100000.00' },
  });
  await c.set(method('direct', '2026-07-01'));
  t.deepEqual(
    short((await check(c)).toCost),
    [[held, 'cost', 100000]],
    'listed though it isn’t paid yet'
  );
});

test('#287 2b: 154 and 241 are costs; an entry may be for goods', async (t) => {
  const c = await make('tt133', method('direct', '2026-09-01'));
  const kinds: Any = {};
  for (const [account, day] of [
    ['154', '2026-08-05'],
    ['2411', '2026-08-06'],
    ['2111', '2026-08-07'],
  ])
    kinds[account] = await billed(c, { date: day }, [account]);
  await c.set(method('deduction', '2026-01-01'));
  await c.set(method('direct', '2026-01-01'));
  const now = await check(c);
  t.deepEqual(short(now.toCost), [
    [kinds['154'], 'cost', 100000],
    [kinds['2411'], 'cost', 100000],
    [kinds['2111'], 'asset', 100000],
  ]);
  t.ok(now.steps.byKind.asset.startsWith('Debit the asset account it went to'));
});

test('#287 2b: the amount left goes once it was moved, and 133 says why', async (t) => {
  const c = await make('tt133', method('deduction'));
  await billed(c, { date: '2026-07-10' });
  const listed = await billed(c, { date: '2026-08-10' });
  await c.set(method('direct', '2026-08-01'));
  const left = async () => (await inputVatChange(c.fyo, '2026-12-31')).left;
  t.equal(Number((await left())?.amount), 100000);
  let now = await check(c);
  t.deepEqual(short(now.toCost), [[listed, 'cost', 100000]]);
  t.equal(now.earlierVatBefore, '2026-08-01', 'July’s VAT is on 133 too');
  await entry(c, '2026-08-20', [
    { account: c.acc('6422'), debit: '100000' },
    { account: c.acc('1331'), credit: '100000' },
  ]);
  now = await check(c);
  t.equal(await left(), undefined, 'moved: only the list’s is on 133');
  t.deepEqual(
    [short(now.toCost), Number(now.balance133), now.earlierVatBefore],
    [[[listed, 'cost', 100000]], 100000, undefined]
  );
});

/** An entry between the cost and 1331, linked to `to`. */
const moved = (c: Company, debit: string, to: Any[], amount = '100000') =>
  entry(
    c,
    '2026-09-01',
    [
      { account: c.acc(debit), debit: amount },
      { account: c.acc(debit === '6422' ? '1331' : '6422'), credit: amount },
    ],
    to
  );
const sentBack = async (c: Company, name: string) => {
  const bill = (await c.doc(PI, name)) as Any;
  const note = withReturnReason(await bill.getReturnDoc()) as Any;
  await note.sync();
  await c.post(PI, note.name);
};
const marked = (list: Any) =>
  list.rows.map((r: Any) => [r.name, Number(r.amount), !!r.tooMuch]);

test('#287 2b: a move of a wrong save is on the other list once it is put right', async (t) => {
  const c = await make('tt133');
  const bill = await billed(c);
  await c.set(method('direct'));
  const move = await moved(c, '6422', [{ schemaName: PI, name: bill }]);
  let now = await check(c);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []], 'moved');
  const { purchases } = (
    await settings(c, { vatMethod: 'deduction', vatMethodFrom: '2026-01-01' })
  ).settings.vatMethodPreview;
  t.deepEqual([purchases.count, Number(purchases.vat)], [1, 100000], 'preview');
  await c.set(method('deduction'));
  now = await check(c);
  t.deepEqual(marked(now.toDeduct), [[move, 100000, true]]);
  t.deepEqual([now.toCost.rows, Number(now.movedTooMuch)], [[], 100000]);
  t.ok(/`tooMuch`.*debits 1331/.test(now.stepsToDeduct), now.stepsToDeduct);
  t.notOk(/cancel each bill/.test(now.stepsToDeduct), 'no bill to cancel');
  const file = await c.read('get_purchase_vat_check', { format: 'csv' });
  t.ok(/đã chuyển thừa/.test(file.csv), 'the file says so');
  const back = await moved(c, '1331', [{ schemaName: JE, name: move }]);
  now = await check(c);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []], 'its opposite');
  await c.post(JE, back, 'cancel');
  await c.post(JE, move, 'cancel');
  now = await check(c);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []], 'or its cancel');

  // Made while the VAT could be deducted: for another reason, so by right.
  await moved(c, '6422', [{ schemaName: PI, name: bill }]);
  t.deepEqual((await check(c)).toDeduct.rows, [], 'the accountant’s own');
});

test('#287 2b: an entry that also moved a purchase it isn’t linked to', async (t) => {
  const c = await make('tt133');
  const one = await billed(c);
  const two = await billed(c, { date: '2026-08-06' });
  await c.set(method('direct'));
  const both = await moved(
    c,
    '6422',
    [{ schemaName: PI, name: one }],
    '200000'
  );
  let now = await check(c);
  t.deepEqual(marked(now.toCost), [[two, 100000, false]]);
  t.deepEqual(marked(now.toDeduct), [[both, 100000, true]], 'both are named');
  t.ok(/follow no step for that purchase either/.test(now.stepsToDeduct));
  // Two entries that cancel out link both.
  await moved(c, '1331', [{ schemaName: JE, name: both }]);
  await moved(c, '6422', [{ schemaName: PI, name: two }]);
  now = await check(c);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []]);
  t.deepEqual(await c.balances('1331', '6422'), { 1331: 0, 6422: 2200000 });

  // Part of it is too much: the opposite is for that part only.
  const d = await make('tt133', undefined, false);
  const draft = await d.bill({ items: [{ ...LINE, quantity: 5 }] });
  const bill = (await d.doc(PI, draft.name)) as Any;
  await bill.submit();
  await d.set(method('direct'));
  const entryOf = async (debit: string, to: Any[], amount: string) => {
    const x = await d.write('create_draft_journal_entry', {
      date: '2026-09-01',
      lines: [
        { account: d.acc(debit), debit: amount },
        {
          account: d.acc(debit === '6422' ? '1331' : '6422'),
          credit: amount,
        },
      ],
      links: to,
    });
    await (await d.doc(JE, x.name)).submit();
    return x.name as string;
  };
  const all = await entryOf(
    '6422',
    [{ schemaName: PI, name: bill.name }],
    '500000'
  );
  const note = withReturnReason(await bill.getReturnDoc()) as Any;
  await note.items[0].set('quantity', -1);
  await note.sync();
  await note.submit();
  now = await check(d);
  t.deepEqual(marked(now.toDeduct), [[all, 100000, true]], 'one of five');
  await entryOf('1331', [{ schemaName: JE, name: all }], '100000');
  now = await check(d);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []]);
});

test('#287 2b: the entry that links least goes first; the preview says what is more', async (t) => {
  const c = await make('tt133');
  const bills: string[] = [];
  for (const date of ['2026-07-05', '2026-07-06', '2026-08-05', '2026-08-06'])
    bills.push(await billed(c, { date }));
  const [a, b, d, e] = bills.map((name) => ({ schemaName: PI, name }));
  await c.set(method('direct'));
  // Whichever was made first.
  await moved(c, '6422', [a, b]);
  await moved(c, '6422', [a]);
  await moved(c, '6422', [d]);
  await moved(c, '6422', [d, e]);
  let now = await check(c);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []]);

  // One entry for July and August, and August can be deducted after all.
  const g = await make('tt133');
  const july = await billed(g, { date: '2026-07-05' });
  const august = await billed(g, { date: '2026-08-05' });
  await g.set(method('direct'));
  const one = await moved(
    g,
    '6422',
    [july, august].map((name) => ({ schemaName: PI, name })),
    '200000'
  );
  await g.set(method('deduction', '2026-08-01'));
  now = await check(g);
  t.deepEqual(marked(now.toDeduct), [[one, 100000, true]]);
  const { purchases } = (
    await settings(g, { vatMethod: 'deduction', vatMethodFrom: '2026-07-01' })
  ).settings.vatMethodPreview;
  t.deepEqual([purchases.count, Number(purchases.vat)], [1, 100000], 'July’s');

  // The mirror: in the cost, and moved to 133.
  const h = await make('tt133', method('direct'));
  const x = { schemaName: PI, name: await billed(h) };
  const y = { schemaName: PI, name: await billed(h, { date: '2026-08-06' }) };
  await h.set(method('deduction'));
  await moved(h, '1331', [x, y]);
  await moved(h, '1331', [x]);
  now = await check(h);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []]);
});

test('#287 2b: the VAT an entry booked itself, moved and then put right', async (t) => {
  const c = await make('tt133');
  const own = await entry(c, '2026-08-08', [
    { account: c.acc('6422'), debit: '1000000' },
    { account: c.acc('1331'), debit: '100000' },
    { account: c.acc('1111'), credit: '1100000' },
  ]);
  await c.set(method('direct'));
  t.deepEqual(marked((await check(c)).toCost), [[own, 100000, false]]);
  const move = await moved(c, '6422', [{ schemaName: JE, name: own }]);
  let now = await check(c);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []], 'moved');
  // It isn't the opposite of what it moved, nor used up by it.
  await c.set(method('deduction'));
  now = await check(c);
  t.deepEqual(marked(now.toDeduct), [[move, 100000, true]]);
  t.deepEqual(now.toCost.rows, []);
});

test('#287 2b: a purchase sent back after its VAT was moved', async (t) => {
  // Direct: the other bill still has to be moved, and this one put back.
  const c = await make('tt133');
  const one = await billed(c);
  const two = await billed(c, { date: '2026-08-06' });
  await c.set(method('direct'));
  const move = await moved(c, '6422', [{ schemaName: PI, name: one }]);
  await sentBack(c, one);
  let now = await check(c);
  t.deepEqual(marked(now.toCost), [[two, 100000, false]]);
  t.deepEqual(marked(now.toDeduct), [[move, 100000, true]]);
  await moved(c, '1331', [{ schemaName: PI, name: one }]);
  now = await check(c);
  t.deepEqual(marked(now.toCost), [[two, 100000, false]], 'only it is left');
  t.deepEqual(now.toDeduct.rows, []);
  t.equal(Number(now.balance133), 100000);

  // VAT of July, before the company stopped, is still there: said.
  await c.set(method('deduction'));
  await billed(c, { date: '2026-07-10' });
  await c.set(method('direct', '2026-08-01'));
  await c.post(
    JE,
    await moved(c, '6422', [{ schemaName: PI, name: one }]),
    'cancel'
  );
  await moved(c, '6422', [{ schemaName: PI, name: one }]);
  now = await check(c);
  t.deepEqual(marked(now.toCost), [[two, 100000, false]]);
  t.equal(Number(now.movedTooMuch), 100000);
  t.equal(Number(now.balance133), 100000);
  t.equal(now.earlierVatBefore, '2026-08-01');

  // By its tax group: nothing was saved when the entry was made.
  const m = await make('micro');
  const early = await billed(m);
  const by = await moved(m, '6422', [{ schemaName: PI, name: early }]);
  await sentBack(m, early);
  t.deepEqual((await check(m)).toDeduct.rows, [], 'not known yet');
  await m.set(group(1));
  t.deepEqual(marked((await check(m)).toDeduct), [[by, 100000, true]]);

  // A tax group saved by mistake, and put right: as with the method.
  const g = await make('micro', group(3));
  const third = await billed(g);
  await g.set(group(2));
  const mistake = await moved(g, '6422', [{ schemaName: PI, name: third }]);
  t.deepEqual((await check(g)).toDeduct.rows, []);
  await g.set(group(3));
  now = await check(g);
  t.deepEqual(marked(now.toDeduct), [[mistake, 100000, true]]);
  await g.post(JE, mistake, 'cancel');
  await moved(g, '6422', [{ schemaName: PI, name: third }]);
  t.deepEqual((await check(g)).toDeduct.rows, [], 'made in group 3: by right');

  // The mirror: posted into the cost, moved to 133, then sent back.
  const d = await make('tt133', method('direct'));
  const bill = await billed(d);
  await d.set(method('deduction'));
  const other = await moved(d, '1331', [{ schemaName: PI, name: bill }]);
  t.deepEqual((await check(d)).toCost.rows, []);
  await sentBack(d, bill);
  now = await check(d);
  t.deepEqual(marked(now.toCost), [[other, 100000, true]]);
  t.deepEqual(now.toDeduct.rows, []);
  t.ok(/credits 1331/.test(now.steps.tooMuch), now.steps.tooMuch);
  t.ok(
    /the first three are no for the entry's own month/.test(now.steps.tooMuch),
    'the question about goods is for a bill'
  );
  t.deepEqual(now.steps.byKind, {}, 'no step for a purchase');
  await moved(d, '6422', [{ schemaName: JE, name: other }]);
  now = await check(d);
  t.deepEqual([now.toCost.rows, now.toDeduct.rows], [[], []]);
});

test('close', closeAll);
