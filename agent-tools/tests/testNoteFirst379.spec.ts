/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: a receipt has goods at two prices, 2 at the dearer one have no
 * bill, and a debit note is for 1 at the cheaper one. Whichever goes back
 * first, all ends right. The one that comes second asks whether they are the
 * same goods, on its draft and on its approval, and what it says to do then
 * works. Through the agent's tools. Synthetic (shared rule 9).
 */
import { setPeriodLock } from 'models/closing/periodLock';
import { NOTE_WAITS_NEED } from 'models/needVersion';
import test from 'tape';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { P, refused, twoPrices } from './goodsBack364';
import type { Any } from './goodsBack364';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { decideApproval } from '../approvals';
import { closeAll, TOKEN } from './vatCompany287';
import { METHODS } from './vatGoods287';

const PI = 'PurchaseInvoice';
const KINDS = ['household', 'tt133'];

const start = (method: typeof METHODS[number], kind: Any) =>
  twoPrices(method, kind, [4, 4]);
type Books = Awaited<ReturnType<typeof start>>;
/** What the approval's page says, once approval is asked. */
const page = async (c: Books, schemaName: string, name: string) => {
  const { approval } = await c.g.write('request_approval', {
    schemaName,
    name,
  });
  const { goodsBack } = await c.g.read('get_approval', { id: approval.id });
  return goodsBack;
};
/** What the owner reads, of either question. */
const asks = (t: Any, words: Any, above: Any, names: string[]) => {
  for (const lang of ['en', 'vi', 'pl'])
    for (const its of [words[lang], above[lang]]) {
      const isSaid = names.every((x) => its.includes(x));
      t.ok(isSaid && !/[{}]|undefined|NaN/.test(its), `${lang}: ${its}`);
    }
};
const cancel = async (c: Books, name: string) =>
  ((await c.g.fyo.doc.getDoc(P, name)) as Any).cancel();

