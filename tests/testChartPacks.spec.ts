/**
 * Pacioli (#1, lead core2-task queued and r9 item 3): every shipped chart
 * pack sets up a company, so a pack that can't fails the suite.
 *
 * - Netherlands: the default bank name "Bank" is the pack's own group (with
 *   RABO Bank under it). Setup deleted it to make the bank account, which
 *   failed; an existing account is never deleted now, and the bank account
 *   takes the next free name ("Bank 2").
 * - The packs' accounts whose type didn't fit their root, corrected for new
 *   companies (existing ones are never changed).
 * - Each pack's inventory accounts: the chart's goods accounts where its
 *   meaning is clear, else empty (ca).
 *
 * All company names are made up (shared rule 9).
 */
import { accountTypeMismatches } from 'agent-tools/accountTypeRoots';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import {
  ensureChartInventoryDefaults,
  ensureStockAdjustmentDefaults,
} from 'models/inventory/stockAccounts';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { Fyo } from 'fyo';
import { getCountryInfo } from 'utils/misc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function company(fyo: Fyo, chartOfAccounts: string) {
  // #110: a pack's chart (its own file by pack id, e.g. vn-tt99) belongs to
  // its country, and setup refuses it for another; set it up there.
  const coa = getCOAList().find((c) => c.name === chartOfAccounts);
  const country = coa?.pack
    ? Object.keys(getCountryInfo()).find(
        (name) => getCountryInfo()[name]?.code === coa.countryCode
      )
    : undefined;
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Pack Test Co',
    chartOfAccounts,
    fiscalYearStart: '2026-01-01',
    ...(country ? { country } : {}),
  } as never);
  await setupInstance(':memory:', options, fyo);
}

const stored = async (fyo: Fyo, fieldname: string) =>
  (
    (await fyo.db.getAllRaw('SingleValue', {
      fields: ['value'],
      filters: { parent: 'InventorySettings', fieldname },
    })) as Any[]
  )[0]?.value ?? null;

const account = async (fyo: Fyo, name: string) =>
  (await fyo.db.get('Account', name, [
    'rootType',
    'accountType',
    'isGroup',
    'parentAccount',
  ])) as Any;

/** Stock in hand and cost of goods sold a new company gets, per pack. */
const INVENTORY: Record<string, [string | null, string | null]> = {
  'Standard Chart of Accounts': ['Stock In Hand', 'Cost of Goods Sold'],
  'France - Plan Comptable General': [
    '371-Marchandises (ou groupe) A',
    '6071-Marchandises (ou groupe) A',
  ],
  'Canada - Plan comptable pour les provinces francophones': [null, null],
  'Netherlands - Grootboekschema': [
    'Goederen 1',
    'Kostprijs omzet handelsgoederen',
  ],
  'Nicaragua - Catalogo de Cuentas': ['Todos los Almacenes', 'Costo de Bienes'],
  'U.A.E - Chart of Accounts': [
    'Stock in Hand',
    'Cost of Goods Sold in Trading',
  ],
  'Guatemala - Cuentas': ['Mercadería (Mercancías) - 1.7.2', 'Costo de Ventas'],
  'Vietnam - Hệ thống tài khoản TT133': [
    '1561 - Giá mua hàng hóa',
    '632 - Giá vốn hàng bán',
  ],
  // #110: the same accounts on the Circular 99 chart.
  'Vietnam - Hệ thống tài khoản TT99': [
    '1561 - Giá mua hàng hóa',
    '632 - Giá vốn hàng bán',
  ],
};

/**
 * A set-up company's accounts whose type doesn't fit their root
 * (agent-tools/accountTypeRoots.ts). Before the correction: ae 4, gt 25,
 * id 3, ni 4; nl didn't set up. Left: none (see below).
 */
// lead (core2 r9 follow-up): Stock Adjustment is allowed under Asset too
// (a contra-inventory account), so the three packs that keep it inside
// inventory (ae "Handling Difference in Inventory", gt "Merma o Ajuste de
// Inventario - 1.7.9.1", ni "Ajuste de Inventarios") list none either.
const MISMATCHES: Record<string, string[]> = {};

