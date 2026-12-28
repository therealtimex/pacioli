/**
 * Issue 258: what is still on Vietnam's 8 % VAT rate, read by agents and the
 * owner; the owner's recorded extension (with a gap, corrected, taken back,
 * refused to a Delegate); an item's tax changed by update_item; and the
 * till, which goes on selling and names the items. Synthetic company; every
 * name and figure is made up (shared rule 9).
 */
import {
  recordedVatCuts,
  vatCutOn,
  vatCutReading,
  vatRateDay,
  withDeliveredOn,
  deliveredOnOf,
  withoutDeliveredOn,
} from 'models/regionalModels/vn/vatCut';
import { VN_VAT_CUT } from 'regional/vnVatCut';
import { HOUSEHOLD_VAT_CUT } from 'regional/vnHouseholdTax';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { vatCutStatus } from '../vatCutStatus';
import { accountName, setupVnTestFyo } from './vnFixture';
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-cut-258-02';
const CUSTOMER = 'Khách Mẫu';
const OWN = 'GTGT 8% (riêng)';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const key = () => `vat-cut-status-258-${++seq}-abcdefgh`;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: key(),
    agentId: 'tro-ly',
    reason: 'thử thuế suất 8%',
    ...input,
  });
const auth = { authorization: `Bearer ${TOKEN}` };
const settings = (body?: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: body ? 'POST' : 'GET',
      action: 'settings',
      ...(body
        ? {
            body: {
              approverId: 'Chủ',
              approverKind: 'human',
              reason: 'Nghị quyết mới',
              ...body,
            },
          }
        : {}),
      headers: auth,
    } as Any,
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const extend = (cuts: Any[], more: Record<string, unknown> = {}) =>
  twice.run(fyo, 'vatCutExtensions', () =>
    settings({ vatCutExtensions: { cuts }, ...more })
  );
const rows = async () =>
  (await fyo.db.getAllRaw('TaxFilingChoice', { fields: ['name'] })).length;

test('one source for the dates, and the day that decides', async (t) => {
  t.deepEqual(
    [HOUSEHOLD_VAT_CUT.from, HOUSEHOLD_VAT_CUT.through, HOUSEHOLD_VAT_CUT.url],
    [VN_VAT_CUT.from, VN_VAT_CUT.through, VN_VAT_CUT.url],
    'a household reads the same dates'
  );
  const spans = [
    { from: VN_VAT_CUT.from, through: VN_VAT_CUT.through, basis: 'a' },
  ];
  const day = (x: Any) => {
    const r = vatRateDay(spans, { side: 'sales', ...x });
    return [r.day, r.of, r.inForce, r.ended];
  };
  t.deepEqual(day({ invoiceDate: '2026-12-31', shipmentDate: '2027-01-05' }), [
    '2026-12-31',
    'invoice',
    true,
    false,
  ]);
  t.deepEqual(day({ invoiceDate: '2027-01-01' }), [
    '2027-01-01',
    'invoice',
    false,
    true,
  ]);
  t.deepEqual(
    day({
      invoiceDate: '2027-01-05',
      shipmentDate: '2027-01-02',
      deliveredOn: '2026-12-30',
    }),
    ['2027-01-02', 'shipment', false, true],
    "the shipment's day over a stated one"
  );
  t.deepEqual(day({ invoiceDate: '2027-01-05', deliveredOn: '2026-12-31' }), [
    '2026-12-31',
    'stated',
    true,
    false,
  ]);
  t.deepEqual(
    day({
      side: 'purchase',
      invoiceDate: '2027-01-05',
      shipmentDate: '2026-12-31',
    }),
    ['2027-01-05', 'invoice', false, true],
    "a bill goes by its own date, never the receipt's"
  );
  t.deepEqual(
    day({ invoiceDate: '2025-06-30' }).slice(2),
    [false, false],
    'before the cut: neither'
  );
  const said = withDeliveredOn('Bàn gỗ', '2026-12-30');
  t.deepEqual(
    [
      deliveredOnOf(said),
      withoutDeliveredOn(said),
      withDeliveredOn(said, '2026-12-29').match(/Đã giao/g)?.length,
      deliveredOnOf('Bàn gỗ'),
      deliveredOnOf('(Đã giao, hoàn thành ngày 31/02/2026)'),
    ],
    ['2026-12-30', 'Bàn gỗ', 1, null, null],
    'the day in a description, once, read back'
  );
  t.end();
});

