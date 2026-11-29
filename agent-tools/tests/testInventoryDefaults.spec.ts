/**
 * Pacioli (#18, lead core2-task r8 answers 1 and 3): a chart's own inventory
 * accounts, not the first account of a type.
 *
 * - A new Vietnam (TT133) company: stock in hand 1561 (not 1562 or 1567,
 *   which the chart also types Stock), cost of goods sold 632, and goods
 *   received not yet invoiced 3389 "Hàng đã nhận chưa có hóa đơn", a
 *   non-party leaf created under 338. A receipt left unbilled at a month
 *   end sits on 3389, B01a puts it on 315 (other payables), and B01a ties.
 * - An existing company whose stock in hand the row-order rule set to 1562,
 *   with no stock posted: corrected to 1561 on open, and logged.
 * - One with stock posted: left alone; changing it is refused.
 * - A 3389 that is someone else's account: left alone, so the setting stays
 *   empty and a receipt is refused naming it.
 * - A United States company (Standard chart): unchanged.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { ensureChartInventoryDefaults } from 'models/inventory/stockAccounts';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const day = (d: string) => new Date(`${d}T00:00:00`);

async function vietnam(fyo: Fyo, name: string) {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: name,
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
}
const numberOf = async (fyo: Fyo, name: unknown) =>
  String((await fyo.getValue('Account', String(name), 'accountNumber')) ?? '');
const accountByNumber = async (fyo: Fyo, n: string) =>
  (((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: n } })) as Any[])[0]?.name as string) ?? '';

async function stockItem(fyo: Fyo) {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Hàng Thử',
      rate: 100000,
      for: 'Both',
      trackItem: true,
      incomeAccount: await accountByNumber(fyo, '5111'),
      expenseAccount: await accountByNumber(fyo, '632'),
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Kho Chính' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'NCC Thử', role: 'Supplier' }).sync();
}

{
  const fyo = getTestFyo();
  test('Vietnam, new: 1561, 632 and 3389 under 338', async (t) => {
    await vietnam(fyo, 'Công ty TNHH Kho Mới');
    const s = await fyo.doc.getDoc('InventorySettings');
    t.deepEqual(
      [await numberOf(fyo, s.stockInHand), await numberOf(fyo, s.costOfGoodsSold), await numberOf(fyo, s.stockReceivedButNotBilled)],
      ['1561', '632', '3389'],
      'stock in hand 1561, cost of goods sold 632, received not yet invoiced 3389'
    );
    const acc = (await fyo.db.get('Account', String(s.stockReceivedButNotBilled), ['parentAccount', 'accountType', 'isGroup', 'rootType'])) as Any;
    t.deepEqual(
      [await numberOf(fyo, acc.parentAccount), acc.accountType, Boolean(acc.isGroup), acc.rootType],
      ['338', 'Stock Received But Not Billed', false, 'Liability'],
      '3389 is a leaf under 338, a liability, not a party account'
    );
  });

  test('Vietnam, new: a receipt open at the month end; B01a ties', async (t) => {
    await stockItem(fyo);
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', { party: 'NCC Thử', date: day('2026-03-10') });
    await pr.append('items', { item: 'Hàng Thử', location: 'Kho Chính', quantity: 5, rate: 100000 });
    await pr.sync();
    await pr.submit();
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['account', 'debit', 'credit', 'party'], filters: { referenceName: pr.name! } })) as Any[];
    t.deepEqual(
      (await Promise.all(rows.map(async (r) => [await numberOf(fyo, r.account), Number(r.debit), Number(r.credit)]))).sort(),
      [['1561', 500000, 0], ['3389', 0, 500000]],
      'the receipt: Nợ 1561 / Có 3389 500,000 (3389 is not a party account: B01a takes 338 by account)'
    );
    const b01 = (await invokeAgentTool(fyo, 'get_statutory_form', { form: 'VN-B01a-DNN', asOf: '2026-03-31' })).result as Any;
    const line = (code: string) => (b01.lines as Any[]).find((l) => l.code === code)?.amounts?.current ?? (b01.lines as Any[]).find((l) => l.code === code)?.amounts?.[0];
    t.equal(String(line('315')), '500000.00', 'B01a 315 (other payables) takes 3389');
    t.equal(String(line('200')), String(line('500')), `B01a 200 = 500 (${String(line('200'))})`);
    t.deepEqual(b01.leftOut, [], 'nothing left out');
  });

  test('cleanup 1', async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo();
  test('Vietnam, existing: a row-order 1562 corrected on open, with no stock posted', async (t) => {
    await vietnam(fyo, 'Công ty TNHH Kho Cũ');
    const s = await fyo.doc.getDoc('InventorySettings');
    await s.set('stockInHand', await accountByNumber(fyo, '1562'));
    await s.sync();
    const logged: string[] = [];
    await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
    const after = await fyo.doc.getDoc('InventorySettings');
    t.equal(await numberOf(fyo, after.stockInHand), '1561', 'corrected to 1561');
    t.ok(logged.some((m) => /stock in hand .*1562.* → .*1561/.test(m)), `logged: ${logged[0] ?? ''}`);
  });

  test('Vietnam, existing: with stock posted it is left alone, and fixed', async (t) => {
    await stockItem(fyo);
    const s = await fyo.doc.getDoc('InventorySettings');
    await s.set('stockInHand', await accountByNumber(fyo, '1562'));
    await s.sync();
    const mr = fyo.doc.getNewDoc('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-03-12') });
    await mr.append('items', { item: 'Hàng Thử', toLocation: 'Kho Chính', quantity: 1, rate: 100000 });
    await mr.sync();
    await mr.submit();
    const logged: string[] = [];
    await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
    const after = await fyo.doc.getDoc('InventorySettings');
    t.deepEqual([await numberOf(fyo, after.stockInHand), logged.length], ['1562', 0], 'stock posted: 1562 left alone, nothing logged');
    await after.set('stockInHand', await accountByNumber(fyo, '1561'));
    let msg = 'saved';
    try {
      await after.sync();
    } catch (e) {
      msg = String((e as Error).message);
    }
    t.ok(/stock in hand account .*cannot change/i.test(msg), `changing it now: refused (${msg.slice(0, 70)})`);
    await after.set('stockInHand', await accountByNumber(fyo, '1562'));
  });

  test('Vietnam, existing: a 3389 that is not for this is left alone', async (t) => {
    const s = await fyo.doc.getDoc('InventorySettings');
    const own = String(s.stockReceivedButNotBilled);
    const acc = await fyo.doc.getDoc('Account', own);
    await acc.setAndSync('accountType', null);
    await s.set('stockReceivedButNotBilled', null);
    await s.sync();
    await ensureChartInventoryDefaults(fyo, () => undefined);
    const after = await fyo.doc.getDoc('InventorySettings');
    t.notOk(after.stockReceivedButNotBilled, 'the setting stays empty');
    const pr = fyo.doc.getNewDoc('PurchaseReceipt', { party: 'NCC Thử', date: day('2026-03-20') });
    await pr.append('items', { item: 'Hàng Thử', location: 'Kho Chính', quantity: 1, rate: 100000 });
    let msg = 'posted';
    try {
      await pr.sync();
      await pr.submit();
    } catch (e) {
      msg = String((e as Error).message);
    }
    t.ok(/Stock Received But Not Billed/.test(msg), `a receipt is refused naming the setting (${msg.slice(0, 70)})`);
  });

  test('cleanup 2', async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo();
  test('United States (Standard chart): unchanged', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Tallow Stock Co', fiscalYearStart: '2026-01-01' });
    await setupInstance(':memory:', options, fyo);
    const s = await fyo.doc.getDoc('InventorySettings');
    t.deepEqual(
      [s.stockInHand, s.costOfGoodsSold, s.stockReceivedButNotBilled],
      ['Stock In Hand', 'Cost of Goods Sold', 'Stock Received But Not Billed'],
      'the Standard chart keeps its own'
    );
    t.notOk(await fyo.db.exists('Account', '3389 - Hàng đã nhận chưa có hóa đơn'), 'no Vietnam account added');
  });

  test('cleanup 3', async () => {
    await fyo.close();
  });
}