for (const kind of KINDS)
  for (const method of METHODS) {
    const each = kind === 'household' ? 1.1 : 1;
    const kept = [Math.round(540 * each), 0];
    test(`${kind}, ${method}: others go back while a debit note waits`, async (t) => {
      const c = await start(method, kind);
      const bill = await c.bill(4, 2);
      const { name: note } = await c.note(bill, 1);
      await c.post(PI, note);
      const made = await c.back(c.dear, 2);
      const w = made.warnings.find((x: Any) => x.code === 'NOTE_WAITS');
      t.deepEqual(w?.notes, [note]);
      t.match(w?.message ?? '', /^Ask the Human: No bill was for 2 of /);
      const said = await page(c, P, made.name);
      t.equal(said.kind, 'return');
      t.deepEqual(said.waiting.notes, [note]);
      asks(t, said.waiting.words, said.above, [note]);
      t.match(said.waiting.words.en, /1 more went back\? Then a goods return/);
      await c.post(P, made.name);
      const its = await c.forNote(note);
      const own = await page(c, P, its);
      t.notOk(own.waiting, "nothing to ask on the note's own return");
      await c.post(P, its);
      t.deepEqual(await c.books('1561', '3389'), kept, 'then all is right');
    });

    test(`${kind}, ${method}: a debit note after others went back`, async (t) => {
      const c = await start(method, kind);
      const bill = await c.bill(4, 2);
      const plain = await c.note(bill, 1);
      t.notOk('warnings' in plain, 'none has gone back: nothing to say');
      await c.g.write('discard_draft', { schemaName: PI, name: plain.name });
      const { name } = await c.back(c.dear, 2);
      const waits = await c.note(bill, 1);
      t.deepEqual(waits.warnings?.[0]?.drafts, [name], 'a draft counts, too');
      await c.g.write('discard_draft', { schemaName: PI, name: waits.name });
      await c.post(P, name);
      const same = await c.note(bill, 2, '2026-12-14');
      t.notOk('warnings' in same, 'a note at their price');
      await c.g.write('discard_draft', { schemaName: PI, name: same.name });

      const note = await c.note(bill, 1, '2026-12-15');
      const [w] = note.warnings ?? [];
      t.equal(w?.code, 'OTHER_GOODS_BACK');
      t.deepEqual(w?.returns, [name]);
      t.match(w?.message ?? '', /^Ask the Human: 2 of /);
      const said = await page(c, PI, note.name);
      t.equal(said.kind, 'note');
      t.deepEqual(
        said.returns.map((r: Any) => r.name),
        [name]
      );
      asks(t, said.words, said.above, [name]);
      t.match(said.words.en, /again: 1 for this debit note, and the rest as/);
      await c.post(PI, note.name);
      const [stock, open] = await c.books('1561', '3389');
      t.deepEqual(
        [stock, open],
        [Math.round(640 * each), Math.round(-100 * each)]
      );
      const its = await c.forNote(note.name);
      await ((await c.g.fyo.doc.getDoc(P, its)) as Any).submit();
      t.deepEqual(await c.books('1561', '3389'), kept, 'then all is right');
    });

    test(`${kind}, ${method}: they were the same goods`, async (t) => {
      // The debit note comes second: cancel the return, post the note, and its
      // goods return.
      const c = await start(method, kind);
      const bill = await c.bill(4, 2);
      const { name } = await c.back(c.dear, 1);
      await c.post(P, name);
      const note = await c.note(bill, 1, '2026-12-15');
      t.equal(note.warnings?.length, 1);
      t.match(note.warnings[0].message, /again: 1 for this debit note\. If/);
      t.match(
        note.warnings[0].message,
        new RegExp(`the date that ${name} had`)
      );
      await cancel(c, name);
      await c.post(PI, note.name);
      const its = await c.forNote(note.name);
      await ((await c.g.fyo.doc.getDoc(P, its)) as Any).submit();
      const [stock, open] = await c.books('1561', '3389');
      // 2 at 120,000 are here that no bill was for: without VAT.
      t.equal(open, -240, 'only the goods without a bill are open');
      t.equal(stock, Math.round(540 * each) + 240);

      // The return comes second: it isn't approved, the note's own is entered.
      const o = await start(method, kind);
      const its2 = await o.bill(4, 2);
      const first = await o.note(its2, 1);
      await o.post(PI, first.name);
      const wrong = await o.back(o.dear, 1);
      t.ok(wrong.warnings.some((x: Any) => x.code === 'NOTE_WAITS'));
      await o.g.write('discard_draft', { schemaName: P, name: wrong.name });
      await o.post(P, await o.forNote(first.name));
      t.deepEqual(await o.books('1561', '3389'), [
        Math.round(540 * each) + 240,
        -240,
      ]);
    });
  }

