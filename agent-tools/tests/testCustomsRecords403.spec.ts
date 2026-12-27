/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): what an import's papers may say, whoever enters them:
 * a declaration's number once, no more of a bill's line than it has, slips
 * never above the declaration's VAT, and entries that are about it. They post
 * nothing. Synthetic (shared rule 9).
 */
import {
  CUSTOMS_BOOKING,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { dateFromISO } from '../money';
import { company } from './carCompany381';
import { book, declare, numbered, slip } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';

const refused = async (t: test.Test, why: RegExp, made: () => Promise<Any>) => {
  try {
    await made();
    t.fail(`made: ${String(why)}`);
  } catch (e) {
    t.match((e as Error).message, why);
  }
};
const rows = async (c: Any) =>
  ((await c.fyo.db.getAllRaw('AccountingLedgerEntry', {})) as Any[]).length;

test('403: a declaration, its goods and the bills they are on', async (t) => {
  const c = await company();
  const bill = await c.buy(
    [
      [100, 1, '1561'],
      [50, 1, '1561'],
    ],
    '2026-08-03'
  );
  const later = await c.buy([[40, 1, '1561']], '2026-08-20');
  const posted = await rows(c);

  const first = await declare(c, 1, '2026-08-05', [
    { value: 110, vat: 11, duty: 0, of: [bill, 0, 100] },
    { value: 20, vat: 2, of: [bill, 1, 20] },
  ]);
  t.equal(first.rows[1].duty ?? null, null, 'not given is not 0');
  t.equal(first.rows[0].duty, '0');
  await declare(c, 2, '2026-08-06', [
    { value: 33, vat: 3.3, of: [bill, 1, 30] },
    { value: 44, vat: 4.4, of: [later, 0, 40] },
  ]);
  t.equal(await rows(c), posted, 'it posts nothing');

  await refused(t, /entered already.*cancel that one first/, () =>
    declare(c, 1, '2026-08-07', [{ value: 1, vat: 0.1 }])
  );
  await refused(t, /more of that line of .* than it has/, () =>
    declare(c, 3, '2026-08-07', [{ value: 1, vat: 0.1, of: [bill, 1, 1] }])
  );
  await first.cancel();
  // Two rows of one declaration can take one line, and together too much.
  await refused(t, /rows\[1\]\.billShare/, () =>
    declare(c, 1, '2026-08-07', [
      { value: 1, vat: 0.1, of: [bill, 0, 60] },
      { value: 1, vat: 0.1, of: [bill, 0, 41] },
    ])
  );
  await declare(c, 1, '2026-08-07', [
    { value: 1, vat: 0.1, of: [bill, 0, 60] },
    { value: 1, vat: 0.1, of: [bill, 0, 40] },
  ]);
  t.pass('the cancelled one has neither its number nor its shares any more');

  const row = { goods: 'x', customsValue: '1', vat: '1' };
  for (const [why, more] of [
    [/it has 12 digits/, { declarationNo: '1234', rows: [row] }],
    [/missing for Goods/, { rows: [] }],
    [/missing .*Customs Value/, { rows: [{ ...row, customsValue: '' }] }],
    [/customsValue: is missing/, { rows: [{ ...row, customsValue: ' ' }] }],
    [/vat: "1\.5" isn't whole đồng/, { rows: [{ ...row, vat: '1.5' }] }],
    [/vat: "-1" isn't/, { rows: [{ ...row, vat: '-1' }] }],
    [/or none: then the bill/, { rows: [{ ...row, bill: later.name }] }],
  ] as [RegExp, Any][])
    await refused(t, why, () => declare(c, 9, '2026-08-07', [], more));
  await refused(t, /isn't an amount above 0/, () =>
    declare(c, 9, '2026-08-07', [{ value: 1, vat: 1, of: [later, 0, 0] }])
  );
  await refused(t, /has no such line/, () =>
    declare(c, 9, '2026-08-07', [], {
      rows: [
        {
          ...row,
          bill: later.name,
          billLine: bill.items[0].name,
          billShare: '1',
        },
      ],
    })
  );
  const party = c.fyo.doc.getNewDoc('Party', {
    name: 'NCC 2',
    role: 'Supplier',
  }) as Any;
  await party.sync();
  const other = await c.buy([[5, 1, '1561']], '2026-08-21', { party: 'NCC 2' });
  await refused(t, /is of NCC 2, not of the declaration's supplier/, () =>
    declare(c, 9, '2026-08-22', [{ value: 5, vat: 0.5, of: [other, 0, 5] }])
  );
  const note = withReturnReason(await other.getReturnDoc()) as Any;
  await note.sync();
  await note.submit();
  await refused(t, /is a debit note, not a bill/, () =>
    declare(c, 9, '2026-08-22', [{ value: 5, vat: 0.5, of: [note, 0, 5] }], {
      party: 'NCC 2',
    })
  );
  await note.cancel();
  await other.load();
  await other.cancel();
  await refused(t, /isn't a posted bill that stands/, () =>
    declare(c, 9, '2026-08-22', [{ value: 5, vat: 0.5, of: [other, 0, 5] }], {
      party: 'NCC 2',
    })
  );
  await closeAll();
  t.end();
});

test('403: its booking and its slips', async (t) => {
  const c = await company();
  const d = await declare(c, 1, '2026-08-05', [
    { value: 100, vat: 10 },
    { value: 50, vat: 5 },
  ]);
  const entry = await c.entry('2026-08-05', [
    ['1331', 15],
    ['33312', -15],
  ]);
  const cash = await c.entry('2026-08-06', [
    ['6422', 1],
    ['1121', -1],
  ]);
  const paid = await c.entry('2026-08-10', [
    ['33312', 15],
    ['1121', -15],
  ]);

  await refused(t, /puts no VAT on 1331 or 1332/, () => book(c, d, cash));
  const made = await book(c, d, entry);
  await refused(t, /has its entry already.*cancel that booking first/, () =>
    book(c, d, entry)
  );
  await made.cancel();
  await book(c, d, entry);

  const half = await slip(c, d, 'A1', '2026-08-10', 9, paid);
  await refused(t, /A1 is entered for/, () =>
    slip(c, d, 'A1', '2026-08-11', 1, paid)
  );
  await refused(t, /15000000 đồng, of which 9000000 is paid/, () =>
    slip(c, d, 'A2', '2026-08-11', 7, paid)
  );
  await slip(c, d, 'A2', '2026-08-11', 6, paid);
  await half.cancel();
  await slip(c, d, 'A1', '2026-08-11', 9, paid);
  t.pass('a cancelled slip leaves its number and its amount');

  const e = await declare(c, 2, '2026-08-05', [{ value: 10, vat: 1 }]);
  await refused(t, /takes nothing off 33312/, () =>
    slip(c, e, 'A1', '2026-08-11', 1, cash)
  );
  await refused(t, /slipNo: is missing/, () =>
    slip(c, e, ' ', '2026-08-11', 1, paid)
  );
  await slip(c, e, 'A1', '2026-08-11', 1, paid);
  t.pass('another declaration can have a slip of that number');
  // Paid straight from the bank, without 33312.
  const straight = await c.entry('2026-08-12', [
    ['1331', 2],
    ['1121', -2],
  ]);
  const f = await declare(c, 3, '2026-08-12', [{ value: 20, vat: 2 }]);
  await book(c, f, straight);
  await slip(c, f, 'B1', '2026-08-12', 2, straight);

  // A declaration goes last: its slips first, then its booking.
  await book(c, e, entry);
  for (const [schema, what] of [
    ['CustomsSlip', /still has a payment slip/],
    ['CustomsBooking', /still has a booking/],
  ] as const) {
    await refused(t, what, () => e.cancel());
    for (const { name } of await c.fyo.db.getAllRaw(schema, {
      filters: { declaration: e.name, submitted: true, cancelled: false },
    }))
      await (await c.fyo.doc.getDoc(schema, name as string)).cancel();
    await e.load();
  }
  await e.cancel();
  // Refused when it is asked, and by the record itself.
  const direct = async (schema: string, values: Any) => {
    const doc = c.fyo.doc.getNewDoc(schema, values) as Any;
    await doc.sync();
    await doc.submit();
  };
  await refused(t, /isn't approved, or was cancelled/, () => book(c, e, entry));
  await refused(t, /an approved one that stands/, () =>
    direct(CUSTOMS_BOOKING, { declaration: e.name, entry: entry.name })
  );
  await paid.cancel();
  await refused(t, /isn't posted, or was cancelled/, () =>
    slip(c, f, 'B2', '2026-08-12', 0, paid)
  );
  await refused(t, /a posted journal entry that stands/, () =>
    direct(CUSTOMS_SLIP, {
      slipNo: 'B3',
      date: dateFromISO('2026-08-12'),
      declaration: f.name,
      vat: '0',
      paidBy: paid.name,
    })
  );
  t.ok(numbered(3).length === 12);
  await closeAll();
  t.end();
});
