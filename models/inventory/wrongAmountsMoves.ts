/** The stock movements, with the account of each, for wrongAmountsWalk.ts. */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { ValuedEntry } from './valuation';
import { near } from './wrongAmountsParts';

interface Movement {
  type: string;
  /** By stock entry: the account its line posted to. */
  accounts: Map<string, string>;
}

/** The movements among `entries`, with the account of each issue or receipt. */
export async function movementsOf(
  fyo: Fyo,
  entries: ValuedEntry[]
): Promise<Map<string, Movement>> {
  const mine = entries.filter(
    (e) => e.quantity && e.referenceType === ModelNameEnum.StockMovement
  );
  const names = [...new Set(mine.map((e) => e.referenceName))];
  const out = new Map<string, Movement>();
  if (!names.length) return out;
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
    fields: ['name', 'movementType'],
    filters: { name: ['in', names] },
  })) as { name: string; movementType: string }[];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
    fields: [
      'parent',
      'item',
      'account',
      'quantity',
      'batch',
      'fromLocation',
      'toLocation',
    ],
    filters: { parent: ['in', names] },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, string | null>[];
  const posted = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'account'],
    filters: {
      referenceType: ModelNameEnum.StockMovement,
      referenceName: ['in', names],
      reverted: false,
    },
  })) as { referenceName: string; account: string }[];
  const settings = fyo.singles.InventorySettings;
  for (const h of heads) {
    const lines = rows
      .filter((r) => r.parent === h.name)
      .map((r) => ({ ...r, left: Number(r.quantity ?? 0) }));
    // A line without its own account took the setting's of its day.
    const byDefault = posted.find(
      (p) =>
        p.referenceName === h.name &&
        p.account !== settings?.stockInHand &&
        !lines.some((r) => (r as Record<string, unknown>).account === p.account)
    )?.account;
    const accounts = new Map<string, string>();
    // The entries come in the order of the lines.
    for (const e of mine.filter((x) => x.referenceName === h.name)) {
      const side = e.quantity < 0 ? 'fromLocation' : 'toLocation';
      const line = lines.find((l) => {
        const r = l as Record<string, unknown>;
        return (
          l.left > 1e-9 &&
          r.item === e.item &&
          r[side] === e.location &&
          (r.batch || '') === e.batch
        );
      }) as (Record<string, unknown> & { left: number }) | undefined;
      if (line) line.left = near(line.left - Math.abs(e.quantity));
      const account = (line?.account as string) || byDefault;
      if (account) accounts.set(e.name, account);
    }
    out.set(h.name, { type: h.movementType, accounts });
  }
  return out;
}