test('setup, and nothing on 8 % says nothing', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.notOk('vatCut' in (await read('get_company_context')), 'context');
  const s = await read('get_vat_cut_status');
  t.deepEqual(
    [s.applies, s.counts.items, /Nothing here is on it/.test(s.whatToDo)],
    [true, 0, true]
  );
  t.equal(s.ownTemplates, null);
  // The bookkeeper's finding on v0.4.74: "nothing uses 8%" beside an own one.
  const own = (name: string, account: string, rate: number) =>
    fyo.doc.getNewDoc('Tax', { name, details: [{ account, rate }] }).sync();
  await own(OWN, accountName('33311'), 8);
  await own('Phí 8%', accountName('5111'), 8);
  await own('Thuế riêng 10%', accountName('33311'), 10);
  const n = await read('get_vat_cut_status');
  const none = {
    names: [OWN],
    counts: { items: 0, itemGroups: 0, recurring: 0 },
    items: [],
    itemGroups: [],
    recurring: [],
  };
  t.deepEqual(n.ownTemplates, none, 'its own VAT template at 8% only');
  t.notOk(/Nothing here is on it/.test(n.whatToDo), 'not "nothing"');
  t.match(
    n.whatToDo,
    /Nothing here is on VAT-8-OUT or VAT-8-IN\. The company also has a tax template of its own at 8%: GTGT 8% \(riêng\)\./
  );
  // The advice stands in full here too: nothing else in the answer gives it.
  for (const said of [
    /ask the Human which rate each item takes/,
    n.inForce
      ? /from the first day after 2026-12-31 \(update_item tax\), not before/
      : /can be changed now \(update_item tax\)/,
    /Draft recurring periods up to 2026-12-31 before changing/,
    /the owner records it in Settings; you can't/,
  ])
    t.equal(n.whatToDo.split(said).length, 2, `said once: ${String(said)}`);
  t.notOk(/as the others/.test(n.whatToDo), 'no others are explained');
  t.deepEqual(
    (await settings()).payload.settings.vatCut.ownTemplates,
    none,
    'in the owner’s Settings too'
  );
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await fyo.doc
    .getNewDoc('ItemGroup', { name: 'Đồ gỗ', tax: 'VAT-8-OUT' })
    .sync();
  await fyo.doc.getNewDoc('ItemGroup', { name: 'Đồ riêng', tax: OWN }).sync();
  for (const [name, more] of [
    ['Bàn 8', { tax: 'VAT-8-OUT' }],
    ['Ghế nhóm', { itemGroup: 'Đồ gỗ' }],
    ['Tủ 10', { tax: 'VAT-10-OUT', itemGroup: 'Đồ gỗ' }],
    ['Đèn riêng', { tax: OWN }],
    ['Kệ nhóm riêng', { itemGroup: 'Đồ riêng' }],
  ] as const)
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100000),
        for: 'Both',
        itemType: 'Service',
        trackItem: false,
        incomeAccount: accountName('5111'),
        expenseAccount: accountName('64227'),
        ...more,
      })
      .sync();
  t.end();
});

