/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 444 in books in dollars, with returns in đồng (in millions): a late
 * paper's VAT is compared in đồng. A cancelled one has no amount in đồng, so
 * nothing entered since then has one.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { vatFiledPage } from '../vat/setVatFiled';
import {
  closeAll as closeDollars,
  company as dollarCompany,
} from './taxCalendar393Kit';
import { closeAll, TOKEN } from './vatCompany287';
import { fileSaid } from './vatFiled403';

type Any = any;
const nameOf = (x: Any) => String(x?.name ?? x);

for (const [w, off, isSale] of [
  ['a sale', -3, true],
  ['a bill', 3, false],
] as const)
  test(`books in dollars, ${w}`, async (t) => {
    const c = (await dollarCompany('USD')) as Any;
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    const M = 1e6;
    await c.invoice(true, '2026-08-05', 50 * M);
    const ok = (x: Any) => t.equal(x.status, 200, String(x.payload.error));
    ok(await fileSaid(c, '2026-08', { '40': 50 + off, '43': 0 }));
    const late = await c.invoice(isSale, '2026-08-20', 4 * M);
    const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
    // Filed after its last day.
    const again = {
      ...{ kind: 'supplementary', record: page.record.record },
      filedOn: '2026-10-05',
    };
    ok(await fileSaid(c, '2026-08', { '40': 50, '43': 0 }, again));
    const says = async (by = '2026-10') => {
      const r = (await invokeAgentTool(c.fyo, 'get_vat_return', { period: by }))
        .result as Any;
      const of = (code: string) =>
        r.issues
          .find((x: Any) => x.code === code)
          ?.periods?.find((x: Any) => x.period === '2026-08');
      const amount = of('FILED_LATER');
      return {
        amount:
          (Number(amount?.against ?? 0) - Number(amount?.favour ?? 0)) / M,
        maybe: of('SALES_VAT_MAYBE_NOT_FILED'),
      };
    };
    const first = await says();
    t.equal(first.amount, 0, 'no amount');
    t.equal(Number(first.maybe?.left) / M, isSale ? 4 : -4, 'for the month');
    t.deepEqual(first.maybe?.documents, [nameOf(late)], 'the paper is named');
    if (!isSale) {
      // September has the credit that is left, and the bill in [38].
      ok(await fileSaid(c, '2026-09', { '40': 0, '43': 4, '38': 4 }));
      const { amount, maybe } = await says();
      t.deepEqual([amount, maybe], [0, undefined], 'all of it is in [38]');
    }
    const doc = await c.fyo.doc.getDoc(
      isSale ? 'SalesInvoice' : 'PurchaseInvoice',
      nameOf(late)
    );
    await doc.cancel();
    const gone = await says();
    t.equal(gone.amount, 0, 'cancelled: no amount');
    t.equal(gone.maybe?.left, undefined, 'nor one for the month');
    t.deepEqual(gone.maybe?.documents, [nameOf(late)], 'and named');
    if (isSale) {
      const more = await c.invoice(true, '2026-08-22', 2 * M);
      const { amount, maybe } = await says();
      t.equal(amount, 0, 'nor for what came since');
      t.ok(maybe?.documents.includes(nameOf(more)), 'that is named too');
    }
    await closeDollars();
  });

// What a [37] had in đồng of dollar papers can't be told apart, so one that is
// entered after that has no amount of its own: the month has.
test('books in dollars, a sale after the [37] for another', async (t) => {
  const c = (await dollarCompany('USD')) as Any;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const M = 1e6;
  const ok = (x: Any) => t.equal(x.status, 200, String(x.payload.error));
  await c.invoice(true, '2026-08-05', 50 * M);
  await c.invoice(true, '2026-09-05', 50 * M);
  ok(await fileSaid(c, '2026-08', { '40': 47, '43': 0 }));
  await c.invoice(true, '2026-08-20', 4 * M);
  const page = (await vatFiledPage(c.fyo, '2026-08')) as Any;
  const again = {
    ...{ kind: 'supplementary', record: page.record.record },
    filedOn: '2026-10-05',
  };
  ok(await fileSaid(c, '2026-08', { '40': 50, '43': 0 }, again));
  ok(await fileSaid(c, '2026-09', { '40': 54, '43': 0, '37': 4 }));
  const more = await c.invoice(true, '2026-08-22', 2 * M);
  const { result } = (await invokeAgentTool(c.fyo, 'get_vat_return', {
    period: '2026-10',
  })) as Any;
  const of = (code: string) =>
    result.issues
      .find((x: Any) => x.code === code)
      ?.periods?.find((x: Any) => x.period === '2026-08');
  t.equal(of('FILED_LATER'), undefined, 'no amount of its own');
  const maybe = of('SALES_VAT_MAYBE_NOT_FILED');
  t.equal(Number(maybe?.left) / M, 2, 'the month has it');
  t.ok(maybe?.documents.includes(nameOf(more)), 'and names it');
  await closeDollars();
});

test('close', closeAll);
