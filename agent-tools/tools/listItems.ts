/**
 * Issue 471: every item and service with its own price, as it is stored. No
 * other tool lists them, so a price that was entered wrong stayed unread.
 */
import type { Fyo } from 'fyo';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const FOR = ['Sales', 'Purchases', 'Both'] as const;
const input = s.object({
  item: s.optional(s.string({ max: 200, description: 'Only this item.' })),
  for: s.optional(
    s.enum(FOR, 'Only items that are for this, as the item has it.')
  ),
  after: s.optional(
    s.string({
      max: 200,
      description: 'The next page: the last name of the page before.',
    })
  ),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 200.' })),
});

type Row = Record<string, string | number | boolean | null>;

export async function itemsOf(fyo: Fyo, args: InferShape<typeof input.shape>) {
  const rows = (await fyo.db.getAllRaw('Item', {
    fields: [
      ...['name', 'itemType', 'for', 'unit', 'rate', 'tax'],
      ...['trackItem', 'hasBatch', 'modified'],
    ],
    filters: {
      ...(args.item ? { name: args.item } : {}),
      ...(args.for ? { for: args.for } : {}),
    },
  })) as Row[];
  // In one order wherever it runs: by code unit, as `after` is compared.
  const all = rows.sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1));
  const { after } = args;
  const left = after ? all.filter((r) => String(r.name) > after) : all;
  const page = left.slice(0, args.limit ?? 200);
  return {
    count: all.length,
    items: page.map((r) => {
      const rate = fyo.pesa(String(r.rate ?? 0));
      return {
        name: r.name,
        itemType: r.itemType,
        for: r.for,
        unit: r.unit || 'Unit',
        // As create_item answers: null for none.
        rate: rate.isZero() ? null : moneyToString(rate),
        tax: r.tax || null,
        trackItem: Boolean(r.trackItem),
        hasBatch: Boolean(r.hasBatch),
        modified: r.modified,
      };
    }),
    ...(left.length > page.length
      ? { more: left.length - page.length, after: page[page.length - 1].name }
      : {}),
  };
}

export const listItemsTool: ReadTool = {
  name: 'list_items',
  kind: 'read',
  description:
    "Every item and service, by name: its type, what it is for, its stock unit, its own price (`rate`, a decimal string as stored, null for none; set by create_item and update_item), its tax, `trackItem` (a stock item), `hasBatch`, and `modified`: when any field of it last changed, NOT when its price did, which Pacioli doesn't keep. Prices on price lists: get_price_list. `count`: all that match. `more` and `after` when there are others: call again with that `after`.",
  input,
  async run(ctx, args: InferShape<typeof input.shape>) {
    return itemsOf(ctx.fyo, args);
  },
};
