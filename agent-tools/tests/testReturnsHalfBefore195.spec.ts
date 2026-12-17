/**
 * Issues 195 and 196, sales half returned before the fix. A return posted
 * then shared an amount off the whole sale by prices before the lines' own
 * discounts. It stays as it posted and is read that way; what it gave by that
 * rule counts as given, so the last return can still be made, for exactly
 * what is left. An amount someone chose not to give back stays so.
 * Synthetic; all names and figures are made up (rule 9).
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { decideApproval } from '../approvals';
import {
  closingTest as test,
  returnsCompany,
  sharedAsBefore,
} from './returnsWithin';
import type { ReturnsCompany } from './returnsWithin';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
const given = (doc: Invoice) => Math.abs(doc.grandTotal!.float);

/** As another start of the app reads it. */
const again = async (c: ReturnsCompany, doc: Invoice) =>
  (await c.fyo.doc.getDoc(doc.schemaName, doc.name, {
    skipDocumentCache: true,
  } as any)) as Invoice;

const sell = (c: ReturnsCompany, purchase: boolean) => {
  const k = c.country === 'Vietnam' ? 1000 : 1;
  return c.post(
    [
      { item: 'One', quantity: 1, rate: 1000 * k },
      { item: 'Two', quantity: 2, rate: 1000 * k, percent: 20 },
    ],
    { purchase, amount: 300 * k }
  );
};

/** Over the goods' share, by the old rule, unless the limit is left out. */
const unlimited = async <T>(call: () => Promise<T>): Promise<T> => {
  const model = Invoice.prototype as any;
  const now = model.validateReturnLimit;
  model.validateReturnLimit = async () => undefined;
  try {
    return await call();
  } finally {
    model.validateReturnLimit = now;
  }
};

test('a sale half returned before: the last return takes exactly what is left', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    const k = country === 'Vietnam' ? 1000 : 1;
    for (const purchase of [false, true])
      for (const [first, old, rest] of [
        [[0, 2], 1400, 900],
        [[1, 0], 900, 1400],
      ] as [number[], number, number][]) {
        const sale = await sell(c, purchase);
        const before = await sharedAsBefore(() =>
          unlimited(() => c.postReturn(sale, first))
        );
        const what = `${country}, ${
          purchase ? 'purchase' : 'sale'
        }, ${first.join()}`;
        t.deepEqual(
          [given(before), before.returnDiscountSplit ?? null],
          [old * k, null],
          `${what}: ${old * k} by the old rule, and not marked`
        );
        const stored = (await before.postedBases()).map((b) => b.float);
        const last = await c.postReturn(sale, null);
        const after = await again(c, before);
        t.deepEqual(
          [given(last), given(before) + given(last), given(after)],
          [rest * k, given(sale), old * k],
          `${what}: then the rest, and the old one is untouched`
        );
        t.deepEqual(
          (await after.postedBases()).map((b) => b.float),
          stored,
          `${what}: the old one is read as it posted`
        );
        // Between the lines' own accounts an old one can leave its part; on
        // the customer's, the tax and the cash nothing.
        const open = await c.open([sale, before, last].map((d) => d.name!));
        t.equal(
          open.filter((o) => o.startsWith(`${sale.account!} `)).length,
          0,
          `${what}: nothing left to pay`
        );
      }
    await c.fyo.close();
  }
});

test('an amount someone chose not to give back isn’t paid out by the last return', async (t) => {
  const c = await returnsCompany('United States');
  for (const old of [true, false]) {
    const sale = await sell(c, false);
    const post = () =>
      c.postReturn(sale, [0, 2], async (doc) => {
        await doc.items![0].set('itemDiscountPercent', 60);
      });
    const low = old ? await sharedAsBefore(post) : await post();
    // Nor added to it by hand.
    const more = await c
      .draftReturn(sale, null, async (doc) => {
        await doc.items![0].set('rate', c.fyo.pesa(1100));
      })
      .then(given, (err: Error) => err.message);
    t.match(String(more), /884\.62 was paid/, 'more than that is refused');
    const last = await c.postReturn(sale, null);
    t.ok(given(low) < 800, `${given(low)} for goods that cost 1,415.38`);
    t.equal(given(last), 884.62, 'the other goods give back their own share');
  }
  await c.fyo.close();
});

test('an approval given before for a draft whose total changes: not used, and asked for again', async (t) => {
  const TOKEN = 'test-approver-token-returns-half-0001';
  const had = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const c = await returnsCompany('United States');
  try {
    const sale = await sell(c, false);
    const ask = async (name: string) =>
      (
        await c.call('request_approval', {
          schemaName: 'SalesInvoice',
          name,
          action: 'submit',
        })
      ).approval.id as string;
    const approve = (id: string) =>
      decideApproval(
        c.fyo,
        id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN
      ).then(
        () => 'approved',
        (err: any) => `${err.code as string}: ${err.message as string}`
      );
    // Two goes back first, so the old rule gave less than it cost.
    const { note, old } = await sharedAsBefore(async () => {
      const draft = await c.draftReturn(sale, [0, 2]);
      return { note: draft.name!, old: await ask(draft.name!) };
    });
    const said = await approve(old);
    t.match(said, /^APPROVAL_STALE: .*(changed|no longer)/, said);

    const draft = (await c.fyo.doc.getDoc('SalesInvoice', note)) as Invoice;
    await draft.runFormulas();
    await draft.sync();
    t.equal(given(draft), 1415.38, 'saved again, it has the right total');
    t.equal(await approve(await ask(note)), 'approved', 'and a new one works');
  } finally {
    if (had === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = had;
    await c.fyo.close();
  }
});
