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
  parentAccount?: string | null;
};

/**
 * Pacioli (#18, lead core2-task r8 add): the chart's account for `number`.
 * An imported chart often holds it as a group (1561 with 1561-01…): then
 * its one non-group descendant of `type` is used, and with none or several
 * nothing is (`why` says so; the caller logs it and leaves the setting).
 */
function chartAccount(
  accounts: AccountRow[],
  byNumber: Map<string, AccountRow>,
  number: string,
  type: string
): { account?: AccountRow; group?: AccountRow; why?: string } {
  const account = byNumber.get(number);
  if (!account || !account.isGroup) {
    return { account };
  }
  const leaves = leavesOf(accounts, account.name, type);
  if (leaves.length === 1) {
    return { account: leaves[0], group: account };
  }
  return {
    group: account,
    why: `${number} is a group with ${leaves.length} ${type} leaves`,
  };
}

/** The non-group accounts of `type` under `group`, at any depth. */
function leavesOf(
  accounts: AccountRow[],
  group: string,
  type: string
): AccountRow[] {
  const under = new Set<string>([group]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const a of accounts) {
      if (a.parentAccount && under.has(a.parentAccount) && !under.has(a.name)) {
        under.add(a.name);
        grew = true;
      }
    }
  }
  return accounts.filter(
    (a) => under.has(a.name) && !a.isGroup && a.accountType === type
  );
}

/**
 * Pacioli (#18, verifier-2 r28, r29): a setting that is itself a group
 * (1561 made a group by an import after it was set) would post into the
 * group. Unless `locked` (stock in hand once stock has posted), its one
 * `type` account under it is used, logged; otherwise every open logs it.
 */
function groupSetting(
  accounts: AccountRow[],
  current: AccountRow,
  type: string,
  label: string,
  locked: boolean,
  log: (message: string) => void
): AccountRow | undefined {
  const leaves = leavesOf(accounts, current.name, type);
  if (locked) {
    log(
      `Inventory Settings: ${label} is the group ${current.name}, and stock has posted to it; it is locked now, so correcting it is a decision for whoever keeps these books`
    );
    return undefined;
  }
  if (leaves.length === 1) {
    log(
      `Inventory Settings: ${label} ${current.name} → ${leaves[0].name} (${current.name} is a group; its one ${type} account)`
    );
    return leaves[0];
  }
  log(
    `Inventory Settings: ${label} is the group ${current.name} (${leaves.length} ${type} accounts under it); set it to one of its accounts`
  );
  return undefined;
}

function isUnder(
  accounts: AccountRow[],
  name: string | undefined,
  group: string
): boolean {
  for (let a = accounts.find((x) => x.name === name); a?.parentAccount; ) {
    if (a.parentAccount === group) return true;
    const parent = a.parentAccount;
    a = accounts.find((x) => x.name === parent);
  }
  return false;
}

export async function ensureChartInventoryDefaults(
  fyo: Fyo,
  // eslint-disable-next-line no-console
  log: (message: string) => void = (m) => console.info(`[pacioli] ${m}`)
): Promise<void> {
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'accountType',
      'isGroup',
      'parentAccount',
    ],
  })) as AccountRow[];
  const byNumber = new Map(
    accounts
      .filter((a) => a.accountNumber)
      .map((a) => [String(a.accountNumber), a])
  );
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  const stockPosted = (await fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0;
  let changed = false;

  // Any chart (verifier-2 r29): a setting that is itself a group. Stock in
  // hand is locked once stock has posted (InventorySettings); cost of goods
  // sold is not.
  for (const [field, type, label, locked] of [
    ['stockInHand', 'Stock', 'stock in hand', stockPosted],
    ['costOfGoodsSold', 'Cost of Goods Sold', 'cost of goods sold', false],
  ] as const) {
    const current = accounts.find((a) => a.name === settings[field]);
    if (!current?.isGroup) {
      continue;
    }
    const leaf = groupSetting(accounts, current, type, label, locked, log);
    if (leaf) {
      await settings.set(field, leaf.name);
      changed = true;
    }
  }

  const chart = CHART_DEFAULTS.find((c) =>
    c.marker.every((n) => byNumber.has(n))
  );
  if (!chart) {
    if (changed) {
      await settings.sync();
    }
    return;
  }

  if (chart.stockInHand) {
    const {
      account: target,
      group,
      why,
    } = chartAccount(accounts, byNumber, chart.stockInHand, 'Stock');
    const current = accounts.find((a) => a.name === settings.stockInHand);
    const rowOrderPick =
      current &&
      current.name !== target?.name &&
      current.accountType === 'Stock' &&
      !current.isGroup &&
      !(group && isUnder(accounts, current.name, group.name));
    const due =
      !current?.isGroup &&
      (!settings.stockInHand || (rowOrderPick && !stockPosted));
    if (why && due) {
      log(
        `Inventory Settings: stock in hand ${
          settings.stockInHand
            ? `left as ${String(settings.stockInHand)}`
            : 'left empty'
        }: ${why}; set stock in hand yourself`
      );
    }
    if (target && !target.isGroup && due) {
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
    const { account: target, why } = chartAccount(
      accounts,
      byNumber,
      chart.costOfGoodsSold,
      'Cost of Goods Sold'
    );
    if (why) {
      log(
        `Inventory Settings: cost of goods sold left empty: ${why}; set cost of goods sold yourself`
      );
    }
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
