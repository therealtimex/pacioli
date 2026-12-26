/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: a purchase line may name a fixed asset account, and an update
 * never moves a line to another account without being told. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import { onFixedAsset } from 'models/baseModels/Tax/counterpartTax';
import { fixedAssetVatTemplateName } from 'regional/vn';
import { listApprovalRecords } from '../approvals';
import { lineAccountIssues } from '../lineAccount';
import { Any, closeAll, Company, JE, make, PI } from './vatCompany287';

const DAY = '2026-08-05';
const TSCD = fixedAssetVatTemplateName('10');
const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const HEAD =
  'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái';
/** The import's own item. */
const BOUGHT = 'Hàng hóa, dịch vụ mua vào';
/** Each chart, with its account for a car. */
const CHARTS = [
  ['tt133', '2111'],
  ['tt99', '211'],
] as const;

const addTscd = (c: Company, name = TSCD, rate = '10') =>
  c.write('create_tax_template', {
    name,
    details: [{ account: '1332', rate }],
  });
const line = (more: Any = {}) => ({
  item: 'Dịch vụ',
  quantity: 1,
  rate: '2000000000',
  tax: 'VAT-10-IN',
  ...more,
});
const imported = async (c: Company, account: string, net: number, n: string) =>
  (
    await c.write('import_purchase_invoices', {
      layout: 'vat-list',
      account,
      content: [
        HEAD,
        `1C26TAA,${n},05/08/2026,0109990009,NCC,${net},10%,${net / 10},VND,Gốc`,
      ].join('\n'),
    })
  ).documents[0].name as string;
const update = (c: Company, name: string, items: Any[]) =>
  c.write('update_draft_invoice', {
    schemaName: PI,
    name,
    party: 'NCC',
    date: DAY,
    items,
  });
const linesOf = async (c: Company, name: string) =>
  ((await c.doc(PI, name)) as Any).items.map((r: Any) => r.account);
const ledgerOf = async (c: Company, name: string) =>
  (
    (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'debit', 'credit'],
      filters: { referenceType: PI, referenceName: name },
    })) as Any[]
  )
    .map((r) => [r.account, r.party, Number(r.debit), Number(r.credit)])
    .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
/** The refusal's codes and fields, or null. */
const refusal = async (p: Promise<unknown>): Promise<Any> => {
  try {
    await p;
    return null;
  } catch (e) {
    const issues = (e as Any).details?.issues ?? [];
    return issues.length
      ? issues.map((i: Any) => [i.field, i.code])
      : (e as Error).message;
  }
};
const boxes = async (c: Company, ...ids: string[]) => {
  const r = await c.read('get_vat_return', { period: '2026-08' });
  return ids.map((id) =>
    Number(r.indicators.find((i: Any) => i.id === id)?.value ?? 0)
  );
};

test('381: a bill on a fixed asset posts as the import’s, in both charts', async (t) => {
  for (const [type, car] of CHARTS) {
    for (const own of [false, true]) {
      const c = await make(type, DEDUCTS);
      if (own) await addTscd(c);
      const byImport = await imported(c, car, 2000000000, '1');
      const d = await c.bill({
        items: [line({ account: car, tax: own ? TSCD : 'VAT-10-IN' })],
        invoiceSeries: '1C26TAA',
        invoiceNumber: '2',
        invoiceDate: DAY,
      });
      const said = d.fixedAssetLines;
      t.deepEqual(
        said.lines,
        [{ line: 1, account: c.acc(car), byItem: false }],
        `${type}: said`
      );
      t.deepEqual(said.on1331, own ? undefined : [TSCD], 'its VAT on 1331');
      t.ok(/create_fixed_asset/.test(said.message), 'the register');
      const { snapshot } = await c.post(PI, d.name);
      t.equal(snapshot.items[0].account, c.acc(car), 'signed with the account');
      await c.post(PI, byImport);
      const rows = await ledgerOf(c, d.name);
      t.ok(
        rows.some((r) => r[0] === c.acc(own ? '1332' : '1331')),
        'the VAT’s account'
      );
      t.deepEqual(rows, await ledgerOf(c, byImport), 'row by row');
      t.deepEqual(
        await boxes(c, '23', '24', '25'),
        [4000000000, 400000000, 400000000],
        'both on the return'
      );
      const { issues } = await c.read('get_vat_return', { period: '2026-08' });
      t.deepEqual(
        issues.find((i: Any) => i.code === 'BILLS_CAR_LIMIT')?.documents.sort(),
        [d.name, byImport].sort(),
        'the car question is asked of both'
      );
    }
  }
});

