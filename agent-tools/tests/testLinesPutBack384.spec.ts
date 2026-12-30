/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: the lines of a posted invoice that a version up to 0.4.57
 * changed. A return of it is refused, the owner puts the lines back to what
 * was approved, and the return gives back what was charged. Synthetic.
 */
import test from 'tape';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { pricesFit } from 'models/baseModels/Invoice/approvedLines';
import {
  allTogether,
  returnOverLimit,
} from 'models/baseModels/Invoice/returnLimit';
import {
  assertLinesAsApproved,
  MovedLinesError,
} from 'models/baseModels/Invoice/returnOfMoved';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { withReturnReason } from 'tests/helpers';
import { contentHashOf, decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import { overReturnRefusal, returnRefusal } from '../overReturn';
import { returnNote } from '../returnNote';
import { knexOf } from './dbFailures';
import { Shop, shop } from './linesShop384';
import { Any, closeAll, make, TOKEN } from './vatCompany287';
import { day } from './vatGoods287';
import { inOneRequest } from 'models/requestReads';
import { saveApprovalRules } from '../approvalRules';
import { rule } from './rulesCompany359';

const CASES: {
  name: string;
  row: Any;
  change: (s: Shop, item: string) => Promise<unknown>;
  was: Any[];
  now: Any[];
}[] = [
  {
    name: 'a price that went down',
    row: {},
    change: (s, item) => s.set('Item', item, { rate: s.fyo.pesa(55000) }),
    was: [100000, null, 0, 200000],
    now: [55000, null, 0, 200000],
  },
  {
    name: 'a price by hand',
    row: { rate: 90000 },
    change: () => Promise.resolve(),
    was: [90000, null, 0, 180000],
    now: [100000, null, 0, 180000],
  },
  {
    name: 'a tax given later',
    row: {},
    change: (s, item) => s.set('Item', item, { tax: 'VAT-10-OUT' }),
    was: [100000, null, 0, 200000],
    now: [100000, 'VAT-10-OUT', 0, 200000],
  },
  {
    name: 'a rule made larger',
    row: { percent: 10 },
    change: (s) => s.changeRule(50),
    was: [100000, null, 10, 200000],
    now: [100000, null, 50, 200000],
  },
];

test('changed, refused, put back, returned', async (t) => {
  const s = await shop();
  for (const { name, row, change, was, now } of CASES) {
    const invoice = await s.sell([
      { ...row, ...(row.rate ? { rate: s.fyo.pesa(row.rate) } : {}) },
    ]);
    const total = invoice.grandTotal!.float;
    t.deepEqual(await s.line(invoice), was, `${name}: as approved`);
    await change(s, invoice.items![0].item!);
    await s.send(invoice);
    t.deepEqual(await s.line(invoice), now, `${name}: changed`);
    t.match(
      await s.refusal(s.note(invoice, 1)),
      /changed SINV-\d+ after it had posted.*Changed invoices/,
      `${name}: a part is refused`
    );
    t.match(
      await s.refusal(s.note(invoice)),
      /changed SINV-\d+ after it had posted.*Changed invoices/,
      `${name}: everything is refused too`
    );
    const { invoices } = await s.list();
    t.deepEqual(
      invoices.map((i: Any) => [i.name, i.canPutBack, i.vatMonth ?? null]),
      [[invoice.name, true, was[1] === now[1] ? null : '2026-12']],
      `${name}: listed`
    );
    const { status, payload } = await s.putBack([invoice.name!]);
    t.deepEqual([status, payload.invoices[0].why], [200, null], name);
    t.deepEqual(await s.line(invoice), was, `${name}: put back`);
    t.equal((await s.list()).count, 0, `${name}: not listed`);
    t.equal(
      (await s.putBack([invoice.name!])).payload.invoices[0].why,
      'nothingMoved',
      `${name}: a second time does nothing`
    );
    const part = await s.note(invoice, 1);
    t.equal(part.grandTotal!.float, -total / 2, `${name}: a part`);
    await s.post('SalesInvoice', part.name!);
    const rest = await s.note(invoice);
    t.equal(rest.grandTotal!.float, -total / 2, `${name}: the rest`);
  }
  const records = (await s.fyo.db.getAll('AuditRecord', {
    fields: ['targetName'],
    filters: { kind: 'InvoiceLinesPutBack' },
  })) as Any[];
  t.equal(records.length, CASES.length, 'each is recorded, once');
  const { issues } = await s.read('get_vat_return', {
    period: '2026-12',
  });
  const [said, more] = issues.filter((i: Any) => i.code === 'TAX_PUT_BACK');
  t.equal(more, undefined, 'one line on the VAT return');
  t.equal(said.documents.length, 1, 'only the invoice whose tax changed');
});

test('issue 457: approved before the batch of the goods was signed', async (t) => {
  const s = await shop();
  const invoice = await s.sell([{}]);
  await s.set('Item', invoice.items![0].item!, { rate: s.fyo.pesa(55000) });
  await s.send(invoice);
  const { name, item } = invoice.items![0];
  await s.fyo.doc.getNewDoc('Batch', { name: 'L1', item }).sync();
  await s.fyo.db.update('SalesInvoiceItem', { name: name!, batch: 'L1' });
  const [listed] = (await s.list()).invoices;
  t.deepEqual([listed.name, listed.canPutBack], [invoice.name, true]);
  const { payload } = await s.putBack([invoice.name!]);
  t.equal(payload.invoices[0].why, null, 'its lines are put back');
  t.deepEqual(await s.line(invoice), CASES[0].was, 'as approved');
});

test('after a wrong return, the rest makes up for it exactly', async (t) => {
  const s = await shop();
  const invoice = await s.sell([{}], 3);
  await s.set('Item', invoice.items![0].item!, { rate: s.fyo.pesa(55000) });
  await s.send(invoice);
  // As the old version let it post, by the changed line: nobody asks.
  const { fyo } = s;
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const wrong = await s.note(invoice, 1);
  t.equal(wrong.grandTotal!.float, -55000, 'the old version: a wrong part');
  await s.post('SalesInvoice', wrong.name!);
  t.match(
    await s.refusal(s.note(invoice, 1)),
    /not refused/,
    'where nobody can put it back a part is allowed'
  );
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  t.deepEqual((await s.list()).invoices[0].notes, [wrong.name]);
  t.equal((await s.putBack([invoice.name!])).payload.invoices[0].why, null);

  const one = await s.note(invoice, 1);
  t.equal(one.grandTotal!.float, -100000, 'one more: what was charged');
  await one.items![0].set('rate', fyo.pesa(145000));
  t.match(await s.refusal(one.sync()), /was paid for these goods/, 'no more');
  const all = await s.note(invoice);
  t.equal(all.grandTotal!.float, -245000, 'all that is left: the rest');
  await s.post('SalesInvoice', all.name!);
});

test('a return from before is made again', async (t) => {
  const s = await shop();
  const { canPutLinesBack } = approvalsPostingGate;
  const moved = async () => {
    const invoice = await s.sell([{ percent: 10 }]);
    await s.changeRule(50);
    await s.send(invoice);
    return invoice;
  };
  // One drafted and one approved, both by the changed percentage.
  const [a, b] = [await moved(), await moved()];
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const drafted = await s.note(a, 1);
  const approved = await s.note(b, 1);
  const of = { schemaName: 'SalesInvoice', name: approved.name! };
  const { approval } = await s.write('request_approval', of);
  await decideApproval(
    s.fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  const ask = (name: string) =>
    s.refusal(
      s.write('request_approval', { schemaName: 'SalesInvoice', name })
    );
  const post = () => s.refusal(s.write('submit_document', of));
  t.match(await ask(drafted.name!), /The owner puts it back/, 'no approval');
  t.match(await post(), /The owner puts it back/, 'approved: not posted');
  await s.putBack([a.name!, b.name!]);
  const again = /made before the lines of SINV-\d+ were put back/;
  t.match(await ask(drafted.name!), again, 'put back: no approval');
  t.match(await post(), again, 'put back, approved: not posted');
  await (await s.doc('SalesInvoice', drafted.name!)).delete();
  // The agent's way with the approved one: refused, then discarded.
  await s.write('discard_draft', of);
  const [gone] = (await s.fyo.db.getAllRaw('AgentApproval', {
    fields: ['consumedAt'],
    filters: { name: approval.id },
  })) as { consumedAt: string | null }[];
  t.notOk(gone.consumedAt, 'its approval was never used');
  t.equal((await s.note(b, 1)).grandTotal!.float, -90000, 'made again');
  const right = await s.note(a, 1);
  t.equal(right.grandTotal!.float, -90000);
  await s.post('SalesInvoice', right.name!);
});

test('an invoice that never moved: less on purpose is no error', async (t) => {
  const s = await shop();
  const invoice = await s.sell();
  await s.send(invoice, true);
  const less = await s.note(invoice, 1);
  await less.items![0].set('setItemDiscountAmount', false);
  await less.items![0].set('itemDiscountPercent', 20);
  await less.sync();
  t.equal(await returnNote(less), null, 'something is left');
  await s.post('SalesInvoice', less.name!);
  const rest = await s.note(invoice);
  t.equal(rest.grandTotal!.float, -100000);
  const said = await returnNote(rest);
  t.equal(said?.kind, 'sums');
  t.match(said!.words.en, /With it, 180,000 of 200,000 is given back/);
  await s.post('SalesInvoice', rest.name!);
  await rest.load();
  t.equal((await s.list()).count, 0);
});

test('at the till: call the owner, whether it can be put back or not', async (t) => {
  const s = await shop();
  const invoice = await s.sell();
  await s.set('Item', invoice.items![0].item!, { rate: s.fyo.pesa(55000) });
  await s.send(invoice);
  /** As the till builds one (tillWrites.ts): refused before it is saved. */
  const back = async () => {
    const from = (await s.doc('SalesInvoice', invoice.name!)) as Invoice;
    const doc = withReturnReason((await from.getReturnDoc()) as Invoice);
    await doc.items![0].set('quantity', -1);
    doc.tillSession = 'TILL-0001';
    return assertLinesAsApproved(doc).then(
      () => null,
      (error: MovedLinesError) => error
    );
  };
  const first = await back();
  t.match(first!.message, /Don't hand over any money.*Changed invoices/);
  t.equal(first!.canPutBack, true);
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const other = await back();
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  t.match(
    other!.message,
    /Don't hand over any money.*in one return at the till/
  );
  t.equal(other!.canPutBack, false);
  await s.putBack([invoice.name!]);
  t.equal(await back(), null, 'put back: no refusal');
});

test('only the owner, and only what was signed', async (t) => {
  const s = await shop();
  const { fyo } = s;
  const moved = async () => {
    const invoice = await s.sell();
    await s.set('Item', invoice.items![0].item!, { rate: fyo.pesa(55000) });
    await s.send(invoice);
    return invoice;
  };
  const [a, b, c, d] = [
    await moved(),
    await moved(),
    await moved(),
    await moved(),
  ];
  const names = [a, b, c, d].map(({ name }) => name!);
  const delegate = await s.putBack(names, { approverKind: 'delegate' });
  t.equal(delegate.payload.code, 'OWNER_ONLY');
  const none = await s.putBack(names, { reason: ' ' });
  t.equal(none.payload.code, 'VALIDATION_ERROR');
  const agent = await s.refusal(s.write('put_lines_back', {}));
  t.match(agent, /not an agent tool/);

  const approval = async (invoice: Invoice) =>
    (
      (await fyo.db.getAllRaw('AgentApproval', {
        fields: ['name', 'snapshot'],
        filters: { referenceName: invoice.name!, action: 'submit' },
      })) as { name: string; snapshot: string }[]
    )[0];
  const its = await approval(a);
  await fyo.db.update('AgentApproval', {
    name: its.name,
    snapshot: its.snapshot.replace('"rate":"100000', '"rate":"900000'),
  });
  await fyo.db.update('AgentApproval', {
    name: (await approval(b)).name,
    consumedAt: null,
  });
  await fyo.db.update('SalesInvoiceItem', {
    name: c.items![0].name!,
    amount: fyo.pesa(150000),
  });
  const { payload } = await s.putBack(names);
  t.deepEqual(
    payload.invoices.map((i: Any) => i.why),
    ['notGenuine', 'noApproval', 'otherAmounts', null],
    'each for itself'
  );
  t.equal((await s.line(a))[0], 55000, 'nothing is written');
  t.equal((await s.line(d))[0], 100000);
});

/** One unit went back by the changed line before the owner put it back. */
async function returnedBefore(s: Shop, row: Any, head: Any = {}) {
  const invoice = await s.sell([row], 3, head);
  await s.send(invoice);
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const wrong = await s.note(invoice, 1);
  await s.post('SalesInvoice', wrong.name!);
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  const { payload } = await s.putBack([invoice.name!]);
  if (payload.invoices[0].why) throw new Error(payload.invoices[0].why);
  const now = (await s.doc('SalesInvoice', invoice.name!)) as Invoice;
  const from = (await now.getReturnDoc()) as Invoice;
  const rest = withReturnReason(from);
  await rest.runFormulas();
  return { invoice: now, wrong, rest };
}

test('exactly, in the currency of the books too', async (t) => {
  const s = await shop();
  await s.fyo.doc
    .getNewDoc('Party', { name: 'Abroad', role: 'Customer', currency: 'EUR' })
    .sync();
  const euros = { party: 'Abroad', currency: 'EUR', exchangeRate: 27123.45 };
  const both = [
    // Two figures of the note, for it and for the one before: 4 đồng.
    { label: 'euros', head: euros, rate: 10.01, most: 4 },
    { label: 'đồng', head: {}, rate: 110000, most: 0 },
  ];
  for (const { label, head, rate, most } of both) {
    const { invoice, wrong, rest } = await returnedBefore(
      s,
      { rate: s.fyo.pesa(rate) },
      head
    );
    t.notOk(
      wrong.grandTotal!.mul(-3).eq(invoice.grandTotal!),
      `${label}: the one before gave a wrong amount`
    );
    const all = (await allTogether(rest, invoice))!;
    t.ok(all.given.eq(all.total), `${label}: the rest makes up for it`);
    t.ok(all.exact, `${label}: in the books too`);
    // What the rest would have to post to be `by` đồng apart in the books.
    const own = rest.baseGrandTotal!.abs();
    const right = own.add(all.books!.total).sub(all.books!.given);
    for (const by of [most, most + 1, -most, -most - 1]) {
      rest.baseGrandTotal = right.add(by).neg();
      const isIn = Math.abs(by) <= most;
      t.equal((await allTogether(rest, invoice))!.exact, isIn, `${by} đồng`);
      t.equal(!(await returnOverLimit(rest)), isIn, `${label} ${by}: limit`);
      const says = await s.refusal(assertLinesAsApproved(rest));
      if (isIn) t.equal(says, 'not refused', `${label} ${by}: passes`);
      else {
        const { given, total } = (await allTogether(rest, invoice))!.books!;
        for (const sum of [given, total])
          t.ok(
            says.includes(s.fyo.format(sum, 'Currency')),
            `${label} ${by}: names ${String(sum.float)}`
          );
      }
    }
    rest.baseGrandTotal = own.neg();
    await rest.sync();
    await s.post('SalesInvoice', rest.name!);
  }
});

/** What `names` leave open, by account, in đồng. */
async function leftOn(s: Shop, names: string[]) {
  const out: Record<string, number> = {};
  for (const r of (await s.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: ['in', names], reverted: false },
  })) as Any[])
    out[r.account] =
      (out[r.account] ?? 0) + Math.round(Number(r.debit) - Number(r.credit));
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

/**
 * With issue 295: the last return takes the đồng that rounding left, so the
 * books agree exactly and nothing of the allowance above is used.
 */
test('in euros, returned in parts to the end: exact in the books', async (t) => {
  const s = await shop();
  await s.fyo.doc
    .getNewDoc('Party', { name: 'Abroad', role: 'Customer', currency: 'EUR' })
    .sync();
  const head = { party: 'Abroad', currency: 'EUR', exchangeRate: 27123.45 };
  const rows = () => [
    { rate: s.fyo.pesa(10.01) },
    { rate: s.fyo.pesa(7.07), tax: 'VAT-10-OUT' },
  ];
  const { canPutLinesBack } = approvalsPostingGate;
  for (const [label, back] of [
    ['put back', true],
    ['put back after a wrong return', true],
    ["can't be put back", false],
  ] as [string, boolean][]) {
    const invoice = await s.sell(rows(), 3, head);
    await s.send(invoice);
    t.notEqual((await s.line(invoice))[0], 10.01, `${label}: the line changed`);
    const names = [invoice.name!];
    const part = async (units?: number) => {
      const doc = await s.note(invoice, units);
      await s.post('SalesInvoice', doc.name!);
      names.push(doc.name!);
      return (await s.doc('SalesInvoice', doc.name!)) as Invoice;
    };
    approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
    if (!back || label.includes('wrong')) await part(1);
    if (!back) await part(1);
    approvalsPostingGate.canPutLinesBack = canPutLinesBack;
    if (back) {
      const { payload } = await s.putBack([invoice.name!]);
      t.notOk(payload.invoices[0].why, `${label}: the owner puts it back`);
      while (names.length < 3) await part(1);
    } else approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
    const last = await part();
    approvalsPostingGate.canPutLinesBack = canPutLinesBack;
    const now = (await s.doc('SalesInvoice', invoice.name!)) as Invoice;
    const all = (await allTogether(last, now))!;
    t.ok(all.given.eq(all.total), `${label}: exact in euros`);
    t.equal(
      all.books!.given.sub(all.books!.total).float,
      0,
      `${label}: exact in the books`
    );
    t.ok(last.foreignRest, `${label}: the last one took the rest`);
    t.deepEqual(await leftOn(s, names), {}, `${label}: nothing stays anywhere`);
  }
});

/** As the agent and the owner's page ask for one; what it says, else. */
const toolNote = (s: Shop, invoice: Invoice, quantity?: number) =>
  s
    .write('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: invoice.name,
      date: '2026-12-08',
      returnReason: 'Khách trả',
      ...(quantity
        ? { lines: [{ item: invoice.items![0].item, quantity }] }
        : {}),
    })
    .then(
      async ({ name }: Any) => (await s.doc('SalesInvoice', name)) as Invoice,
      (error: Error) => error.message
    );