test('the list: items, their group, recurring, orders, quotes, drafts', async (t) => {
  const items = [
    { item: 'Tủ 10', quantity: 1, rate: '100000', tax: 'VAT-10-OUT' },
    { item: 'Bàn 8', quantity: 1, rate: '100000', tax: 'VAT-8-OUT' },
  ];
  const template = (name: string, lines: unknown[] = items) =>
    write('create_recurring_template', {
      name,
      documentType: 'SalesInvoice',
      body: { party: CUSTOMER, items: lines },
      frequency: 'monthly',
      dayOfMonth: 1,
      startDate: '2026-12-01',
    });
  await template('Thuê bàn');
  await template('Đã tắt');
  await template('Thuê đèn', [
    items[0],
    { item: 'Đèn riêng', quantity: 1, rate: '100000', tax: OWN },
  ]);
  await write('set_recurring_template_disabled', {
    name: 'Đã tắt',
    disabled: true,
  });
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items,
  });
  const quote = async () =>
    (
      await write('create_draft_quote', {
        party: CUSTOMER,
        date: '2026-12-20',
        items,
      })
    ).name as string;
  const open = await quote();
  const used = await quote();
  await write('convert_quote_to_invoice', { quote: used, date: '2026-12-21' });
  const draft = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-12-22',
    items,
  });
  const old = await fyo.doc.getDoc('SalesInvoice', draft.name, {
    skipDocumentCache: true,
  });
  await old.set('date', new Date(2027, 0, 5));
  await old.sync();

  const s = (await vatCutStatus(fyo, '2026-12-21'))!;
  t.deepEqual(s.items, [
    {
      name: 'Bàn 8',
      tax: 'VAT-8-OUT',
      fromGroup: null,
      usual: 'VAT-10-OUT',
    },
    {
      name: 'Ghế nhóm',
      tax: 'VAT-8-OUT',
      fromGroup: 'Đồ gỗ',
      usual: 'VAT-10-OUT',
    },
  ]);
  t.deepEqual(s.itemGroups, [{ name: 'Đồ gỗ', tax: 'VAT-8-OUT' }]);
  t.deepEqual(
    s.ownTemplates,
    {
      names: [OWN],
      counts: { items: 2, itemGroups: 1, recurring: 1 },
      items: [
        { name: 'Kệ nhóm riêng', tax: OWN, fromGroup: 'Đồ riêng' },
        { name: 'Đèn riêng', tax: OWN, fromGroup: null },
      ],
      itemGroups: [{ name: 'Đồ riêng', tax: OWN }],
      recurring: [
        {
          name: 'Thuê đèn',
          documentType: 'SalesInvoice',
          nextDue: '2026-12-01',
          lines: [2],
        },
      ],
    },
    'what is on its own template, apart from the lists and counts'
  );
  t.deepEqual(
    s.recurring.map((r) => [r.name, r.nextDue, r.lines]),
    [['Thuê bàn', '2026-12-01', [2]]],
    'a disabled one is left out'
  );
  t.deepEqual(
    s.orders.map((o) => [o.name, o.lines]),
    [[so.name, [2]]]
  );
  t.deepEqual(
    s.quotes.map((q) => [q.name, q.lines]),
    [[open, [2]]],
    'one invoiced already is left out'
  );
  t.deepEqual(
    s.drafts.map((d) => [d.name, d.date, d.lines]),
    [[draft.name, '2027-01-05', [2]]]
  );
  t.deepEqual(
    [s.inForce, s.through, (await vatCutStatus(fyo, '2027-01-01'))!.inForce],
    [true, '2026-12-31', false],
    'both sides of midnight'
  );
  const ctx = await read('get_company_context');
  t.deepEqual(
    [ctx.vatCut.stillOn8.items, ctx.vatCut.items],
    [2, ['Bàn 8', 'Ghế nhóm']],
    'the ordinary context says so too'
  );
  t.match(ctx.vatCut.message, /get_vat_cut_status/);
  const { whatToDo } = await read('get_vat_cut_status');
  t.match(
    whatToDo,
    /^8% VAT (applies|ended) .*own at 8%: GTGT 8% \(riêng\).*change them as the others\./,
    'its own template is said beside the lists as well'
  );
  t.equal(
    whatToDo.split('ask the Human which rate each item takes').length,
    2,
    'and the advice once'
  );
  const one = await read('get_vat_cut_status', { limit: 1 });
  t.deepEqual(
    [one.ownTemplates.items.length, one.ownTemplates.counts],
    [1, { items: 2, itemGroups: 1, recurring: 1 }],
    'the names by `limit`, the counts complete'
  );
  const card = await settings();
  t.deepEqual(
    [card.payload.settings.vatCut.counts.items, card.status],
    [2, 200],
    "and the owner's settings"
  );
  t.end();
});

test('the till sells on, and names the items', async (t) => {
  await fyo.doc.getNewDoc('Location', { name: 'Quầy' }).sync();
  await fyo.doc
    .getNewDoc('POSProfile', { name: 'Quầy 1', inventory: 'Quầy' })
    .sync();
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
    till: 'Quầy 1',
  });
  t.equal(opened.status, 200, JSON.stringify(opened.payload).slice(0, 200));
  const session = opened.payload.session.name as string;
  const price = async (day: string) => {
    const r = await till([session, 'price'], {
      customer: CUSTOMER,
      soldAt: `${day}T20:00:00`,
      lines: [
        { item: 'Bàn 8', quantity: 1 },
        { item: 'Tủ 10', quantity: 1 },
      ],
    });
    if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
    return r.payload.priced;
  };
  const before = await price('2026-12-31');
  t.notOk('vatCut' in before, '31/12: nothing said');
  const after = await price('2027-01-01');
  t.deepEqual(
    after.vatCut,
    { through: '2026-12-31', items: ['Bàn 8'] },
    '1/1: the item is named'
  );
  t.equal(after.grandTotal, before.grandTotal, 'the price is the same');
  t.end();
});

