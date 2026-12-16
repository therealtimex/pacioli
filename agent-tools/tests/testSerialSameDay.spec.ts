/**
 * Issue 185: a serial-numbered unit counts as in stock by day, as any other
 * item does.
 *
 * The stock check compared moments for serial numbers only, strictly: a unit
 * received and shipped on one day was refused ("Insufficient Quantity") when
 * the shipment's date had no later time of day than the receipt's. The agent
 * tools send a day only, so they always hit it. Each test sets its own time
 * zone. Synthetic US company.
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-serial-same-day-01';
const ZONES = ['America/Los_Angeles', 'UTC', 'Asia/Ho_Chi_Minh'];
const SHORT = /Insufficient Quantity/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** Books with two locations, in `zone`; put back after. */
async function inZone(
  zone: string,
  gated: boolean,
  body: (b: ReturnType<typeof books>, fyo: Fyo) => Promise<void>
) {
  const was = process.env.TZ;
  process.env.TZ = zone;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo(gated ? { postingGate: approvalsPostingGate } : {});
  try {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Serial Test Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const b = books(fyo);
    await b.write('update_inventory_settings', { enableSerialNumber: true });
    for (const name of ['Dock', 'Shop'])
      await b.write('create_location', { name });
    await b.write('create_party', { name: 'Maker', role: 'Supplier' });
    await b.write('create_party', { name: 'Buyer', role: 'Customer' });
    await b.write('create_item', {
      name: 'Pump',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
      hasSerialNumber: true,
    });
    await body(b, fyo);
  } finally {
    await fyo.close();
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}

function books(fyo: Fyo) {
  let seq = 0;
  const write = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `serial-${tool}-${++seq}`,
        agentId: 'serial-agent',
        reason: 'serial number test',
        ...input,
      })
    ).result as Any;
  /** Drafts, has it approved and posts it, all through the tools. */
  const post = async (tool: string, input: Record<string, unknown>) => {
    const draft = await write(tool, input);
    const { schemaName, name } = draft.document ?? draft;
    const req = await write('request_approval', { schemaName, name });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    await write('submit_document', { schemaName, name });
    return name as string;
  };
  const line = (serial: string, location: string) => ({
    item: 'Pump',
    quantity: 1,
    location,
    serialNumbers: [serial],
  });
  return {
    write,
    receive: (serial: string, date: string) =>
      post('create_draft_purchase_receipt', {
        party: 'Maker',
        date,
        items: [{ ...line(serial, 'Dock'), rate: '40.00' }],
      }),
    ship: (serial: string, date: string, location = 'Dock') =>
      post('create_draft_shipment', {
        party: 'Buyer',
        date,
        items: [line(serial, location)],
      }),
    move: (serial: string, date: string) =>
      post('create_draft_stock_movement', {
        movementType: 'MaterialTransfer',
        date,
        items: [
          {
            item: 'Pump',
            quantity: 1,
            fromLocation: 'Dock',
            toLocation: 'Shop',
            serialNumbers: [serial],
          },
        ],
      }),
  };
}

/** What posting says: 'posted', or why not. */
const outcome = async (doing: Promise<unknown>) => {
  try {
    await doing;
    return 'posted';
  } catch (err) {
    return String((err as Error).message);
  }
};
const onHand = (fyo: Fyo, serial: string) =>
  fyo.db.getStockQuantity('Pump', undefined, undefined, undefined, undefined, [
    serial,
  ]);

for (const zone of ZONES)
  test(`${zone}: through the agent tools, a unit received today ships today, once`, async (t) => {
    await inZone(zone, true, async (b, fyo) => {
      await b.receive('SN-1', '2026-03-10');
      t.equal(await outcome(b.ship('SN-1', '2026-03-10')), 'posted');
      t.equal(await onHand(fyo, 'SN-1'), 0, 'none left');
      t.notEqual(
        await outcome(b.ship('SN-1', '2026-03-10')),
        'posted',
        'the same unit a second time: refused'
      );
      t.equal(await onHand(fyo, 'SN-1'), 0, 'still none, not minus one');

      await b.receive('SN-2', '2026-03-10');
      t.equal(await outcome(b.move('SN-2', '2026-03-10')), 'posted', 'moved');
      t.equal(
        await outcome(b.ship('SN-2', '2026-03-10', 'Shop')),
        'posted',
        'and shipped from there, all on one day'
      );

      await b.receive('SN-3', '2026-03-11');
      t.notEqual(
        await outcome(b.ship('SN-3', '2026-03-10')),
        'posted',
        'received the next day: refused'
      );
      t.equal(await onHand(fyo, 'SN-3'), 1, 'and still in stock');
    });
    t.end();
  });

/** A moment on a day of March 2026, on this computer's clock. */
const at = (day: number, hour = 0) => new Date(2026, 2, day, hour);

/** received, shipped, and whether it may ship. */
const TIMES: [string, () => Date, () => Date, boolean][] = [
  ['both days picked', () => at(10), () => at(10), true],
  ['received 09:00, shipped a picked day', () => at(10, 9), () => at(10), true],
  ['received a picked day, shipped 05:00', () => at(10), () => at(10, 5), true],
  ['received 09:00, shipped 18:00', () => at(10, 9), () => at(10, 18), true],
  ['received the day before', () => at(9), () => at(10), true],
  ['received the next day', () => at(11), () => at(10), false],
  [
    'received the next day, shipped 18:00',
    () => at(11),
    () => at(10, 18),
    false,
  ],
  [
    'received the next day 05:00, shipped 18:00',
    () => at(11, 5),
    () => at(10, 18),
    false,
  ],
];