test('what the approver reads of a right return; what the tool says', async (t) => {
  const s = await shop();
  const more: typeof CASES = [
    ...CASES,
    {
      name: 'with tax, a price that went down',
      row: { tax: 'VAT-10-OUT' },
      change: CASES[0].change,
      was: [],
      now: [],
    },
    {
      name: 'an amount made a percentage',
      row: { percent: 10 },
      change: (its) => its.changeRule(40),
      was: [],
      now: [],
    },
  ];
  for (const { name, row, change } of more) {
    const { rate, ...own } = row;
    const invoice = await s.sell([
      rate ? { ...own, rate: s.fyo.pesa(rate) } : own,
    ]);
    await change(s, invoice.items![0].item!);
    await s.send(invoice);
    for (const units of [1, undefined]) {
      const label = `${name}, ${units ? 'a part' : 'all'}`;
      const its = await toolNote(s, invoice, units);
      if (typeof its === 'string')
        t.match(its, /The owner puts it back on the page/, `${label}: refused`);
      else {
        t.notOk(units, `${label}: only all of it goes through`);
        t.ok(its.grandTotal!.abs().eq(invoice.grandTotal!), `${label}: exact`);
        t.equal(await returnNote(its), null, `${label}: no warning`);
        await its.delete();
      }
    }
    // Nobody can put it back: all of it still goes back, for what was paid.
    const { canPutLinesBack } = approvalsPostingGate;
    approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
    const part = await toolNote(s, invoice, 1);
    if (typeof part === 'string')
      t.match(part, /can't be put back. Return all/, `${name}: a part, or how`);
    else {
      t.equal((await returnNote(part))?.kind, 'charged', `${name}: a part`);
      await part.delete();
    }
    const all = await toolNote(s, invoice);
    t.equal(
      typeof all === 'string' ? all : all.grandTotal!.float,
      -invoice.grandTotal!.float,
      `${name}: all of it, where nobody can put it back`
    );
    if (typeof all !== 'string') await s.post('SalesInvoice', all.name!);
    approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  }
});

test('a discount on the line that the invoice never gave', async (t) => {
  // From Frappe Books: an amount typed, then unticked, so the total is without
  // it. Old versions ticked it again when the goods were sent with rules on.
  const s = await shop();
  const { fyo } = s;
  const invoice = await s.sell([{}], 2);
  await fyo.db.update('SalesInvoiceItem', {
    name: invoice.items![0].name!,
    itemDiscountAmount: fyo.pesa(10000),
    setItemDiscountAmount: true,
  });
  fyo.doc.removeFromCache('SalesInvoice', invoice.name!);
  // It posted in Frappe Books: Pacioli has no approval of it.
  const read = fyo.db.getAllRaw.bind(fyo.db);
  fyo.db.getAllRaw = (schemaName, options) =>
    /^AgentApproval/.test(schemaName) &&
    options?.filters?.referenceName === invoice.name
      ? Promise.resolve([])
      : read(schemaName, options);
  try {
    const part = s.write('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: invoice.name,
      date: '2026-12-08',
      returnReason: 'Khách trả',
      lines: [{ item: invoice.items![0].item, quantity: 1 }],
    });
    t.match(
      await s.refusal(part),
      // Issue 388: with what was charged, and what the line says now.
      /charged .*100[.,]000.*says .*90[.,]000.*Nothing was saved\.$/,
      'refused, not 90,000 for goods sold at 100,000'
    );
  } finally {
    fyo.db.getAllRaw = read;
  }
});