/** Accounts the packs typed against their root, as corrected: [root, type]. */
const CORRECTED: Record<string, [string, string, string | null][]> = {
  'Netherlands - Grootboekschema': [
    ['Kapitaal', 'Equity', 'Equity'],
    ['Overige reserves', 'Equity', 'Equity'],
    ['Pensioenverplichtingen', 'Liability', null],
    ['Crediteuren', 'Liability', 'Payable'],
    [
      'Stock Recieved niet gefactureerd',
      'Liability',
      'Stock Received But Not Billed',
    ],
    ['Afschrijving Kantine-inventaris', 'Asset', 'Accumulated Depreciation'],
    ['Aanschafwaarde Kantine-inventaris', 'Asset', 'Fixed Asset'],
    ['Goederen 1', 'Asset', 'Stock'],
  ],
  'U.A.E - Chart of Accounts': [
    ['Income Tax', 'Expense', null],
    ['Zakat', 'Expense', null],
  ],
  'Indonesia - Chart of Accounts': [
    ['HPP Pembelian - 4210.000', 'Expense', 'Cost of Goods Sold'],
    ['Dp Penjualan - 2121.001', 'Liability', null],
    ['Biaya Yang Akan di Bayar - Freight - 2132.001', 'Liability', null],
  ],
  'Nicaragua - Catalogo de Cuentas': [
    ['Depresiacion Acumulada', 'Asset', 'Accumulated Depreciation'],
    ['Gastos Pre Operativos', 'Asset', null],
    ['Gastos de Consitucion', 'Asset', null],
  ],
  'Guatemala - Cuentas': [
    ['Activos Financieros - 1.4', 'Asset', null],
    ['Seguro Pagado Anticipadamente - 1.6.1.0', 'Asset', null],
    [
      'Provisión por Riesgo de Crédito (agregado) (Contra-activo) - 1.4.5',
      'Asset',
      null,
    ],
  ],
  'France - Plan Comptable General': [
    ['371-Marchandises (ou groupe) A', 'Asset', 'Stock'],
  ],
};

for (const { name: chart } of getCOAList()) {
  test(`pack: ${chart}`, async (t) => {
    const fyo = getTestFyo();
    let error = '';
    try {
      await company(fyo, chart);
    } catch (e) {
      error = String((e as Error).message);
    }
    t.equal(error, '', 'sets up');
    if (!error) {
      const banks = (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Bank', isGroup: false },
      })) as Any[];
      t.ok(banks.length > 0, `a bank account (${banks.length})`);
      if (INVENTORY[chart]) {
        // Stored, and in the cached document (a null isn't written on sync).
        const s = await fyo.doc.getDoc('InventorySettings');
        const cached = [s.stockInHand ?? null, s.costOfGoodsSold ?? null];
        t.deepEqual(
          [
            await stored(fyo, 'stockInHand'),
            await stored(fyo, 'costOfGoodsSold'),
            cached,
          ],
          [...INVENTORY[chart], INVENTORY[chart]],
          'stock in hand, cost of goods sold: stored and cached'
        );
      }
      const untrimmed = (
        (await fyo.db.getAllRaw('Account', { fields: ['name'] })) as Any[]
      )
        .map((a) => String(a.name))
        .filter((n) => n !== n.trim());
      t.deepEqual(
        untrimmed,
        [],
        'no account name with leading or trailing whitespace'
      );
      const mismatched = (await accountTypeMismatches(fyo)).map((m) => m.name);
      t.deepEqual(
        mismatched,
        MISMATCHES[chart] ?? [],
        `type against root: ${mismatched.length}`
      );
      for (const [name, root, type] of CORRECTED[chart] ?? []) {
        const a = await account(fyo, name);
        t.deepEqual(
          [a?.rootType, a?.accountType || null],
          [root, type],
          `${name}: ${root}, ${type ?? 'no type'}`
        );
      }
    }
    await fyo.close();
  });
}

test('Netherlands: the pack\'s "Bank" group is kept; the bank account is "Bank 2" under it', async (t) => {
  const fyo = getTestFyo();
  try {
    await company(fyo, 'Netherlands - Grootboekschema');
    const group = await account(fyo, 'Bank');
    const own = await account(fyo, 'Bank 2');
    t.deepEqual(
      [
        Boolean(group.isGroup),
        Boolean(own.isGroup),
        own.parentAccount,
        own.accountType,
      ],
      [true, false, 'Bank', 'Bank'],
      '"Bank" a group, "Bank 2" a bank account under it'
    );
    t.ok(await fyo.db.exists('Account', 'RABO Bank'), 'RABO Bank kept');
  } catch (e) {
    t.fail(String((e as Error).message));
  } finally {
    await fyo.close();
  }
});

