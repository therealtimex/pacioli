/**
 * Issue 420: one payment in Frappe Books for several invoices moved the whole
 * tax of each that waits for the payment, in rows that don't name an invoice.
 * Pacioli couldn't tell whose it was, and moved tax again with the rest. Now it
 * can, where the rows come to the whole tax of them all; where they don't, the
 * draft, its approval and Month end say so.
 *
 * tests/fixtures/open-amounts/v310-together (generate.ts), by v0.31.0: each
 * case has a customer and a supplier. An invoice is 3,666.30 with 333.30 of
 * tax, half on CGST and half on SGST, which belongs on IGST once it is paid.
 */
import { heldTaxWrong } from 'agent-tools/heldTaxWrong';
import fs from 'fs-extra';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import test, { Test } from 'tape';
import { cents, open, Row, tmp, unpack } from 'tests/fixtures/open-amounts/use';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import type { HeldTaxNotesView } from '../viewTypes';

const TOKEN = 'test-approver-token-together-420-01';
const DATE = '2026-11-05';
const YES = {
  decision: 'approve',
  approverId: 'human',
  approverKind: 'human',
  reason: 'read',
} as const;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Ref = { schemaName: string; name: string };
let seq = 0;

async function tool(fyo: Fyo, name: string, input: object): Promise<Any> {
  const write = !name.startsWith('get_');
  const out = await invokeAgentTool(fyo, name, {
    ...(write
      ? { idempotencyKey: `together-420-${++seq}`, agentId: 'a', reason: 'r' }
      : {}),
    ...input,
  });
  return out.result;
}

/** The posted invoices of one party, as they were entered. */
async function invoicesOf(fyo: Fyo, party: string): Promise<Ref[]> {
  const schemaName = party.startsWith('bills')
    ? ModelNameEnum.PurchaseInvoice
    : ModelNameEnum.SalesInvoice;
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'returnAgainst'],
    filters: { party, submitted: true },
    orderBy: 'name',
    order: 'asc',
  })) as Row[];
  return rows
    .filter((r) => !r.returnAgainst)
    .map((r) => ({ schemaName, name: String(r.name) }));
}

async function owed(fyo: Fyo, { schemaName, name }: Ref) {
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['outstandingAmount'],
    filters: { name },
  })) as Row[];
  return Number(row.outstandingAmount).toFixed(2);
}

async function draft(fyo: Fyo, of: Ref, amount: string, rate?: string) {
  const out = await tool(fyo, 'create_draft_payment', {
    invoiceType: of.schemaName,
    invoice: of.name,
    amount,
    date: DATE,
    paymentMethod: 'Cash',
    cashAccount: 'Cash',
    ...(rate ? { exchangeRate: rate } : {}),
  });
  const ref: Ref = out.journalEntry
    ? { schemaName: 'JournalEntry', name: out.journalEntry.name }
    : { schemaName: 'Payment', name: out.payment.name };
  const notes = out.heldTaxNotes as HeldTaxNotesView | undefined;
  return { ref, notes };
}

async function approve(fyo: Fyo, ref: Ref) {
  const { approval } = await tool(fyo, 'request_approval', ref);
  await decideApproval(fyo, approval.id, YES, TOKEN);
  return approval;
}

/** What a posted document moved to IGST and Due Y: above 0, as a payment does. */
async function moved(fyo: Fyo, name: string, of: Ref) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Row[];
  const sum = rows
    .filter((r) => r.account === 'IGST' || r.account === 'Due Y')
    .reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0);
  return cents(of.schemaName === 'SalesInvoice' ? sum : -sum) || 0;
}

async function post(fyo: Fyo, ref: Ref, of: Ref) {
  await approve(fyo, ref);
  await tool(fyo, 'submit_document', ref);
  return await moved(fyo, ref.name, of);
}

const pay = async (fyo: Fyo, of: Ref, amount: string, rate?: string) =>
  post(fyo, (await draft(fyo, of, amount, rate)).ref, of);

/** Month end's lines on these: `kind moved right amount`. */
async function named(fyo: Fyo, invoices: Ref[]) {
  const names = invoices.map(({ name }) => name);
  return (await heldTaxWrong(fyo, '2027-12-31'))
    .filter((w) => names.includes(w.name))
    .map((w) =>
      [w.kind, ...(w.moved ? [w.moved, w.right, w.amount] : [])].join(' ')
    );
}