test('what else has to agree before a line is put back', async (t) => {
  const s = await shop();
  const { fyo } = s;
  const invoice = await s.sell([{}], 3);
  await s.set('Item', invoice.items![0].item!, { rate: fyo.pesa(55000) });
  await s.send(invoice);
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const draft = await s.note(invoice, 1);
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  t.equal(await overReturnRefusal(draft), null, 'it gives no more than paid');
  t.match(
    String(await returnRefusal(draft)),
    /page Changed invoices/,
    'and still no approval is asked for it'
  );
  await draft.delete();

  const its = (await s.doc('SalesInvoice', invoice.name!)) as Invoice;
  const at = (rate: string) => pricesFit(its, { items: [{ rate }] });
  t.deepEqual(
    [at('100000'), at('100000.1'), at('55000')],
    [true, true, false],
    'the approved price is what posted, but for rounding'
  );

  // Nobody can write to the ledger here: it is read with 1 đồng less.
  const read = fyo.db.getAllRaw.bind(fyo.db);
  fyo.db.getAllRaw = async (schemaName, options) => {
    const rows = await read(schemaName, options);
    return schemaName === 'AccountingLedgerEntry'
      ? rows.map((row) =>
          row.account === invoice.account
            ? { ...row, debit: String(Number(row.debit) - 1) }
            : row
        )
      : rows;
  };
  const { payload } = await s.putBack([invoice.name!]);
  t.equal(payload.invoices[0].why, 'otherAmounts', 'the ledger says otherwise');
  t.equal((await s.line(invoice))[0], 55000, 'nothing is written');
  fyo.db.getAllRaw = read;
  t.equal((await s.putBack([invoice.name!])).payload.invoices[0].why, null);
});

