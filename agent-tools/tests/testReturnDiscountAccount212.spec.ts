/**
 * Issue 212: a last return, with discounts after tax on and none given, was
 * approved as it was saved and then refused when it posted, every time.
 * Posting opens the draft again, and worked out its discount account before
 * what is left of the sale: it read a rounding as a discount, and filled in
 * an account that the approver hadn't seen. What is approved is what posts.
 * Synthetic; all names and figures are made up (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { postingContent } from 'models/posting/postingContent';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import {
  Any,
  closingTest as test,
  COUNTRIES,
  returnsCompany,
  SaleLine,
} from './returnsWithin';

const TOKEN = 'test-approver-token-discount-account-212';

/** The issue's sale, with its rates where the country has them. */
const sell = (c: Awaited<ReturnType<typeof returnsCompany>>, amount = 0) => {
  const k = c.country === 'Vietnam' ? 1 : 0.01;
  const lines: SaleLine[] = [
    { item: 'One', quantity: 6, rate: 190333 * k, tax: c.taxes[2] },
    { item: 'Two', quantity: 2, rate: 33333 * k, tax: 'Test 7.25' },
    { item: 'Three', quantity: 6, rate: 823333 * k, tax: 'Test 5' },
  ];
  return c.post(lines, { afterTax: true, amount: amount * k });
};

test('the last return posts what was approved, discount account and all', async (t) => {
  const had = process.env.PACIOLI_APPROVER_TOKEN;
  for (const country of COUNTRIES) {
    let gated = false;
    const gate = () =>
      gated ? approvalsPostingGate : allowAllPostingGateForTests;
    const postingGate = {
      ...approvalsPostingGate,
      check: (...args: Any[]) => (gate() as Any).check(...args),
      confirmed: (...args: Any[]) =>
        gated
          ? (approvalsPostingGate as Any).confirmed(...args)
          : Promise.resolve(),
    } as typeof approvalsPostingGate;
    const c = await returnsCompany(country, { postingGate });
    const [tax] = (await c.fyo.db.getAllRaw('TaxDetail', {
      fields: ['account'],
      filters: { parent: c.taxes[1] as string },
    })) as Any[];
    for (const rate of [7.25, 5])
      await c.fyo.doc
        .getNewDoc('Tax', {
          name: `Test ${rate}`,
          details: [{ account: tax.account, rate }],
        })
        .sync();

    for (const amount of [0, 300000])
      for (const takes of [
        [[5, 1, 5]],
        [
          [3, 1, 0],
          [0, 0, 2],
          [2, 0, 3],
        ],
      ]) {
        const what = `${country}, ${amount ? 'an amount' : 'nothing'} off, ${
          takes.length + 1
        } returns`;
        const sale = await sell(c, amount);
        const names = [sale.name!];
        for (const q of takes) names.push((await c.postReturn(sale, q)).name!);
        const last = await c.draftReturn(sale, null);
        names.push(last.name!);
        const stored = async () =>
          (await c.fyo.doc.getDoc('SalesInvoice', last.name, {
            skipDocumentCache: true,
          } as Any)) as Invoice;

        const opened = await stored();
        await opened.runFormulas();
        t.deepEqual(
          JSON.parse(JSON.stringify(await postingContent(opened))),
          JSON.parse(JSON.stringify(await postingContent(await stored()))),
          `${what}: opened to post, it is as it was saved`
        );
        if (!amount)
          t.equal(opened.discountAccount ?? null, null, 'and names no account');

        gated = true;
        process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
        try {
          const { approval } = await c.call('request_approval', {
            schemaName: 'SalesInvoice',
            name: last.name,
            action: 'submit',
          });
          await decideApproval(
            c.fyo,
            approval.id as string,
            {
              decision: 'approve',
              approverId: 'human-1',
              approverKind: 'human',
              reason: 'checked',
            },
            TOKEN
          );
          await c.call('submit_document', {
            schemaName: 'SalesInvoice',
            name: last.name,
          });
          t.deepEqual(await c.open(names), [], `${what}: approved, and posted`);
        } catch (err) {
          t.fail(`${what}: ${(err as Error).message}`);
        } finally {
          gated = false;
          if (had === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
          else process.env.PACIOLI_APPROVER_TOKEN = had;
        }
      }
    await c.fyo.close();
  }
});
