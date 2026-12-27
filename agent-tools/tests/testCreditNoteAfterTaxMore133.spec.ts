/**
 * Issue 133, more of it: the agent's return of an invoice whose discount is
 * taken after tax,
 *
 * - in another currency, at a rate that rounds;
 * - of a sale partly paid with loyalty points;
 * - of a gift with a donor's restriction, a part of it taken from that.
 *
 * Each is compared with the return the desk makes of a twin sale, or, for a
 * gift, which has no tax, with the same discount before tax. Companies, names
 * and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { afterTaxDiscountField } from '../afterTaxDiscount';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import type { Doc } from 'fyo/model/doc';
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { documentView } from '../../ui/src/lib/view';
import { books } from './pointsBooks';
import { closingTest, returnsCompany } from './returnsWithin';
import type { SaleLine, SaleTerms } from './returnsWithin';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function company(country: 'Vietnam' | 'United States') {
  const c = await returnsCompany(country);
  const currency = 'EUR';
  for (const [name, role, home] of [
    ['Buyer abroad', 'Customer', 'Buyer'],
    ['Maker abroad', 'Supplier', 'Maker'],
  ])
    await c.call('create_party', {
      name,
      role,
      currency,
      defaultAccount: await c.fyo.getValue('Party', home, 'defaultAccount'),
    });
  const exchangeRate = country === 'Vietnam' ? 27123.45 : 1.1115;
  const sell = (lines: SaleLine[], terms: SaleTerms = {}) =>
    c.post(lines, {
      party: terms.purchase ? 'Maker abroad' : 'Buyer abroad',
      exchangeRate,
      ...terms,
    });
  const fresh = async (doc: Invoice) => {
    c.fyo.doc.removeFromCache(doc.schemaName, doc.name!);
    return (await c.fyo.doc.getDoc(doc.schemaName, doc.name!)) as Invoice;
  };
  /** One return of `quantities` (null: all that is left), posted. */
  const back = async (
    sale: Invoice,
    quantities: number[] | null,
    edit?: (doc: Invoice) => Promise<void>
  ) => await c.postReturn(await fresh(sale), quantities, edit);
  return { ...c, sell, back, fresh };
}

const TERMS: [string, Partial<SaleLine>, SaleTerms][] = [
  ['an amount off the whole', {}, { amount: 1.23 }],
  ['a percentage off the whole', {}, { percent: 12.5 }],
  [
    'an amount off each unit, and off the whole',
    { amount: 0.37 },
    { amount: 1.23 },
  ],
  [
    'a percentage off the line, and off the whole',
    { percent: 7.5 },
    { percent: 3.3 },
  ],
];
for (const country of ['Vietnam', 'United States'] as const)
  closingTest(
    `${country}: in another currency: as the desk's, and nothing is left`,
    async (t) => {
      const c = await company(country);
      for (const purchase of [false, true])
        for (const [what, own, terms] of TERMS) {
          const lines: SaleLine[] = [
            { item: 'One', quantity: 3, rate: 10.07, tax: c.taxes[1], ...own },
            { item: 'Two', quantity: 2, rate: 7.77, tax: null },
          ];
          const label = `${purchase ? 'a bill' : 'a sale'}, ${what}`;
          const more = { ...terms, afterTax: true, purchase };
          const sale = await c.sell(lines, more);
          const twin = await c.sell(lines, more);
          const names = [sale.name!];
          const twins = [twin.name!];
          for (const part of [[1, 1], [1, 0], null]) {
            const made = await c.call('create_draft_credit_note', {
              invoiceType: sale.schemaName,
              invoice: sale.name,
              date: '2026-12-01',
              returnReason: 'Returned (synthetic)',
              ...(part
                ? {
                    lines: part
                      .map((quantity, i) => ({
                        item: ['One', 'Two'][i],
                        quantity,
                      }))
                      .filter((l) => l.quantity),
                  }
                : {}),
            });
            const note = await c.fresh({
              schemaName: sale.schemaName,
              name: made.name,
            } as Invoice);
            await note.submit();
            const desk = await c.back(twin, part);
            names.push(note.name!);
            twins.push(desk.name!);
            t.deepEqual(
              [note.grandTotal!.float, note.baseGrandTotal!.float],
              [desk.grandTotal!.float, desk.baseGrandTotal!.float],
              `${label}: ${String(part ?? 'the rest')}`
            );
          }
          t.deepEqual(await c.open(names), [], `${label}: every account at 0`);
          t.deepEqual(await c.open(twins), [], `${label}: the desk's too`);
        }
    }
  );