test('381: the item’s own account by its code', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const usual = c.acc('6422');
  const accounts = (d: Any) => d.items.map((l: Any) => l.account);
  const draft = await c.bill({ items: [line({ account: '2111' })] });
  t.deepEqual(accounts(draft), [c.acc('2111')]);
  const back = await c.write('update_draft_invoice', {
    schemaName: PI,
    name: draft.name,
    party: 'NCC',
    date: '2026-08-05',
    items: [line({ account: '6422' })],
  });
  t.deepEqual(accounts(back), [usual], 'on an update');
  t.equal(
    await refusal(c.bill({ items: [line({ account: '6422' })] })),
    null,
    'on a new draft'
  );
});

for (const [type, group, leasedGroup] of [
  ['tt133', '211', '2112'],
  ['tt99', '211', '212'],
] as const)
  test(`381: ${type}, get_company_context names the accounts a line may name`, async (t) => {
    const c = await make(type, DEDUCTS);
    const listed = async () =>
      ((await c.read('get_company_context')).fixedAssetAccounts ?? []) as Any[];
    const kinds = async () =>
      Object.fromEntries((await listed()).map((a) => [a.name, a.kind]));
    const add = async (
      name: string,
      parentAccount: string,
      accountNumber?: string
    ) =>
      (
        await c.write('create_account', {
          name,
          parentAccount: c.acc(parentAccount),
          isGroup: false,
          ...(accountNumber ? { accountNumber } : {}),
        })
      ).account.name as string;
    const before = await kinds();
    for (const code of [type === 'tt133' ? '2113' : '213', '217'])
      t.equal(before[c.acc(code)], 'owned', code);
    t.notOk(before[c.acc('242')], 'not for costs paid in advance');
    if (type === 'tt133') {
      t.equal(before[c.acc('2111')], 'owned');
      t.equal(before[c.acc('2112')], 'leased');
      t.equal(before[c.acc('2412')], 'inProgress');
      t.notOk(before[c.acc('211')], 'no group');
      const van = await add('Xe tải nhẹ', group, '2118');
      t.equal((await kinds())[van], 'owned', 'the company’s own');
      const off = await add('Xe đã ngừng', group, '2119');
      await c.write('set_account_disabled', { account: off, disabled: true });
      t.notOk((await kinds())[off], 'one that is off isn’t offered');
      const d = await c.bill({ items: [line({ account: van })] });
      t.deepEqual(await linesOf(c, d.name), [van], 'and a line takes it');
    } else t.equal(before[c.acc(leasedGroup)], 'leased');
    // One from an older file, without a number.
    const none = c.fyo.doc.getNewDoc('Account', {
      name: 'Aaa không số',
      rootType: 'Asset',
      accountType: 'Fixed Asset',
      parentAccount: c.acc(group),
      isGroup: false,
    } as Any);
    await none.sync();
    const names = (await listed()).map((a) => a.name);
    t.equal(names.at(-1), none.name, 'it comes last');
    const numbers = [];
    for (const name of names.slice(0, -1))
      numbers.push(await c.fyo.getValue('Account', name, 'accountNumber'));
    t.ok(numbers.every(Boolean), 'the others have one');
    t.deepEqual(numbers, [...numbers].sort(), 'and are in its order');
    for (const { name } of await listed())
      t.equal(
        await refusal(c.bill({ items: [line({ account: name })] })),
        null,
        name
      );
  });

