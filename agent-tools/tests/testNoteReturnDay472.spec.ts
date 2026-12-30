/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: the goods of a credit or debit note don't go back before they
 * moved. A return is of the note's day, or of the day its goods were shipped or
 * received when that is later. Made-up companies.
 */
import test from 'tape';
import { setPeriodLock } from 'models/closing/periodLock';
import { allMove } from './credited472';
import { closeAll, make } from './vatCompany287';

type Any = any;
const day = (n: number) => `2026-08-${String(n).padStart(2, '0')}`;
const nameOf = (x: Any) => (x.draft ?? x).name as string;
const SIDES = {
  sale: ['SalesInvoice', 'Shipment', 'draft_shipment_from_invoice'],
  bill: ['PurchaseInvoice', 'PurchaseReceipt', 'draft_receipt_from_invoice'],
} as const;

/** 10 invoiced on the 3rd, moved on these days, and noted on the 6th. */
async function company(
  side: keyof typeof SIDES,
  moves: [number, number][],
  noted: number
) {
  const c = await make('tt133');
  const [invoiceType, transferType, from] = SIDES[side];
  const isSale = side === 'sale';
  const party = isSale ? 'KH' : 'NCC';
  const rate = isSale ? '20000' : '10000';
  if (isSale)
    await c.post(
      'PurchaseReceipt',
      nameOf(
        await c.write('create_draft_purchase_receipt', {
          party: 'NCC',
          date: day(1),
          items: [
            { item: 'Hàng', quantity: 50, rate: '10000', location: c.location },
          ],
        })
      )
    );
  const invoice = nameOf(
    await c.write(
      isSale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        party,
        date: day(3),
        items: [{ item: 'Hàng', quantity: 10, rate, tax: null }],
      }
    )
  );
  await c.post(invoiceType, invoice);
  const names: string[] = [];
  const move = async ([on, quantity]: [number, number]) => {
    const name = nameOf(
      await allMove(c.write, from, { invoice, date: day(on) })
    );
    await c.write('update_draft_stock_document', {
      schemaName: transferType,
      name,
      party,
      date: day(on),
      items: [{ item: 'Hàng', quantity, rate, location: c.location }],
    });
    await c.post(transferType, name);
    names.push(name);
  };
  for (const m of moves.filter(([on]) => on < 6)) await move(m);
  const note = nameOf(
    await c.write('create_draft_credit_note', {
      invoiceType,
      invoice,
      date: day(6),
      lines: [{ item: 'Hàng', quantity: noted }],
      returnReason: 'fewer wanted',
    })
  );
  await c.post(invoiceType, note);
  for (const m of moves.filter(([on]) => on >= 6)) await move(m);
  const back = (date?: number) =>
    c.write('draft_stock_return_for_note', {
      invoiceType,
      note,
      ...(date ? { date: day(date) } : {}),
    });
  const count = async () =>
    (
      (await c.fyo.db.getAllRaw(transferType, {
        fields: ['name'],
      })) as Any[]
    ).length;
  return { c, names, note, transferType, back, count };
}

/** What each draft is: its day, its source and its units. */
const drafted = (r: Any) =>
  r.drafts.map((d: Any) => [
    d.date,
    d.returnAgainst,
    d.items.reduce((n: number, i: Any) => n + Math.abs(i.quantity), 0),
  ]);

for (const side of ['sale', 'bill'] as const) {
  test(`issue 472: the return's day, a ${side}`, async (t) => {
    for (const [moved, of] of [
      [4, 6],
      [6, 6],
      [8, 8],
    ]) {
      const s = await company(side, [[moved, 10]], 4);
      const r = await s.back();
      t.deepEqual(
        drafted(r),
        [[day(of), s.names[0], 4]],
        `moved on the ${moved}th: back on the ${of}th`
      );
      t.equal(
        r.dateNote,
        moved > 6
          ? `Not of ${s.note}'s day, as the goods moved after it: ${nameOf(
              r.drafts[0]
            )} is of ${day(8)}, as ${s.names[0]}. Tell the Human`
          : undefined,
        'and the answer says when it is another day'
      );
      await s.c.post(s.transferType, r.drafts[0].name);
      const rows = (await s.c.fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity', 'date'],
        filters: { referenceName: r.drafts[0].name },
      })) as Any[];
      t.equal(rows.length, 1, 'posted');
    }
    t.end();
  });

  test(`issue 472: a day that is given, a ${side}`, async (t) => {
    const s = await company(side, [[8, 10]], 4);
    const before = await s.count();
    const no = await s.back(7).then(
      () => null,
      (e: Any) => e
    );
    const words = side === 'sale' ? 'shipped' : 'received';
    t.equal(no?.code, 'VALIDATION_ERROR');
    t.equal(no?.details?.linkCode, 'DATE');
    t.ok(
      no?.message.includes(
        `The goods can't go back on ${day(7)}, before they were ${words}: ${
          s.names[0]
        } is of ${day(8)}. Give ${day(8)} or a later day`
      ),
      no?.message
    );
    t.notOk(/returned already/.test(no?.message), 'nothing was returned');
    t.equal(await s.count(), before, 'nothing is saved');
    const r = await s.back(9);
    t.deepEqual(drafted(r), [[day(9), s.names[0], 4]], 'a later day is kept');
    t.equal(r.dateNote, undefined, 'it is the day that was asked for');
    const same = await company(side, [[8, 10]], 4);
    t.deepEqual(
      drafted(await same.back(8)),
      [[day(8), same.names[0], 4]],
      'so is the day itself'
    );
    t.end();
  });

  test(`issue 472: goods that moved on both sides of the note, a ${side}`, async (t) => {
    const parts: [number, number][] = [
      [4, 6],
      [8, 4],
    ];
    const few = await company(side, parts, 4);
    t.deepEqual(
      drafted(await few.back()),
      [[day(6), few.names[0], 4]],
      'those that moved before it go back first'
    );
    const given = await company(side, parts, 4);
    t.deepEqual(
      drafted(await given.back(7)),
      [[day(7), given.names[0], 4]],
      'a day between the two is right for those, whatever moved later'
    );
    const many = await company(side, parts, 8);
    const r = await many.back();
    t.deepEqual(
      drafted(r).sort(),
      [
        [day(6), many.names[0], 6],
        [day(8), many.names[1], 2],
      ],
      'then the others, on their own day'
    );
    t.notOk(r.dateNote.includes(many.names[0]), 'only the later one is named');
    t.ok(r.dateNote.includes(`as ${many.names[1]}`));
    const no = await (await company(side, parts, 8)).back(7).then(
      () => null,
      (e: Any) => e
    );
    t.match(no?.message ?? '', /can't go back on 2026-08-07/);
    const after = await company(
      side,
      [
        [8, 6],
        [9, 4],
      ],
      8
    );
    const both = await after.back(7).then(
      () => null,
      (e: Any) => e
    );
    t.ok(
      both?.message.includes(
        `${after.names[1]} is of ${day(9)}, ${after.names[0]} is of ${day(
          8
        )}. Give ${day(9)} or a later day`
      ),
      both?.message
    );
    t.end();
  });
}