closingTest(
  'made in Frappe Books, which worked out no tax: refused by name',
  async (t) => {
    const c = await returnsCompany('United States');
    const proto = Invoice.prototype as Any;
    const { taxBaseWay, getTaxItems } = proto;
    // As it posted them from June 2025: a rate on the line, and no tax row.
    const asFrappe = async (work: () => Promise<Invoice>) => {
      proto.taxBaseWay = async () => 'old';
      proto.getTaxItems = async () => [];
      try {
        return await work();
      } finally {
        Object.assign(proto, { taxBaseWay, getTaxItems });
      }
    };
    const back = async (sale: Invoice) => {
      c.fyo.doc.removeFromCache(sale.schemaName, sale.name!);
      try {
        return await c.call('create_draft_credit_note', {
          invoiceType: sale.schemaName,
          invoice: sale.name,
          date: '2026-12-01',
          returnReason: 'Returned (synthetic)',
          lines: sale.items!.map(({ item }) => ({ item, quantity: 1 })),
        });
      } catch (e) {
        return {
          reason: (e as Any).details?.reason,
          said: (e as Error).message,
        };
      }
    };
    const lines = [{ item: 'One', quantity: 3, rate: 33.33, tax: c.taxes[1] }];
    for (const [what, own, terms] of TERMS)
      for (const purchase of [false, true]) {
        const its = lines.map((l) => ({ ...l, ...own }));
        const more = { ...terms, purchase, afterTax: true };
        const sale = await asFrappe(() => c.post(its, more));
        t.equal(sale.taxes!.length, 0, `${what}: no tax row, as in its file`);
        const no = await back(sale);
        t.equal(no.reason, 'RETURN_UNTAXED_INVOICE', `${what}: ${no.said}`);
        const { afterTaxDiscount } = await afterTaxDiscountField(sale);
        t.equal(afterTaxDiscount?.tax, 'none', `${what}: no tax is claimed`);
      }
    // No tax row either, and rightly: these are returned.
    for (const [what, its, terms] of [
      ['a line without tax', [{ ...lines[0], tax: null }], { percent: 10 }],
      [
        'a taxed line that was free',
        [
          { ...lines[0], percent: 100 },
          { item: 'Two', quantity: 1, rate: 5 },
        ],
        {},
      ],
      [
        'a tax that rounds to nothing',
        [{ ...lines[0], rate: 0.01 }],
        { amount: 0.01 },
      ],
    ] as [string, SaleLine[], SaleTerms][]) {
      const sale = await c.post(its, { ...terms, afterTax: true });
      t.equal(sale.taxes!.length, 0, `${what}: no tax row`);
      const made = await back(sale);
      t.ok(made.name, `${what}: returned ${String(made.said ?? '')}`);
    }
  }
);