/** An accountant's entry linked to the invoice; `more` moves more tax. */
async function correct(fyo: Fyo, of: Ref, amount: string, more = false) {
  const sales = of.schemaName === 'SalesInvoice';
  const [debit, credit] = sales === more ? ['CGST', 'IGST'] : ['IGST', 'CGST'];
  const made = await tool(fyo, 'create_draft_journal_entry', {
    date: DATE,
    lines: [
      { account: debit, debit: amount },
      { account: credit, credit: amount },
    ],
    links: [of],
  });
  const { name } = made.journalEntry ?? made;
  await post(fyo, { schemaName: 'JournalEntry', name }, of);
}

async function inCompany(as: string, use: (fyo: Fyo) => Promise<void>) {
  const before = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  try {
    await open(unpack('v310-together', as), async (fyo) => {
      const settings = fyo.singles.AccountingSettings!;
      await settings.setAndSync('enablePartialPayment', true);
      const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'rootType'],
        filters: { isGroup: false },
      })) as Row[];
      for (const [field, root] of [
        ['exchangeGainAccount', 'Income'],
        ['exchangeLossAccount', 'Expense'],
      ])
        await settings.setAndSync(
          field,
          String(accounts.find((a) => a.rootType === root)!.name)
        );
      await use(fyo);
    });
  } finally {
    if (before === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = before;
  }
}

async function forBoth(
  t: Test,
  what: string,
  use: (fyo: Fyo, invoices: Ref[], side: string) => Promise<void>
) {
  await inCompany(what.replace(' ', '-'), async (fyo) => {
    for (const side of ['sales', 'bills']) {
      const invoices = await invoicesOf(fyo, `${side} ${what}`);
      t.ok(invoices.length > 1, `${side} ${what}: ${invoices.length}`);
      await use(fyo, invoices, side);
    }
  });
}

for (const what of ['two', 'three', 'mixed'])
  test(`420: ${what}: the rest moves no tax again`, async (t) => {
    await forBoth(t, what, async (fyo, invoices, side) => {
      t.deepEqual(await named(fyo, invoices), [], `${side}: nothing wrong yet`);
      for (const of of invoices) {
        const part = await draft(fyo, of, '900.10');
        t.notOk(part.notes, 'nothing to say');
        t.equal(await post(fyo, part.ref, of), 0, `${of.name}: a part`);
        t.equal(await pay(fyo, of, await owed(fyo, of)), 0, 'and the rest');
        t.equal(await owed(fyo, of), '0.00');
      }
      t.deepEqual(await named(fyo, invoices), [], `${side}: nor at the end`);
    });
  });

test('420: two payments of Frappe Books for both: it comes back, and says so', async (t) => {
  await forBoth(t, 'twice', async (fyo, [one, other], side) => {
    const open2 = ['open 333.30 166.65 166.65', 'open 333.30 166.65 166.65'];
    t.deepEqual(await named(fyo, [one]), open2, `${side}: Month end, before`);
    const part = await draft(fyo, one, '900.10');
    t.notOk(part.notes, 'a part takes nothing back');
    t.equal(await post(fyo, part.ref, one), 0);

    const last = await draft(fyo, one, await owed(fyo, one));
    const back = ['CGST', 'SGST'].map((to) => ({
      amount: '166.65',
      from: 'IGST',
      to,
    }));
    t.deepEqual(last.notes?.back, back, 'the draft says what comes back');
    t.deepEqual(last.notes?.invoices, [one]);
    t.deepEqual(last.notes?.unknown, []);
    const said = String(last.notes?.note);
    t.ok(said.includes('166.65 from IGST to CGST'), said);
    const { payload } = (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: last.ref,
        query: {},
        body: null,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
    t.deepEqual(payload?.document?.heldTaxNotes?.back, back, 'and its page');
    const approval = await approve(fyo, last.ref);
    t.deepEqual(approval.heldTaxNotes?.back, back, 'and its approval');
    const read = await tool(fyo, 'get_approval', { id: approval.id });
    t.deepEqual((read.approval ?? read).heldTaxNotes?.back, back);
    await tool(fyo, 'submit_document', last.ref);
    t.equal(await moved(fyo, last.ref.name, one), -333.3, 'and it does');
    t.deepEqual(await named(fyo, [one]), [], 'nothing is wrong any more');
    t.deepEqual(await named(fyo, [other]), open2, 'the other still is');
  });
});

test('420: in a batch, by what each would post', async (t) => {
  await forBoth(t, 'twice more', async (fyo, [one, other]) => {
    const rest = Number(await owed(fyo, one));
    const documents = [
      (await draft(fyo, one, '1000.00')).ref,
      (await draft(fyo, one, (rest - 1000).toFixed(2))).ref,
      (await draft(fyo, other, '1000.00')).ref,
    ];
    const out = await tool(fyo, 'request_batch_approval', { documents });
    const told = out.batch.heldTaxNotesIn as Any[];
    t.deepEqual(
      told?.map((x) => [x.name, x.heldTaxNotes.back.length]),
      [[documents[1].name, 2]],
      'only the last one of its invoice moves tax back'
    );
    await decideBatch(fyo, out.batch.id, YES, TOKEN);
    await tool(fyo, 'submit_batch', { batchId: out.batch.id });
    const all = [];
    for (const { name } of documents) all.push(await moved(fyo, name, one));
    t.deepEqual(all, [0, -333.3, 0]);
  });
});

test('420: an invoice in dollars, settled by entries', async (t) => {
  await forBoth(t, 'dollars', async (fyo, [one]) => {
    const [before] = await named(fyo, [one]);
    t.ok(/^open /.test(before), before);
    t.equal(await pay(fyo, one, '50.00', '83.21'), 0, 'a part moves nothing');
    // 256.64, less about 53.13 by the old payments and 50.00.
    const last = await draft(fyo, one, '153.51', '83.21');
    t.deepEqual(
      last.notes?.back.map(({ from, to }) => `${from} ${to}`),
      ['IGST CGST', 'IGST SGST'],
      'the last one says what comes back'
    );
    t.ok((await post(fyo, last.ref, one)) < -1941, 'and takes it back');
    t.deepEqual(await named(fyo, [one]), []);
  });
});

test('420: the payment cancelled: the tax waits again', async (t) => {
  await forBoth(t, 'cancelled', async (fyo, invoices) => {
    const [{ parent }] = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['parent'],
      filters: { referenceName: invoices[0].name },
    })) as Row[];
    const old = { schemaName: 'Payment', name: String(parent) };
    const { approval } = await tool(fyo, 'request_approval', {
      ...old,
      action: 'cancel',
    });
    await decideApproval(fyo, approval.id, YES, TOKEN);
    await tool(fyo, 'cancel_document', old);
    for (const of of invoices) {
      const part = await pay(fyo, of, '1000.00');
      t.ok(part > 0, `a part moves its share: ${part}`);
      const rest = await pay(fyo, of, await owed(fyo, of));
      t.equal(cents(part + rest), 333.3, 'together the tax, once');
    }
    t.deepEqual(await named(fyo, invoices), []);
  });
});

