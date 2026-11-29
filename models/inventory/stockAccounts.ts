/**
 * Pacioli (#18, lead core2-task r7 item 3): the default accounts a material
 * receipt and a material issue post against (InventorySettings
 * stockReceiptAdjustment / stockIssueAdjustment), unless a line names its
 * own.
 *
 * - Vietnam (TT133, TT200): receipt → 3381 (Tài sản thừa chờ giải quyết),
 *   issue → 1381 (Tài sản thiếu chờ xử lý).
 * - Otherwise: the chart's Stock Adjustment account (type Stock Adjustment)
 *   for both.
 *
 * Set when a company is created and, for an existing company, when it is
 * opened, only where the setting is empty and the account exists.
 */
import type { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';

const SETTINGS = [
  { setting: 'stockReceiptAdjustment', number: '3381' },
  { setting: 'stockIssueAdjustment', number: '1381' },
] as const;

async function leaf(
  fyo: Fyo,
  filters: Record<string, string | boolean>
): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { ...filters, isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return rows[0]?.name ?? null;
}

export async function ensureStockAdjustmentDefaults(fyo: Fyo): Promise<void> {
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  let changed = false;
  for (const { setting, number } of SETTINGS) {
    if (settings[setting]) {
      continue;
    }
    const account =
      (await leaf(fyo, { accountNumber: number })) ??
      (await leaf(fyo, { accountType: 'Stock Adjustment' }));
    if (account) {
      await settings.set(setting, account);
      changed = true;
    }
  }
  if (changed) {
    await settings.sync();
  }
}

/**
 * Pacioli (#18, lead core2-task r8): a chart names its inventory accounts
 * explicitly, not by the first leaf of a type (Frappe Books' setup took the
 * first account of type Stock; the Vietnam chart types 1561, 1562 and 1567
 * as Stock, and a company got 1562 "Chi phí thu mua hàng hóa").
 *
 * - Vietnam (TT133): stock in hand 1561 "Giá mua hàng hóa", cost of goods
 *   sold 632, goods received not yet invoiced 3389 "Hàng đã nhận chưa có
 *   hóa đơn" (a non-party leaf under 338, created where 338 is a group and
 *   no other 3389 exists; B01a puts it on 315 "Phải trả khác"). A company
 *   that books provisional receipts to 331 per supplier can set that
 *   itself.
 * - Guatemala: stock in hand 1.7.2 "Mercadería (Mercancías)" (the first
 *   Stock leaf is 1.5.2.1, a biological asset).
 *
 * New companies get them at setup. An existing company gets them on open:
 * an empty setting is filled; a stock in hand that the row-order rule
 * picked (another Stock leaf of the same chart) is corrected, logged, only
 * while no stock has posted. Once stock has posted, stock in hand is fixed
 * (InventorySettings refuses a change, like the valuation method).
 */
interface ChartDefaults {
  /** The chart is recognised by these account numbers existing. */
  marker: string[];
  stockInHand?: string;
  costOfGoodsSold?: string;
  receivedNotBilled?: {
    number: string;
    name: string;
    parent: string;
  };
}

const CHART_DEFAULTS: ChartDefaults[] = [
  {
    marker: ['1561', '1562', '632'],
    stockInHand: '1561',
    costOfGoodsSold: '632',
    receivedNotBilled: {
      number: '3389',
      name: 'Hàng đã nhận chưa có hóa đơn',
      parent: '338',
    },
  },
  { marker: ['1.7.2', '1.5.2.1'], stockInHand: '1.7.2' },
];

type AccountRow = {
  name: string;
  accountNumber?: string | null;
  accountType?: string | null;
  isGroup?: unknown;
};

export async function ensureChartInventoryDefaults(
  fyo: Fyo,
  // eslint-disable-next-line no-console
  log: (message: string) => void = (m) => console.info(`[pacioli] ${m}`)
): Promise<void> {
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as AccountRow[];
  const byNumber = new Map(
    accounts
      .filter((a) => a.accountNumber)
      .map((a) => [String(a.accountNumber), a])
  );
  const chart = CHART_DEFAULTS.find((c) =>
    c.marker.every((n) => byNumber.has(n))
  );
  if (!chart) {
    return;
  }
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  const stockPosted = (await fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0;
  let changed = false;

  if (chart.stockInHand) {
    const target = byNumber.get(chart.stockInHand);
    const current = accounts.find((a) => a.name === settings.stockInHand);
    const rowOrderPick =
      current &&
      current.name !== target?.name &&
      current.accountType === 'Stock' &&
      !current.isGroup;
    if (
      target &&
      !target.isGroup &&
      (!settings.stockInHand || (rowOrderPick && !stockPosted))
    ) {
      if (settings.stockInHand) {
        log(
          `Inventory Settings: stock in hand ${String(
            settings.stockInHand
          )} → ${target.name} (the chart's goods account; no stock posted yet)`
        );
      }
      await settings.set('stockInHand', target.name);
      changed = true;
    }
  }

  if (chart.costOfGoodsSold && !settings.costOfGoodsSold) {
    const target = byNumber.get(chart.costOfGoodsSold);
    if (target && !target.isGroup) {
      await settings.set('costOfGoodsSold', target.name);
      changed = true;
    }
  }

  const rnb = chart.receivedNotBilled;
  if (rnb && !settings.stockReceivedButNotBilled) {
    let account = byNumber.get(rnb.number);
    if (!account) {
      const parent = byNumber.get(rnb.parent);
      if (parent?.isGroup) {
        const created = await createSubAccount(fyo, {
          parent: rnb.parent,
          code: rnb.number,
          name: rnb.name,
        });
        const doc = await fyo.doc.getDoc(ModelNameEnum.Account, created.name);
        await doc.setAndSync('accountType', 'Stock Received But Not Billed');
        account = {
          name: created.name,
          accountType: 'Stock Received But Not Billed',
        };
        log(
          `Inventory Settings: goods received not yet invoiced → ${created.name} (created under ${rnb.parent})`
        );
      }
    }
    // Only an account made for it: another 3389 is left alone.
    if (account && account.accountType === 'Stock Received But Not Billed') {
      await settings.set('stockReceivedButNotBilled', account.name);
      changed = true;
    }
  }

  if (changed) {
    await settings.sync();
  }
}