closingTest(
  'amounts that this program can not work out again: refused by name',
  async (t) => {
    const c = await returnsCompany('United States');
    const { fyo } = c;
    const lines = [{ item: 'One', quantity: 3, rate: 33.33, tax: c.taxes[1] }];
    const ask = async (sale: Invoice) => {
      fyo.doc.removeFromCache(sale.schemaName, sale.name!);
      try {
        const { name } = await c.call('create_draft_credit_note', {
          invoiceType: sale.schemaName,
          invoice: sale.name,
          date: '2026-12-01',
          returnReason: 'Returned (synthetic)',
          lines: [{ item: 'One', quantity: 1 }],
        });
        return { name, reason: 'made', said: '' };
      } catch (e) {
        const { details, message } = e as Any;
        return { name: '', reason: details?.reason, said: message as string };
      }
    };
    // What an older program stored, written past this one's own rounding.
    const store = async (doc: Invoice, tax: number, more: number) => {
      const row = doc.taxes![0];
      const its = row.amount!.add(tax);
      await fyo.db.update('TaxSummary', { name: row.name!, amount: its });
      const grandTotal = doc.grandTotal!.add(tax).add(more);
      await fyo.db.update(doc.schemaName, { name: doc.name!, grandTotal });
      fyo.doc.removeFromCache(doc.schemaName, doc.name!);
    };
    for (const purchase of [false, true])
      for (const [what, tax, more, refused] of [
        ['as it was posted', 0, 0, false],
        // To within a rounding it comes out again (issue 412).
        ['a tax that is not whole cents', 0.0025, 0, false],
        ['a total that is not whole cents', 0, 0.0025, false],
        ['a tax that is neither way', 0.4, 0, true],
      ] as [string, number, number, boolean][]) {
        const terms = { percent: 10, purchase, afterTax: true };
        const label = `${purchase ? 'bill' : 'sale'}, ${what}`;
        const sale = await c.post(lines, terms);
        await store(sale, tax, more);
        const now = await ask(sale);
        const reason = refused ? 'RETURN_UNCLEAR_INVOICE' : 'made';
        t.equal(now.reason, reason, `${label}: ${now.said}`);
        if (refused) t.ok(now.said.includes(sale.name!), `${label}: named`);

        // The same on a return before it.
        const other = await c.post(lines, terms);
        const first = await ask(other);
        const note = await fyo.doc.getDoc(other.schemaName, first.name);
        await note.submit();
        await store(note as Invoice, tax === 0.4 ? 0 : tax, more);
        const next = await ask(other);
        const same = refused && tax !== 0.4 ? reason : 'made';
        t.equal(next.reason, same, `${label}, on a return: ${next.said}`);
      }
    // Without a discount nothing is asked: its tax is the same both ways.
    const plain = await c.post(lines, { afterTax: true });
    await store(plain, 0.0025, 0);
    t.equal((await ask(plain)).reason, 'made', 'no discount: as before');
  }
);

for (const country of ['Vietnam', 'United States'])
  closingTest(
    `${country}: a sale partly paid with points: as the desk's`,
    async (t) => {
      const b = await books(country);
      for (const [what, terms] of [
        ['a percentage', { discountPercent: 10 }],
        [
          'an amount',
          { setDiscountAmount: true, discountAmount: b.fyo.pesa(33 * b.k) },
        ],
      ] as [string, Any][]) {
        const made = async () => {
          const buyer = await b.customer(500 * b.k);
          const items = [b.line(3, { tax: 'T7.25' })];
          return (await b.sell(buyer, 50, items, {
            discountAfterTax: true,
            ...terms,
          })) as Invoice;
        };
        const sale = await made();
        const twin = await made();
        const names = [sale.name!];
        const twins = [twin.name!];
        for (const quantity of [1, 2]) {
          const answer = await b.write('create_draft_credit_note', {
            invoiceType: SI,
            invoice: sale.name,
            date: '2026-03-20',
            returnReason: 'Returned (synthetic)',
            lines: [{ item: 'A', quantity }],
          });
          const { amounts } = documentView(answer, null, 'en');
          t.notOk(
            amounts?.worked,
            `${what}: nothing is worked out with points`
          );
          t.equal(
            amounts === null,
            !!answer.afterTaxDiscount.rest,
            `${what}: and the last one never shows the sale's terms`
          );
          const note = await b.fyo.doc.getDoc(SI, answer.name);
          await note.submit();
          const desk = (await b.draft(twin, [quantity])) as Doc;
          await desk.submit();
          names.push(note.name!);
          twins.push(desk.name!);
          t.deepEqual(
            [...(await b.ledger([note.name!]))].sort(),
            [...(await b.ledger([desk.name!]))].sort(),
            `${what}, ${quantity} back: posts as the desk's`
          );
        }
        const open = [...(await b.ledger(names))].filter(([, v]) => v !== 0);
        t.deepEqual(open, [], `${what}: every account at 0`);
      }
    }
  );

const APPROVER_TOKEN = 'test-approver-token-after-tax-133-more';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `at133m-${tool}-${++seq}`,
  agentId: 'invoice-restriction-agent',
  reason: 'restricted invoice lines by tool (synthetic)',
  ...input,
});
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
const SI = 'SalesInvoice';
const ROOF = 'Roof Fund';
const OLD = 'Old Organ (synthetic)';
const DONOR = 'Brook Family (synthetic)';
const SUPPLIER = 'Paper Mill (synthetic)';
const byNumber = new Map<string, string>();
const acc = (n: string) => byNumber.get(n)!;
let expense = '';