test('a return the till paid out before the update posts first', async (t) => {
  const s = await shop();
  const { fyo } = s;
  const invoice = await s.sell([{}], 3);
  await s.set('Item', invoice.items![0].item!, { rate: fyo.pesa(55000) });
  await s.send(invoice);
  // As the old version's till left it: paid out, its session not posted.
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const paid = await s.note(invoice, 1);
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  t.equal(paid.grandTotal!.float, -55000);
  const session = async (tillSession: string | null) => {
    await fyo.db.update('SalesInvoice', { name: paid.name!, tillSession });
    fyo.doc.removeFromCache('SalesInvoice', paid.name!);
    return (await s.doc('SalesInvoice', paid.name!)) as Invoice;
  };
  const till = await openTillSession(fyo, {
    cashier: 'Mai',
    openingCount: [{ denomination: 1000, count: 1 }],
  });
  const its = await session(till.session);
  t.equal(
    await s.refusal(assertLinesAsApproved(its)),
    'not refused',
    'its session can post'
  );
  // Only as it was paid out: with another total it is checked again.
  const paidOut = its.grandTotal!;
  its.grandTotal = paidOut.mul(2);
  t.match(
    await s.refusal(assertLinesAsApproved(its)),
    /close that session and approve it first/,
    'changed since: refused'
  );
  its.grandTotal = paidOut;
  // Nor does saving it, or another draft given a till's session, skip it.
  await its.items![0].set('quantity', -2);
  t.match(await s.refusal(its.sync()), /Changed invoices/, 'saved: checked');
  fyo.doc.removeFromCache('SalesInvoice', paid.name!);
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const other = await s.note(invoice, 1);
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  await other.set('tillSession', till.session);
  t.match(await s.refusal(other.sync()), /Changed invoices/, 'and this one');
  await (await s.doc('SalesInvoice', other.name!)).delete();
  const said = await returnNote(await s.doc('SalesInvoice', paid.name!));
  t.match(
    said!.words.en,
    /paid this return out: 55,000\..* 100,000 was charged.* paid 45,000 too little\./
  );
  t.match(said!.words.vi, /55\.000 .* 100\.000, .* thiếu 45\.000\./);
  t.match(
    said!.words.pl,
    /55\u00a0000\..* 100\u00a0000, .*45\u00a0000 za mało/
  );

  const [row] = (await s.list()).invoices;
  t.deepEqual(
    [row.canPutBack, row.why, row.notes],
    [false, 'tillOpen', [paid.name]]
  );
  const { payload } = await s.putBack([invoice.name!]);
  t.equal(payload.invoices[0].why, 'tillOpen', 'not before it has posted');
  t.equal((await s.line(invoice))[0], 55000, 'nothing is written');
  t.match(
    String(await toolNote(s, invoice, 1)),
    /close that session and approve it first\. Then the owner puts/
  );

  await session(null);
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  await s.post('SalesInvoice', paid.name!);
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
  t.equal((await s.putBack([invoice.name!])).payload.invoices[0].why, null);
  t.equal(await s.wouldGive(invoice), -245000, 'the last one makes up for it');
});