test("the owner records an extension; a Delegate can't", async (t) => {
  const half = {
    through: '2027-06-30',
    basis: 'Nghị quyết mẫu 999/2026/QH16',
  };
  const n = await rows();
  const delegate = await extend([half], { approverKind: 'delegate' });
  t.deepEqual(
    [delegate.payload.code, await rows()],
    ['OWNER_ONLY', n],
    'refused, nothing written'
  );
  for (const [cut, field] of [
    [{ ...half, through: '2026-12-30' }, 'through'],
    [{ ...half, through: '2072-06-30' }, 'through'],
    [{ ...half, from: '2026-12-31' }, 'from'],
    [{ ...half, from: '2099-01-01', through: '2099-06-30' }, 'from'],
    [{ ...half, basis: 'theo báo' }, 'basis'],
  ] as const) {
    const r = await extend([cut]);
    t.deepEqual(
      [r.payload.details?.field, await rows()],
      [`vatCutExtensions.cuts[0].${field}`, n],
      `refused on ${field}: ${JSON.stringify(cut).slice(0, 60)}`
    );
  }

  t.equal((await extend([half])).status, 200, 'saved');
  const on = async (day: string) => {
    const c = await vatCutOn(fyo, day);
    return [c.inForce, c.through];
  };
  t.deepEqual(
    [await on('2026-12-31'), await on('2027-01-01'), await on('2027-07-01')],
    [
      [true, '2026-12-31'],
      [true, '2027-06-30'],
      [false, '2027-06-30'],
    ],
    'in force with no gap'
  );
  const sale = (date: string) =>
    write('create_draft_sales_invoice', {
      party: CUSTOMER,
      date,
      items: [{ item: 'Bàn 8', quantity: 1, rate: '100000', tax: 'VAT-8-OUT' }],
    });
  t.equal((await sale('2027-06-30')).grandTotal, '108000.00', '8 % drafted');
  const late = await sale('2027-07-01').catch((e: Any) => e);
  t.match(
    late.message,
    /ended on 2027-06-30 \(Nghị quyết mẫu 999/,
    'its basis'
  );
  const due = await write('draft_due_recurring', { asOf: '2027-01-01' });
  t.ok(
    due.drafted.some((d: Any) => d.period === '2027-01-01'),
    'a recurring sale drafts at 8 % with no redraft'
  );

  // Corrected: with a gap, as in 2023.
  await extend([{ ...half, from: '2027-04-01' }]);
  t.deepEqual(
    [await on('2027-01-01'), await on('2027-03-31'), await on('2027-04-01')],
    [
      [false, '2026-12-31'],
      [false, '2026-12-31'],
      [true, '2027-06-30'],
    ],
    'the gap is at the usual rate'
  );
  // A day after the invoice's own can't have been its delivery, though 8 %
  // is in force on it.
  const early = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: new Date(2027, 1, 1),
  }) as Any;
  await early.append('items', {
    item: 'Bàn 8',
    quantity: 1,
    tax: 'VAT-8-OUT',
    description: withDeliveredOn('Bàn', '2027-04-05'),
  });
  const judged = (await vatCutReading(early))!.lines[0];
  t.deepEqual(
    [judged.of, judged.day, judged.ended],
    ['invoice', '2027-02-01', true],
    'a delivery day after the invoice decides nothing'
  );
  const same = await extend([{ ...half, from: '2027-04-01' }]);
  t.equal(
    same.payload.vatCutExtensionsRequest.changed,
    false,
    'the same again changes nothing'
  );
  await extend([]);
  t.deepEqual(
    [await recordedVatCuts(fyo), await on('2027-04-01')],
    [[], [false, '2026-12-31']],
    'taken back'
  );
  await fyo.doc
    .getNewDoc('TaxFilingChoice', {
      choice: 'vatCutEnd',
      value: '{"not":"a list"',
      approverId: 'Chủ',
    })
    .sync();
  t.deepEqual(
    await on('2027-01-01'),
    [false, '2026-12-31'],
    'an unreadable row: the shipped day'
  );
  t.end();
});

test("update_item changes an item's tax, on the record", async (t) => {
  const bad = await write('update_item', {
    name: 'Bàn 8',
    tax: 'Không có',
  }).catch((e: Any) => e);
  t.deepEqual(
    bad.details?.issues?.map((i: Any) => i.field),
    ['tax']
  );
  const out = await write('update_item', { name: 'Bàn 8', tax: 'VAT-10-OUT' });
  t.deepEqual(
    [out.before.tax, out.after.tax, out.item.tax, out.changed],
    ['VAT-8-OUT', 'VAT-10-OUT', 'VAT-10-OUT', true]
  );
  t.ok(out.auditRecord, 'recorded');
  const same = await write('update_item', { name: 'Bàn 8', tax: 'VAT-10-OUT' });
  t.equal(same.changed, false, 'the same again records nothing');
  const cleared = await write('update_item', { name: 'Bàn 8', tax: null });
  t.equal(cleared.item.tax, null, 'null clears it');
  t.deepEqual(
    (await vatCutStatus(fyo))!.items.map((i) => i.name),
    ['Ghế nhóm'],
    'off the list'
  );
  t.end();
});

test('360: each can be confirmed with a passkey', (t) => {
  twice.all(t, ['vatCutExtensions']);
  t.end();
});

closeTestFyo(fyo, __filename);