test('381: which accounts, and each refusal by its code', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const tried = async (more: Any) => refusal(c.bill({ items: [line(more)] }));
  const at = (code: string) => [['items[0].account', code]];
  for (const account of ['2111', '2112', '217', '2412', c.acc('2413')])
    t.equal(await tried({ account }), null, account);
  for (const account of ['6421', '153', '2141', '1331'])
    t.deepEqual(
      await tried({ account }),
      at('LINE_ACCOUNT_NOT_ALLOWED'),
      account
    );
  for (const account of ['211', '99999'])
    t.deepEqual(await tried({ account }), at('LINE_ACCOUNT_NOT_USABLE'));
  t.deepEqual(
    await tried({ account: '2111', item: 'Hàng', tax: null }),
    at('LINE_ACCOUNT_STOCK_ITEM')
  );
  t.equal(await tried({ account: null }), null, 'null: the item’s');
  t.deepEqual(
    (
      await lineAccountIssues(c.fyo, {
        schemaName: PI,
        items: [line({ account: '2111' })],
        onDraft: [],
        receipt: 'PREC-1001',
      })
    ).map((i) => [i.field, i.code]),
    at('LINE_ACCOUNT_FROM_RECEIPT'),
    'a bill made from a receipt'
  );

  // An account of the company's own, without a number, and one numbered so
  // that is no asset.
  const own = async (name: string, parentAccount: string, more: Any = {}) => {
    const { rootType } = (await c.doc('Account', parentAccount)) as Any;
    const doc = c.fyo.doc.getNewDoc('Account', {
      name,
      parentAccount,
      rootType,
      ...more,
    });
    await doc.sync();
    return doc.name as string;
  };
  await addTscd(c);
  const group = (await c.doc('Account', c.acc('2111'))) as Any;
  const van = await own('Xe tải', group.parentAccount);
  const coded = await own('Xe con', group.parentAccount, {
    accountNumber: 'XE-01',
  });
  t.equal(await tried({ account: coded }), null, 'a code of its own');
  t.equal(await onFixedAsset(c.fyo, coded), true);
  const bill = await c.bill({ items: [line({ account: van, tax: TSCD })] });
  t.deepEqual(await linesOf(c, bill.name), [van], 'without a number');
  const onVan = await c.bill({ items: [line({ account: van })] });
  t.deepEqual(onVan.fixedAssetLines.on1331, [TSCD], 'its VAT is an asset’s');
  const refused = await c
    .bill({ items: [line({ account: '6421' })] })
    .catch((e: Any) => e);
  t.deepEqual(refused.details.issues[0].allowed, ['fixedAsset', 'prepaid']);
  // One with a number of its own is what that says, also under 211.
  const prepaid = await own('2428 Khác', group.parentAccount, {
    accountNumber: '2428',
  });
  t.deepEqual(
    await tried({ account: prepaid }),
    at('LINE_ACCOUNT_NOT_ALLOWED')
  );
  t.equal(await onFixedAsset(c.fyo, prepaid), false);
  const cost = (await c.doc('Account', c.acc('6422'))) as Any;
  const odd = await own('2119 Chi phí', cost.parentAccount, {
    accountNumber: '2119',
  });
  t.deepEqual(
    await tried({ account: odd }),
    at('LINE_ACCOUNT_NOT_ALLOWED'),
    'an expense'
  );
});

test('381: a leased asset’s VAT, and one that can’t be deducted', async (t) => {
  const c = await make('tt99', DEDUCTS);
  await addTscd(c);
  const name = await imported(c, '212', 100000000, '1');
  const d = (await c.doc(PI, name)) as Any;
  t.deepEqual(
    d.taxes.map((r: Any) => r.account),
    [c.acc('1332')],
    '212: on 1332'
  );
  const h = await make('household');
  const b = await h.bill({
    items: [line({ account: '2111', rate: '100000000' })],
  });
  t.notOk(b.fixedAssetLines.on1331, 'nothing of 1332');
  await h.post(PI, b.name);
  t.deepEqual(
    await h.balances('2111', '133', '331'),
    { 2111: 110000000, 133: 0, 331: -110000000 },
    'the VAT in the cost of the asset'
  );
});