/** How a ledger row holds its day: as today, or as the plain day. */
const FORMS: [string, (d: Date) => string][] = [
  ['a moment, as stored today', (d) => d.toISOString()],
  [
    'its plain day, midnight UTC',
    (d) =>
      new Date(
        Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
      ).toISOString(),
  ],
];

for (const zone of ZONES)
  test(`${zone}: by day, whatever the times and however the receipt's day is stored`, async (t) => {
    await inZone(zone, false, async (b, fyo) => {
      // Straight to the documents: the tools send no time of day.
      const post = async (type: string, date: Date, serial: string) => {
        const d = fyo.doc.getNewDoc(type, {
          party: type === 'Shipment' ? 'Buyer' : 'Maker',
          date,
        }) as Any;
        await d.append('items', {
          item: 'Pump',
          location: 'Dock',
          quantity: 1,
          rate: fyo.pesa(40),
          serialNumber: serial,
        });
        await d.sync();
        await d.submit();
      };
      let n = 0;
      for (const [form, stored] of FORMS)
        for (const [label, received, shipped, may] of TIMES) {
          const serial = `SN-T${++n}`;
          await post('PurchaseReceipt', received(), serial);
          const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
            fields: ['name'],
            filters: { serialNumber: serial },
          })) as { name: string }[];
          t.equal(rows.length, 1, `${serial}: one ledger row`);
          await fyo.db.update('StockLedgerEntry', {
            name: rows[0].name,
            date: stored(received()),
          } as Any);
          const said = await outcome(post('Shipment', shipped(), serial));
          t.ok(
            may ? said === 'posted' : SHORT.test(said),
            `stored as ${form}; ${label}: ${may ? 'ships' : 'refused'}`
          );
          t.equal(await onHand(fyo, serial), may ? 0 : 1, 'the stock left');
        }
    });
    t.end();
  });

for (const zone of ZONES)
  test(`${zone}: the quantity up to a day, and after it`, async (t) => {
    await inZone(zone, true, async (b, fyo) => {
      await b.receive('SN-10', '2026-03-10');
      await b.receive('SN-11', '2026-03-11');
      const quantity = (from?: Date, to?: Date) =>
        fyo.db.getStockQuantity(
          'Pump',
          'Dock',
          from?.toISOString(),
          to?.toISOString()
        );
      t.deepEqual(
        [
          await quantity(undefined, at(9, 23)),
          await quantity(undefined, at(10)),
          await quantity(undefined, at(10, 23)),
          await quantity(undefined, at(11)),
        ],
        [null, 1, 1, 2],
        'up to the 9th, the 10th (early and late) and the 11th'
      );
      t.deepEqual(
        [
          await quantity(at(9)),
          await quantity(at(10)),
          await quantity(at(10, 23)),
          await quantity(at(11)),
        ],
        [2, 1, 1, null],
        'after the 9th, the 10th (early and late) and the 11th'
      );
      // 17:00 on the 10th in Los Angeles: a moment, not the 11th's day.
      const moment = new Date(Date.UTC(2026, 2, 11));
      const day = moment.getDate();
      t.deepEqual(
        [await quantity(undefined, moment), await quantity(moment)],
        day === 10 ? [1, 1] : [2, null],
        `a limit at midnight UTC is on the ${day}th here`
      );
    });
    t.end();
  });

/** The quantity by day, every entry read: what the SQL sums must equal. */
function byDay(
  rows: { date: string; quantity: number }[],
  from?: Date,
  to?: Date
) {
  const after = from && toCalendarDate(from);
  const upTo = to && toCalendarDate(to);
  const counted = rows.filter((r) => {
    const day = storedCalendarDate(r.date) ?? '';
    return (!after || day > after) && (!upTo || day <= upTo);
  });
  return counted.length
    ? counted.reduce((sum, r) => sum + r.quantity, 0)
    : null;
}

// The two zones furthest from UTC as well: an entry's day can be the day
// before or after its stored text's.
for (const zone of [...ZONES, 'Pacific/Pago_Pago', 'Pacific/Kiritimati'])
  test(`${zone}: summed in SQL, the quantity is the same as read entry by entry`, async (t) => {
    await inZone(zone, true, async (_, fyo) => {
      // 2^n each, so a wrong entry can't cancel out another.
      const rows: { date: string; quantity: number }[] = [];
      for (let day = 5; day <= 13; day++)
        for (const [, stored] of FORMS)
          for (const hour of [0, 12, 23])
            rows.push({
              date: stored(at(day, hour)),
              quantity: 2 ** (rows.length % 50),
            });
      for (const [i, row] of rows.entries())
        await fyo.db.insert('StockLedgerEntry', {
          name: `entry-${i}`,
          item: 'Pump',
          location: 'Dock',
          rate: '0',
          referenceType: 'PurchaseReceipt',
          referenceName: `receipt-${i}`,
          createdBy: 'test',
          modifiedBy: 'test',
          created: new Date().toISOString(),
          modified: new Date().toISOString(),
          ...row,
        } as Any);

      const moments: (Date | undefined)[] = [undefined];
      for (let day = 3; day <= 15; day++)
        moments.push(
          at(day),
          at(day, 17),
          at(day, 23),
          new Date(Date.UTC(2026, 2, day))
        );
      let compared = 0;
      const wrong: string[] = [];
      for (const from of moments)
        for (const to of moments) {
          const got = await fyo.db.getStockQuantity(
            'Pump',
            'Dock',
            from?.toISOString(),
            to?.toISOString()
          );
          compared++;
          if (got !== byDay(rows, from, to))
            wrong.push(`${String(from)} to ${String(to)}: ${String(got)}`);
        }
      t.deepEqual(wrong.slice(0, 3), [], `${compared} pairs of limits`);
      await fyo.db.deleteAll('StockLedgerEntry', { item: 'Pump' });
    });
    t.end();
  });
