/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319, Vietnam: income spread over months beside tax on revenue: said
 * when the schedule is made, on each month's approval and among the revenue
 * still to sort. No figure changes. Synthetic (shared rule 9).
 */
import test from 'tape';
import { microRevenueTax } from '../microRevenueTax';
import { Any, closeAll, Company, group, make } from './vatCompany287';

const SI = 'SalesInvoice';
const JE = 'JournalEntry';
const LINE = {
  item: 'Dịch vụ',
  quantity: 1,
  rate: '12000000',
  tax: 'VAT-10-OUT',
  account: '3387',
};
const sold = async (c: Company, date: string) => {
  const { name } = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date,
    items: [LINE],
  });
  await c.post(SI, name);
  return name as string;
};
/** 12,000,000 received and put on 3387 by an entry, with no invoice. */
const received = async (c: Company, date: string, vat = false) => {
  const { name } = await c.write('create_draft_journal_entry', {
    date,
    lines: [
      { account: '1111', debit: vat ? '13200000' : '12000000' },
      { account: '3387', credit: '12000000' },
      ...(vat ? [{ account: '33311', credit: '1200000' }] : []),
    ],
  });
  await c.post(JE, name);
  return name as string;
};
const spread = (c: Company, type: string, name: string, more: Any = {}) =>
  c.write('create_allocation_schedule', {
    code: 'S1',
    kind: 'Deferred Revenue',
    sourceType: type,
    sourceName: name,
    balanceAccount: '3387',
    targetAccount: '5113',
    months: 12,
    ...more,
  });
/** A month's entry: what its approval says of tax, then posted. */
const month = async (c: Company, m: string) => {
  const d = await c.write('create_draft_allocations', { month: m });
  const { name } = d.journalEntry;
  const a = await c.write('request_approval', { schemaName: JE, name });
  const [one] = (await c.read('get_approval', { id: a.approval.id }))
    .allocationMonths;
  await c.post(JE, name);
  return { name: name as string, tax: (one.taxOnRevenue ?? []) as Any[] };
};
const en = (list: Any[] | undefined) => (list ?? []).map((w) => w.en as string);

test('319: spreading income where tax goes by revenue is said', async (t) => {
  const c = await make('micro', group(1));
  const s = await spread(c, JE, await received(c, '2026-10-05'));
  t.equal(s.incomeTaxNotes.length, 1);
  t.match(s.incomeTaxNotes[0].en, /takes it out of the month whose tax/);
  const oct = await month(c, '2026-10');
  t.match(oct.tax[0].en, /takes it out of the month whose tax/);
  const read = await microRevenueTax(c.fyo, '2026-10-01', '2026-12-31');
  t.equal(Number(read.totals.revenue), 1000000, 'the figure is as before');
  t.deepEqual(
    read.toSort.map((x) => [x.spread?.entry, Number(x.revenue)]),
    [[oct.name, 1000000]],
    'the entry is named'
  );
});

test('319: tax by revenue from January on', async (t) => {
  for (const [n, vat, income] of [
    [1, true, true],
    [2, true, false],
    [3, false, true],
  ] as const) {
    const c = await make('micro', group(4));
    const name = await sold(c, '2026-10-05');
    const s = await spread(c, SI, name);
    t.match(
      en(s.incomeTaxNotes).join(),
      /spread over the years/,
      'over a year'
    );
    t.deepEqual((await month(c, '2026-10')).tax, [], 'nothing before');
    await c.set(group(n, '2027-01-01'));
    for (const m of ['2026-11', '2026-12'])
      t.deepEqual((await month(c, m)).tax, [], `${m}: not yet`);
    const jan = await month(c, '2027-01');
    const said = en(jan.tax);
    t.equal(said.length, Number(vat) + Number(income), `group ${n}`);
    t.equal(
      said.some((w) => /was on invoice SINV-1001, with its VAT/.test(w)),
      vat,
      `group ${n}: VAT, not again`
    );
    t.equal(
      said.some((w) => /1,000,000 hasn't been taxed yet/.test(w)),
      income,
      `group ${n}: income tax, for the first time`
    );
    t.ok(said.every((w) => w.startsWith('Since 2027-01-01 ')));
    t.ok(jan.tax.every((w) => w.vi.startsWith('Từ ngày 01/01/2027, ')));
    const read = await microRevenueTax(c.fyo, '2027-01-01', '2027-03-31');
    t.deepEqual(
      read.toSort.map((x) => [x.spread?.entry, x.spread?.words.length]),
      [[jan.name, said.length]],
      'the page names the entry, with the same sentences'
    );
    t.deepEqual(read.toSort[0].spread?.documents, [
      { schemaName: JE, name: jan.name },
      { schemaName: SI, name },
    ]);
  }
});

test('319: a change that is saved already is said with the schedule', async (t) => {
  const c = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const name = await sold(c, '2026-08-05');
  await c.set({ vatMethod: { method: 'direct', effectiveFrom: '2026-11-01' } });
  const s = await spread(c, SI, name, { months: 5 });
  const said = en(s.incomeTaxNotes);
  t.equal(said.length, 1);
  t.match(
    said[0],
    /^Since 2026-11-01 .* months from then on was on invoice SINV-1001/
  );
  const short = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const quiet = await spread(short, SI, await sold(short, '2026-08-05'), {
    months: 5,
  });
  t.equal(quiet.incomeTaxNotes, undefined, 'one year, one method: nothing');
});

test('319: VAT is only said where the books show it', async (t) => {
  for (const vat of [true, false]) {
    const c = await make('micro', group(4));
    const name = await received(c, '2026-10-05', vat);
    await spread(c, JE, name);
    await c.set(group(1, '2027-01-01'));
    for (const m of ['2026-10', '2026-11', '2026-12']) await month(c, m);
    const [v, i] = (await month(c, '2027-01')).tax;
    t.match(
      v.en,
      vat
        ? new RegExp(`1,000,000 was on entry ${name}, with its VAT`)
        : new RegExp(
            `sees no VAT on entry ${name} for this month's 1,000,000. If VAT was never paid`
          )
    );
    t.ok(v.vi.includes(`bút toán ${name}`) && !v.vi.includes('hóa đơn'), v.vi);
    t.ok(i.vi.includes(`bút toán ${name}`) && !i.vi.includes('hóa đơn'), i.vi);
    t.match(i.en, new RegExp(`unless you took all of entry ${name}`));
  }
  // An invoice with no VAT.
  const c = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const { name } = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-08-05',
    items: [{ ...LINE, tax: null }],
  });
  await c.post(SI, name);
  await c.set({ vatMethod: { method: 'direct', effectiveFrom: '2026-11-01' } });
  const s = await spread(c, SI, name, { months: 5 });
  t.match(
    en(s.incomeTaxNotes).join(),
    /sees no VAT on invoice SINV-1001 for what is left/
  );
});

