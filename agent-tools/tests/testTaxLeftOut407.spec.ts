/**
 * Issue 407 (United States): a sale to a customer who is exempt from sales
 * tax, with a line that has no tax though its item, or its item's group, has a
 * default one.
 *
 * - `tax: null` holds there, and is refused as ever on any other sale; also
 *   from an order, and refused where nobody said it (an import).
 * - Only a person approves it: alone and in a batch, and at posting when the
 *   default came after a Delegate's yes.
 * - What posts is what was approved. The invoice's list in memory of such
 *   lines, lost or too full, makes posting stop and never changes the tax.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { noteExemptions } from '../exemptionMoved';
import { invokeAgentTool } from '../invoke';
import { company, DAY, refusal, rule, TOKEN } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SI = 'SalesInvoice';
const saleContent = async (fyo: Any, name: string): Promise<Any> => {
  const doc = await fyo.doc.getDoc(SI, name);
  const { customerTaxExempt, exemptionCertificate, items } = doc;
  return {
    ...{ schemaName: SI, customerTaxExempt, exemptionCertificate },
    items: items.map(({ item, tax }: Any) => ({ item, tax })),
  };
};
const NEEDS = 'TAX_LEFT_OUT_NEEDS_PERSON';
const ITEMS = ['Bolts', 'Grouped'];

async function us() {
  const c = await company();
  const owed = 'FL Sales Tax Payable';
  await c.tool('create_account', {
    ...{ name: owed, parentAccount: 'Duties and Taxes', isGroup: false },
  });
  for (const rate of ['6', '0'])
    await c.tool('create_tax_template', {
      name: `FL ${rate}%`,
      details: [
        {
          ...{ account: owed, rate },
          ...{ jurisdiction: 'Florida', jurisdictionType: 'State' },
        },
      ],
    });
  await c.fyo.doc
    .getNewDoc('ItemGroup', { name: 'Taxed goods', tax: 'FL 6%' })
    .sync();
  const of = (field: string) => c.fyo.getValue('Item', 'Service', field);
  const accounts = {
    incomeAccount: await of('incomeAccount'),
    expenseAccount: await of('expenseAccount'),
  };
  for (const [name, tax] of [
    ['Bolts', 'FL 6%'],
    ['Grouped', null],
    ['Shelf', 'FL 6%'],
    ['Bare', null],
    ['Zero', 'FL 0%'],
  ])
    await c.tool('create_item', {
      ...{ name, for: 'Sales', itemType: 'Service', tax, ...accounts },
    });
  await c.fyo.db.update('Item', { name: 'Grouped', itemGroup: 'Taxed goods' });
  const mark = (exempt = true, certificate?: string) =>
    c.tool('set_party_sales_tax_exemption', {
      ...{ party: 'Buyer', exempt, ...(certificate ? { certificate } : {}) },
    });
  const input = (...lines: [string, string | null][]) => ({
    ...{ party: 'Buyer', date: DAY },
    items: lines.map(([item, tax]) => ({
      ...{ item, quantity: 1, rate: '300.00', tax },
    })),
  });
  const draft = async (...lines: [string, string | null][]) =>
    (await c.tool('create_draft_sales_invoice', input(...lines)))
      .name as string;
  const update = (
    name: string,
    lines: [string, string | null][],
    more: Any = {}
  ) =>
    c.tool('update_draft_invoice', {
      ...{ schemaName: SI, name, ...input(...lines), ...more },
    });
  const stored = async (name: string) => {
    const [head] = (await c.fyo.db.getAllRaw(SI, {
      fields: ['grandTotal', 'submitted'],
      filters: { name },
    })) as Any[];
    const rows = (await c.fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['tax'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Any[];
    return [
      Number(head.grandTotal),
      rows.map((r) => r.tax || null),
      !!head.submitted,
    ];
  };
  const byDelegate = (id: string) =>
    c.decide(id, 'owner', 'approve', 'delegate');
  const batch = async (...names: string[]) =>
    (await c.askAll(...names)).id as string;
  const decided = (id: string, approverKind: string) =>
    decideBatch(
      c.fyo,
      id,
      {
        ...{ decision: 'approve', approverId: 'one', approverKind },
        reason: 'checked',
      } as Any,
      TOKEN,
      'owner'
    );
  return {
    ...{ ...c, mark, draft, update, stored, byDelegate, batch, decided },
    input,
  };
}

test('said for a line of an exempt sale: drafted, approved by a person, posted', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  for (const item of ITEMS) {
    const tax = 'FL 6%';
    const name = await c.draft([item, null], ['Shelf', 'FL 6%']);
    t.deepEqual(await c.stored(name), [618, [null, 'FL 6%'], false], item);
    const id = await c.ask(name);
    t.deepEqual(
      (await c.view(id)).taxLeftOut,
      {
        ...{ customer: 'Buyer', certificate: 'EX-1' },
        lines: [{ line: 1, item, tax }],
      },
      'kept with the request: this line only'
    );
    const no = await refusal(() => c.byDelegate(id));
    t.deepEqual(
      [no.code, no.details?.reason],
      ['BUSINESS_RULE_VIOLATION', NEEDS],
      no.message
    );
    t.ok(no.message.includes(`line 1, ${item} (${tax})`), 'names it');
    await c.decide(id);
    await c.post(name);
    t.deepEqual(await c.stored(name), [618, [null, 'FL 6%'], true], 'posted');
    if (item === 'Bolts') {
      const { name: note } = await c.tool('create_draft_credit_note', {
        ...{ invoiceType: SI, invoice: name, date: DAY },
        ...{ returnReason: 'sent back', lines: [{ item, quantity: 1 }] },
      });
      const back = await c.ask(note);
      t.notOk('taxLeftOut' in (await c.view(back)), 'its credit note: none');
      await c.byDelegate(back);
      await c.tool('update_item', { name: item, tax: null });
      t.equal((await c.view(id)).taxLeftOut?.lines[0].tax, tax, 'as it was');
      await c.tool('update_item', { name: item, tax });
    } else {
      const cancel = await c.ask(name, SI, { action: 'cancel' });
      t.notOk('taxLeftOut' in (await c.view(cancel)), 'nor does a cancel');
    }
  }
  // A default at 0% leaves no tax out.
  const zero = await c.draft(['Zero', null]);
  const asked = await c.ask(zero);
  t.notOk('taxLeftOut' in (await c.view(asked)), 'at 0%: nothing to say');
  await c.byDelegate(asked);
  await c.post(zero);
  t.deepEqual(await c.stored(zero), [300, [null], true], 'a Delegate may');
  const { exempt } = (
    await invokeAgentTool(c.fyo, 'get_sales_tax_liability', {
      ...{ fromDate: '2026-01-01', toDate: '2026-12-31' },
    })
  ).result as Any;
  t.deepEqual(
    exempt.map((r: Any) => r.amount),
    ['900.00'],
    'the report: those lines are exempt, the others not'
  );
  await c.fyo.close();
});

test('a batch: only a person; and an untaxed item without a default is as before', async (t) => {
  const c = await us();
  await c.mark();
  const plain = await c.draft(['Bare', null]);
  const alone = await c.ask(plain);
  t.notOk('taxLeftOut' in (await c.view(alone)), 'nothing to say');
  await c.byDelegate(alone);
  await c.post(plain);
  t.ok((await c.stored(plain))[2], 'a Delegate may');

  const names = [await c.draft(['Bolts', null]), await c.draft(['Bare', null])];
  const id = await c.batch(...names);
  const no = await refusal(() => c.decided(id, 'delegate'));
  t.equal(no.details?.reason, NEEDS, no.message);
  t.deepEqual(
    no.details?.documents.map((d: Any) => d.name),
    [names[0]],
    'the one that it is of'
  );
  await c.decided(id, 'human');
  await c.tool('submit_batch', { batchId: id });
  for (const name of names) t.ok((await c.stored(name))[2], 'posted');
  await c.fyo.close();
});

test('under a rule and with a passkey: a person too', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  const first = await c.ask(await c.draft(['Bolts', null]));
  const passkey: Any = { passkey: 'PK-1', passkeyStatement: 'made up' };
  const by = { approverId: 'one', approverKind: 'delegate', reason: 'checked' };
  const no = await refusal(() =>
    decideApproval(
      c.fyo,
      first,
      { ...by, decision: 'approve' } as Any,
      TOKEN,
      'owner',
      passkey
    )
  );
  t.equal(no.details?.reason, NEEDS, 'a passkey makes a Delegate no person');

  await c.rules(rule([c.lan], '100'));
  const name = await c.draft(['Bolts', null]);
  const id = await c.ask(name);
  for (const who of ['owner', c.lan]) {
    const e = await refusal(() => c.decide(id, who, 'approve', 'delegate'));
    t.notEqual(e.code, 'accepted', `a Delegate by ${who}: ${String(e.code)}`);
  }
  await c.decide(id, c.lan);
  await c.post(name);
  t.deepEqual(await c.stored(name), [300, [null], true], 'who the rule names');
  await c.fyo.close();
});

test('the default comes after a Delegate’s yes: posting stops', async (t) => {
  const c = await us();
  await c.mark();
  for (const isBatch of [false, true]) {
    await c.tool('update_item', { name: 'Bare', tax: null });
    const name = await c.draft(['Bare', null]);
    const id = isBatch ? await c.batch(name) : await c.ask(name);
    await (isBatch ? c.decided(id, 'delegate') : c.byDelegate(id));
    await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
    const no = await refusal(() => c.post(name));
    t.deepEqual([no.code, no.details?.reason], ['APPROVAL_STALE', NEEDS]);
    t.ok(no.message.startsWith('Nothing was posted.'), no.message);
    t.deepEqual(await c.stored(name), [300, [null], false], 'the draft: as is');
    const again = isBatch ? await c.batch(name) : await c.ask(name);
    t.notEqual(again, id, 'asked again: a new one');
    await (isBatch ? c.decided(again, 'human') : c.decide(again));
    await c.post(name);
    t.deepEqual(await c.stored(name), [300, [null], true], 'a person: posts');
  }
  // After a person's yes the approved content stands.
  await c.tool('update_item', { name: 'Bare', tax: null });
  const name = await c.draft(['Bare', null]);
  const yes = await c.ask(name);
  await c.decide(yes);
  await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
  t.notOk('taxLeftOut' in (await c.view(yes)), 'decided: as it was asked');
  const { usualTaxSince } = await c.post(name);
  t.deepEqual(await c.stored(name), [300, [null], true], 'as approved');
  t.ok(
    /line 1, Bare \(FL 6%\).*set after approval/.test(usualTaxSince?.message),
    usualTaxSince?.message
  );
  // The same in a batch, beside one that said it from the start.
  await c.tool('update_item', { name: 'Bare', tax: null });
  const [late, said] = [
    await c.draft(['Bare', null]),
    await c.draft(['Bolts', null]),
  ];
  const both = await c.batch(late, said);
  await c.decided(both, 'human');
  await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
  const { usualTaxesSince } = await c.tool('submit_batch', { batchId: both });
  t.deepEqual(
    usualTaxesSince?.map((x: Any) => x.name),
    [late],
    'only the one whose tax came later'
  );
  // Any other customer's sale keeps its lines too: it posts as approved, and
  // the approval page and the answer ask about it (itemTaxNow.ts).
  await c.mark(false);
  await c.tool('update_item', { name: 'Bare', tax: null });
  const plain = await c.draft(['Bare', null]);
  await c.decide(await c.ask(plain));
  await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
  const { postedWithoutTax, usualTaxSince: none } = await c.post(plain);
  t.deepEqual(await c.stored(plain), [300, [null], true], 'no mark: likewise');
  t.deepEqual(
    [postedWithoutTax?.lines, none],
    [[{ line: 1, item: 'Bare', tax: 'FL 6%' }], undefined],
    'and the answer says that it has no tax'
  );
  await c.fyo.close();
});

test('a default set while the request waits: the page names that line too', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  for (const isBatch of [false, true]) {
    await c.tool('update_item', { name: 'Bare', tax: null });
    const name = await c.draft(['Bolts', null], ['Bare', null]);
    const id = isBatch ? await c.batch(name) : await c.ask(name);
    const lines = async () => {
      if (!isBatch) return (await c.view(id)).taxLeftOut?.lines;
      const batch = (await getBatch(c.fyo, id))!;
      const page = await describeBatch(c.fyo, batch, { checkCurrent: true });
      return page.taxesLeftOut?.find((x) => x.name === name)?.lines;
    };
    const what = isBatch ? 'batch' : 'single';
    const bolts = { line: 1, item: 'Bolts', tax: 'FL 6%' };
    t.deepEqual(await lines(), [bolts], `${what}: as asked for`);
    await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
    t.deepEqual(
      await lines(),
      [bolts, { line: 2, item: 'Bare', tax: 'FL 6%', since: true }],
      `${what}: and what came since`
    );
    const again = isBatch ? await c.batch(name) : await c.ask(name);
    t.equal(again, id, `${what}: asked again, the same request`);
    // A batch request that broke off and goes on comes here once more.
    const snapshot = await saleContent(c.fyo, name);
    await noteExemptions(c.fyo, id, [{ name, snapshot }]);
    t.ok((await lines())?.[1]?.since, 'still what came after it was made');
    const kept = await c.fyo.db.getAllRaw('AgentApprovalEvent', {
      fields: ['name'],
      filters: { approval: id, kind: 'taxLeftOut' },
    });
    t.equal(kept.length, 1, 'kept once, as it was asked for');
    await (isBatch ? c.decided(id, 'human') : c.decide(id));
    t.deepEqual(await lines(), [bolts], `${what}: decided, as it was kept`);
    const { usualTaxSince } = await c.post(name);
    t.deepEqual(await c.stored(name), [600, [null, null], true], 'posted');
    t.deepEqual(
      usualTaxSince?.lines.map((l: Any) => l.item),
      ['Bare'],
      `${what}: the answer names only what came after the request`
    );
  }
  await c.fyo.close();
});

test('the list in memory, lost or too full: posting stops, no tax moves', async (t) => {
  const c = await us();
  await c.mark();
  const real = Object.getOwnPropertyDescriptor(Invoice.prototype, 'isUntaxed')!;
  for (const [what, line, planted] of [
    ['lost', null, () => false],
    ['too full', 'FL 6%', () => true],
  ] as [string, string | null, () => boolean][]) {
    const name = await c.draft(['Bolts', line]);
    const before = await c.stored(name);
    await c.decide(await c.ask(name));
    Object.defineProperty(Invoice.prototype, 'isUntaxed', {
      ...real,
      value: planted,
    });
    try {
      if (line === null) {
        const no = await refusal(() => c.post(name));
        t.ok(/^APPROVAL_/.test(no.code), `${what}: ${no.code}`);
        t.deepEqual(await c.stored(name), before, 'nothing changed');
      } else {
        await c.post(name);
        t.deepEqual(
          await c.stored(name),
          [318, ['FL 6%'], true],
          `${what}: a line with its tax keeps it`
        );
      }
    } finally {
      Object.defineProperty(Invoice.prototype, 'isUntaxed', real);
    }
  }
  await c.fyo.close();
});

test('the mark goes, and comes back', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  const name = await c.draft(['Bolts', null]);
  const id = await c.ask(name);
  await c.decide(id);
  await c.mark(false);
  const no = await refusal(() => c.post(name));
  t.equal(no.code, 'APPROVAL_STALE', no.message);
  await c.mark(true, 'EX-1');
  await c.post(name);
  t.deepEqual(await c.stored(name), [300, [null], true], 'back: as approved');

  // The draft takes over that the customer isn't exempt: the default is back.
  const next = await c.draft(['Bolts', null]);
  const asked = await c.ask(next);
  await c.mark(false);
  const { totalChanged } = await c.tool('update_draft_invoice', {
    ...{ schemaName: SI, name: next, takeExemption: true },
  });
  t.deepEqual(
    [totalChanged?.from, totalChanged?.to],
    ['300.00', '318.00'],
    totalChanged?.message
  );
  t.deepEqual(await c.stored(next), [318, ['FL 6%'], false], 'taxed again');
  t.ok(await refusal(() => c.decide(asked)), 'the request is out of date');
  await c.fyo.close();
});

test('the mark goes from a draft with a coupon: the tax and the price are told apart', async (t) => {
  const c = await us();
  await c.tool('update_accounting_settings', {
    ...{ enablePricingRule: true, enableCouponCode: true },
    enableDiscounting: true,
    discountAccount: await c.leaf({ rootType: 'Income' }),
  });
  const { name: pricingRule } = await c.tool('create_pricing_rule', {
    ...{ title: 'Regular', items: [{ item: 'Shelf' }], couponOnly: true },
    discount: { kind: 'percentage', value: '10' },
  });
  await c.tool('create_coupon_code', {
    ...{ code: 'TEN', name: 'Ten', pricingRule, maximumUse: 9 },
    ...{ validFrom: '2026-01-01', validTo: '2099-12-31' },
  });
  const cases: [boolean, string, RegExp | null][] = [
    // 300 at 6%, and 270 at 6%, which it had already.
    [true, '604.20', null],
    [false, '636.00', /coupon TEN no .* before tax .* 570\.00 to 600\.00\./],
  ];
  // Every line has its tax already: only the mark goes, no price is judged again.
  await c.mark(true, 'EX-1');
  const { name: taxed } = await c.tool('create_draft_sales_invoice', {
    ...{ ...c.input(['Shelf', 'FL 6%']), coupons: ['TEN'] },
  });
  await c.mark(false);
  await c.tool('update_coupon_code', { code: 'TEN', enabled: false });
  const { totalChanged } = await c.tool('update_draft_invoice', {
    ...{ schemaName: SI, name: taxed, takeExemption: true },
  });
  t.notOk(totalChanged, 'nothing else changes');
  t.deepEqual(await c.stored(taxed), [286.2, ['FL 6%'], false]);
  await c.tool('update_coupon_code', { code: 'TEN', enabled: true });
  for (const [enabled, to, words] of cases) {
    await c.mark(true, 'EX-1');
    const { name } = await c.tool('create_draft_sales_invoice', {
      ...{ ...c.input(['Bolts', null], ['Shelf', 'FL 6%']), coupons: ['TEN'] },
    });
    await c.mark(false);
    await c.tool('update_coupon_code', { code: 'TEN', enabled });
    const { totalChanged: is } = await c.tool('update_draft_invoice', {
      ...{ schemaName: SI, name, takeExemption: true },
    });
    t.deepEqual([is?.from, is?.to], ['586.20', to], is?.message);
    t.deepEqual(is?.couponsLost, enabled ? undefined : ['TEN'], 'its coupon');
    if (words) t.match(is.message, words, 'both are named');
    else t.notOk(/before tax/.test(is.message), 'only the tax');
  }
  await c.fyo.close();
});

test('a recurring sale: the cash forecast counts what its draft would be', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  await c.tool('create_recurring_template', {
    ...{ name: 'Monthly', documentType: SI, frequency: 'monthly' },
    ...{ startDate: '2026-04-05', dayOfMonth: 5 },
    body: { party: 'Buyer', items: c.input(['Bare', null]).items },
  });
  const forecast = async (asOf: string) => {
    const { recurring } = (await invokeAgentTool(c.fyo, 'get_cash_forecast', {
      ...{ asOf, horizon: '13weeks' },
    }).then((x) => x.result)) as Any;
    const no = recurring.wouldNotDraft.map((x: Any) => [x.template, x.code]);
    return [recurring.counted, no];
  };
  const due = async (asOf: string) => {
    const x = await c.tool('draft_due_recurring', { asOf });
    return [x.drafted.length, x.skipped.map((s: Any) => [s.template, s.code])];
  };
  const NO = [['Monthly', 'VALIDATION_ERROR']];
  t.deepEqual(await forecast('2026-04-01'), [3, []], 'without a usual tax');
  t.deepEqual(await due('2026-04-05'), [1, []], 'drafted, as forecast');
  // The item gets a usual tax: nobody said that this line has none.
  await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
  const all = [...NO, ...NO, ...NO];
  t.deepEqual(await forecast('2026-05-01'), [0, all], 'not counted, but named');
  t.deepEqual(await due('2026-05-05'), [0, NO], 'refused, as forecast');
  // An exempt customer's line with the tax on it is counted as before.
  await c.tool('update_recurring_template', {
    name: 'Monthly',
    body: { party: 'Buyer', items: c.input(['Bare', 'FL 6%']).items },
  });
  t.deepEqual(await forecast('2026-06-01'), [3, []], 'with its tax');
  t.deepEqual(await due('2026-06-05'), [1, []], 'drafted, as forecast');
  await c.fyo.close();
});

test('the report’s sales at 0%: only exempt ones, wholly at 0%, in the books’ currency', async (t) => {
  const c = await us();
  const county = 'County Tax Payable';
  await c.tool('create_account', {
    ...{ name: county, parentAccount: 'Duties and Taxes', isGroup: false },
  });
  const row = (account: string, rate: string, jurisdiction: string) => ({
    ...{ account, rate },
    ...{ jurisdiction, jurisdictionType: 'County' },
  });
  await c.tool('create_tax_template', {
    name: 'Half',
    details: [
      row('FL Sales Tax Payable', '0', 'Here'),
      row(county, '1', 'There'),
    ],
  });
  const defaultAccount = await c.fyo.getValue(
    'Party',
    'Buyer',
    'defaultAccount'
  );
  for (const [name, currency] of [
    ['Other', 'USD'],
    ['Abroad', 'EUR'],
  ])
    await c.tool('create_party', {
      name,
      role: 'Customer',
      currency,
      defaultAccount,
    });
  await c.mark();
  await c.tool('set_party_sales_tax_exemption', {
    ...{ party: 'Abroad', exempt: true },
  });
  const sell = async (tax: string, more: Any = {}) => {
    const { name } = await c.tool('create_draft_sales_invoice', {
      ...{ ...c.input(['Shelf', tax]), ...more },
    });
    await c.decide(await c.ask(name));
    await c.post(name);
    return name as string;
  };
  const its = [
    await sell('FL 0%'),
    await sell('FL 0%', { party: 'Abroad', exchangeRate: '1.1' }),
  ];
  await sell('FL 0%', { party: 'Other' });
  await sell('Half');
  const { result } = await invokeAgentTool(c.fyo, 'get_sales_tax_liability', {
    ...{ fromDate: '2026-01-01', toDate: '2026-12-31' },
  });
  const { amount, invoices, creditNotes, names } = (result as Any).exemptAtZero;
  t.deepEqual([...names].sort(), [...its].sort(), 'not the other customer’s');
  t.deepEqual([amount, invoices, creditNotes], ['630.00', 2, 0], '300 + 330');
  await c.fyo.close();
});

test('a draft gets another customer: that one’s exemption counts', async (t) => {
  const c = await us();
  await c.tool('create_party', { name: 'Other', role: 'Customer' });
  await c.mark(true, 'EX-1');
  const lines: [string, string | null][] = [['Bolts', null]];
  const name = await c.draft(...lines);
  const no = await refusal(() => c.update(name, lines, { party: 'Other' }));
  t.equal(no.details?.issues?.[0]?.code, 'ITEM_DEFAULT_TAX', no.message);
  t.deepEqual(await c.stored(name), [300, [null], false], 'the draft stays');
  await c.update(name, [['Bolts', 'FL 6%']], { party: 'Other' });
  t.deepEqual(await c.stored(name), [318, ['FL 6%'], false], 'not exempt');
  await c.update(name, lines, { party: 'Buyer' });
  t.deepEqual(await c.stored(name), [300, [null], false], 'exempt again');
  await c.fyo.close();
});

test('refused where it isn’t an exempt sale, or nobody said it', async (t) => {
  const c = await us();
  const issue = async (run: () => Promise<unknown>) => {
    const { details, message } = await refusal(run);
    const of = (x: Any) => x.field === 'items[0].tax';
    return details?.issues?.find(of) ?? { code: 'none', message };
  };
  t.equal(
    (await issue(() => c.draft(['Bolts', null]))).code,
    'ITEM_DEFAULT_TAX',
    'no mark'
  );
  const old = await c.draft(['Bolts', 'FL 6%']);
  await c.mark(true, 'EX-1');
  const unmarked = await issue(() => c.update(old, [['Bolts', null]]));
  t.equal(unmarked.code, 'ITEM_DEFAULT_TAX_EXEMPT');
  t.ok(unmarked.message.includes('takeExemption: true'), unmarked.message);
  await c.update(old, [['Bolts', null]], { takeExemption: true });
  t.deepEqual(await c.stored(old), [300, [null], false], 'the way it names');
  await c.mark(false);
  await c.update(old, [['Bolts', null]]);
  t.deepEqual(
    await c.stored(old),
    [300, [null], false],
    'the draft’s own mark'
  );

  await c.mark(true, 'EX-1');
  const quote = await issue(() =>
    c.tool('create_draft_quote', c.input(['Bolts', null]))
  );
  t.ok(/lineTaxes with tax: null/.test(quote.message), quote.message);

  // A purchase from the same party, and a country whose parties have no mark.
  const accounts = async (k: Any) => ({
    incomeAccount: await k.leaf({ rootType: 'Income' }),
    expenseAccount: await k.leaf({ rootType: 'Expense' }),
  });
  const both = { for: 'Both', itemType: 'Service' };
  await c.tool('create_item', {
    ...{ name: 'Tape', ...both, tax: 'FL 6%', ...(await accounts(c)) },
  });
  await c.tool('create_party', { name: 'Both ways', role: 'Both' });
  await c.tool('set_party_sales_tax_exemption', {
    ...{ party: 'Both ways', exempt: true },
  });
  const bill = await issue(() =>
    c.tool('create_draft_purchase_invoice', {
      ...c.input(['Tape', null]),
      party: 'Both ways',
    })
  );
  t.ok(/^ITEM_DEFAULT_TAX(?!_EXEMPT)/.test(bill.code), `a bill: ${bill.code}`);
  t.notOk(/exempt/.test(bill.message), bill.message);
  await c.fyo.close();

  const d = await company('Singapore');
  const [{ name: gst }] = (await d.fyo.db.getAllRaw('Tax', {
    fields: ['name'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  await d.tool('create_item', {
    ...{ name: 'Tape', ...both, tax: null, ...(await accounts(d)) },
  });
  await d.fyo.db.update('Item', { name: 'Tape', tax: gst });
  const abroad = await issue(() =>
    d.tool('create_draft_sales_invoice', c.input(['Tape', null]))
  );
  t.ok(/^ITEM_DEFAULT_TAX(?!_EXEMPT)/.test(abroad.code), abroad.code);
  await d.fyo.close();
});

test('from a quote, an order and a shipment: lineTaxes; an import says nothing', async (t) => {
  const c = await us();
  const location = (await c.fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as Any[];
  const [{ name: at }] = location;
  await c.tool('create_item', {
    ...{ name: 'Crate', for: 'Both', itemType: 'Product', trackItem: true },
    tax: 'FL 6%',
    incomeAccount: await c.fyo.getValue('Item', 'Service', 'incomeAccount'),
  });
  const move = async (
    tool: string,
    schema: string,
    party: string,
    n: number
  ) => {
    const { name } = await c.tool(tool, {
      ...{ party, date: DAY },
      items: [{ item: 'Crate', quantity: n, location: at, rate: '300.00' }],
    });
    await c.decide(await c.ask(name, schema));
    await c.post(name, schema);
    return name as string;
  };
  await move('create_draft_purchase_receipt', 'PurchaseReceipt', 'Seller', 5);
  const sources: [string, () => Promise<Any>][] = [
    [
      'convert_quote_to_invoice',
      async () => ({
        quote: (await c.tool('create_draft_quote', c.input(['Bolts', 'FL 6%'])))
          .name,
        date: DAY,
      }),
    ],
    [
      'draft_invoice_from_order',
      async () => {
        const { name: order } = await c.tool(
          'create_draft_sales_order',
          c.input(['Bolts', 'FL 6%'])
        );
        await c.tool('confirm_order', { order });
        return { order, date: DAY };
      },
    ],
    [
      'draft_invoice_from_shipment',
      async () => ({
        shipment: await move('create_draft_shipment', 'Shipment', 'Buyer', 1),
      }),
    ],
  ];
  const lineTaxes = [{ line: 1, tax: null }];
  const nameOf = (r: Any) =>
    String(r.name ?? r.invoice?.name ?? r.draft?.name) as string;
  for (const [tool, source] of sources) {
    await c.mark(false);
    const from = await source();
    await c.mark(true, 'EX-1');
    const beyond = await refusal(() =>
      c.tool(tool, { ...from, lineTaxes: [{ line: 9, tax: null }] })
    );
    t.equal(beyond.code, 'VALIDATION_ERROR', `${tool}: no such line`);
    await c.mark(false);
    const no = await refusal(() => c.tool(tool, { ...from, lineTaxes }));
    t.equal(no.code, 'VALIDATION_ERROR', `${tool}: no mark, ${no.message}`);
    await c.mark(true, 'EX-1');
    const name = nameOf(await c.tool(tool, { ...from, lineTaxes }));
    t.deepEqual(await c.stored(name), [300, [null], false], `${tool}: said`);
    const id = await c.ask(name);
    t.equal(
      (await refusal(() => c.byDelegate(id))).details?.reason,
      NEEDS,
      'only a person'
    );
    await c.decide(id);
    await c.post(name);
    t.deepEqual(await c.stored(name), [300, [null], true], 'posted');
    const other = nameOf(await c.tool(tool, await source()));
    t.deepEqual(await c.stored(other), [318, ['FL 6%'], false], 'nothing said');
  }

  await c.tool('set_csv_mapping', {
    ...{ name: 'Sales', documentType: SI, dateFormat: 'YYYY-MM-DD' },
    fields: [
      { field: 'invoice', column: 'No' },
      { field: 'party', column: 'Customer' },
      { field: 'date', column: 'Date' },
      { field: 'item', column: 'Item' },
      { field: 'quantity', column: 'Qty' },
      { field: 'rate', column: 'Price' },
      { field: 'tax', column: 'Tax' },
    ],
  });
  const none = await refusal(() =>
    c.tool('import_csv', {
      mapping: 'Sales',
      content: `No,Customer,Date,Item,Qty,Price,Tax\nA-1,Buyer,${DAY},Bolts,1,300.00,\n`,
    })
  );
  t.ok(
    /1 of 1 row\(s\) refused.*create_draft_sales_invoice with tax: null/.test(
      none.message
    ),
    none.message
  );
  await c.fyo.close();
});

test('a copy and a recurring sale: the usual tax; a line stored without one stays', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  const first = await c.draft(['Bolts', null]);
  const copy = (await c.fyo.doc.getDoc(SI, first)).duplicate();
  await copy.sync();
  t.deepEqual(
    await c.stored(String(copy.name)),
    [318, ['FL 6%'], false],
    'a copied draft'
  );

  const monthly = (name: string, more: Any) =>
    c.tool('create_recurring_template', {
      ...{ name, documentType: SI, frequency: 'monthly' },
      ...{ startDate: DAY, dayOfMonth: Number(DAY.slice(8)), ...more },
    });
  const due = (asOf = DAY) => c.tool('draft_due_recurring', { asOf });
  const { party, items } = c.input(['Bolts', null]);
  const no = await refusal(() => monthly('None', { body: { party, items } }));
  t.ok(/marked as exempt/.test(no.message), no.message);
  const said = [{ ...items[0], tax: 'FL 6%' }];
  await monthly('Taxed', { body: { party, items: said }, count: 1 });
  const { drafted } = await due();
  t.deepEqual(
    await c.stored(drafted[0].name),
    [318, ['FL 6%'], false],
    'a recurring sale'
  );
  // Its item had no tax when the template was made, and has one now.
  await c.tool('update_item', { name: 'Bare', tax: null });
  const bare = c.input(['Bare', null]).items;
  await monthly('Later', { body: { party, items: bare }, count: 1 });
  await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
  const { skipped } = await due();
  t.ok(
    /marked as exempt/.test(skipped[0]?.message),
    `not drafted without it: ${String(skipped[0]?.message)}`
  );

  // As the desktop form or Frappe Books stores one: nobody told an agent.
  await c.tool('update_item', { name: 'Bare', tax: null });
  const form = c.fyo.doc.getNewDoc(SI, { party, date: new Date(DAY) });
  await form.set(
    'account',
    await c.fyo.getValue('Party', party, 'defaultAccount')
  );
  await form.append('items', { item: 'Bare', quantity: 1 });
  await (form.items as Any[])[0].set('rate', c.fyo.pesa(300));
  await form.sync();
  await c.tool('update_item', { name: 'Bare', tax: 'FL 6%' });
  const name = String(form.name);
  t.deepEqual(await c.stored(name), [300, [null], false], 'from the form');
  const id = await c.ask(name);
  t.deepEqual(
    (await c.view(id)).taxLeftOut?.lines,
    [{ line: 1, item: 'Bare', tax: 'FL 6%' }],
    'the page names it like the others'
  );
  t.equal(
    (await refusal(() => c.byDelegate(id))).details?.reason,
    NEEDS,
    'only a person'
  );
  await c.decide(id);
  await c.post(name);
  t.deepEqual(await c.stored(name), [300, [null], true], 'posted as approved');
  await c.fyo.close();
});

test('lines with sales tax are named too, and a Delegate may approve them', async (t) => {
  const c = await us();
  await c.mark(true, 'EX-1');
  const see = async (id: string) =>
    describeApproval(c.fyo, (await getApproval(c.fyo, id))!, {
      checkCurrent: true,
    } as Any) as Any;
  const ITS = { customer: 'Buyer', certificate: 'EX-1' };
  const bolts = { line: 1, item: 'Bolts', tax: 'FL 6%' };
  const one = await c.draft(['Bolts', 'FL 6%'], ['Bare', null]);
  const id = await c.ask(one);
  t.deepEqual(
    (await see(id)).exemptTaxed,
    { ...ITS, lines: [bolts] },
    'the line, its tax and the certificate'
  );
  t.notOk('taxLeftOut' in (await see(id)), 'nothing was left out');

  const mixed = await c.draft(['Shelf', null], ['Bolts', 'FL 6%']);
  const both = await see(await c.ask(mixed));
  t.equal(both.taxLeftOut?.lines[0].line, 1, 'one line without its tax');
  t.equal(both.exemptTaxed?.lines[0].line, 2, 'and one with it');

  const zero = await see(await c.ask(await c.draft(['Zero', 'FL 0%'])));
  t.notOk('exemptTaxed' in zero, 'at 0%: no tax is charged');

  await c.mark(false);
  const now = await see(id);
  t.equal(now.effectiveStatus, 'stale', 'the page says that it is another now');
  t.notOk('exemptTaxed' in now, 'not exempt any more: nothing about too much');
  await c.mark(true, 'EX-1');

  const names = [
    await c.draft(['Bolts', 'FL 6%']),
    await c.draft(['Bolts', 'FL 6%']),
  ];
  const batch = await c.batch(...names);
  const page = async () =>
    describeBatch(c.fyo, (await getBatch(c.fyo, batch))!, {
      checkCurrent: true,
    } as Any) as Any;
  t.deepEqual(
    (await page()).exemptsTaxed,
    names.map((name) => ({
      ...{ schemaName: SI, name },
      ...{ ...ITS, lines: [bolts] },
    })),
    'in a batch, each by its sale'
  );
  t.equal((await c.decided(batch, 'delegate')).batch.status, 'approved');
  t.notOk('exemptsTaxed' in (await page()), 'decided: nothing left to ask');
  await c.fyo.close();
});