test('420: one of the two sent back: the other as before', async (t) => {
  await forBoth(t, 'returned', async (fyo, [one, other]) => {
    const made = await tool(fyo, 'create_draft_credit_note', {
      invoiceType: one.schemaName,
      invoice: one.name,
      date: DATE,
      returnReason: 'sent back',
    });
    const { name } = made;
    await post(fyo, { schemaName: one.schemaName, name }, one);
    t.equal(await pay(fyo, other, await owed(fyo, other)), 0);
    t.deepEqual(await named(fyo, [other]), []);
  });
});

test('420: too much already, by an earlier version, corrected or not', async (t) => {
  await forBoth(t, 'corrected', async (fyo, [one, other]) => {
    // As v0.4.78's payment moved it: 48.48 more from CGST.
    await correct(fyo, one, '48.48', true);
    t.deepEqual(await named(fyo, [one]), ['open 215.13 166.65 48.48']);
    await correct(fyo, one, '48.48');
    t.deepEqual(await named(fyo, [one]), [], 'corrected before the update');
    const last = await draft(fyo, one, await owed(fyo, one));
    t.notOk(last.notes, 'so nothing comes back twice');
    t.equal(await post(fyo, last.ref, one), 0);

    t.equal(await pay(fyo, other, await owed(fyo, other)), 0);
    await correct(fyo, other, '121.20', true);
    t.deepEqual(await named(fyo, [other]), ['paid 287.85 166.65 121.20']);
    await correct(fyo, other, '121.20');
    t.deepEqual(await named(fyo, [other]), [], 'the entry puts it right');
  });
});

test('420: Month end reads each old payment once', async (t) => {
  await inCompany('once', async (fyo) => {
    const settled = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['referenceName'],
    })) as Row[];
    const times = new Map<string, number>();
    const { getDoc } = fyo.doc;
    fyo.doc.getDoc = function (this: Any, ...args: Any[]) {
      if (/Invoice$/.test(args[0]))
        times.set(args[1], (times.get(args[1]) ?? 0) + 1);
      return getDoc.apply(this, args as Any);
    } as Any;
    try {
      await heldTaxWrong(fyo, '2027-12-31');
    } finally {
      fyo.doc.getDoc = getDoc;
    }
    t.ok(times.size > 10, `${times.size} invoices of such payments`);
    const more = [...times].filter(
      ([name, n]) =>
        n > 1 + settled.filter((r) => r.referenceName === name).length
    );
    t.deepEqual(
      more,
      [],
      'none more often than once, and once for each payment'
    );
  });
});