test('France, an existing company (371 not typed Stock, 38 and 6068 picked): left as it is', async (t) => {
  const fyo = getTestFyo();
  await company(fyo, 'France - Plan Comptable General');
  // As a company set up before the pack typed 371 and named the accounts.
  await fyo.db.update('Account', {
    name: '371-Marchandises (ou groupe) A',
    accountType: null,
  });
  const s = await fyo.doc.getDoc('InventorySettings');
  const transit =
    "38-Stocks en voie d'acheminement, mis en dépôt ou donnés en consignation (en cas d'inventaire permanent en comptabilité générale)";
  await s.set('stockInHand', transit);
  await s.set('costOfGoodsSold', '6068-Autres matières et fournitures');
  await s.sync();
  const logged: string[] = [];
  await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
  const after = await fyo.doc.getDoc('InventorySettings');
  t.deepEqual(
    [after.stockInHand, after.costOfGoodsSold, logged],
    [transit, '6068-Autres matières et fournitures', []],
    'unchanged, nothing logged'
  );
  await fyo.close();
});

test('France: the stock adjustment defaults are 6037 (goods), not 6031 (raw materials); an existing company keeps its own', async (t) => {
  const fyo = getTestFyo();
  await company(fyo, 'France - Plan Comptable General');
  const goods = '6037-Variation des stocks de marchandises';
  t.deepEqual(
    [
      await stored(fyo, 'stockReceiptAdjustment'),
      await stored(fyo, 'stockIssueAdjustment'),
    ],
    [goods, goods],
    'receipt and issue: 6037'
  );
  // An existing company with 6031 (set up before), opened: kept.
  const raw =
    '6031-Variation des stocks de matières premières (et fournitures)';
  const s = await fyo.doc.getDoc('InventorySettings');
  await s.set('stockReceiptAdjustment', raw);
  await s.set('stockIssueAdjustment', raw);
  await s.sync();
  await ensureStockAdjustmentDefaults(fyo);
  t.deepEqual(
    [
      await stored(fyo, 'stockReceiptAdjustment'),
      await stored(fyo, 'stockIssueAdjustment'),
    ],
    [raw, raw],
    'an existing company keeps 6031 on open'
  );
  await fyo.close();
});

test('a pack copy without 6037 falls back to the first adjustment leaf (6031)', async (t) => {
  const fyo = getTestFyo();
  await company(fyo, 'France - Plan Comptable General');
  await fyo.db.update('Account', {
    name: '6037-Variation des stocks de marchandises',
    accountType: null,
  });
  await fyo.db.delete('InventorySettings', 'stockReceiptAdjustment');
  await fyo.db.delete('InventorySettings', 'stockIssueAdjustment');
  fyo.doc.removeFromCache('InventorySettings', 'InventorySettings');
  await ensureStockAdjustmentDefaults(fyo, { atSetup: true });
  const raw =
    '6031-Variation des stocks de matières premières (et fournitures)';
  t.deepEqual(
    [
      await stored(fyo, 'stockReceiptAdjustment'),
      await stored(fyo, 'stockIssueAdjustment'),
    ],
    [raw, raw],
    '6031'
  );
  await fyo.close();
});

test('U.A.E., an existing company with no cost of goods sold: not filled on open', async (t) => {
  const fyo = getTestFyo();
  await company(fyo, 'U.A.E - Chart of Accounts');
  // As a company whose setting was never filled (no stored row).
  await fyo.db.delete('InventorySettings', 'costOfGoodsSold');
  fyo.doc.removeFromCache('InventorySettings', 'InventorySettings');
  t.equal(
    (await fyo.doc.getDoc('InventorySettings')).costOfGoodsSold ?? null,
    null,
    'empty to begin with'
  );
  const logged: string[] = [];
  await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
  t.deepEqual(
    [await stored(fyo, 'costOfGoodsSold'), logged],
    [null, []],
    'still empty, nothing logged'
  );
  await fyo.close();
});

test('France, a company set up with the corrected pack that chose 38 since: kept on open', async (t) => {
  const fyo = getTestFyo();
  await company(fyo, 'France - Plan Comptable General');
  const s = await fyo.doc.getDoc('InventorySettings');
  const transit =
    "38-Stocks en voie d'acheminement, mis en dépôt ou donnés en consignation (en cas d'inventaire permanent en comptabilité générale)";
  await s.set('stockInHand', transit);
  await s.sync();
  const logged: string[] = [];
  await ensureChartInventoryDefaults(fyo, (m) => logged.push(m));
  const after = await fyo.doc.getDoc('InventorySettings');
  t.deepEqual(
    [after.stockInHand, logged],
    [transit, []],
    'kept, nothing logged'
  );
  await fyo.close();
});
