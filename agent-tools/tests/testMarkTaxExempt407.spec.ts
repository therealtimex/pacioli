/**
 * Issue 407, part two: `set_party_sales_tax_exemption` marks a US customer as
 * exempt from sales tax.
 *
 * - It writes the customer only and is recorded, once a change; a draft and a
 *   posted invoice keep their copy, and the answer names the drafts that
 *   differ, with the request made for them.
 * - update_draft_invoice { takeExemption } alone gives a draft the mark as it
 *   is now and changes nothing else in it; and the approval asked before is out of date.
 * - An exempt customer's taxed lines are said at drafting.
 * - The report has the sales without a certificate apart, and those made
 *   before the mark.
 *
 * Synthetic companies; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { company, DAY, refusal } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SI = 'SalesInvoice';
const TOOL = 'set_party_sales_tax_exemption';
const PAPER = 'Resale certificate 12-3456, Florida, valid to 31 December 2026';
const LINE = { item: 'Service', quantity: 1, rate: '300.00', tax: null };

async function us() {
  const c = await company();
  const mark = (input: Any, party = 'Buyer') =>
    c.tool(TOOL, { party, ...input });
  const read = async (name: string, input: Any = {}) =>
    (await invokeAgentTool(c.fyo, name, input)).result as Any;
  const take = (name: string, more: Any = {}) =>
    c.tool('update_draft_invoice', {
      schemaName: SI,
      name,
      party: 'Buyer',
      date: DAY,
      items: [LINE],
      takeExemption: true,
      ...more,
    });
  const takeOnly = (name: string) =>
    c.tool('update_draft_invoice', {
      schemaName: SI,
      name,
      takeExemption: true,
    });
  const copy = async (name: string) => {
    const [r] = (await c.fyo.db.getAllRaw(SI, {
      fields: ['customerTaxExempt', 'exemptionCertificate'],
      filters: { name },
    })) as Any[];
    return [!!r.customerTaxExempt, r.exemptionCertificate ?? null];
  };
  const records = async () =>
    (
      (await c.fyo.db.getAllRaw('AuditRecord', {
        fields: ['before', 'after', 'targetType', 'targetName', 'source'],
        filters: { kind: 'PartySalesTaxExemptionChanged' },
        orderBy: 'created',
        order: 'asc',
      })) as Any[]
    ).map((r) => [
      r.source,
      r.targetType,
      r.targetName,
      JSON.parse(r.before),
      JSON.parse(r.after),
    ]);
  const report = (more: Any = {}) =>
    read('get_sales_tax_liability', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      ...more,
    });
  const make = async (more: Any = {}) => {
    const name = await c.sale(300, more);
    await c.decide(await c.ask(name));
    await c.post(name);
    return name;
  };
  return { ...c, mark, read, take, takeOnly, copy, records, report, make };
}

test('mark, change, take away: the customer only, recorded once each', async (t) => {
  const c = await us();
  const no = { exempt: false, certificate: null };
  const bare = { exempt: true, certificate: null };
  const paper = { exempt: true, certificate: PAPER };
  const sale = await c.sale(300);
  const steps: [Any, Any, Any, boolean][] = [
    [{ exempt: false }, no, no, false],
    [{ exempt: true }, no, bare, true],
    [
      { exempt: true, certificate: `  ${PAPER.replace(' ', '  ')} ` },
      bare,
      paper,
      true,
    ],
    [{ exempt: true }, paper, paper, false],
    [{ exempt: true, certificate: null }, paper, bare, true],
    [{ exempt: true, certificate: PAPER }, bare, paper, true],
    [{ exempt: false }, paper, no, true],
    [{ exempt: false, certificate: null }, no, no, false],
  ];
  for (const [input, before, after, changed] of steps) {
    const r = await c.mark(input);
    const what = JSON.stringify(input);
    t.deepEqual(
      [r.party, r.before, r.after, r.changed, !!r.auditRecord],
      ['Buyer', before, after, changed, changed],
      what
    );
    t.deepEqual({ exempt: r.exempt, certificate: r.certificate }, after, what);
    t.equal(
      /No certificate is recorded\. Without one your company may owe/.test(
        r.note
      ),
      after.exempt && !after.certificate,
      `${what}: without a certificate it says so`
    );
    t.ok(/keep what they had/.test(r.note), 'and that drafts keep theirs');
    t.deepEqual(
      r.openDrafts.map((d: Any) => d.name),
      after.exempt ? [sale] : [],
      'the draft that differs'
    );
  }
  t.deepEqual(
    await c.records(),
    steps
      .filter((s) => s[3])
      .map(([, before, after]) => [TOOL, 'Party', 'Buyer', before, after]),
    'one record a change'
  );
  t.deepEqual(await c.copy(sale), [false, null], 'the draft kept its own');
  await c.fyo.close();
});

test('refused: what it can’t mean, and any other country', async (t) => {
  const c = await us();
  for (const [input, party, code, words] of [
    [{ exempt: true }, 'Seller', 'BUSINESS_RULE_VIOLATION', /is a supplier/],
    [{ exempt: true }, 'Nobody', 'NOT_FOUND', /Nobody/],
    [
      { exempt: false, certificate: 'EX-1' },
      'Buyer',
      'VALIDATION_ERROR',
      /leave it out/,
    ],
    [
      { exempt: true, certificate: '  ' },
      'Buyer',
      'VALIDATION_ERROR',
      /must not be empty|which paper/,
    ],
    [{}, 'Buyer', 'VALIDATION_ERROR', /exempt/],
  ] as [Any, string, string, RegExp][]) {
    const e = await refusal(() => c.mark(input, party));
    t.deepEqual([e.code, words.test(e.message)], [code, true], e.message);
  }
  t.equal((await c.records()).length, 0, 'nothing recorded');
  const bill = await refusal(() =>
    c.tool('update_draft_invoice', {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1',
      party: 'Seller',
      date: DAY,
      items: [LINE],
      takeExemption: true,
    })
  );
  t.notEqual(bill.code, 'accepted', 'a bill takes none');
  await c.fyo.close();

  const vn = await company('Vietnam');
  const e = await refusal(() =>
    vn.tool(TOOL, { party: 'Buyer', exempt: true })
  );
  t.deepEqual(
    [e.code, /US companies.*Vietnam/.test(e.message)],
    ['BUSINESS_RULE_VIOLATION', true],
    e.message
  );
  const name = await vn.sale(300);
  const no = await refusal(() =>
    vn.tool('update_draft_invoice', {
      schemaName: SI,
      name,
      party: 'Buyer',
      date: DAY,
      items: [LINE],
      takeExemption: true,
    })
  );
  t.ok(/has no sales tax exemption/.test(no.message), no.message);
  const { party } = (
    await invokeAgentTool(vn.fyo, 'get_contacts', { party: 'Buyer' })
  ).result as Any;
  t.notOk('taxExemption' in party, 'nor does its customer show one');
  await vn.fyo.close();
});

test('the same call twice: one change, and the second says so', async (t) => {
  const c = await us();
  const input = {
    idempotencyKey: 'mark-407-twice',
    exempt: true,
    certificate: 'EX-1',
  };
  const first = await c.mark(input);
  const again = await c.mark(input);
  t.deepEqual(
    [again.exempt, again.certificate, again.auditRecord],
    [true, 'EX-1', first.auditRecord],
    'the same answer'
  );
  t.equal((await c.records()).length, 1, 'recorded once');
  await c.fyo.close();
});

test('an open draft takes the mark; its approval is asked again', async (t) => {
  const c = await us();
  const name = await c.sale(300);
  const other = await c.sale(300);
  const id = await c.ask(name);
  await c.decide(id);
  const said = await c.mark({ exempt: true, certificate: PAPER });
  t.deepEqual(
    said.openDrafts,
    [
      { name, date: DAY, approval: id },
      { name: other, date: DAY, approval: null },
    ],
    'named, with the date and the request'
  );
  t.equal(said.openDraftsCount, 2);
  t.ok(said.note.includes(`${name}, ${other}`), said.note);
  t.ok(
    /held on its day/.test(said.note) &&
      /takeExemption: true and nothing else .* stays as it is/.test(said.note),
    'which sales it is for, and how a draft takes it'
  );

  const r = await c.take(name);
  t.deepEqual(await c.copy(name), [true, PAPER], 'the draft has it');
  t.deepEqual(r.taxExemption, { certificate: PAPER }, 'and the answer says so');
  t.deepEqual(
    [r.changed, r.approvalsInvalidated],
    [true, [id]],
    'the approval before is out of date'
  );
  const e = await refusal(() => c.post(name));
  t.equal(e.details.staleCause, 'EXEMPTION_NOT_COVERED', e.message);
  await c.decide(await c.ask(name));
  await c.post(name);

  // Another save of a draft leaves its copy as it is.
  await c.take(other, { takeExemption: undefined });
  t.deepEqual(
    await c.copy(other),
    [false, null],
    'without takeExemption: kept'
  );
  const fresh = await c.sale(300);
  t.deepEqual(await c.copy(fresh), [true, PAPER], 'a new draft has the mark');

  const gone = await c.mark({ exempt: false });
  t.deepEqual(
    gone.openDrafts.map((d: Any) => d.name),
    [fresh],
    'taken away: the draft that still counts as exempt'
  );
  t.ok(/still count as exempt, and may have no tax/.test(gone.note), gone.note);
  t.ok(/on the day of the sale\? Then leave/.test(gone.note), 'or it stays');
  t.deepEqual(await c.copy(name), [true, PAPER], 'a posted sale keeps its own');
  t.ok(/Its answer shows the whole draft/.test(gone.note), gone.note);
  await c.takeOnly(fresh);
  t.deepEqual(
    await c.copy(fresh),
    [false, null],
    'and the draft takes that too'
  );

  // A credit note has its invoice's: it isn't named.
  await c.tool('create_draft_credit_note', {
    invoiceType: SI,
    invoice: name,
    date: '2026-03-09',
    returnReason: 'synthetic',
  });
  t.equal(
    (await c.mark({ exempt: false })).openDraftsCount,
    0,
    'no credit note'
  );
  await c.fyo.close();
});

test('the mark alone: nothing else in the draft changes', async (t) => {
  const c = await us();
  const later = String(
    (
      await c.tool('create_account', {
        name: 'Unearned Income',
        parentAccount: 'Current Liabilities',
        isGroup: false,
      })
    ).account.name
  );
  await c.tool('create_item', {
    name: 'Visit',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: await c.leaf({ rootType: 'Income' }),
    expenseAccount: await c.leaf({ rootType: 'Expense' }),
    rate: '100.00',
    tax: null,
  });
  await c.tool('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: await c.leaf({ rootType: 'Income' }),
  });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableCouponCode: true,
  });
  const { name: rule } = await c.tool('create_pricing_rule', {
    title: 'Regular',
    items: [{ item: 'Visit' }],
    discount: { kind: 'percentage', value: '10' },
    couponOnly: true,
  });
  await c.tool('create_coupon_code', {
    code: 'TEN',
    name: 'Ten',
    pricingRule: rule,
    validFrom: '2026-01-01',
    validTo: '2099-12-31',
    maximumUse: 5,
  });
  // The two can't be on one draft: a discount would count at once.
  const drafts = [];
  for (const more of [
    { items: [{ ...LINE, account: later }] },
    {
      discountPercent: '5',
      coupons: ['TEN'],
      items: [{ item: 'Visit', quantity: 2, rate: '100.00', tax: null }, LINE],
    },
  ])
    drafts.push(
      await c.tool('create_draft_sales_invoice', {
        party: 'Buyer',
        date: DAY,
        dueDate: '2026-04-20',
        terms: 'Paid in two parts',
        ...more,
      })
    );
  t.deepEqual(
    [drafts[0].items[0].account, drafts[1].discount.percent],
    [later, '5'],
    'a line with an account of its own; a discount and a coupon'
  );
  const asked = [];
  for (const { name } of drafts) {
    asked.push(await c.ask(name));
    await c.decide(asked[asked.length - 1]);
  }
  await c.mark({ exempt: true, certificate: PAPER });

  const stored = async (name: string) => {
    const of = async (table: string, filters: Any) =>
      (await c.fyo.db.getAllRaw(table, {
        fields: c.fyo.db.schemaMap[table]!.fields.filter(
          (f: Any) => !f.computed && f.fieldtype !== 'Table'
        ).map((f: Any) => f.fieldname),
        filters,
        orderBy: 'name',
      })) as Any[];
    const [head] = await of(SI, { name });
    for (const f of ['modified', 'customerTaxExempt', 'exemptionCertificate'])
      delete head[f];
    return {
      head,
      items: await of('SalesInvoiceItem', { parent: name }),
      rules: await of('PricingRuleDetail', { parent: name }),
      coupons: await of('AppliedCouponCodes', { parent: name }),
    };
  };
  const { rules, coupons } = await stored(drafts[1].name);
  t.deepEqual([rules.length, coupons.length], [1, 1], 'it has the coupon');
  for (const [i, { name }] of drafts.entries()) {
    const before = await stored(name);
    // A save would judge the coupon again, and take it off with its price.
    await c.tool('update_coupon_code', { code: 'TEN', enabled: false });
    const r = await c.takeOnly(name);
    await c.tool('update_coupon_code', { code: 'TEN', enabled: true });
    t.deepEqual(await stored(name), before, 'every stored value is as it was');
    t.deepEqual(await c.copy(name), [true, PAPER], 'and it has the mark');
    t.deepEqual([r.changed, r.approvalsInvalidated], [true, [asked[i]]]);
    const e = await refusal(() => c.post(name));
    t.equal(e.details.staleCause, 'EXEMPTION_NOT_COVERED', e.message);
    const again = await c.takeOnly(name);
    t.equal(again.changed, false, 'a second time: nothing to change');

    // Its answer is enough to give the whole draft again.
    const kept = (d: Any) => [
      d.party,
      d.date,
      d.dueDate,
      d.discount?.percent,
      d.items.map((l: Any) => [l.item, l.quantity, l.rate, l.tax, l.account]),
      d.taxExemption,
    ];
    const whole = await c.tool('update_draft_invoice', {
      schemaName: SI,
      name,
      party: again.party,
      date: again.date,
      dueDate: again.dueDate,
      ...(again.discount
        ? { discountPercent: again.discount.percent, coupons: again.coupons }
        : {}),
      items: again.items.map((l: Any) => ({
        item: l.item,
        quantity: l.quantity,
        rate: l.rate,
        tax: l.tax,
        account: l.account,
      })),
    });
    t.deepEqual(kept(whole), kept(again), 'nothing lost');
    t.equal((await stored(name)).head.terms, 'Paid in two parts');
    await c.decide(await c.ask(name));
    await c.post(name);
    const posted = await refusal(() => c.takeOnly(name));
    t.ok(/only drafts can be changed/.test(posted.message), posted.message);
  }

  // Anything beside it is the whole draft again, as always.
  const other = await c.sale(300);
  for (const [more, fields] of [
    [
      { takeExemption: true, dueDate: '2026-04-20' },
      ['party', 'date', 'items'],
    ],
    [{ takeExemption: true, party: 'Buyer', date: DAY }, ['items']],
    [{ takeExemption: false }, ['party', 'date', 'items']],
    [{}, ['party', 'date', 'items']],
  ] as [Any, string[]][]) {
    const no = await refusal(() =>
      c.tool('update_draft_invoice', { schemaName: SI, name: other, ...more })
    );
    t.deepEqual(
      [no.code, no.details.issues?.map((i: Any) => i.field)],
      ['VALIDATION_ERROR', fields],
      no.message
    );
    t.equal(
      /to change the exemption alone, give only/.test(no.message),
      !!more.takeExemption,
      'it names the short way to who wanted the mark'
    );
  }
  t.deepEqual(await c.copy(other), [true, PAPER], 'and nothing is written');
  await c.fyo.close();
});

test('an exempt customer’s taxed lines are said at drafting', async (t) => {
  const c = await us();
  const owed = 'FL Sales Tax Payable';
  await c.tool('create_account', {
    name: owed,
    parentAccount: 'Duties and Taxes',
    isGroup: false,
  });
  const template = (name: string, rate: string) =>
    c.tool('create_tax_template', {
      name,
      details: [
        {
          account: owed,
          rate,
          jurisdiction: 'Florida',
          jurisdictionType: 'State',
        },
      ],
    });
  await template('FL 6%', '6');
  await template('FL 0%', '0');
  await c.tool('create_item', {
    name: 'Goods',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: (await c.fyo.getValue(
      'Item',
      'Service',
      'incomeAccount'
    )) as string,
    expenseAccount: (await c.fyo.getValue(
      'Item',
      'Service',
      'expenseAccount'
    )) as string,
    tax: null,
  });
  const lines = (first: string | null, second: string | null) => [
    { ...LINE, tax: first },
    { ...LINE, item: 'Goods', tax: second },
  ];
  const draft = (items: Any[]) =>
    c.tool('create_draft_sales_invoice', { party: 'Buyer', date: DAY, items });
  t.notOk(
    'exemptCustomerTaxed' in (await draft(lines('FL 6%', null))),
    'not exempt: nothing'
  );
  await c.mark({ exempt: true });
  const taxed = await draft(lines('FL 0%', 'FL 6%'));
  t.deepEqual(
    [taxed.exemptCustomerTaxed.code, taxed.exemptCustomerTaxed.lines],
    ['EXEMPT_CUSTOMER_TAXED', [{ line: 2, tax: 'FL 6%' }]],
    'the line that charges tax'
  );
  t.ok(
    /Ask the Human: Buyer .*no certificate recorded.*2 \(FL 6%\)/.test(
      taxed.exemptCustomerTaxed.message
    ),
    taxed.exemptCustomerTaxed.message
  );
  const free = await c.take(taxed.name, { items: lines(null, null) });
  t.notOk('exemptCustomerTaxed' in free, 'without tax: nothing');
  t.ok(
    'exemptCustomerTaxed' in
      (await c.take(taxed.name, { items: lines(null, 'FL 6%') })),
    'changed back: said again'
  );
  // It is no part of what is signed, and refuses nothing.
  await c.decide(await c.ask(taxed.name));
  await c.post(taxed.name);
  t.ok(await c.posted(taxed.name), 'it posts as approved');
  const { taxExemption, exemptCustomerTaxed } = await c.tool(
    'create_draft_credit_note',
    {
      invoiceType: SI,
      invoice: taxed.name,
      date: '2026-03-09',
      returnReason: 'synthetic',
    }
  );
  t.deepEqual(
    [taxExemption, exemptCustomerTaxed],
    [{ certificate: null }, undefined],
    'a credit note repeats its invoice’s tax: nothing to ask'
  );
  await c.fyo.close();
});

test('the report: without a certificate apart, and those before the mark', async (t) => {
  const c = await us();
  const before = await c.make();
  const none = await c.report();
  t.notOk('notTaxedExemptNow' in none || 'exemptNote' in none, 'none marked');
  await c.mark({ exempt: true });
  await c.make();
  await c.mark({ exempt: true, certificate: PAPER });
  await c.make();
  await c.make();
  const r = await c.report();
  t.deepEqual(
    r.exempt,
    [
      {
        state: null,
        amount: '900.00',
        invoices: 3,
        certificates: [PAPER],
        withoutCertificate: { amount: '300.00', invoices: 1 },
      },
    ],
    'exempt, one of three without a certificate'
  );
  t.ok(/doesn't check whether a certificate was valid/.test(r.exemptNote));
  const { message, ...rest } = r.notTaxedExemptNow;
  t.deepEqual(rest, { amount: '300.00', invoices: 1, names: [before] });
  t.ok(/made before the mark.*before you file/.test(message), message);
  t.equal(r.notTaxed[0].amount, '300.00', 'and it stays under notTaxed');
  const csv = await c.report({ format: 'csv', table: 'exempt' });
  t.deepEqual(
    csv.csv.trim().split('\n')[1],
    `,900.00,3,"${PAPER}",300.00,1`,
    'the CSV'
  );
  t.ok(csv.notTaxedExemptNow && csv.exemptNote, 'with the same words');
  await c.mark({ exempt: false });
  t.notOk('notTaxedExemptNow' in (await c.report()), 'not marked any more');
  const { party } = await c.read('get_contacts', { party: 'Buyer' });
  t.equal(party.taxExemption, null, 'the customer: not exempt');
  t.notOk(
    'taxExemption' in (await c.read('get_contacts', { party: 'Seller' })).party,
    'a supplier has none'
  );
  await c.fyo.close();
});

test('an item with a default tax, for an exempt customer: the way to no tax', async (t) => {
  const c = await us();
  const owed = 'FL Sales Tax Payable';
  await c.tool('create_account', {
    name: owed,
    parentAccount: 'Duties and Taxes',
    isGroup: false,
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
  const of = (field: string) => c.fyo.getValue('Item', 'Service', field);
  const accounts = {
    incomeAccount: await of('incomeAccount'),
    expenseAccount: await of('expenseAccount'),
  };
  const item = (name: string, tax: string | null) =>
    c.tool('create_item', {
      ...{ name, for: 'Sales', itemType: 'Service', tax, ...accounts },
    });
  await item('Repair', 'FL 6%');
  await item('Course', 'FL 0%');
  const input = (name: string, tax: string | null) => ({
    ...{ party: 'Buyer', date: DAY },
    items: [{ ...LINE, item: name, tax }],
  });
  const draft = (name: string, tax: string | null) =>
    c.tool('create_draft_sales_invoice', input(name, tax));
  const refused = async (name: string) =>
    (await refusal(() => draft(name, null))).details.issues[0];

  const before = await refused('Repair');
  t.equal(before.code, 'ITEM_DEFAULT_TAX', 'not exempt: as it was');
  t.ok(before.message.includes('pass tax: "FL 6%" (or'), before.message);

  await c.mark({ exempt: true, certificate: PAPER });
  const service = await refused('Repair');
  t.deepEqual(
    [service.field, service.code, service.params],
    [
      'items[0].tax',
      'ITEM_DEFAULT_TAX_EXEMPT',
      { item: 'Repair', tax: 'FL 6%', customer: 'Buyer' },
    ]
  );
  const says = (message: string, ...parts: string[]) =>
    t.deepEqual(
      parts.filter((p) => !message.includes(p)),
      [],
      message
    );
  says(
    service.message,
    `Buyer is marked as exempt from sales tax (${PAPER})`,
    'Ask the Human whether the exemption covers this sale. If not, pass tax: "FL 6%"',
    'no 0% template either',
    'create_item (tax: null',
    'tell the Human that you made it'
  );
  t.notOk(/update_item/.test(service.message), 'the default stays');
  t.equal(
    (await refused('Course')).code,
    'ITEM_DEFAULT_TAX',
    'a default that charges nothing: no other words'
  );

  // What it says of 0%, and the way it names, to the end.
  await item('Repair, exempt', null);
  for (const [name, tax] of [
    ['Repair', 'FL 0%'],
    ['Repair, exempt', null],
  ] as const) {
    const { name: sale } = await draft(name, tax);
    await c.decide(await c.ask(sale));
    await c.post(sale);
  }
  const { exempt, jurisdictions } = await c.report();
  t.deepEqual(
    [exempt.map((r: Any) => [r.amount, r.certificates]), jurisdictions.length],
    [[['300.00', [PAPER]]], 1],
    'without tax: exempt, with its certificate'
  );
  t.deepEqual(
    [Number(jurisdictions[0].rate), jurisdictions[0].taxableSales],
    [0, '300.00'],
    'at 0%: taxable, and not in the exempt list'
  );

  // Goods in stock are kept by item, so a second one is no way.
  await c.fyo.db.update('Item', { name: 'Repair', trackItem: true });
  const stock = await refused('Repair');
  says(
    stock.message,
    'Ask the Human, and do it only if they say so: update_item (tax: null)',
    'once it is posted, update_item (tax: "FL 6%") again',
    "put the tax back only when the till's closing is posted too",
    'the till sells the item without tax to everybody'
  );
  t.notOk(/create_item/.test(stock.message), 'no second item');
  const setTax = (tax: string | null) =>
    c.tool('update_item', { name: 'Repair', tax });
  const totalOf = async (name: string) =>
    Number(
      (
        (await c.fyo.db.getAllRaw(SI, {
          fields: ['grandTotal'],
          filters: { name },
        })) as Any[]
      )[0].grandTotal
    );
  for (const isEarly of [false, true]) {
    await setTax(null);
    const { name } = await draft('Repair', null);
    if (isEarly) await setTax('FL 6%');
    await c.decide(await c.ask(name));
    await c.post(name);
    if (!isEarly) await setTax('FL 6%');
    t.equal(
      await totalOf(name),
      isEarly ? 318 : 300,
      isEarly ? 'put back too early: on this sale too' : 'put back after it'
    );
  }
  await c.fyo.doc
    .getNewDoc('ItemGroup', { name: 'Taxed goods', tax: 'FL 6%' })
    .sync();
  // Without its own tax it would have its group's: nothing to take off.
  for (const tax of ['FL 6%', null]) {
    await c.fyo.db.update('Item', {
      ...{ name: 'Repair', tax, itemGroup: 'Taxed goods' },
    });
    const { message } = await refused('Repair');
    says(message, "can't draft this line without tax yet", 'accountant');
    t.notOk(/update_item|create_item/.test(message), 'no way is made up');
  }
  await c.fyo.close();
});
