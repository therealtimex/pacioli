/**
 * Issue 407, part two: `set_party_sales_tax_exemption` marks a US customer as
 * exempt from sales tax.
 *
 * - It writes the customer only and is recorded, once a change; a draft and a
 *   posted invoice keep their copy, and the answer names the drafts that
 *   differ, with the request made for them.
 * - update_draft_invoice { takeExemption } gives a draft the mark as it is
 *   now, and the approval asked before is out of date.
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
  return { ...c, mark, read, take, copy, records, report, make };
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
      /get_invoice, and give its party, .*`account`, discount and dueDate/.test(
        said.note
      ),
    'which sales it is for, and that nothing else may be left out'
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
  await c.take(fresh);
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