test('the tool lets no other return through', async (t) => {
  const s = await shop();
  const percent = async () => {
    const invoice = await s.sell([{ percent: 10 }], 3);
    await s.changeRule(50);
    await s.send(invoice);
    return invoice;
  };
  const { canPutLinesBack } = approvalsPostingGate;
  approvalsPostingGate.canPutLinesBack = () => Promise.resolve(false);
  const b = await percent();
  // One went back before for less than was charged, by the changed line.
  const wrong = await s.note(b, 1);
  t.notEqual(wrong.grandTotal!.float, -90000);
  await s.post('SalesInvoice', wrong.name!);
  t.equal(
    -((await toolNote(s, b)) as Invoice).grandTotal!.float,
    b.grandTotal!.float + wrong.grandTotal!.float,
    'all that is left makes up for it'
  );
  approvalsPostingGate.canPutLinesBack = canPutLinesBack;
});

test('the rest after a wrong return: a plain note beside a right sum', async (t) => {
  const s = await shop();
  const { rest } = await returnedBefore(s, { rate: s.fyo.pesa(90000) });
  await rest.sync();
  const note = await returnNote(rest);
  t.equal(note!.kind, 'sums', 'no warning');
  t.match(note!.words.en, /This return makes up for it/);
});

test("a credit note's lines have the invoice's tax", async (t) => {
  const s = await shop();
  for (const [sold, later] of [
    ['VAT-10-OUT', null],
    ['VAT-10-OUT', 'VAT-5-OUT'],
    [null, 'VAT-10-OUT'],
  ]) {
    const row = { tax: sold, rate: s.fyo.pesa(100000) };
    const invoice = await s.sell([row, row], 3);
    await s.send(invoice, true);
    for (const { item } of invoice.items!)
      await s.set('Item', item!, { tax: later });
    const label = `sold with ${String(sold)}, the item has ${String(later)}`;
    const back = async (lines?: Any[]) => {
      const { name } = await s.write('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: invoice.name,
        date: '2026-12-08',
        returnReason: 'Khách trả',
        ...(lines ? { lines } : {}),
      });
      const note = (await s.doc('SalesInvoice', name)) as Invoice;
      t.deepEqual(
        note.items!.map((row) => row.tax ?? null),
        note.items!.map(() => sold),
        `${label}: ${lines ? 'a part' : 'the rest'}`
      );
      t.equal((note.taxes ?? []).length, sold ? 1 : 0, `${label}: its tax`);
      await s.post('SalesInvoice', name);
    };
    await back([{ item: invoice.items![1].item, quantity: 1 }]);
    await back();
  }
});

