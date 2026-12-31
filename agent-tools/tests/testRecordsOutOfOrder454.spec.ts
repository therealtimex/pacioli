/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 454: the filed returns are recorded in another order, or one between is
 * never recorded. The [22] of a later one then comes from the books. That
 * settles credit, and not tax: a month that had tax to pay all the time is off
 * by just what the books have more or less than was filed.
 *
 * In thousands. August has 280 to pay by the books, September and October 100.
 * What is right is worked out here: the books, less what was filed last.
 */
import test from 'tape';
import { vatFiledPage } from '../vat/setVatFiled';
import { closeAll } from './vatCompany287';
import { save } from './vatFiled403';
import { begin } from './vatPart427';
import { at } from './vatReturnMoment';

type Any = any;
const NOW = '2026-12-28T05:00:00.000Z';
const thousand = (x: unknown) => Math.round(Number(x ?? 0)) / 1000;
const BASE = 280;
const months = (bills: number, september = 100) =>
  ({
    '2026-08': [bills, 410, []],
    '2026-09': [200 - september, 200, []],
    '2026-10': [100, 200, []],
  } as Any);

const enter = (c: Any, vat: number) =>
  at<Any>(NOW, () =>
    vat < 0
      ? c.bill('2026-08-20', -vat / 100)
      : c.sale('2026-08-20', vat / 100, 'Chính')
  );

async function told(c: Any, by: string) {
  const { issues } = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period: by })
  );
  const of = (code: string) =>
    issues
      .find((x: Any) => x.code === code)
      ?.periods?.find((x: Any) => x.period === '2026-08');
  const its = of('FILED_LATER');
  const named = thousand(its?.against) - thousand(its?.favour);
  return {
    named,
    /** With what the first return was off by. */
    all: named - thousand(its?.notNamed?.difference),
    asks: of('SALES_VAT_MAYBE_NOT_FILED'),
  };
}

const [AUG, SEP, OCT] = ['2026-08', '2026-09', '2026-10'];
const ORDERS: [string, string[]][] = [
  ['in order', [AUG, SEP, OCT]],
  ['September last', [AUG, OCT, SEP]],
  ['September never', [AUG, OCT]],
  ['October first', [OCT, AUG, SEP]],
  ['the last one first', [OCT, SEP, AUG]],
];
interface Case {
  w: string;
  /** The first return for August, beyond the books of then. */
  off: number;
  /** Entered for August between the first two records: a sale, or a bill. */
  between: number;
  /** What a supplementary return adds. */
  change: number;
  /** Entered for August at the end. */
  since: number;
}
const CASES: Case[] = [
  { w: 'too high, more so later', off: 30, between: 0, change: 5, since: 0 },
  { w: 'too low, less so later', off: -35, between: 0, change: 5, since: 0 },
  { w: 'too low, a sale later', off: -35, between: 0, change: 0, since: 50 },
  { w: 'a sale between', off: 0, between: 50, change: 0, since: 0 },
  { w: 'a bill between', off: 0, between: -50, change: 0, since: 0 },
  { w: 'a bill between, a sale', off: 30, between: -50, change: 0, since: 20 },
  { w: 'right, a sale later', off: 0, between: 0, change: 0, since: 40 },
  { w: 'right, nothing since', off: 0, between: 0, change: 0, since: 0 },
];

for (const [order, records] of ORDERS)
  for (const { w, off, between, change, since } of CASES)
    test(`${order}: ${w}`, async (t) => {
      const c = (await begin('old', months(130))) as Any;
      let books = BASE;
      let filed = 0;
      for (const [k, month] of records.entries()) {
        if (month === AUG) filed = books + off;
        await c.record(month, [month === AUG ? filed : 100, 0]);
        if (k) continue;
        await c.update();
        if (between) await enter(c, between);
        books += between;
      }
      if (change) {
        filed += change;
        await c.record(AUG, [filed, 0], { kind: 'supplementary' });
      }
      if (since) await enter(c, since);
      books += since;
      for (const by of [AUG, '2026-11']) {
        const { all, asks } = await told(c, by);
        t.equal(all, books - filed, `${by}: what is right`);
        t.notOk(asks, `${by}: and nothing is asked`);
      }
      await closeAll();
      t.end();
    });

// The control: with a credit, that [22] did take what was in the books then:
// 100 and 100 of September, less the 30 of the sale.
test('August has a credit: only what is entered after October', async (t) => {
  const c = (await begin('old', months(510, -100))) as Any;
  await c.record(AUG, [0, 100]);
  await c.update();
  await enter(c, 30);
  t.equal(await in22(c), 170, 'October’s [22] is lower by the sale');
  await c.record(OCT, [0, 70]);
  t.equal((await told(c, '2026-11')).all, 0, 'the sale is in that [22]');
  await enter(c, 20);
  t.equal((await told(c, '2026-11')).all, 20, 'and a later one isn’t');
  await closeAll();
  t.end();
});