for (const kind of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: 2 went back, the note is for 1 of them`, async (t) => {
      const each = kind === 'household' ? 1.1 : 1;
      const c = await start(method, kind);
      const bill = await c.bill(4, 2);
      const { name } = await c.back(c.dear, 2);
      await c.post(P, name);
      const note = await c.note(bill, 1, '2026-12-15');
      await cancel(c, name);
      await c.post(PI, note.name);
      // As it says: entered again, on the day it had.
      const { drafts } = await c.g.write('draft_stock_return_for_note', {
        invoiceType: PI,
        note: note.name,
        date: '2026-12-10',
      });
      await c.post(P, drafts[0].name);
      const rest = await c.back(c.dear, 1);
      const more = rest.warnings.map((x: Any) => x.code);
      t.notOk(more.includes('NOTE_WAITS'), 'nothing more to ask');
      await c.post(P, rest.name);
      // 3 at 100,000 and 3 at 120,000 are here; no bill was for one of those.
      t.deepEqual(await c.books('1561', '3389'), [
        Math.round(540 * each) + 120,
        -120,
      ]);
      await c.bill(0, 1, '2026-12-20');
      t.deepEqual(await c.books('1561', '3389'), [Math.round(660 * each), 0]);
    });

for (const kind of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: found at Month end, with goods sold since`, async (t) => {
      const each = kind === 'household' ? 1.1 : 1;
      // As it ends when all is entered right at once.
      const right = await start(method, kind);
      const { name: own } = await right.note(await right.bill(4, 2), 1);
      await right.post(PI, own);
      await right.post(P, await right.forNote(own));
      await right.g.ship(right.item, '2026-12-16', 5);
      const books = (c: Books) => c.books('1561', '3389', '632');

      const c = await start(method, kind);
      const bill = await c.bill(4, 2);
      const { name } = await c.back(c.dear, 1);
      await c.post(P, name);
      const note = await c.note(bill, 1, '2026-12-15');
      t.notOk('since' in note.warnings[0], 'nothing left since');
      await c.post(PI, note.name);
      const sale = await c.g.ship(c.item, '2026-12-16', 5);
      const named = async () => {
        const { waitingNotes } = await c.g.read('get_period_close_check', {
          fromDate: '2026-12-01',
          toDate: '2026-12-31',
        });
        return waitingNotes?.documents ?? [];
      };
      const [x] = await named();
      t.equal(x.name, note.name, 'Month end names the note');
      t.deepEqual(x.others[0].since, {
        count: 1,
        documents: [{ schemaName: 'Shipment', name: sale.name }],
        most: `${Math.round(120000 - 100000 * each)}.00`,
      });
      // As it says: the sale first, and again at the end.
      const doc = async (schemaName: string, of: string) =>
        (await c.g.fyo.doc.getDoc(schemaName, of)) as Any;
      await (await doc('Shipment', sale.name)).cancel();
      let its = note.name;
      if (kind === 'household') {
        // The VAT on the note is part of the goods' cost: it is entered again.
        const why = await cancel(c, name).catch((e: Error) => e.message);
        t.match(why, new RegExp(`First cancel PurchaseInvoice ${its} `));
        await (await doc(PI, its)).cancel();
        await cancel(c, name);
        const early = await refused(() => c.back(c.cheap, 1));
        t.match(
          early.message,
          /enter it against .*draft_stock_return_for_note/
        );
        its = (await c.note(bill, 1, '2026-12-15')).name;
        await c.post(PI, its);
      } else await cancel(c, name);
      await c.post(P, await c.forNote(its));
      await c.g.ship(c.item, '2026-12-16', 5);
      t.deepEqual(await books(c), await books(right), 'as if right at once');
      t.equal((await books(c))[1], -240, 'only goods without a bill are open');
      t.deepEqual(await named(), [], 'and names it no more');
      await c.bill(0, 2, '2026-12-20');
      const [left, rest, sold] = await books(c);
      t.deepEqual([left + sold, rest], [Math.round(780 * each), 0], 'the end');
    });

for (const [kind, method] of KINDS.flatMap((k) => METHODS.map((m) => [k, m])))
  test(`${kind}, ${method}: goods sold before the debit note`, async (t) => {
    const c = await start(method as Any, kind);
    const bill = await c.bill(4, 2);
    // 1 is sold in another place. Its cost never counted on the goods return:
    // each place keeps its own value (issue 426).
    await c.g.move(c.item, '2026-12-03', 1);
    const { name } = await c.back(c.dear, 1);
    await c.post(P, name);
    const sales: string[] = [];
    const sell = async (its: Books, d: number) =>
      (await its.g.ship(its.item, `2026-12-${d}`, 1)).name as string;
    const days = [12, 11, 13, 14];
    for (const d of days) sales.push(await sell(c, d));
    const sellThere = async (its: Books) =>
      (await its.g.ship(its.item, '2026-12-14', 1, 'Kho 2')).name as string;
    await sellThere(c);
    const note = await c.note(bill, 1, '2026-12-15');
    const [w] = note.warnings;
    const names = w.since.map((x: Any) => x.name);
    t.deepEqual(names, sales, 'in the order they were entered');
    const { words, since, steps } = await page(c, PI, note.name);
    t.deepEqual(since, w.since, 'the page links them');
    asks(t, words, words, sales.slice(0, 3));
    const said = `${sales.slice(0, 3).join(', ')} and ${sales.length - 3} more`;
    t.ok(words.en.includes(said), said);
    const most =
      kind === 'household'
        ? /It is \D*10[.,]000\D* at most/
        : /It is \D*20[.,]000\D* at most/;
    t.match(words.en, most, 'how much');
    t.notOk(/have your agent cancel/.test(words.en), 'no step in the words');
    const [first, second, , fourth] = steps;
    t.equal(steps.length, 5);
    t.ok(first.en.includes(said), first.en);
    asks(t, second, fourth, [name]);
    t.match(fourth.en, /: 1 for this debit note\.$/);
    t.ok(
      w.message.includes(`1. ${first.en}\n2. ${second.en}`),
      'the agent, too'
    );
    // As the steps say, with the approval that was asked before them.
    const gone = async (schemaName: string, its: string) =>
      ((await c.g.fyo.doc.getDoc(schemaName, its)) as Any).cancel();
    for (const its of [...sales].reverse()) await gone('Shipment', its);
    await gone(P, name);
    const { approvals } = await c.g.read('list_approvals', {
      status: 'pending',
    });
    t.equal(approvals.length, 1, 'still the one that was asked');
    const { id } = approvals[0];
    const now = await c.g.read('get_approval', { id });
    t.notOk(now.goodsBack?.words, 'nothing to ask any more');
    const yes = { approverId: 'human-1', approverKind: 'human' } as const;
    await decideApproval(
      c.g.fyo,
      id,
      { decision: 'approve', reason: 'thử', ...yes },
      TOKEN
    );
    // Approved, so it wasn't stale. This company posts without the gate.
    await c.post(PI, note.name);
    await c.post(P, await c.forNote(note.name));
    for (const d of days) await sell(c, d);
    const right = await start(method as Any, kind);
    const its = await right.bill(4, 2);
    await right.g.move(right.item, '2026-12-03', 1);
    const own = await right.note(its, 1, '2026-12-15');
    await right.post(PI, own.name);
    await right.post(P, await right.forNote(own.name));
    for (const d of days) await sell(right, d);
    await sellThere(right);
    const books = (its: Books) => its.books('1561', '3389', '632');
    t.deepEqual(await books(c), await books(right), 'as if right at once');
    t.equal((await books(c))[1], -240, 'the rest has no bill yet');
  });

