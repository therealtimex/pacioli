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
 * - An imported chart holding 1561 as a group (lead core2-task r8 add):
 *   with one Stock leaf under it, a row-order 1562 is corrected to that leaf
 *   and logged; with two, or none, it is left and the reason logged; with
 *   stock posted it is left alone, silently. 632 as a group: the same.
 * - A setting that is itself the group (1561 made a group after it was set;
 *   verifier-2 r28): its one Stock account, here two levels down, is used
 *   and logged; with two it is left and logged on every open; with stock
 *   posted, logged as locked. Cost of goods sold the same, but never locked
 *   (r29): moved even after stock has posted. Any chart: a US company's
 *   "Stock In Hand" made a group is moved too.
 * - A United States company (Standard chart): unchanged.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { ensureChartInventoryDefaults } from 'models/inventory/stockAccounts';
import { stockValueTie } from 'models/inventory/stockReads';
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

/** Makes the chart's `number` a group with `leaves` under it (an import). */
async function asGroup(fyo: Fyo, number: string, rootType: string, leaves: [string, string | null][]) {
  const group = await accountByNumber(fyo, number);
  await fyo.db.update('Account', { name: group, isGroup: true });
  for (const [n, accountType] of leaves) {
    await fyo.doc
      .getNewDoc('Account', { name: `${n} Nhóm thử`, accountNumber: n, parentAccount: group, rootType, accountType, isGroup: false })
      .sync();
    // A new account takes its parent's type; an import may leave it untyped.
    if (!accountType) await fyo.db.update('Account', { name: `${n} Nhóm thử`, accountType: null });
  }
}

async function rowOrder1562(fyo: Fyo) {
  const s = await fyo.doc.getDoc('InventorySettings');
  await s.set('stockInHand', await accountByNumber(fyo, '1562'));
  await s.sync();
}

async function openAgain(fyo: Fyo) {
  const logged: string[] = [];
  await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
  const s = await fyo.doc.getDoc('InventorySettings');
  return { stockInHand: await numberOf(fyo, s.stockInHand), cogs: await numberOf(fyo, s.costOfGoodsSold), logged };
}

{
  const fyo = getTestFyo();
  test('1561 a group with one Stock leaf: a row-order 1562 goes to the leaf, logged', async (t) => {
    await vietnam(fyo, 'Công ty TNHH Nhóm Một');
    await asGroup(fyo, '1561', 'Asset', [['1561-01', 'Stock']]);
    await rowOrder1562(fyo);
    const r = await openAgain(fyo);
    t.equal(r.stockInHand, '1561-01', 'corrected to 1561-01');
    t.ok(r.logged.some((m) => /stock in hand .*1562.* → .*1561-01/.test(m)), `logged: ${r.logged.join(' | ')}`);
  });

  test('1561 a group with one Stock leaf, stock posted: 1562 left alone, nothing logged', async (t) => {
    await stockItem(fyo);
    await rowOrder1562(fyo);
    const mr = fyo.doc.getNewDoc('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-03-12') });
    await mr.append('items', { item: 'Hàng Thử', toLocation: 'Kho Chính', quantity: 1, rate: 100000 });
    await mr.sync();
    await mr.submit();
    const r = await openAgain(fyo);
    t.deepEqual([r.stockInHand, r.logged], ['1562', []], 'left alone');
  });

  test('cleanup 4', async () => {
    await fyo.close();
  });
}