test('an approval that can no longer be checked puts nothing back', async (t) => {
  const s = await shop();
  const { fyo } = s;
  const moved = async () => {
    const invoice = await s.sell();
    await s.set('Item', invoice.items![0].item!, { rate: fyo.pesa(55000) });
    await s.send(invoice);
    return invoice;
  };
  const [a, b, c] = [await moved(), await moved(), await moved()];
  const edit = async (invoice: Invoice, change: (its: Any) => DocValueMap) => {
    const [its] = (await fyo.db.getAllRaw('AgentApproval', {
      fields: ['name', 'snapshot'],
      filters: { referenceName: invoice.name!, action: 'submit' },
    })) as { name: string; snapshot: string }[];
    await fyo.db.update('AgentApproval', {
      name: its.name,
      ...change(JSON.parse(its.snapshot)),
    });
  };
  // Another price written into the approval, with its hash and another key.
  await edit(b, (snapshot) => {
    snapshot.items[0].rate = fyo.pesa(900000).store;
    return {
      snapshot: JSON.stringify(snapshot),
      contentHash: contentHashOf(snapshot),
      signature: 'f'.repeat(64),
      keyId: 'another-key',
    };
  });
  await edit(c, () => ({ signature: 'f'.repeat(64) }));
  const why = async () => {
    const { invoices } = await s.list();
    return [a, b, c].map(
      ({ name }) => invoices.find((i: Any) => i.name === name).why ?? null
    );
  };
  t.deepEqual(await why(), [null, 'keyReplaced', 'notGenuine']);
  const lines = await Promise.all([a, b, c].map((its) => s.line(its)));

  // The company replaces its approver key.
  const key = `${TOKEN}-replaced`;
  process.env.PACIOLI_APPROVER_TOKEN = key;
  try {
    const replaced = ['keyReplaced', 'keyReplaced', 'keyReplaced'];
    t.deepEqual(await why(), replaced);
    const names = [a, b, c].map(({ name }) => name!);
    const { payload } = await s.putBack(names, {}, key);
    t.deepEqual(
      payload.invoices.map((i: Any) => i.why),
      replaced
    );
    t.deepEqual(
      await Promise.all([a, b, c].map((its) => s.line(its))),
      lines,
      'nothing is written'
    );
    const part = await s.note(a, 1);
    const note = await returnNote(part);
    t.equal(note?.kind, 'charged', 'a part says what was charged');
    t.equal(note?.schemaName, 'SalesInvoice', 'its link goes to the sale');
    t.match(note!.words.en, /100[.,]000/);
    // The net total alone can agree where the tax or a percentage is wrong.
    t.match(note!.words.en, /tax from the invoice as it was issued/);
    await part.delete();
    t.equal(await s.wouldGive(a), -200000, 'all of it: what was charged');
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  }
  const { payload } = await s.putBack([a.name!]);
  t.equal(payload.invoices[0].why, null, 'under the key that signed');
  const [{ after }] = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['after'],
    filters: { targetName: a.name!, kind: 'InvoiceLinesPutBack' },
  })) as { after: string }[];
  t.equal(JSON.parse(after).signature, 'valid', 'recorded');
});