test('381: an update never moves a line without being told', async (t) => {
  for (const [type, car] of CHARTS) {
    // The import's item has the account of its first use.
    for (const [first, then] of [
      [car, '6422'],
      [car, '242'],
      ['6422', '242'],
      ['6422', car],
    ]) {
      const label = `${type}, first ${first}, then ${then}`;
      const c = await make(type, DEDUCTS);
      await imported(c, first, 5000000, '1');
      const name = await imported(c, then, 5000000, '2');
      const same = { item: BOUGHT, quantity: 1, rate: '5000000' };
      const items = [{ ...same, tax: 'VAT-10-IN' }];
      const before = await linesOf(c, name);
      t.deepEqual(before, [c.acc(then)], label);
      t.deepEqual(
        await refusal(update(c, name, items)),
        [['items[0].account', 'LINE_ACCOUNT_LEFT_OUT']],
        'left out'
      );
      t.deepEqual(await linesOf(c, name), before, 'the draft as it was');
      await update(c, name, [{ ...items[0], account: then }]);
      t.deepEqual(await linesOf(c, name), before, 'said again: kept');
      const d = await update(c, name, [{ ...items[0], account: null }]);
      t.deepEqual(await linesOf(c, name), [c.acc(first)], 'null: the item’s');
      t.deepEqual(
        d.fixedAssetLines?.lines.map((l: Any) => l.byItem),
        first === car ? [true] : undefined,
        'said when the item puts it on a fixed asset'
      );
      t.equal(await refusal(update(c, name, items)), null, 'nothing to say');
    }
  }
});

test('381: an update sets, moves and clears it; the approval goes stale', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const d = await c.bill({ items: [line()] });
  t.notOk(d.fixedAssetLines, 'a cost: nothing said');
  await update(c, d.name, [line({ account: '2111' })]);
  t.deepEqual(await linesOf(c, d.name), [c.acc('2111')]);
  await c.write('request_approval', { schemaName: PI, name: d.name });
  const moved = await update(c, d.name, [line({ account: '2412' })]);
  t.equal(moved.approvalsInvalidated.length, 1, 'by the account alone');
  t.ok(/241 only collects/.test(moved.fixedAssetLines.message), 'until ready');
  t.notOk(
    /create_fixed_asset/.test(moved.fixedAssetLines.message),
    'work in progress isn’t in the register yet'
  );
  t.deepEqual(
    (await listApprovalRecords(c.fyo, { schemaName: PI, name: d.name })).length,
    1
  );
  // Another item and an account in one call: the item is set first.
  await c.write('create_item', {
    name: 'Xe',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  await update(c, d.name, [line({ item: 'Xe', account: '2111' })]);
  t.deepEqual(await linesOf(c, d.name), [c.acc('2111')], 'another item');
  await update(c, d.name, [line({ item: 'Xe', account: null })]);
  t.deepEqual(await linesOf(c, d.name), [c.acc('6422')], 'cleared');
});

test('381: 1332 for a bill by hand and for an import, each to its end', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const d = await c.bill({ items: [line({ account: '2111' })] });
  t.ok(/change the line's tax/.test(d.fixedAssetLines.message));
  const name = await imported(c, '2111', 5000000, '1');
  const said = (
    await update(c, name, [
      {
        item: BOUGHT,
        quantity: 1,
        rate: '5000000',
        tax: 'VAT-10-IN',
      },
    ])
  ).fixedAssetLines;
  t.ok(/import the invoice again/.test(said.message), 'an import’s is stated');
  await addTscd(c);
  const on1332 = await update(c, d.name, [
    line({ account: '2111', tax: TSCD }),
  ]);
  t.notOk(on1332.fixedAssetLines.on1331);
  await c.write('discard_draft', { schemaName: PI, name });
  const again = (await c.doc(
    PI,
    await imported(c, '2111', 5000000, '1')
  )) as Any;
  t.deepEqual(
    again.taxes.map((r: Any) => r.account),
    [c.acc('1332')]
  );
});

test('381: a bill in dollars', async (t) => {
  const c = await make('tt133', DEDUCTS);
  await addTscd(c);
  await c.write('create_party', {
    name: 'Seller',
    role: 'Supplier',
    currency: 'USD',
  });
  const d = await c.bill({
    party: 'Seller',
    payableAccount: c.acc('331'),
    exchangeRate: '25000',
    items: [line({ account: '2111', rate: '1000', tax: TSCD })],
  });
  await c.post(PI, d.name);
  t.deepEqual(
    await c.balances('2111', '1332', '331'),
    { 2111: 25000000, 1332: 2500000, 331: -27500000 },
    'at its rate'
  );
  const name = d.name as string;
  t.deepEqual(await linesOf(c, name), [c.acc('2111')]);
});

test('381: a debit note and a recurring bill have the line’s account', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const d = await c.bill({ items: [line({ account: '2111' })] });
  await c.post(PI, d.name);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: d.name,
    date: '2026-08-06',
    returnReason: 'Trả lại',
  });
  await c.post(PI, note.name);
  t.deepEqual(await c.balances('2111', '1331', '331'), {
    2111: 0,
    1331: 0,
    331: 0,
  });

  const every = (name: string, fromDocument: string) =>
    c.write('create_recurring_template', {
      name,
      documentType: PI,
      fromDocument: { name: fromDocument },
      frequency: 'monthly',
      startDate: '2026-09-05',
      dayOfMonth: 5,
    });
  await every('Thuê mua', d.name);
  const { drafted } = await c.write('draft_due_recurring', {
    asOf: '2026-09-05',
  });
  t.deepEqual(await linesOf(c, drafted[0].name), [c.acc('2111')], 'copied');
  await imported(c, '6422', 5000000, '1');
  const prepaid = await imported(c, '242', 5000000, '2');
  t.ok(
    /not to the account of its item/.test(
      String(await refusal(every('Trả trước', prepaid)))
    ),
    'one that a new bill can’t name isn’t copied to another account'
  );
});

