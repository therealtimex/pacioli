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

/**
 * Pacioli (#1, lead core2-task r10 item 3): at setup, a chart's own goods
 * adjustment account before the first leaf of the type. France: 6037
 * "Variation des stocks de marchandises", which pairs with stock in hand
 * 371 (goods); the first by name is 6031 (raw materials). A pack copy
 * without it falls back to that. New companies only.
 */
const SETUP_ADJUSTMENT = ['6037-Variation des stocks de marchandises'];

export async function ensureStockAdjustmentDefaults(
  fyo: Fyo,
  options: { atSetup?: boolean } = {}
): Promise<void> {
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  let preferred: string | null = null;
  if (options.atSetup) {
    for (const name of SETUP_ADJUSTMENT) {
      preferred ??= await leaf(fyo, {
        name,
        accountType: 'Stock Adjustment',
      });
    }
  }
  let changed = false;
  for (const { setting, number } of SETTINGS) {
    if (settings[setting]) {
      continue;
    }
    const account =
      (await leaf(fyo, { accountNumber: number })) ??
      preferred ??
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
  /**
   * The chart is recognised by these accounts existing, by number or, for a
   * pack without numbers (fr, nl, ni, ae, ca), by name. The other fields
   * name accounts the same way.
   */
  marker: string[];
  /**
   * The pack has no clear stock in hand or cost of goods sold (ca: its
   * Stock and COGS accounts are a manufacturer's: work in progress, direct
   * labour): a new company leaves both empty, so stock documents are
   * refused naming the setting until someone chooses (lead r9 item 3).
   */
  clearAtSetup?: boolean;
  /**
   * Applied when a company is set up, never on open (lead r9: the packs
   * named in #1 change new companies only).
   */
  setupOnly?: boolean;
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
  // Pacioli (#1, lead r9 item 3): packs whose first account of a type is
  // not the goods account. France: 371 stocks of goods (not 38, goods in
  // transit) and 6071 purchases of goods (not 6068, other supplies).
  {
    marker: [
      '371-Marchandises (ou groupe) A',
      '6071-Marchandises (ou groupe) A',
      '6068-Autres matières et fournitures',
    ],
    setupOnly: true,
    stockInHand: '371-Marchandises (ou groupe) A',
    costOfGoodsSold: '6071-Marchandises (ou groupe) A',
  },
  // Netherlands: Goederen 1 (trade goods; "inventaris" is fixtures) and the
  // cost of trade goods sold (not of raw materials).
  {
    marker: [
      'Goederen 1',
      'Kostprijs omzet handelsgoederen',
      'Kostprijs omzet grondstoffen',
    ],
    setupOnly: true,
    stockInHand: 'Goederen 1',
    costOfGoodsSold: 'Kostprijs omzet handelsgoederen',
  },
  // Nicaragua: the cost of goods (not the loss on sale of fixed assets).
  {
    marker: ['Costo de Bienes', 'Pérdida en Venta de Activo Fijo'],
    setupOnly: true,
    costOfGoodsSold: 'Costo de Bienes',
  },
  // Singapore (issue 243): Cost of Goods Sold as before Cost of Sales was
  // typed cost of goods sold too.
  {
    marker: ['Cost of Goods Sold', 'Cost of Sales', 'Expenses-Direct'],
    setupOnly: true,
    costOfGoodsSold: 'Cost of Goods Sold',
  },
  // Hungary (issue 243): 811 as before 814 and 832 were typed cost of
  // goods sold too. An accountant may prefer 814, the purchase value of
  // goods sold, for a trading company.
  {
    marker: [
      '811. Belföldi értékesítés elszámolt közvetlen önköltsége',
      '814. Eladott áruk beszerzési értéke',
    ],
    setupOnly: true,
    costOfGoodsSold: '811. Belföldi értékesítés elszámolt közvetlen önköltsége',
  },
  // U.A.E.: the cost of goods sold in trading (not inter-company sales).
  {
    marker: ['Cost of Goods Sold in Trading', 'Cost Of Goods Sold I/C Sales'],
    setupOnly: true,
    costOfGoodsSold: 'Cost of Goods Sold in Trading',
  },
  // Canada (provinces francophones): no clear choice.
  {
    marker: [
      'Travaux en cours',
      'Stock de produits fini',
      'Main-d’œuvre directe',
    ],
    setupOnly: true,
    clearAtSetup: true,
  },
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
/** A stock in hand or cost of goods sold setting that is a group. */
export interface GroupSettingNotice {
  field: 'stockInHand' | 'costOfGoodsSold';
  /** The group the setting names. */
  account: string;
  /**
   * `locked`: stock in hand, and stock has posted (only an explicit change
   * to an account under the group is allowed); `choose`: none or several
   * accounts of the type under it; `moves`: its one account is used on the
   * next open.
   */
  state: 'locked' | 'choose' | 'moves';
  /** The non-group accounts of the setting's type under the group. */
  accounts: string[];
  message: string;
}

const GROUP_SETTINGS = [
  ['stockInHand', 'Stock', 'stock in hand'],
  ['costOfGoodsSold', 'Cost of Goods Sold', 'cost of goods sold'],
] as const;

/**
 * The settings that are groups, and what happens to them. Stock in hand is
 * locked once stock has posted (InventorySettings); cost of goods sold is
 * not.
 */
function groupNotices(
  accounts: AccountRow[],
  values: Record<string, unknown>,
  stockPosted: boolean
): GroupSettingNotice[] {
  const notices: GroupSettingNotice[] = [];
  for (const [field, type, label] of GROUP_SETTINGS) {
    const current = accounts.find((a) => a.name === values[field]);
    if (!current?.isGroup) {
      continue;
    }
    const leaves = leavesOf(accounts, current.name, type).map((a) => a.name);
    const locked = field === 'stockInHand' && stockPosted;
    const state = locked ? 'locked' : leaves.length === 1 ? 'moves' : 'choose';
    const message =
      state === 'locked'
        ? `Inventory Settings: ${label} is the group ${current.name}, and stock has posted to it; it is locked, so it isn't moved for you: set it to one of the ${leaves.length} ${type} accounts under it yourself (the only change allowed now)`
        : state === 'moves'
        ? `Inventory Settings: ${label} is the group ${current.name}; its one ${type} account ${leaves[0]} is used on the next open`
        : `Inventory Settings: ${label} is the group ${current.name} (${leaves.length} ${type} accounts under it); set it to one of its accounts`;
    notices.push({
      field,
      account: current.name,
      state,
      accounts: leaves,
      message,
    });
  }
  return notices;
}

/**
 * Pacioli (lead core2-task r9 item 2): the group settings as they stand, for
 * the settings read (get_inventory_settings). Read-only.
 */
export async function inventorySettingsNotices(
  fyo: Fyo
): Promise<GroupSettingNotice[]> {
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'isGroup', 'parentAccount'],
  })) as AccountRow[];
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  const stockPosted = (await fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0;
  return groupNotices(
    accounts,
    {
      stockInHand: settings.stockInHand,
      costOfGoodsSold: settings.costOfGoodsSold,
    },
    stockPosted
  );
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
  log: (message: string) => void = (m) => console.info(`[pacioli] ${m}`),
  /** At setup the chart's accounts replace the first-of-type picks. */
  options: { atSetup?: boolean } = {}
): Promise<void> {
  const atSetup = !!options.atSetup;
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'accountType',
      'isGroup',
      'parentAccount',
    ],
  })) as AccountRow[];
  // By name, and by number where accounts have one (a number wins).
  const byNumber = new Map<string, AccountRow>([
    ...accounts.map((a) => [a.name, a] as [string, AccountRow]),
    ...accounts
      .filter((a) => a.accountNumber)
      .map((a) => [String(a.accountNumber), a] as [string, AccountRow]),
  ]);
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  const stockPosted = (await fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0;
  let changed = false;

  // Any chart (verifier-2 r29): a setting that is itself a group, with one
  // account of its type under it, is moved to it (stock in hand only before
  // stock has posted). What is left is logged once per change of state
  // (lead r9 item 2), and shown by inventorySettingsNotices.
  for (const notice of groupNotices(accounts, settings, stockPosted)) {
    if (notice.state === 'moves') {
      const label = GROUP_SETTINGS.find(([f]) => f === notice.field)![2];
      const type = GROUP_SETTINGS.find(([f]) => f === notice.field)![1];
      log(
        `Inventory Settings: ${label} ${notice.account} → ${notice.accounts[0]} (${notice.account} is a group; its one ${type} account)`
      );
      await settings.set(notice.field, notice.accounts[0]);
      changed = true;
    }
  }
  const left = groupNotices(accounts, settings, stockPosted);
  const state = left.map((n) => n.message).join('\n');
  if (state !== String(settings.stockAccountNotice ?? '')) {
    left.forEach((n) => log(n.message));
    await settings.set('stockAccountNotice', state || null);
    if (state) {
      changed = true;
    } else {
      // A null isn't written to a single's stored value on sync.
      await fyo.db.delete(
        ModelNameEnum.InventorySettings,
        'stockAccountNotice'
      );
    }
  }

  const chart = CHART_DEFAULTS.find((c) =>
    c.marker.every((n) => byNumber.has(n))
  );
  if (!chart || (chart.setupOnly && !atSetup)) {
    if (changed) {
      await settings.sync();
    }
    return;
  }

  if (atSetup && chart.clearAtSetup) {
    for (const field of ['stockInHand', 'costOfGoodsSold'] as const) {
      if (settings[field]) {
        await settings.set(field, null);
        // A null isn't written to a single's stored value on sync, so the
        // stored row goes too (verifier-2 r30: the stored value, not the
        // cached document).
        await fyo.db.delete(ModelNameEnum.InventorySettings, field);
      }
    }
    log(
      'Inventory Settings: stock in hand and cost of goods sold left empty: this chart has no clear goods accounts; set them yourself'
    );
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
      (!settings.stockInHand || ((atSetup || rowOrderPick) && !stockPosted));
    if (why && due) {
      log(
        `Inventory Settings: stock in hand ${
          settings.stockInHand
            ? `left as ${String(settings.stockInHand)}`
            : 'left empty'
        }: ${why}; set stock in hand yourself`
      );
    }
    // Only an account of the type (an existing company's pack may not type
    // it: fr 371 is typed Stock for new companies only).
    if (
      target &&
      !target.isGroup &&
      target.accountType === 'Stock' &&
      target.name !== settings.stockInHand &&
      due
    ) {
      if (settings.stockInHand && !atSetup) {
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

  if (chart.costOfGoodsSold && (atSetup || !settings.costOfGoodsSold)) {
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
    if (
      target &&
      !target.isGroup &&
      target.accountType === 'Cost of Goods Sold' &&
      target.name !== settings.costOfGoodsSold
    ) {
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
