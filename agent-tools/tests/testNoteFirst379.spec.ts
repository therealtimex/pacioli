/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: a receipt has goods at two prices, 2 at the dearer one have no
 * bill, and a debit note is for 1 at the cheaper one. The goods of the note go
 * back first; when the others went back before the note, its draft asks whose
 * goods they were. Synthetic (shared rule 9).
 */
import test from 'tape';
import { drafts, P, refused, twoPrices } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day, METHODS } from './vatGoods287';

const PI = 'PurchaseInvoice';

const start = (method: typeof METHODS[number], kind: Any) =>
  twoPrices(method, kind, [4, 4]);

for (const kind of ['household', 'tt133'])
  for (const method of METHODS) {
    const each = kind === 'household' ? 1.1 : 1;
    test(`${kind}, ${method}: a debit note's goods go back first`, async (t) => {
      const c = await start(method, kind);
      const bill = await c.bill(4, 2);
      const early = await c.back(c.dear, 2);
      const { name: note } = await c.note(bill, 1);
      await c.post(PI, note);
      const why = await refused(() => c.back(c.dear, 1));
      t.equal(why.code, 'TOO_MANY', 'both are on the draft already');
      const ask = () =>
        c.g.write('request_approval', { schemaName: P, name: early.name });
      const said = await ask().catch((e: Error) => e.message);
      t.match(String(said), /goods return of the debit note first/);
      t.ok(String(said).includes(note), 'it names the note');

      await c.g.write('discard_draft', { schemaName: P, name: early.name });
      const again = await refused(() => c.back(c.dear, 2));
      t.equal(again.code, 'NOTE_FIRST', again.message);
      t.equal(again.details.field, 'lines');
      t.equal(await drafts(c.g), 0, 'nothing is drafted');

      const its = await c.forNote(note);
      t.equal(
        (await refused(() => c.back(c.dear, 2))).code,
        'NOTE_FIRST',
        'a draft of it is not enough'
      );
      await c.post(P, its);
      await c.post(P, (await c.back(c.dear, 2, '2026-12-12')).name);
      t.deepEqual(
        await c.books('1561', '3389'),
        [Math.round(540 * each), 0],
        'then all is right'
      );
    });

    test(`${kind}, ${method}: goods at the note's own price aren't refused`, async (t) => {
      const c = await start(method, kind);
      const bill = await c.bill(2, 4);
      await c.post(PI, (await c.note(bill, 2)).name);
      t.equal((await refused(() => c.back(c.cheap, 1))).code, 'NOTE_FIRST');
      const other = await start(method, kind);
      const its = await other.bill(4, 2);
      await other.post(PI, (await other.note(its, 2)).name);
      const { code } = await refused(() => other.back(other.dear, 1));
      t.equal(code, 'NOT_REFUSED');
    });
  }

for (const method of METHODS)
  test(`${method}: the note's goods were sold, so they can't go back`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const { name: note } = await c.note(bill, 1, '2026-12-05', 3);
    await c.post(PI, note);
    await c.g.ship(c.item, '2026-12-08', 6);
    const why = await refused(() => c.back(c.dear, 1));
    t.equal(why.code, 'NOTE_FIRST');
    t.ok(why.message.includes(`${c.g.acc('3389')} and credits 632`));
    const gone = await c.forNote(note).then(
      () => 'drafted',
      () => 'refused'
    );
    t.equal(gone, 'refused', 'only 2 are left, and 3 would go back');
    // What it says to ask the accountant for.
    await c.g.post(
      'StockMovement',
      { movementType: 'MaterialIssue', date: day('2026-12-12') },
      [
        {
          item: c.item,
          fromLocation: c.g.location,
          quantity: 1,
          rate: 120000,
          account: c.g.acc('632'),
        },
      ]
    );
    const entry = async (amount: number) => {
      const doc = c.g.fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: day('2026-12-12'),
        accounts: [
          { account: c.g.acc('3389'), debit: amount, credit: 0 },
          { account: c.g.acc('632'), debit: 0, credit: amount },
        ],
      });
      await doc.sync();
      await doc.submit();
    };
    t.match(why.message, /what the note took off the bill for them/);
    await entry(120000);
    await entry(300000);
    // 8 came, 4 can't go back: 1 at 100,000 and 2 at 120,000 have a bill.
    t.deepEqual(
      await c.books('1561', '632', '3389'),
      method === 'FIFO' ? [120, 340, -120] : [110, 350, -120],
      '1 is here that no bill was for'
    );
  });

for (const method of METHODS)
  test(`${method}: one return at the note's price and another`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(2, 2);
    const { name: note } = await c.note(bill, 1, '2026-12-05', 2);
    await c.post(PI, note);
    const both = (quantity: number) =>
      c.g.write('draft_stock_return', {
        against: { schemaName: P, name: c.receipt },
        lines: [
          { line: c.cheap, quantity },
          { line: c.dear, quantity: 1 },
        ],
        date: '2026-12-10',
      });
    t.equal((await refused(() => both(1))).code, 'NOTE_FIRST', '1 of the 2');
    await c.post(P, (await both(2)).name);
    await c.post(P, await c.forNote(note));
    // 1 at 120,000 is left that no bill was for.
    t.deepEqual(await c.books('1561', '3389'), [360, -120]);
  });

