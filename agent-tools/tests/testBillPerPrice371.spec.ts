/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 371: a further bill of a receipt that has the same goods for free, or
 * at another price. None is taken while a debit note of these goods stands;
 * without one it is counted by price. The same for a new draft, a changed one,
 * its approval and its posting. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeAll } from './vatCompany287';
import { goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const K = 1000;
const PI = 'PurchaseInvoice';
const TOKEN = 'test-approver-token-vat-not-deducted-0123456789';
let calls = 0;

/** 10 at 100,000 and `rest` at `other` thousand on one receipt. */
async function company(
  method: typeof METHODS[number],
  other: number,
  rest = 2,
  kind: 'household' | 'tt133' = 'household'
) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const g = (await goods(method, kind, approvalsPostingGate)) as Any;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(g.fyo, tool, {
        idempotencyKey: `per-price-${++calls}`,
        agentId: 'agent',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  let n = 0;
  const date = () => `2026-12-${String(++n).padStart(2, '0')}`;
  const approve = async (schemaName: string, name: string, action?: string) => {
    const { approval } = await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    const decision = {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    };
    await decideApproval(g.fyo, approval.id, decision as Any, TOKEN);
  };
  const submit = (schemaName: string, name: string) =>
    write('submit_document', { schemaName, name });
  const post = async (schemaName: string, name: string) => {
    await approve(schemaName, name);
    await submit(schemaName, name);
    return name;
  };
  const item = await g.item();
  const line = (quantity: number, rate: number) => ({
    item,
    quantity,
    rate: String(rate * K),
    location: g.location,
  });
  const { name: receipt } = await write('create_draft_purchase_receipt', {
    party: 'NCC',
    date: date(),
    items: [line(rest, other), line(10, 100)],
  });
  await post('PurchaseReceipt', receipt);
  /** A draft from the receipt, as Pacioli makes it. */
  const draft = async (tax: string | null = VAT) =>
    write('draft_invoice_from_receipt', {
      receipt,
      date: date(),
      lineTaxes: [1, 2].map((l) => ({ line: l, tax })),
    });
  /** The draft changed to `quantity` of the goods at 100,000. */
  const change = (name: string, quantity: number, tax: string | null = VAT) =>
    write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: date(),
      items: [{ item, quantity, rate: String(100 * K), tax }],
    });
  const bill = async (quantity: number) => {
    const { name } = await draft();
    await change(name, quantity);
    return post(PI, name);
  };
  const credit = async (invoice: string, quantity: number, at = 1) => {
    const its = await write('create_draft_credit_note', {
      invoiceType: PI,
      invoice,
      date: date(),
      returnReason: 'trả lại',
      lines: [{ item, quantity, ...(at > 1 ? { line: at } : {}) }],
    });
    return post(PI, its.name ?? its.draft?.name);
  };
  const back = async (note: string) => {
    const { drafts } = await write('draft_stock_return_for_note', {
      invoiceType: PI,
      note,
      date: date(),
    });
    return post('PurchaseReceipt', drafts[0].name);
  };
  const cancel = async (name: string, schemaName = PI) => {
    await approve(schemaName, name, 'cancel');
    await write('cancel_document', { schemaName, name });
  };
  /** Of 3389, in thousands; less than nothing: goods wait for their bill. */
  const open = async () =>
    Math.round((await g.balances('3389'))['3389'] ?? 0) / K;
  const quantity = async (name: string) =>
    (
      (await g.fyo.doc.getDoc(PI, name, { skipDocumentCache: true })) as Any
    ).items
      .map((l: Doc) => l.quantity as number)
      .join();
  return {
    ...{ g, write, draft, change, bill, credit, back, cancel, open, quantity },
    ...{ approve, submit, post, receipt },
  };
}

const refused = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (err) {
    return (err as Error).message;
  }
  return '';
};

const BESIDE = /has it at more than one price, and PINV-\d+ took some of it/;

for (const method of METHODS)
  for (const other of [0, 80]) {
    const what = other ? 'another price' : 'some for free';
    /** What the other goods leave open: they wait for their own bill. */
    const rest = 0 - 2 * other;

    test(`${method}, ${what}: no more than still wait at the price`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(6);
      const { name } = await c.draft();
      const was = await c.quantity(name);
      const many = await refused(() => c.change(name, 6));
      t.match(many, /it bills 6 of .* at .*100\.000/, many);
      t.match(many, /has 4 left to bill at that price: 10 came in, and 6 are/);
      t.match(many, /The draft is unchanged/);
      t.doesNotMatch(many, /enter that note first/, 'it would stop the bill');
      t.ok(many.includes(first), 'it names the bill that has them');
      t.equal(await c.quantity(name), was, 'nothing is changed');
      await c.change(name, 4);
      await c.post(PI, name);
      t.equal(await c.open(), rest, 'for as many as wait: it posts');
    });

    test(`${method}, ${what}: none while a debit note stands`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(6);
      // Drafted, and approved, before the note.
      const { name } = await c.draft(null);
      await c.change(name, 4);
      await c.approve(PI, name);
      const note = await c.credit(first, 2);
      const was = await c.open();
      for (const run of [
        () => c.submit(PI, name),
        () => c.approve(PI, name),
        () => c.change(name, 2),
      ])
        t.match(await refused(run), BESIDE);
      await c.write('discard_draft', { schemaName: PI, name });
      for (const tax of [VAT, null])
        t.match(await refused(() => c.draft(tax)), BESIDE, `a new one, ${tax}`);
      t.equal(await c.open(), was, 'nothing posted');
      // The note is cancelled: the bill for the rest goes through.
      await c.cancel(note);
      await c.bill(4);
      t.equal(await c.open(), rest);
      const late = await c.credit(first, 2);
      await c.back(late);
      t.equal(await c.open(), rest, 'the note after the last bill');
    });

    test(`${method}, ${what}: the way out that the refusal names`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(6);
      const note = await c.credit(first, 2);
      const its = await c.back(note);
      const said = await refused(() => c.draft());
      t.ok(said.includes(`cancel ${note} (first the goods return`), said);
      await c.cancel(its, 'PurchaseReceipt');
      await c.cancel(note);
      await c.bill(4);
      await c.back(await c.credit(first, 2));
      t.equal(await c.open(), rest);
      const { stockValue, ledger } = await c.g.tie();
      t.equal(stockValue.float, ledger.float, 'and the stock ties');
      t.equal(stockValue.float, (8 * 110 + 2 * other) * K, 'each its cost');
    });

    test(`${method}, ${what}: cancelled and entered again`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(10);
      await c.cancel(await c.credit(first, 10));
      await c.cancel(first);
      const { name } = await c.draft();
      await c.change(name, 10);
      await c.post(PI, name);
      t.equal(await c.open(), rest);
    });
  }

for (const method of METHODS)
  test(`${method}: with VAT deducted nothing is refused that wasn't`, async (t) => {
    const c = await company(method, 80, 2, 'tt133');
    await c.credit(await c.bill(10), 10);
    const { name } = await c.draft();
    await c.change(name, 10);
    await c.post(PI, name);
    t.equal(await c.open(), -160, 'the others wait for their bill');
  });

for (const method of METHODS)
  test(`${method}: goods at one price are billed again as before`, async (t) => {
    const c = await company(method, 100);
    await c.credit(await c.bill(12), 12);
    const { name } = await c.draft();
    await c.change(name, 12);
    await c.post(PI, name);
    t.equal(await c.open(), 0);
  });

test('close', closeAll);
