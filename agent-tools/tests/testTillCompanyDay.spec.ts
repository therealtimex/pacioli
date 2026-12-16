/**
 * #84 (lead core2 r105 items 3 and 4): a till sale near midnight, with the
 * machine's clock 15 hours away from the company's zone.
 *
 * A United States company in America/Los_Angeles (UTC−8 in winter, −7 in
 * summer); the machine in Asia/Ho_Chi_Minh (UTC+7), so at 23:30 in Los
 * Angeles the machine's calendar already says the next day. The clock is
 * moved to 23:30 of today in Los Angeles (whatever today is, so a pinned
 * clock run moves with it), the machine's `TZ` set, and both restored after.
 *
 * - Item 4: the sale is dated the company's today (Los Angeles's), not the
 *   machine's (`tillWrites` `today`, also used by till returns).
 * - Item 3: the receipt's `at` is an instant (`…Z`), with the company's zone
 *   beside it; the 80 mm print shows the time in that zone, named.
 * - core2 r109 (verifier-2 r105 notes 1 and 2): at 23:30 still, the till's
 *   stock list counts stock as of the company's day (a receipt dated the
 *   company's tomorrow, the machine's today, isn't counted yet), and the
 *   session closed short puts its closing entry on the company's day, the
 *   sale's, not the machine's.
 *
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { companyToday, dateIn, wallClockIn } from 'models/companyTimeZone';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { renderReceipt, receiptTime } from '../print/receipt';
import { handleTillRequest } from '../till/tillHttp';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-till-company-day-01';
const COMPANY_ZONE = 'America/Los_Angeles';
const MACHINE_ZONE = 'Asia/Ho_Chi_Minh';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };

let seq = 0;
const key = () => `till-company-day-${++seq}-abcdefgh`;

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: key(),
      agentId: 'night-books',
      reason: 'night shift stock',
      ...input,
    })
  ).result as Any;

/** Drafts approved by the Human (a synthetic approver) and posted. */
async function postAll(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'night-owner',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

async function tillItems(search: string) {
  return (await handleViewRequest(
    {
      method: 'GET',
      route: 'till-items',
      params: {},
      query: { search },
      headers: auth,
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
}

/** `YYYY-MM-DD` plus `n` calendar days. */
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Runs `body` at 23:30 of the company's today, the machine in Ho Chi Minh. */
async function atCompany2330<T>(
  body: (day: string, machineDay: string) => Promise<T>
): Promise<T> {
  const day = dateIn(new Date(), COMPANY_ZONE);
  const hadTz = Object.prototype.hasOwnProperty.call(process.env, 'TZ');
  const tz = process.env.TZ;
  const restoreClock = moveClockTo(at2330(day, COMPANY_ZONE));
  process.env.TZ = MACHINE_ZONE;
  try {
    return await body(day, toCalendarDate(new Date()) as string);
  } finally {
    restoreClock();
    if (hadTz) process.env.TZ = tz;
    else delete process.env.TZ;
  }
}

function till(fyo: Fyo, parts: string[], body: Record<string, unknown>) {
  return handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
}

/** The instant of `day` 23:30 in `zone` (its offset found, not assumed). */
function at2330(day: string, zone: string): Date {
  for (let hours = -14; hours <= 14; hours++) {
    const guess = new Date(`${day}T23:30:00Z`);
    guess.setTime(guess.getTime() + hours * 3_600_000);
    if (wallClockIn(guess, zone) === `${day}T23:30:00`) return guess;
  }
  throw new Error(`no 23:30 on ${day} in ${zone}`);
}

/**
 * Moves "now" to `target` until `restore()`: a `Date` like the test clock's
 * (tests/clock.cjs), shifted from whichever `Date` is current, so a pinned
 * run's clock is shifted again and put back as it was.
 */
function moveClockTo(target: Date): () => void {
  const Base = globalThis.Date;
  const offset = target.getTime() - Base.now();
  const now = () => Base.now() + offset;
  function Moved(this: unknown, ...args: unknown[]) {
    if (!new.target) return new Base(now()).toString();
    return Reflect.construct(
      Base,
      args.length === 0 ? [now()] : args,
      new.target
    );
  }
  Object.setPrototypeOf(Moved, Base);
  Moved.prototype = Base.prototype;
  Object.assign(Moved, { now, parse: Base.parse, UTC: Base.UTC });
  globalThis.Date = Moved as unknown as DateConstructor;
  return () => {
    globalThis.Date = Base;
  };
}

const fyo = getTestFyo({ postingGate: approvalsPostingGate });

test('setup: a US company in Los Angeles, a till open, tea to sell', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const year = dateIn(new Date(), COMPANY_ZONE).slice(0, 4);
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Night Shift Tea Co',
    fiscalYearStart: `${year}-01-01`,
    timeZone: COMPANY_ZONE,
  });
  await setupInstance(':memory:', options, fyo);
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Income', isGroup: false },
    })) as Any[]
  )[0].name;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Night Tea',
      rate: fyo.pesa(3),
      for: 'Both',
      incomeAccount: income,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Walk-in Mo',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  // core2 r109: a tracked item, a location and a supplier, for the stock list.
  await fyo.doc.getNewDoc('Location', { name: 'Night Counter' }).sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Night Leaf',
      rate: fyo.pesa(5),
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: income,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Dawn Leaf Supply',
      role: 'Supplier',
      defaultAccount: 'Creditors',
    })
    .sync();
  t.equal(
    (await companyToday(fyo)).length,
    10,
    `the company's zone is set (${COMPANY_ZONE})`
  );
});