// Tax to pay as filed, and a credit by the books of then: it stays as it was.
test('a bill between makes it a credit', async (t) => {
  const c = (await begin('old', months(130))) as Any;
  await c.record(AUG, [BASE, 0]);
  await c.update();
  await enter(c, -400);
  await c.record(OCT, [100, 0]);
  t.equal((await told(c, '2026-11')).all, 0, 'no amount: it is in part credit');
  await closeAll();
  t.end();
});

// By the books of then August ends in a credit of 50, and September used it up:
// October's [22] is 0, as if nothing was carried on. Known limit: no amount.
test('a bill between makes it a credit that September uses', async (t) => {
  const c = (await begin('old', months(130))) as Any;
  await c.record(AUG, [BASE, 0]);
  await c.update();
  await enter(c, -330);
  t.equal(await in22(c), 0, 'the control: none of it is in October’s [22]');
  await c.record(OCT, [100, 0]);
  t.equal((await told(c, '2026-11')).all, 0, 'no amount: it is in part credit');
  await closeAll();
  t.end();
});

// A credit only when October was recorded: the bill is cancelled since, and
// August's supplementary return comes last. All agrees, and yet the 50 of that
// credit is named: known limit, as before.
test('a credit only while October was recorded', async (t) => {
  const c = (await begin('old', months(130))) as Any;
  await c.record(AUG, [BASE, 0]);
  await c.update();
  const bills = async () =>
    (await c.fyo.db.getAllRaw('PurchaseInvoice')).map((x: Any) => x.name);
  const before = await bills();
  await enter(c, -330);
  const [bill] = (await bills()).filter((x: Any) => !before.includes(x));
  await c.record(OCT, [100, 0]);
  await at<Any>(NOW, async () => {
    const doc = await c.doc('PurchaseInvoice', bill);
    await doc.cancel();
  });
  await c.record(AUG, [BASE, 0], { kind: 'supplementary' });
  t.equal((await told(c, '2026-11')).all, 50, 'the credit of then, as before');
  await closeAll();
  t.end();
});

// The other way round: a credit as filed, that the books don't have.
test('filed with a credit, and tax to pay by the books', async (t) => {
  const c = (await begin('old', months(130))) as Any;
  await c.record(AUG, [0, 20]);
  await c.update();
  await enter(c, 30);
  await c.record(OCT, [100, 0]);
  t.equal((await told(c, '2026-11')).all, 0, 'no amount: a credit was filed');
  await closeAll();
  t.end();
});

/** [22] of a return that isn't recorded, by the books. */
async function in22(c: Any, period = OCT) {
  const { indicators } = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period })
  );
  return thousand(indicators.find((x: Any) => x.id === '22')?.value);
}

/** Something on 33311 that no return has: then nothing can be proved. */
const onNoReturn = (c: Any) =>
  at<Any>(NOW, async () => {
    const amount = c.fyo.pesa(3000);
    const doc = c.fyo.doc.getNewDoc('JournalEntry', {
      ...{ entryType: 'Journal Entry', date: new Date('2026-09-15') },
      accounts: [
        { account: c.acc('33311'), debit: c.fyo.pesa(0), credit: amount },
        { account: c.acc('6422'), debit: amount, credit: c.fyo.pesa(0) },
      ],
    });
    await doc.sync();
    await doc.submit();
  });

/**
 * September ends in credit and has no record. The books' [22] is 1331 less
 * 33311, so tax for August that isn't paid can have made it smaller. Then
 * October has borne it already, and August mustn't name it once more.
 */
for (const credit of [100, 30])
  for (const vat of [50, -50])
    for (const isProved of [true, false])
      test(`September has ${credit} of credit, ${vat} for August, ${
        isProved ? 'and what is unpaid is known' : 'and it isn’t known'
      }`, async (t) => {
        const c = (await begin('old', months(130, -credit))) as Any;
        await c.record(AUG, [BASE, 0]);
        await c.update();
        if (!isProved) await onNoReturn(c);
        await enter(c, vat);
        const took = await in22(c);
        if (vat > 0)
          t.ok(
            isProved ? took === credit : took < credit,
            `October’s [22] by the books is ${took}`
          );
        const net = 100 - took;
        await c.record(OCT, [Math.max(net, 0), Math.max(-net, 0)]);
        for (const by of [AUG, '2026-11'])
          t.equal(
            (await told(c, by)).all,
            took === credit ? vat : 0,
            `${by}: named only if October hasn’t borne it`
          );
        await closeAll();
        t.end();
      });