test('319: one tax by revenue then, the other later', async (t) => {
  for (const [was, is, then, later] of [
    [
      2,
      1,
      'VAT',
      /income tax as a percentage of revenue. This month's 1,000,000 hasn't been taxed yet/,
    ],
    [3, 2, 'income tax', /VAT as a percentage of revenue. Pacioli sees no VAT/],
    [1, 4, 'VAT and income tax', null],
  ] as const) {
    const c = await make('micro', group(was));
    await spread(c, JE, await received(c, '2026-10-05'));
    await c.set(group(is, '2027-01-01'));
    for (const m of ['2026-10', '2026-11', '2026-12']) {
      const { tax } = await month(c, m);
      t.equal(tax.length, 1, `${m}: once`);
      t.ok(
        tax[0].en.startsWith(
          `When this income was booked, this company paid ${then} as a percentage`
        ),
        tax[0].en
      );
    }
    const said = en((await month(c, '2027-01')).tax);
    t.equal(said.length, later ? 2 : 1, `group ${was} to ${is}`);
    if (later) t.match(said[1], later);
  }
});

test('319: VAT is the line’s own, not another line’s', async (t) => {
  for (const [own, other, says] of [
    [null, 'VAT-10-OUT', /sees no VAT on invoice SINV-1001/],
    ['VAT-10-OUT', null, /was on invoice SINV-1001, with its VAT/],
  ] as const) {
    const c = await make('micro', group(4));
    await c.write('create_item', {
      name: 'Khác',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: c.acc('5113'),
      expenseAccount: c.acc('6422'),
      tax: null,
    });
    const { name } = await c.write('create_draft_sales_invoice', {
      party: 'KH',
      date: '2026-10-05',
      items: [
        { ...LINE, tax: own },
        { item: 'Khác', quantity: 1, rate: '5000000', tax: other },
      ],
    });
    await c.post(SI, name);
    await spread(c, SI, name);
    await c.set(group(2, '2027-01-01'));
    for (const m of ['2026-10', '2026-11', '2026-12']) await month(c, m);
    const said = en((await month(c, '2027-01')).tax);
    t.equal(said.length, 1);
    t.match(said[0], says);
  }
});

test('319: not known before, by revenue later', async (t) => {
  const c = await make('tt133');
  const name = await received(c, '2026-08-05');
  await spread(c, JE, name, { months: 5 });
  await c.set({ vatMethod: { method: 'direct', effectiveFrom: '2026-09-01' } });
  t.deepEqual((await month(c, '2026-08')).tax, []);
  const { tax } = await month(c, '2026-09');
  t.equal(tax.length, 1);
  t.match(
    tax[0].en,
    /^Since 2026-09-01 this company pays VAT .* doesn't know how it paid before that\. .* 2,400,000 counts now/
  );
});

test('319: an import can’t put income there either', async (t) => {
  const HEAD =
    'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái';
  const load = (c: Company, account?: string) =>
    c.write('import_sales_invoices', {
      layout: 'vat-list',
      ...(account ? { account } : {}),
      content: [
        HEAD,
        '1C26TAA,1,05/08/2026,9900000102,Khách mẫu,1000000,10%,100000,VND,Gốc',
      ].join('\n'),
    });
  const direct = await make('tt133', {
    vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' },
  });
  const no = await load(direct, '3387');
  t.deepEqual(
    [no.created, no.refused.map((r: Any) => r.reason)],
    [0, ['LINE_ACCOUNT_TAX_ON_REVENUE']]
  );
  const yes = await load(direct);
  t.equal(yes.created, 1, `on 5113 it can: ${JSON.stringify(yes.refused)}`);
  const c = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const too = await load(c, '3387');
  t.equal(too.created, 1, `deduction: ${JSON.stringify(too.refused)}`);
});

test('close', closeAll);