// Issue 378 part C with 384 (the Lead, rel58/LEAD.md): C keeps what a
// request read until that table is written; putting lines back reads,
// writes and reads again. Many invoices put back in one request, with a
// rule on payments in force, and an approval read right after: as read
// anew outside the request.
test('378 with 384: many put back in one request, a rule on payments, an approval read after', async (t) => {
  const s = await shop();
  const { fyo } = s;
  const invoices: Invoice[] = [];
  for (let i = 0; i < 4; i++) {
    const invoice = await s.sell([{ rate: fyo.pesa(90000) }]);
    await s.send(invoice);
    invoices.push(invoice);
  }
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
        orderBy: 'name',
      })) as { name: string }[]
    )[0].name;
  await s.set('AccountingSettings', 'AccountingSettings', {
    exchangeLossAccount: await leaf('Expense'),
    exchangeGainAccount: await leaf('Income'),
  });
  const [bankGroup] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: true },
  })) as { name: string }[];
  await s.write('create_account', {
    name: 'Bank EUR',
    accountNumber: '112-09',
    parentAccount: bankGroup.name,
    isGroup: false,
    currency: 'EUR',
  });
  const entry = async (lines: Any[]) =>
    (
      await s.write('create_draft_journal_entry', {
        date: '2026-12-09',
        entryType: 'Journal Entry',
        userRemark: 'synthetic',
        lines,
      })
    ).name as string;
  await s.post(
    'JournalEntry',
    await entry([
      { account: 'Bank EUR', foreignDebit: '100.00', exchangeRate: '27000' },
      { account: s.acc('131'), credit: '2700000.00', party: 'KH' },
    ])
  );
  await saveApprovalRules(fyo, {
    rules: [
      rule(['owner'], '1000000', {
        schemaName: 'Payment',
        action: 'submit',
        paymentType: 'pay',
      }),
    ],
    approverId: 'Chủ',
    approverKind: 'human',
    credential: 'owner',
    reason: 'synthetic',
  } as Any);
  const out = await entry([
    { account: await leaf('Expense'), debit: '1620000.00' },
    { account: 'Bank EUR', foreignCredit: '60.00', exchangeRate: '27000' },
  ]);
  const asked = await s.write('request_approval', {
    schemaName: 'JournalEntry',
    name: out,
  });
  const id = asked.approval.id as string;
  const seen = async () => {
    const shown = await s.read('get_approval', { id });
    return JSON.stringify({
      status: shown.effectiveStatus,
      rulesApply: shown.rulesApply ?? null,
      counted: shown.counted ?? null,
    });
  };
  const before = await seen();
  t.ok(before.includes('"rulesApply":['), 'the rule on payments holds it');
  const inside = await inOneRequest(fyo, async () => {
    const first = await seen();
    const put = await s.putBack(invoices.map((i) => i.name!));
    return { first, put, after: await seen() };
  });
  t.deepEqual(
    inside.put.payload.invoices.map((i: Any) => i.why),
    [null, null, null, null],
    'all four put back in the one request'
  );
  for (const invoice of invoices)
    t.deepEqual(
      await s.line(invoice),
      [90000, null, 0, 180000],
      `${invoice.name}: as approved`
    );
  t.equal(inside.first, before, 'the approval read in the request, first');
  t.equal(
    inside.after,
    await seen(),
    'and right after the put-back: as read anew outside the request'
  );
});