test('issue 472: the return would be in a closed period', async (t) => {
  const s = await company('sale', [[8, 10]], 4);
  const lock = (lockDate: string) =>
    setPeriodLock(s.c.fyo, {
      lockDate,
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'a test of the return',
    });
  const refused = (date?: number) =>
    s.back(date).then(
      () => null,
      (e: Any) => e
    );
  await lock(day(8));
  const before = await s.count();
  const no = await refused();
  t.equal(no?.code, 'VALIDATION_ERROR');
  t.equal(no?.details?.linkCode, 'DATE');
  t.match(
    no?.message ?? '',
    /would go back on 2026-08-08, and the books are closed up to 2026-08-08\. Ask the Human whether they go back on 2026-08-09, the first open day, and then send date: "2026-08-09"/
  );
  t.equal(await s.count(), before, 'nothing is saved');
  t.match((await refused(8))?.message ?? '', /closed up to 2026-08-08/);
  await lock('2026-12-31');
  t.match(
    (await refused())?.message ?? '',
    /first open day, 2027-01-01, is in another financial year: ask your accountant/
  );
  const other = await company('sale', [[8, 10]], 4);
  await setPeriodLock(other.c.fyo, {
    lockDate: day(7),
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'a test of the return',
  });
  const r = await other.back();
  t.deepEqual(
    drafted(r),
    [[day(8), other.names[0], 4]],
    "the note's day is closed, the day of the goods is open"
  );
  await other.c.post('Shipment', r.drafts[0].name);
  t.end();
});

for (const side of ['sale', 'bill'] as const) {
  test(`issue 472: closed, and the goods moved on several days, a ${side}`, async (t) => {
    const of = async (lockDate: string) => {
      const s = await company(
        side,
        [
          [8, 6],
          [11, 4],
        ],
        8
      );
      await setPeriodLock(s.c.fyo, {
        lockDate,
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'a test of the return',
      });
      const refused = async (date?: number) =>
        (
          await s.back(date).then(
            () => null,
            (e: Any) => e
          )
        )?.message ?? 'not refused';
      return { ...s, refused };
    };
    const s = await of(day(9));
    t.match(
      await s.refused(),
      /back on 2026-08-08, and .* closed up to 2026-08-09\. Ask the Human whether they go back on 2026-08-11, the first open day by which all of them were (shipped|received), and then send date: "2026-08-11"/
    );
    for (const date of [7, 10]) {
      const no = await s.refused(date);
      t.match(
        no,
        /closed up to 2026-08-09\. Give 2026-08-11 or a later day\. Nothing/
      );
      t.notOk(no.includes('leave the date out'), 'that is refused too');
    }
    const r = await s.back(11);
    t.deepEqual(
      drafted(r),
      [
        [day(11), s.names[1], 4],
        [day(11), s.names[0], 4],
      ],
      'the day that it names works'
    );
    for (const d of r.drafts) await s.c.post(s.transferType, d.name);

    const all = await of(day(12));
    t.match(
      await all.refused(7),
      /Give 2026-08-13 or a later day\. Nothing/,
      'all moved in the closed period: the first open day'
    );
    t.equal((await all.back(13)).drafts.length, 2);

    const yearEnd = await of('2026-12-31');
    t.match(
      await yearEnd.refused(7),
      /closed up to 2026-12-31\. The first open day, 2027-01-01, is in another financial year: ask your accountant/
    );

    const atNote = await of(day(6));
    t.match(
      await atNote.refused(7),
      /Give 2026-08-11 or a later day\. Nothing/
    );
    const open = await of(day(5));
    t.match(await open.refused(7), /2026-08-11 or a later day, or leave the/);
    t.equal((await open.back()).drafts.length, 2, 'and so it does');
    t.end();
  });
}

test('issue 472: too many were sent after the note: the return of the same day', async (t) => {
  const s = await company(
    'sale',
    [
      [4, 6],
      [8, 4],
    ],
    4
  );
  t.deepEqual(
    drafted(await s.back(8)),
    [[day(8), s.names[1], 4]],
    'takes back the last shipment, as the advice on the issue says'
  );
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
