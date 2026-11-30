/**
 * Pacioli (lead core2-task r11 add-on, agent-dev's core-rnb-asof-west.md):
 * the stock and loyalty reads take a stored date's calendar day in any
 * timezone. A document dated through the server or the tools holds UTC
 * midnight of its day (agent-tools/money.ts dateFromISO); read with local
 * getters it was a day early west of UTC, so in Los Angeles a receipt
 * dated 03-05 counted as at 03-04.
 *
 * The spec runs itself in America/Los_Angeles (process.env.TZ, restored at
 * the end), so the UTC / Asia/Ho_Chi_Minh matrix covers the western case.
 *
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { redeemableLoyaltyPoints } from 'models/helpers';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { stockBalance, stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const tz = process.env.TZ;
// As the server and the tools date a document (dateFromISO): local
// midnight in memory, stored as UTC midnight of the day.
const day = (d: string) => parseCalendarDate(d);
const ITEM = 'West Widget';
const PLACE = 'West Store';
const fyo: Fyo = getTestFyo();

async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    return String((e as Error).message);
  }
  return '';
}

test('in America/Los_Angeles: a US company, a receipt of 10 dated 2026-03-05 (UTC midnight)', async (t) => {
  process.env.TZ = 'America/Los_Angeles';
  t.equal(
    new Date('2026-03-05T00:00:00.000Z').getDate(),
    4,
    'the stored form of 03-05, read with local getters, is 03-04 here'
  );
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'West Coast Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: ITEM,
      rate: fyo.pesa(9),
      for: 'Both',
      trackItem: true,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'West Vendor',
      role: 'Both',
      defaultAccount: 'Creditors',
    })
    .sync();
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'West Vendor',
    date: day('2026-03-05'),
  });
  await pr.append('items', {
    item: ITEM,
    location: PLACE,
    quantity: 10,
    rate: fyo.pesa(4),
  });
  await pr.sync();
  await pr.submit();
  t.pass(pr.name!);
});

test('receivedNotBilled: nothing as at 03-04, the receipt as at 03-05', async (t) => {
  const before = await receivedNotBilled(fyo, '2026-03-04');
  const on = await receivedNotBilled(fyo, '2026-03-05');
  t.deepEqual(
    [before.receipts.length, on.receipts.length, on.receipts[0]?.open.float],
    [0, 1, 40],
    'the day before: none; on the day: open 40.00'
  );
  t.ok(before.ties && on.ties, 'both tie');
});

test('stock: nothing on 03-04, 10 on 03-05; the tie holds on both days', async (t) => {
  const q = async (asOf: string) =>
    (await stockBalance(fyo, { asOf, item: ITEM })).rows.reduce(
      (a, r) => a + r.quantity,
      0
    );
  t.deepEqual(
    [await q('2026-03-04'), await q('2026-03-05')],
    [0, 10],
    'stockBalance by calendar day'
  );
  const tie4 = await stockValueTie(fyo, '2026-03-04');
  const tie5 = await stockValueTie(fyo, '2026-03-05');
  t.deepEqual(
    [tie4.ties, tie4.stockValue.float, tie5.ties, tie5.stockValue.float],
    [true, 0, true, 40],
    'the tie: 0.00 on 03-04, 40.00 on 03-05'
  );
});

test("an issue dated 03-04 is refused (no stock yet); one dated 03-05 takes the day's receipt at 4.00", async (t) => {
  const issue = (date: string, quantity: number) => async () => {
    const mi = fyo.doc.getNewDoc('StockMovement', {
      movementType: 'MaterialIssue',
      date: day(date),
    });
    await mi.append('items', {
      item: ITEM,
      fromLocation: PLACE,
      quantity,
      rate: fyo.pesa(1),
    });
    await mi.sync();
    await mi.submit();
    return mi;
  };
  const early = await refusal(issue('2026-03-04', 1));
  t.ok(/Insufficient Quantity/.test(early), `03-04: ${early.split('\n')[0]}`);
  const mi = await issue('2026-03-05', 2)();
  const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['quantity', 'value'],
    filters: { referenceName: mi.name! },
  })) as { quantity: number; value: string }[];
  t.deepEqual(
    rows.map((r) => [Number(r.quantity), Number(r.value)]),
    [[-2, -8]],
    '03-05: 2 at 4.00 (the same day counts)'
  );
});

test('loyalty: points earned by an invoice dated 03-06 are redeemable from 03-06, not 03-05', async (t) => {
  const lp = fyo.doc.getNewDoc('LoyaltyProgram', {
    name: 'West Points',
    isEnabled: true,
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    conversionFactor: 1,
    expenseAccount: (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Expense', isGroup: false },
      })) as { name: string }[]
    )[0].name,
  });
  await lp.append('collectionRules', {
    tierName: 'Silver',
    collectionFactor: 1,
    minimumTotalSpent: 1,
  });
  await lp.sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'West Member',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  const party = await fyo.doc.getDoc('Party', 'West Member');
  await party.setAndSync('loyaltyProgram', 'West Points');
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'West Member',
    date: day('2026-03-06'),
  });
  await inv.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(9) });
  await inv.sync();
  await inv.submit();
  t.deepEqual(
    [
      await redeemableLoyaltyPoints(fyo, 'West Member', '2026-03-05'),
      (await redeemableLoyaltyPoints(fyo, 'West Member', '2026-03-06')) > 0,
    ],
    [0, true],
    'none the day before; earned on the day'
  );
});

test('cleanup (the timezone restored)', async () => {
  await fyo.close();
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});