for (const kind of KINDS)
  for (const method of METHODS)
    for (const isNoteFirst of [true, false])
      test(`${kind}, ${method}: an older version can't open it, ${
        isNoteFirst ? 'the note first' : 'the others first'
      }`, async (t) => {
        const c = await start(method, kind);
        const needs = async () =>
          (
            await c.g.fyo.db.getSingleValues({
              fieldname: MIN_APP_VERSION,
              parent: 'SystemSettings',
            })
          )[0]?.value;
        const bill = await c.bill(4, 2);
        const note = async () => {
          await c.post(PI, (await c.note(bill, 1, '2026-12-10')).name);
        };
        const back = async () => {
          await c.post(P, (await c.back(c.dear, 1)).name);
        };
        await (isNoteFirst ? note : back)();
        t.notOk(await needs(), 'one alone is what an older one knows, too');
        await (isNoteFirst ? back : note)();
        const isOut = !Version.gt(NOTE_WAITS_NEED, RUNNING);
        const own = isOut ? NOTE_WAITS_NEED : RUNNING;
        t.equal(await needs(), own, 'the file asks for the newer version');
      });

// v0.4.71 is public and knows nothing of a waiting debit note.
test('no public version without this rule opens such a file', (t) => {
  t.ok(Version.gt(NOTE_WAITS_NEED, '0.4.71'), `it asks for ${NOTE_WAITS_NEED}`);
  t.end();
});

for (const method of METHODS)
  test(`${method}: the month of the return is closed`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const { name } = await c.back(c.dear, 1);
    await c.post(P, name);
    const lock = (lockDate: string | null) =>
      setPeriodLock(c.g.fyo, {
        lockDate,
        ...(lockDate ? {} : { reopen: true }),
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'the closed month of a test',
      });
    await lock('2026-12-12');
    try {
      const { warnings } = await c.note(bill, 1, '2026-12-15');
      t.match(
        warnings[0].message,
        new RegExp(`If the month of ${name} is closed, ask your accountant`)
      );
      const no = await cancel(c, name).then(
        () => '',
        (e: Any) => String(e.message)
      );
      t.ok(no, `the cancel is refused then: ${no}`);
    } finally {
      await lock(null);
    }
  });

for (const method of METHODS)
  test(`${method}: the note was on the wrong line`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    await c.post(P, (await c.back(c.dear, 1)).name);
    const wrong = await c.note(bill, 1, '2026-12-15');
    await c.g.write('discard_draft', { schemaName: PI, name: wrong.name });
    const right = await c.note(bill, 2, '2026-12-15');
    t.notOk('warnings' in right, 'at the price that went back: no question');
    await c.post(PI, right.name);
    const [stock, open] = await c.books('1561', '3389');
    t.deepEqual([stock, open], [760, -240], 'the note is for those');
    await c.bill(0, 2, '2026-12-20');
    t.deepEqual(await c.books('1561', '3389'), [760, 0], 'the last bill');
  });