const line = (
  item: string,
  rate: string,
  more: Record<string, unknown> = {}
) => ({
  item,
  quantity: 1,
  rate,
  tax: null,
  ...more,
});
test('setup: Brook Hall (synthetic) on the us-nonprofit chart; restrictions, a donor, items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Brook Hall (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'rootType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (Number(r.isGroup)) continue;
    if (r.rootType === 'Expense' && !r.accountType && !expense)
      expense = r.name;
  }
  for (const name of [ROOF, OLD])
    await write('create_donor_restriction', { name, purpose: `For ${name}` });
  const old = await fyo.doc.getDoc('DonorRestriction', OLD);
  await old.setAndSync({ disabled: true });
  await write('create_party', {
    name: DONOR,
    role: 'Customer',
    defaultAccount: acc('1150'),
  });
  await write('update_accounting_settings', { enableDiscounting: true });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_item', {
    name: 'Gift',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  await write('create_item', {
    name: 'Bake sale',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  t.ok(acc('4110') && acc('1150') && expense, 'chart read');
  t.end();
});

const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, HUMAN, APPROVER_TOKEN);
  await write('submit_document', { schemaName, name });
}
async function release(restriction: string, amount: string, date: string) {
  const je = (
    await write('create_draft_restriction_release', {
      restriction,
      amount,
      date,
    })
  ).journalEntry.name as string;
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je }],
  });
  await decideBatch(fyo, req.batch.id, HUMAN, APPROVER_TOKEN);
  await write('submit_batch', { batchId: req.batch.id });
}
const left = async (name: string) =>
  (
    (await read('list_donor_restrictions', { status: 'all' }))
      .restrictions as Any[]
  ).find((r) => r.name === name).left as string;
async function ledger4110(name: string) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'donorRestriction'],
      filters: { referenceName: name, reverted: false, account: acc('4110') },
    })) as Any[]
  )
    .map((r) => [Number(r.debit).toFixed(2), r.donorRestriction ?? null])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
const note = (invoice: string, lines: Any[], date = '2026-05-10') =>
  write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice,
    date,
    lines,
  });

test('a gift with a restriction: a part of its return taken from that, as with the discount before tax', async (t) => {
  const seen: unknown[] = [];
  for (const discountAfterTax of [false, true]) {
    const name = `Organ ${discountAfterTax ? 'after' : 'before'}`;
    await write('create_donor_restriction', { name, purpose: `For ${name}` });
    const doc = fyo.doc.getNewDoc(SI, {
      party: DONOR,
      date: parseCalendarDate('2026-05-01'),
      discountAfterTax,
      items: [
        {
          item: 'Gift',
          quantity: 3,
          rate: fyo.pesa(100),
          donorRestriction: name,
        },
        // A restricted line takes no discount, and the whole takes none
        // beside it (issue 219): only another line can have one.
        {
          item: 'Bake sale',
          quantity: 3,
          rate: fyo.pesa(33.33),
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await post(SI, doc.name!);
    await release(name, '200.00', '2026-05-05');
    const its: unknown[] = [];
    for (const lines of [
      [
        { item: 'Gift', quantity: 2, restrictedAmount: '70.00' },
        { item: 'Bake sale', quantity: 1 },
      ],
      [
        { item: 'Gift', quantity: 1, donorRestriction: null },
        { item: 'Bake sale', quantity: 2 },
      ],
    ]) {
      const n = await note(doc.name!, lines);
      await post(SI, n.name);
      const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit', 'donorRestriction'],
        filters: { referenceName: n.name },
      })) as Any[];
      its.push([
        n.grandTotal,
        rows
          .map((r) => [
            r.account,
            Number(r.debit),
            Number(r.credit),
            r.donorRestriction === name,
          ])
          .sort((x, y) => (String(x) < String(y) ? -1 : 1)),
        await left(name),
      ]);
    }
    seen.push(its);
  }
  t.deepEqual(seen[1], seen[0], 'the same postings, and the same left');
  t.comment(JSON.stringify(seen[1]));
  t.end();
});

closeTestFyo(fyo, __filename);