test('258: approved before the date or the number on the invoice was signed', async (t) => {
  const s = await shop();
  const knex = await knexOf(s.fyo);
  const signed = {
    invoiceSeries: '1C26TAA',
    invoiceDate: day('2026-12-04'),
  };
  const on = (d: string) => ({ invoiceDate: `${d}T00:00:00.000Z` });
  for (const [what, own, stored] of [
    [
      'neither signed',
      {},
      { invoiceSeries: '1C26TAA', invoiceNumber: '301', ...on('2026-12-04') },
    ],
    [
      'the number signed, not the date',
      { invoiceSeries: '1C26TAA', invoiceNumber: '302' },
      on('2026-12-04'),
    ],
    ['both signed', { ...signed, invoiceNumber: '303' }, null],
    [
      'both signed, the date another one now',
      { ...signed, invoiceNumber: '304' },
      on('2026-12-03'),
    ],
  ] as [string, Any, Any][]) {
    const invoice = await s.sell([{}], 2, own);
    if (stored)
      await knex('SalesInvoice').where({ name: invoice.name }).update(stored);
    const before = await s.line(invoice);
    await s.set('Item', invoice.items![0].item!, { rate: s.fyo.pesa(55000) });
    await s.send(invoice);
    t.notDeepEqual(await s.line(invoice), before, `${what}: a line changed`);
    const r = await s.putBack([invoice.name!]);
    const isOther = what.includes('another');
    t.equal(
      r.payload.invoices?.[0]?.why ?? null,
      isOther ? 'otherAmounts' : null,
      `${what}: ${isOther ? 'not proven' : 'put back'}`
    );
    if (!isOther)
      t.deepEqual(await s.line(invoice), before, `${what}: as sold`);
  }
  t.end();
});

test('close', closeAll);