for (const [label, leaves] of [
  ['two Stock leaves', [['1561-01', 'Stock'], ['1561-02', 'Stock']]],
  ['no Stock leaf', [['1561-09', null]]],
] as [string, [string, string | null][]][]) {
  const fyo = getTestFyo();
  test(`1561 a group with ${label}: a row-order 1562 is left, and why is logged`, async (t) => {
    await vietnam(fyo, `Công ty TNHH Nhóm ${leaves.length}`);
    await asGroup(fyo, '1561', 'Asset', leaves);
    await rowOrder1562(fyo);
    const r = await openAgain(fyo);
    const n = leaves.filter(([, type]) => type === 'Stock').length;
    t.equal(r.stockInHand, '1562', 'left as 1562');
    t.ok(
      r.logged.some((m) => new RegExp(`left as .*1562.*: 1561 is a group with ${n} Stock leaves; set stock in hand yourself`).test(m)),
      `logged: ${r.logged.join(' | ')}`
    );
    const again = await openAgain(fyo);
    t.equal(again.stockInHand, '1562', 'and on the next open');
     if (n === 2) {
      // Someone's own choice under the group is not a row-order pick.
      const st = await fyo.doc.getDoc('InventorySettings');
      await st.set('stockInHand', await accountByNumber(fyo, '1561-02'));
      await st.sync();
      const chosen = await openAgain(fyo);
      t.deepEqual([chosen.stockInHand, chosen.logged], ['1561-02', []], '1561-02 chosen: kept, nothing logged');
    }
  });

  test(`cleanup ${label}`, async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo();
  test('632 a group: one leaf is used; with two the setting stays empty, logged', async (t) => {
    await vietnam(fyo, 'Công ty TNHH Giá Vốn');
    await asGroup(fyo, '632', 'Expense', [['632-01', 'Cost of Goods Sold']]);
    const s = await fyo.doc.getDoc('InventorySettings');
    await s.set('costOfGoodsSold', null);
    await s.sync();
    const one = await openAgain(fyo);
    t.equal(one.cogs, '632-01', 'one leaf: 632-01');
    await fyo.doc
      .getNewDoc('Account', { name: '632-02 Nhóm thử', accountNumber: '632-02', parentAccount: await accountByNumber(fyo, '632'), rootType: 'Expense', accountType: 'Cost of Goods Sold', isGroup: false })
      .sync();
    const s2 = await fyo.doc.getDoc('InventorySettings');
    await s2.set('costOfGoodsSold', null);
    await s2.sync();
    const two = await openAgain(fyo);
    t.equal(two.cogs, '', 'two leaves: left empty');
    t.ok(two.logged.some((m) => /cost of goods sold left empty: 632 is a group with 2 Cost of Goods Sold leaves/.test(m)), `logged: ${two.logged.join(' | ')}`);
  });

  test('cleanup 632', async () => {
    await fyo.close();
  });
}

async function account(fyo: Fyo, n: string, parent: string, rootType: string, accountType: string | null, isGroup = false) {
  await fyo.doc
    .getNewDoc('Account', { name: `${n} Nhóm thử`, accountNumber: n, parentAccount: await accountByNumber(fyo, parent), rootType, accountType, isGroup })
    .sync();
}

async function settingIs(fyo: Fyo, field: string, number: string) {
  const s = await fyo.doc.getDoc('InventorySettings');
  await s.set(field, await accountByNumber(fyo, number));
  await s.sync();
}

{
  const fyo = getTestFyo();
  test('stock in hand is the group 1561 itself; its one Stock account two levels down is used', async (t) => {
    await vietnam(fyo, 'Công ty TNHH Nhóm Gốc');
    // An import after setup: 1561 (the setting) becomes a group, with
    // 1561-0 (a group) and 1561-01 (Stock) under it.
    await fyo.db.update('Account', { name: await accountByNumber(fyo, '1561'), isGroup: true });
    await account(fyo, '1561-0', '1561', 'Asset', null, true);
    await account(fyo, '1561-01', '1561-0', 'Asset', 'Stock');
    t.equal(await numberOf(fyo, (await fyo.doc.getDoc('InventorySettings')).stockInHand), '1561', 'the setting is the group');
    const r = await openAgain(fyo);
    t.equal(r.stockInHand, '1561-01', 'corrected to 1561-01 (under 1561-0)');
    t.ok(r.logged.some((m) => /stock in hand .*1561.* → .*1561-01.*is a group/.test(m)), `logged: ${r.logged.join(' | ')}`);
    t.deepEqual((await openAgain(fyo)).logged, [], 'reopened: nothing logged');
  });

  test('the group with two Stock accounts: left, logged once per change of state (lead r9 item 2)', async (t) => {
    await account(fyo, '1561-02', '1561-0', 'Asset', 'Stock');
    await settingIs(fyo, 'stockInHand', '1561');
    const first = await openAgain(fyo);
    t.equal(first.stockInHand, '1561', 'left as 1561');
    t.ok(first.logged.some((m) => /stock in hand is the group .*1561.*\(2 Stock accounts under it\); set it to one of its accounts/.test(m)), `open 1: ${first.logged.join(' | ')}`);
    t.deepEqual((await openAgain(fyo)).logged, [], 'open 2: nothing logged (no change of state)');
    await account(fyo, '1561-03', '1561-0', 'Asset', 'Stock');
    const third = await openAgain(fyo);
    t.ok(third.logged.some((m) => /\(3 Stock accounts under it\)/.test(m)), `a third account: logged again: ${third.logged.join(' | ')}`);
    const read = (await invokeAgentTool(fyo, 'get_inventory_settings', {})).result as Any;
    t.deepEqual(
      read.groupSettings.map((n: Any) => [n.field, n.state, n.accounts.length]),
      [['stockInHand', 'choose', 3]],
      'the settings read shows it'
    );
  });

  test('the group with stock posted to it (a legacy entry): left, logged as locked once', async (t) => {
    await stockItem(fyo);
    // Posted while 1561 was a leaf (a group refuses postings now), then
    // made a group again: the legacy company.
    const g = await accountByNumber(fyo, '1561');
    await fyo.db.update('Account', { name: g, isGroup: false });
    const mr = fyo.doc.getNewDoc('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-03-12') });
    await mr.append('items', { item: 'Hàng Thử', toLocation: 'Kho Chính', quantity: 1, rate: 100000 });
    await mr.sync();
    await mr.submit();
    await fyo.db.update('Account', { name: g, isGroup: true });
    const r = await openAgain(fyo);
    t.equal(r.stockInHand, '1561', 'left as 1561');
    t.ok(r.logged.some((m) => /stock in hand is the group .*1561.*stock has posted to it; it is locked/.test(m)), `logged: ${r.logged.join(' | ')}`);
    t.deepEqual((await openAgain(fyo)).logged, [], 'reopened: nothing logged');
    const read = (await invokeAgentTool(fyo, 'get_inventory_settings', {})).result as Any;
    t.deepEqual(
      read.groupSettings.map((n: Any) => [n.field, n.state]),
      [['stockInHand', 'locked']],
      'the settings read: locked'
    );
  });

  test('locked: an explicit change to an account under the group is allowed; the tie reads the same (lead r9 item 2)', async (t) => {
    const tieBefore = await stockValueTie(fyo, '2026-03-31');
    t.ok(tieBefore.ties, `ties before: ${tieBefore.ledger.float}`);
    const refused = async (number: string) => {
      const s = await fyo.doc.getDoc('InventorySettings');
      await s.set('stockInHand', await accountByNumber(fyo, number));
      let error = '';
      try {
        await s.sync();
      } catch (e) {
        error = String((e as Error).message);
      }
      fyo.doc.removeFromCache('InventorySettings', 'InventorySettings');
      return error;
    };
    t.ok(/cannot change .* once stock has been posted/.test(await refused('1562')), '1562 (outside the group): refused');
    t.ok(/cannot change .* once stock has been posted/.test(await refused('1561-0')), '1561-0 (a group under it): refused');
    await settingIs(fyo, 'stockInHand', '1561-02');
    const stored = (await fyo.db.getAllRaw('SingleValue', { fields: ['value'], filters: { parent: 'InventorySettings', fieldname: 'stockInHand' } })) as Any[];
    t.deepEqual(await Promise.all(stored.map((r) => numberOf(fyo, r.value))), ['1561-02'], '1561-02 (under the group): stored');
    const tieAfter = await stockValueTie(fyo, '2026-03-31');
    t.deepEqual(
      [tieAfter.ties, tieAfter.ledger.float, tieAfter.stockValue.float],
      [tieBefore.ties, tieBefore.ledger.float, tieBefore.stockValue.float],
      'the tie reads the same'
    );
    const r = await openAgain(fyo);
    t.deepEqual([r.stockInHand, r.logged], ['1561-02', []], 'open: kept, nothing logged');
    const read = (await invokeAgentTool(fyo, 'get_inventory_settings', {})).result as Any;
    t.deepEqual(read.groupSettings, [], 'the settings read: none');
    t.ok(/cannot change .* once stock has been posted/.test(await refused('1561-01')), 'from a leaf to another: still refused');
  });

  test('cost of goods sold made a group after stock has posted: still moved to its one account (verifier-2 r29, V4)', async (t) => {
    await fyo.db.update('Account', { name: await accountByNumber(fyo, '632'), isGroup: true });
    await account(fyo, '632-01', '632', 'Expense', 'Cost of Goods Sold');
    const r = await openAgain(fyo);
    t.equal(r.cogs, '632-01', 'moved to 632-01: only stock in hand is locked');
    t.ok(r.logged.some((m) => /cost of goods sold .*632.* → .*632-01/.test(m)), `logged: ${r.logged.join(' | ')}`);
    t.notOk(r.logged.some((m) => /cost of goods sold .*locked/.test(m)), 'not called locked');
  });

  test('cleanup group setting', async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo();
  test('cost of goods sold is the group 632 itself: its one account is used', async (t) => {
    await vietnam(fyo, 'Công ty TNHH Giá Vốn Gốc');
    await fyo.db.update('Account', { name: await accountByNumber(fyo, '632'), isGroup: true });
    await account(fyo, '632-01', '632', 'Expense', 'Cost of Goods Sold');
    t.equal(await numberOf(fyo, (await fyo.doc.getDoc('InventorySettings')).costOfGoodsSold), '632', 'the setting is the group');
    const r = await openAgain(fyo);
    t.equal(r.cogs, '632-01', 'corrected to 632-01');
    t.ok(r.logged.some((m) => /cost of goods sold .*632.* → .*632-01/.test(m)), `logged: ${r.logged.join(' | ')}`);
  });

  test('cleanup group cogs', async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo();
  test('any chart: a US company whose stock in hand became a group (verifier-2 r29, U1)', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Tallow Group Co', fiscalYearStart: '2026-01-01' });
    await setupInstance(':memory:', options, fyo);
    await fyo.db.update('Account', { name: 'Stock In Hand', isGroup: true });
    await fyo.doc
      .getNewDoc('Account', { name: 'Stock North', parentAccount: 'Stock In Hand', rootType: 'Asset', accountType: 'Stock', isGroup: false })
      .sync();
    const logged: string[] = [];
    await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
    const s = await fyo.doc.getDoc('InventorySettings');
    t.equal(s.stockInHand, 'Stock North', 'moved to Stock North');
    // Stored, not only in the cached document (verifier-2 r30).
    const stored = (await fyo.db.getAllRaw('SingleValue', { fields: ['value'], filters: { parent: 'InventorySettings', fieldname: 'stockInHand' } })) as Any[];
    t.deepEqual(stored.map((r) => r.value), ['Stock North'], 'stored: Stock North');
    t.ok(logged.some((m) => /stock in hand Stock In Hand → Stock North/.test(m)), `logged: ${logged.join(' | ')}`);
    await fyo.doc.getNewDoc('Item', { name: 'Tallow Gear', rate: 10, for: 'Both', trackItem: true }).sync();
    await fyo.doc.getNewDoc('Location', { name: 'North' }).sync();
    const mr = fyo.doc.getNewDoc('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-03-12') });
    await mr.append('items', { item: 'Tallow Gear', toLocation: 'North', quantity: 1, rate: 10 });
    await mr.sync();
    await mr.submit();
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['account', 'debit'], filters: { referenceName: mr.name! } })) as Any[];
    t.deepEqual(rows.filter((r) => Number(r.debit) > 0).map((r) => r.account), ['Stock North'], 'a receipt posts Dr Stock North, not the group');
  });

  test('cleanup US group', async () => {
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