for (const method of METHODS)
  test(`${method}: a posted return's page stays as it posted`, async (t) => {
    const c = await start(method, 'household');
    const bill = await c.bill(4, 2);
    const { name } = await c.back(c.dear, 2);
    await c.post(P, name);
    const read = async () =>
      (await withReceiptDiscount(c.g.fyo, { schemaName: P, name }))
        .receiptDiscount;
    const was = await read();
    t.ok(was?.rows.length, 'its goods, and what no bill was for');
    await c.post(PI, (await c.note(bill, 1, '2026-12-15')).name);
    t.deepEqual(await read(), was, 'a debit note after it');
    await c.bill(1, 0, '2026-12-20');
    t.deepEqual(await read(), was, 'a bill after it');
  });

for (const method of METHODS)
  test(`${method}: the note's goods were sold, the others can go back`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const { name: note } = await c.note(bill, 1, '2026-12-05', 3);
    await c.post(PI, note);
    await c.g.ship(c.item, '2026-12-08', 6);
    const { code, message } = await refused(() => c.back(c.dear, 1));
    t.equal(code, 'NOT_REFUSED', message);
  });

for (const method of METHODS)
  test(`${method}: a batch in either order`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const others = await c.back(c.dear, 2, '2026-12-12');
    const { name: note } = await c.note(bill, 1);
    await c.post(PI, note);
    const its = await c.forNote(note);
    const { batch } = await c.g.write('request_batch_approval', {
      documents: [others.name, its].map((name) => ({ schemaName: P, name })),
    });
    const said = (batch.goodsBacks ?? []).filter((x: Any) => x.waiting);
    t.deepEqual(
      said.map((x: Any) => [x.name, x.waiting.notes]),
      [[others.name, [note]]],
      'the batch asks too'
    );
  });

for (const method of METHODS)
  test(`${method}: which units it counts`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(3, 2);
    await c.post(P, (await c.back(c.cheap, 1)).name);
    await c.post(P, (await c.back(c.dear, 1)).name);
    await c.back(c.dear, 1);
    // 1 of the note's 2 went back at its own price. A draft is asked about.
    const { warnings } = await c.note(bill, 1, '2026-12-14', 2);
    t.match(warnings?.[0].message ?? '', /^Ask the Human: 1 of /);
    t.match(warnings?.[0].message ?? '', /This debit note is for 1 at /);
  });

for (const method of METHODS)
  test(`${method}: no question where the bill said which went back`, async (t) => {
    const c = await start(method, 'tt133');
    await c.post(P, (await c.back(c.dear, 2, '2026-12-02')).name);
    const bill = await c.bill(4, 2, '2026-12-03');
    const note = await c.note(bill, 1);
    const { warnings } = note;
    t.equal(warnings?.length, 1, 'no bill was for those: it still asks');
    await c.post(PI, note.name);
    await c.post(P, await c.forNote(note.name));
    t.deepEqual(await c.books('1561', '3389'), [540, 0]);
  });

for (const method of METHODS)
  test(`${method}: goods that a later bill was for`, async (t) => {
    const c = await start(method, 'tt133');
    const gone = await c.back(c.dear, 2, '2026-12-02');
    await c.post(P, gone.name);
    const all = await c.bill(4, 4, '2026-12-03');
    const note = await c.note(all, 1);
    // Issue 452 asks here, as the prices differ; not the question of 379.
    t.deepEqual(
      note.warnings.map((x: Any) => x.code),
      ['OTHER_GOODS_BACK_BILLED'],
      'the note is for them, as before, and Pacioli asks if that is right'
    );
    await c.post(PI, note.name);
    const later = await c.back(c.dear, 1, '2026-12-08').then(
      (x: Any) => x.warnings.map((y: Any) => y.code),
      (e: Any) => e.code
    );
    t.notOk(String(later).includes('NOTE_WAITS'), String(later));
  });

test('close', closeAll);