test('420: a tax below zero that waits: only what goes back is said', async (t) => {
  await inCompany('below', async (fyo) => {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name: 'Less withheld',
        details: [
          { account: 'CGST', payment_account: 'IGST', rate: 5 },
          { account: 'SGST', payment_account: 'Due Y', rate: -2 },
        ],
      })
      .sync();
    for (const [side, schemaName, make] of [
      ['sales', 'SalesInvoice', 'create_draft_sales_invoice'],
      ['bills', 'PurchaseInvoice', 'create_draft_purchase_invoice'],
    ]) {
      const [like] = await invoicesOf(fyo, `${side} two`);
      const doc = await fyo.doc.getDoc(like.schemaName, like.name);
      const invoice = async () => {
        const { name } = await tool(fyo, make, {
          party: `${side} two`,
          date: DATE,
          items: [
            {
              item: (doc.items as Any[])[0].item,
              quantity: 1,
              rate: '1000',
              tax: 'Less withheld',
            },
          ],
        });
        const of = { schemaName, name: String(name) };
        await approve(fyo, of);
        await tool(fyo, 'submit_document', of);
        return of;
      };
      const plain = await invoice();
      for (const amount of ['400', '630']) {
        const part = await draft(fyo, plain, amount);
        t.notOk(part.notes, `${side}: ${amount} moves it as it should`);
        t.ok((await post(fyo, part.ref, plain)) > 0);
      }
      t.equal(await owed(fyo, plain), '0.00');

      // 7.77 of it moved with a part, then an entry moved all 20.00: 7.77 is back.
      const wrong = await invoice();
      const lines = [
        { account: 'SGST', credit: '20' },
        { account: 'Due Y', debit: '20' },
      ].map((l) =>
        side === 'sales'
          ? l
          : { account: l.account, debit: l.credit, credit: l.debit }
      );
      const first = await draft(fyo, wrong, '400');
      t.notOk(first.notes, 'a part takes nothing back');
      await post(fyo, first.ref, wrong);
      const more = await tool(fyo, 'create_draft_journal_entry', {
        date: DATE,
        lines,
        links: [wrong],
      });
      await post(
        fyo,
        {
          schemaName: 'JournalEntry',
          name: (more.journalEntry ?? more).name,
        },
        wrong
      );
      const last = await draft(fyo, wrong, '630');
      t.deepEqual(
        last.notes?.back,
        [{ amount: '7.77', from: 'SGST', to: 'Due Y' }],
        'the last one says what comes back'
      );

      // A credit note's refund moves the note's own tax back, at rates above
      // and below zero: right, and nothing to say. In whole and in parts.
      for (const amounts of [['1030'], ['400', '630']]) {
        const paid = await invoice();
        await pay(fyo, paid, '1030');
        const { name: note } = await tool(fyo, 'create_draft_credit_note', {
          invoiceType: schemaName,
          invoice: paid.name,
          date: DATE,
          returnReason: 'sent back',
        });
        const back = { schemaName, name: String(note) };
        await approve(fyo, back);
        await tool(fyo, 'submit_document', back);
        for (const amount of amounts) {
          const refund = await draft(fyo, back, amount);
          t.notOk(refund.notes, `a refund of ${amount} of ${String(amounts)}`);
          t.ok((await post(fyo, refund.ref, paid)) < 0, 'and the tax moves');
        }
      }
    }
  });
});

test('420: rows that aren’t the whole tax of all: it says it can’t tell', async (t) => {
  await forBoth(t, 'shares', async (fyo, [one, other]) => {
    const [{ parent }] = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['parent'],
      filters: { referenceName: one.name },
    })) as Row[];
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
      fields: ['name', 'amount'],
      filters: { parent: String(parent) },
    })) as Row[];
    // As Pacioli's own payments before v0.4.32: a share of each.
    for (const row of rows)
      await fyo.db.update(ModelNameEnum.TaxSummary, {
        name: String(row.name),
        amount: fyo.pesa(90.91),
      });
    t.deepEqual(await named(fyo, [one, other]), Array(4).fill('unknown'));
    const last = await draft(fyo, one, await owed(fyo, one));
    const unknown = [{ ...one, payments: [String(parent)] }];
    t.deepEqual(last.notes?.unknown, unknown, 'the draft says it');
    t.deepEqual(last.notes?.back, []);
    const approval = await approve(fyo, last.ref);
    t.deepEqual(approval.heldTaxNotes?.unknown, unknown, 'and its approval');
    await tool(fyo, 'submit_document', last.ref);
    t.equal(
      await moved(fyo, last.ref.name, one),
      242.4,
      'its share, as before'
    );
  });
});

test.onFinish(() => fs.removeSync(tmp));