test('two periods between, one to pay and one in credit', async (t) => {
  const c = (await begin('old', {
    '2026-07': [130, 410, []],
    '2026-08': [100, 200, []],
    '2026-09': [300, 200, []],
    '2026-10': [100, 200, []],
  } as Any)) as Any;
  await c.record('2026-07', [BASE, 0]);
  await c.update();
  await at<Any>(NOW, () => c.sale('2026-07-20', 0.5, 'Chính'));
  t.equal(await in22(c), 100, 'only September’s credit is in October’s [22]');
  await c.record(OCT, [0, 0]);
  const { issues } = await at<Any>(NOW, () =>
    c.read('get_vat_return', { period: '2026-11' })
  );
  const its = issues
    .find((x: Any) => x.code === 'FILED_LATER')
    ?.periods?.find((x: Any) => x.period === '2026-07');
  t.equal(thousand(its?.against), 50, 'July’s sale is named');
  await closeAll();
  t.end();
});

// One decision for the amount and for the question beside it: September may
// have the sale in its [37] already, and then it would be paid twice.
test('September’s [37] may have it: asked as when recorded in order', async (t) => {
  const told37 = async (records: string[], isAnswered: boolean) => {
    // Recorded with a [37] that Pacioli had named nothing for.
    const c = (await begin('old', months(130))) as Any;
    await c.record(AUG, [BASE, 0]);
    await c.update();
    for (const month of records)
      await c.record(month, month === SEP ? [150, 0, 50] : [100, 0]);
    await enter(c, 50);
    if (isAnswered) await c.answer37(SEP, 50);
    const { issues } = await at<Any>(NOW, () =>
      c.read('get_vat_return', { period: '2026-11' })
    );
    const its = issues.find((x: Any) => x.code === 'FILED_LATER');
    await closeAll();
    return { periods: its?.periods, message: its?.message };
  };
  for (const isAnswered of [false, true]) {
    const inOrder = await told37([SEP, OCT], isAnswered);
    t.ok(inOrder.periods, 'the control: in order it is named');
    t.deepEqual(
      await told37([OCT, SEP], isAnswered),
      inOrder,
      isAnswered ? 'after the owner’s answer' : 'before it'
    );
  }
  t.end();
});

// It was silent, and once the document was cancelled again it named as much the
// other way: a credit nobody has for a sale, tax nobody owes for a bill.
for (const vat of [50, -50])
  for (const [order, records] of ORDERS)
    test(`${order}: ${vat} late, and cancelled again`, async (t) => {
      const c = (await begin('old', months(130))) as Any;
      const type = vat < 0 ? 'PurchaseInvoice' : 'SalesInvoice';
      const names = async () =>
        (await c.fyo.db.getAllRaw(type)).map((x: Any) => x.name);
      let name = '';
      let filed = BASE;
      for (const [k, month] of records.entries()) {
        if (month === AUG && k) filed += vat;
        await c.record(month, [month === AUG ? filed : 100, 0]);
        if (k) continue;
        await c.update();
        const before = await names();
        await enter(c, vat);
        [name] = (await names()).filter((x: Any) => !before.includes(x));
      }
      for (const by of [AUG, '2026-11'])
        t.equal((await told(c, by)).all, BASE + vat - filed, `${by}: before`);
      await at<Any>(NOW, async () => {
        const doc = await c.doc(type, name);
        await doc.cancel();
      });
      for (const by of [AUG, '2026-11'])
        t.equal((await told(c, by)).all, BASE - filed, `${by}: what is right`);
      await closeAll();
      t.end();
    });

// What a month between comes to is worked out once for an answer, and never
// kept for the next one: what is entered or recorded in between counts.
test('nothing is remembered from one answer to the next', async (t) => {
  const c = (await begin('old', months(130, -100))) as Any;
  await c.record(AUG, [BASE, 0]);
  await c.update();
  await enter(c, 50);
  await c.record(OCT, [0, 0]);
  const all = async () => (await told(c, '2026-11')).all;
  t.equal(await all(), 50, 'September’s credit of 100 is October’s [22]');
  await enter(c, 20);
  t.equal(await all(), 70, 'a sale entered since the last answer');
  const page = await at<Any>(NOW, () => vatFiledPage(c.fyo, OCT));
  const { record } = page.record;
  const out = await at<Any>(NOW, () =>
    save(c, { period: OCT, kind: 'undone', record })
  );
  t.equal(out.status, 200, 'October’s record is taken back');
  await at<Any>(NOW, () => c.bill('2026-09-20', 0.3));
  t.equal(await in22(c), 130, 'with a bill, September’s credit is 130');
  await c.record(OCT, [0, 30]);
  t.equal(await all(), 70, 'by September’s credit of now');
  await closeAll();
  t.end();
});

test('close', closeAll);