test("a sale at 23:30 in Los Angeles, the machine in Ho Chi Minh: dated the company's day; the receipt's time an instant, printed in the company's zone", async (t) => {
  const day = dateIn(new Date(), COMPANY_ZONE);
  const target = at2330(day, COMPANY_ZONE);
  const hadTz = Object.prototype.hasOwnProperty.call(process.env, 'TZ');
  const tz = process.env.TZ;
  const restoreClock = moveClockTo(target);
  process.env.TZ = MACHINE_ZONE;
  try {
    const machineDay = toCalendarDate(new Date()) as string;
    t.deepEqual(
      [day, machineDay > day, dateIn(new Date(), MACHINE_ZONE) === machineDay],
      [await companyToday(fyo), true, true],
      `the company's today ${day}; the machine's (${MACHINE_ZONE}) is already ${machineDay}`
    );
    const opened = await till(fyo, [], {
      idempotencyKey: key(),
      openedBy: 'Mo',
      openingCount: [{ denomination: '10', count: 5 }],
    });
    t.equal(
      opened.status,
      200,
      `a session open (${JSON.stringify(opened.payload).slice(0, 160)})`
    );
    const session = opened.payload.session.name;
    const sold = await till(fyo, [session, 'sales'], {
      idempotencyKey: key(),
      customer: 'Walk-in Mo',
      draftedBy: 'Mo',
      lines: [{ item: 'Night Tea', quantity: 2 }],
      payments: [{ method: 'Cash', amount: '6.00' }],
      expectedGrandTotal: '6.00',
    });
    t.equal(
      sold.status,
      200,
      `sold 2 × 3.00 (${JSON.stringify(sold.payload).slice(0, 160)})`
    );
    const sale = sold.payload.sale;
    const stored = toCalendarDate(
      (await fyo.getValue('SalesInvoice', sale.invoice, 'date')) as Date
    );
    t.equal(
      stored,
      day,
      `${sale.invoice} is dated ${day}, the company's today, not the machine's ${machineDay}`
    );

    // Item 3: an instant, the company's zone beside it.
    const receipt = sale.receipt;
    const instant = new Date(receipt.at);
    t.deepEqual(
      [
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(receipt.at),
        Math.abs(instant.getTime() - target.getTime()) < 10 * 60_000,
        receipt.timeZone,
      ],
      [true, true, COMPANY_ZONE],
      `the receipt's at is an instant (${receipt.at}), minutes after 23:30 in Los Angeles; its timeZone ${COMPANY_ZONE}`
    );
    const shown = receiptTime(receipt.at, receipt.timeZone);
    const expected = new RegExp(`^${day} 23:[34]\\d \\(Los Angeles\\)$`);
    t.ok(
      expected.test(shown),
      `printed in the company's zone, named: "${shown}" (not the machine's ${machineDay})`
    );
    const out = await renderReceipt(receipt);
    t.ok(out.texts.includes(shown), `the 80 mm receipt prints "${shown}"`);
  } finally {
    restoreClock();
    if (hadTz) process.env.TZ = tz;
    else delete process.env.TZ;
  }
  t.equal(
    process.env.TZ,
    hadTz ? tz : undefined,
    "the machine's zone put back"
  );
});

