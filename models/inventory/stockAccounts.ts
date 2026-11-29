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