test('381: a sale keeps its account too, and can’t name one', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const SI = 'SalesInvoice';
  const sale = {
    party: 'KH',
    date: DAY,
    items: [{ item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: null }],
  };
  const d = await c.write('create_draft_sales_invoice', sale);
  const doc = (await c.doc(SI, d.name)) as Any;
  await doc.items[0].set('account', c.acc('5111'));
  await doc.sync();
  const change = (more: Any) =>
    c.write('update_draft_invoice', {
      ...sale,
      schemaName: SI,
      name: d.name,
      items: [{ ...sale.items[0], ...more }],
    });
  t.deepEqual(await refusal(change({})), [
    ['items[0].account', 'LINE_ACCOUNT_LEFT_OUT'],
  ]);
  // Issue 319: a sales line may name an account for income in advance only.
  t.deepEqual(await refusal(change({ account: '2111' })), [
    ['items[0].account', 'LINE_ACCOUNT_NOT_ALLOWED'],
  ]);
  await change({ account: '5111' });
  t.equal(
    ((await c.doc(SI, d.name)) as Any).items[0].account,
    c.acc('5111'),
    'kept'
  );
});

test('381: the car recipe, to its end', async (t) => {
  const c = await make('tt133', DEDUCTS);
  await addTscd(c);
  const d = await c.bill({ items: [line({ account: '2111', tax: TSCD })] });
  await c.post(PI, d.name);
  const over = await c.write('create_draft_journal_entry', {
    date: DAY,
    userRemark: 'VAT over the limit',
    lines: [
      { account: '2111', debit: '40000000' },
      { account: '1332', credit: '40000000' },
    ],
    links: [{ schemaName: PI, name: d.name }],
  });
  t.notOk(over.vatNotOnReturn, 'the entry is right');
  await c.post(JE, over.name);
  t.deepEqual(await c.balances('2111', '1332'), {
    2111: 2040000000,
    1332: 160000000,
  });
  t.deepEqual(
    await boxes(c, '25'),
    [200000000],
    'the form is corrected by hand'
  );
  const next = await c.read('get_vat_return', { period: '2026-09' });
  t.equal(
    Number(next.indicators.find((i: Any) => i.id === '22')?.value),
    160000000,
    'the next period starts from the ledger'
  );
  const asset = await c.write('create_fixed_asset', {
    code: 'XE-1',
    name: 'Xe',
    inServiceDate: DAY,
    cost: '2040000000',
    residualValue: '0',
    usefulLifeMonths: 72,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  });
  t.ok(asset, 'and the register');
});

test('close', closeAll);