test("core2 r109 (verifier-2 r105 note 2): at 23:30 in Los Angeles, the till's stock list counts stock as of the company's day, not the machine's", async (t) => {
  // Received before the clock moves (dates are calendar days): 4 on the
  // company's today, 7 on its tomorrow, which is the machine's today at
  // 23:30 in Los Angeles with the machine in Ho Chi Minh.
  const day = dateIn(new Date(), COMPANY_ZONE);
  const tomorrow = addDays(day, 1);
  const docs = [];
  for (const [date, quantity] of [
    [day, 4],
    [tomorrow, 7],
  ] as [string, number][]) {
    const pr = await write('create_draft_purchase_receipt', {
      party: 'Dawn Leaf Supply',
      date,
      items: [
        {
          item: 'Night Leaf',
          quantity,
          location: 'Night Counter',
          rate: '2.00',
        },
      ],
    });
    docs.push({ schemaName: 'PurchaseReceipt', name: pr.name as string });
  }
  await postAll(docs);
  t.pass(`4 received on ${day}, 7 on ${tomorrow}`);

  await atCompany2330(async (now, machineDay) => {
    t.deepEqual(
      [now, machineDay],
      [day, tomorrow],
      `the company's today ${now}; the machine's ${machineDay}`
    );
    const view = await tillItems('Night Leaf');
    t.deepEqual(
      [
        view.status,
        (view.payload.items as Any[]).map((x) => [
          x.item,
          x.stocked,
          x.available,
        ]),
      ],
      [200, [['Night Leaf', true, 4]]],
      `till-items: 4 available as of ${day} (the machine's ${machineDay} would count the 7 received tomorrow: 11)`
    );
  });
});

test("core2 r109 (verifier-2 r105 note 1): the session closed short at 23:30 in Los Angeles: its closing entry is dated the company's day, as its sale is", async (t) => {
  await atCompany2330(async (day, machineDay) => {
    t.ok(machineDay > day, `the machine's day ${machineDay} is after ${day}`);
    const open = (await fyo.db.getAllRaw('TillSession', {
      fields: ['name'],
      filters: { status: 'open' },
    })) as Any[];
    t.equal(open.length, 1, 'the session of the sale above is open');
    const session = open[0].name as string;
    // Opened with 5 × 10, a cash sale of 6.00: 56 expected, 50 counted.
    const closed = await till(fyo, [session, 'close'], {
      idempotencyKey: key(),
      closingCount: [{ denomination: '10', count: 5 }],
      closedBy: 'Mo',
    });
    t.equal(
      closed.status,
      200,
      `closed (${JSON.stringify(closed.payload).slice(0, 160)})`
    );
    const entry = String(
      await fyo.getValue('TillSession', session, 'closingEntry')
    );
    const [je] = (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'date', 'userRemark', 'submitted'],
      filters: { name: entry },
    })) as Any[];
    const sales = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'date'],
      filters: { tillSession: session },
    })) as Any[];
    t.deepEqual(
      [
        /short/.test(String(je?.userRemark)),
        toCalendarDate(je?.date),
        sales.map((x) => storedCalendarDate(x.date)),
        Number(je?.submitted),
      ],
      [true, day, [day], 0],
      `${entry} ("${je?.userRemark}") is dated ${day}, its sale's day, not the machine's ${machineDay}; drafted, not posted`
    );
  });
});

test('receiptTime: an instant in the zone given; a time with no zone, or no zone given, as before', (t) => {
  t.deepEqual(
    [
      receiptTime('2026-12-08T07:30:00.000Z', 'America/Los_Angeles'),
      receiptTime('2026-12-07T16:30:00Z', 'Asia/Ho_Chi_Minh'),
      receiptTime('2026-12-07T23:30:00+07:00', 'UTC'),
      receiptTime('2026-07-15T14:32:05', 'Asia/Tokyo'),
      receiptTime('2026-07-15T14:32:05Z'),
      receiptTime('2026-07-15', 'Asia/Tokyo'),
      // tools r125 (Product/UX S4 on #84): the pages' names, by language.
      receiptTime('2026-12-07T16:30:00Z', 'Asia/Ho_Chi_Minh', 'vi'),
      receiptTime('2026-12-07T16:30:00Z', 'Europe/Warsaw', 'pl'),
      receiptTime('2026-12-07T16:30:00Z', 'America/Argentina/Buenos_Aires'),
      receiptTime('2026-12-07T16:30:00Z', 'Etc/GMT+7'),
    ],
    [
      '2026-12-07 23:30 (Los Angeles)',
      '2026-12-07 23:30 (Ho Chi Minh)',
      '2026-12-07 16:30 (UTC)',
      '2026-07-15 14:32',
      '2026-07-15 14:32',
      '2026-07-15',
      '2026-12-07 23:30 (Việt Nam)',
      '2026-12-07 17:30 (Warszawa)',
      '2026-12-07 13:30 (Buenos Aires)',
      '2026-12-07 09:30 (Etc/GMT+7)',
    ],
    'Z and offsets converted and named as the pages name the zone ("(Los Angeles)", "(Việt Nam)" in vi), never the IANA id but for an Etc/ zone; a wall clock with no zone and a date only kept'
  );
  t.end();
});

test('cleanup', async () => {
  await fyo.close();
});