for (const method of METHODS)
  test(`${method}: a batch with the note's goods return first`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const others = await c.back(c.dear, 2, '2026-12-12');
    const { name: note } = await c.note(bill, 1);
    await c.post(PI, note);
    const its = await c.forNote(note);
    const ask = (names: string[]) =>
      c.g.write('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: P, name })),
      });
    const said = await ask([others.name, its]).catch((e: Error) => e.message);
    t.match(String(said), /goods return of the debit note first/);
    t.ok((await ask([its, others.name])).batch, 'in the right order');
  });

for (const method of METHODS)
  test(`${method}: the draft of a debit note after the others went back`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const plain = await c.note(bill, 1);
    t.notOk('warnings' in plain, 'none has gone back: nothing to say');
    await c.g.write('discard_draft', { schemaName: PI, name: plain.name });

    const { name } = await c.back(c.dear, 2);
    const waits = await c.note(bill, 1);
    t.notOk('warnings' in waits, 'a draft of a return took nothing');
    await c.g.write('discard_draft', { schemaName: PI, name: waits.name });

    await c.post(P, name);
    const own = await c.note(bill, 2, '2026-12-14');
    t.notOk('warnings' in own, 'a note at their price');
    await c.g.write('discard_draft', { schemaName: PI, name: own.name });
    const note = await c.note(bill, 1, '2026-12-15');
    const [w] = note.warnings ?? [];
    t.equal(w?.code, 'OTHER_GOODS_BACK');
    t.deepEqual(w?.returns, [name]);
    t.match(w?.message ?? '', /^2 of /);
    t.ok(w?.message.includes(c.g.acc('3389')), 'it names the account');

    // What it says: nothing was sold, so the others go back again after it.
    await ((await c.g.fyo.doc.getDoc(P, name)) as Any).cancel();
    await c.post(PI, note.name);
    const its = await c.forNote(note.name);
    await ((await c.g.fyo.doc.getDoc(P, its)) as Any).submit();
    await c.post(P, (await c.back(c.dear, 2, '2026-12-16')).name);
    t.deepEqual(await c.books('1561', '3389'), [540, 0], 'all is right');
  });

for (const method of METHODS)
  test(`${method}: which units the draft counts`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(3, 2);
    await c.post(P, (await c.back(c.cheap, 1)).name);
    await c.post(P, (await c.back(c.dear, 1)).name);
    await c.back(c.dear, 1);
    // 1 of the note's 2 went back at its own price.
    const said = async (date: string) => {
      const { name, warnings } = await c.note(bill, 1, date, 2);
      await c.g.write('discard_draft', { schemaName: PI, name });
      return warnings?.[0].message ?? '';
    };
    t.match(await said('2026-12-14'), /^1 of /, 'posted, at another price');
    // By hand: one more than no bill was for.
    await c.g.post(
      P,
      { party: 'NCC', date: day('2026-12-15'), returnAgainst: c.receipt },
      [{ item: c.item, location: c.g.location, quantity: -2, rate: 120000 }]
    );
    t.match(await said('2026-12-16'), /^2 of /, 'the third had a bill');
  });

for (const method of METHODS)
  test(`${method}: no debit note's goods at another price wait`, async (t) => {
    const c = await start(method, 'tt133');
    const bill = await c.bill(4, 2);
    const cheap = await c.note(bill, 1);
    await c.post(PI, cheap.name);
    await c.post(P, await c.forNote(cheap.name));
    await c.post(PI, (await c.note(bill, 2, '2026-12-12')).name);
    const { code } = await refused(() => c.back(c.dear, 1, '2026-12-13'));
    t.equal(code, 'NOT_REFUSED', 'the cheaper one is back already');

    // The bill had goods that went back before it, and is credited for them.
    const o = await start(method, 'tt133');
    const [gone, later] = [
      await o.back(o.dear, 2, '2026-12-02'),
      await o.back(o.dear, 1, '2026-12-08'),
    ];
    await o.post(P, gone.name);
    const all = await o.bill(4, 4, '2026-12-03');
    await o.post(PI, (await o.note(all, 1)).name);
    const { approval } = await o.g.write('request_approval', {
      schemaName: P,
      name: later.name,
    });
    t.ok(approval, 'the note waits for none');
  });

for (const method of METHODS)
  test(`${method}: before a bill for only some of the goods kept`, async (t) => {
    const c = await start(method, 'tt133');
    await c.post(P, (await c.back(c.dear, 2, '2026-12-02')).name);
    const bill = await c.bill(4, 0, '2026-12-03');
    const { warnings } = await c.note(bill, 1);
    t.equal(warnings?.[0].code, 'OTHER_GOODS_BACK', 'it warns there too');
  });

for (const method of METHODS)
  test(`${method}: no warning where the bill said which went back`, async (t) => {
    const c = await start(method, 'tt133');
    await c.post(P, (await c.back(c.dear, 2, '2026-12-02')).name);
    const bill = await c.bill(4, 2, '2026-12-03');
    const note = await c.note(bill, 1);
    t.notOk('warnings' in note);
    await c.post(PI, note.name);
    await c.post(P, await c.forNote(note.name));
    t.deepEqual(await c.books('1561', '3389'), [540, 0]);
  });

test('close', closeAll);
