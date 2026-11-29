/**
 * Price lists (#14, v0.3).
 *
 * A price list holds a rate per item and unit, for selling, buying or both
 * (Frappe Books' PriceList with its PriceListItem rows). It is master data,
 * like an item: creating or changing one posts nothing and needs no
 * approval; each change is an agent write with its reason.
 *
 * A draft invoice or quote that names a `priceList` takes a line's rate
 * from it when the line gives none. The draft tools look the rate up
 * themselves (priceListRateFor, the core's rule in
 * models/helpers.ts getItemRateFromPriceList: same item, same unit) and set
 * it on the line, so the stored rate is the one the result reports. The
 * item master price is still never applied: a line with no rate whose item
 * the list does not price is refused.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { FieldIssue, validationError } from '../errors';
import { conflict, loadDoc, loadRaw } from '../helpers';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

export const PRICE_LIST = 'PriceList';
export const PRICE_SIDES = ['Sales', 'Purchases', 'Both'] as const;
type PriceSide = typeof PRICE_SIDES[number];

/** The unit a line is priced in: the item's own unit (#17 adds others). */
export async function itemUnit(fyo: Fyo, item: string): Promise<string> {
  const raw = await loadRaw(fyo, 'Item', item);
  return (raw?.unit as string) || 'Unit';
}

function sideOf(list: Record<string, unknown>): PriceSide {
  const sales = Boolean(list.isSales);
  const purchase = Boolean(list.isPurchase);
  return sales && purchase ? 'Both' : purchase ? 'Purchases' : 'Sales';
}

/**
 * Checks that `name` can price a document of `side`: it exists, is
 * enabled, and is for that side. Returns the issue, or null.
 */
export async function priceListIssue(
  fyo: Fyo,
  name: string,
  side: 'Sales' | 'Purchases',
  field = 'priceList'
): Promise<FieldIssue | null> {
  const list = await loadRaw(fyo, PRICE_LIST, name);
  if (!list) {
    return {
      field,
      message: `Price list "${name}" does not exist; see list_price_lists`,
    };
  }
  if (!list.isEnabled) {
    return { field, message: `Price list "${name}" is disabled` };
  }
  const listSide = sideOf(list);
  if (listSide !== 'Both' && listSide !== side) {
    return {
      field,
      message: `Price list "${name}" is for ${listSide}; this document needs one for ${side}`,
    };
  }
  return null;
}

/** The list's rate for `item` in `unit`, or null when it has none. */
export async function priceListRateFor(
  fyo: Fyo,
  priceList: string,
  item: string,
  unit: string
): Promise<Money | null> {
  const rows = (await fyo.db.getAllRaw('PriceListItem', {
    fields: ['item', 'unit', 'rate'],
    filters: { parent: priceList, item },
  })) as { item: string; unit: string | null; rate: string }[];
  const row = rows.find((r) => (r.unit || 'Unit') === unit);
  return row ? fyo.pesa(row.rate) : null;
}

const priceSpec = s.object({
  item: s.string({ max: 200, description: 'Item name (see create_item).' }),
  rate: s.money({
    description:
      'Rate per unit before tax in company currency, e.g. "450.00". Not negative.',
  }),
  unit: s.optional(
    s.string({
      max: 200,
      description: "Unit the rate is for. Defaults to the item's unit.",
    })
  ),
});

type PriceInput = { item: string; rate: string; unit?: string };

function serializePriceList(doc: Doc) {
  return {
    name: doc.name as string,
    for: sideOf(doc as unknown as Record<string, unknown>),
    enabled: Boolean(doc.isEnabled),
    prices: ((doc.priceListItem as Doc[]) ?? []).map((row) => ({
      item: row.item as string,
      unit: (row.unit as string) || 'Unit',
      rate: moneyToString(row.rate),
    })),
  };
}

/** Checks prices against the list's side and fills in each unit. */
async function checkPrices(
  fyo: Fyo,
  side: PriceSide,
  prices: PriceInput[],
  path: string
): Promise<Required<PriceInput>[]> {
  const issues: FieldIssue[] = [];
  const out: Required<PriceInput>[] = [];
  const seen = new Set<string>();
  for (const [i, p] of prices.entries()) {
    const at = `${path}[${i}]`;
    const item = await loadRaw(fyo, 'Item', p.item);
    if (!item) {
      issues.push({
        field: `${at}.item`,
        message: `Item "${p.item}" does not exist; create it with create_item`,
      });
      continue;
    }
    const itemFor = item.for as string;
    const fits =
      itemFor === 'Both' ||
      side === 'Both' ||
      (side === 'Sales' && itemFor === 'Sales') ||
      (side === 'Purchases' && itemFor === 'Purchases');
    if (!fits) {
      issues.push({
        field: `${at}.item`,
        message: `Item "${p.item}" is for ${itemFor}; a price list for ${side} cannot price it`,
      });
    }
    const unit = p.unit ?? ((item.unit as string) || 'Unit');
    if (p.unit && !(await fyo.db.exists('UOM', p.unit))) {
      issues.push({
        field: `${at}.unit`,
        message: `Unit "${p.unit}" does not exist`,
      });
    }
    const key = `${p.item}\u0000${unit}`;
    if (seen.has(key)) {
      issues.push({
        field: `${at}.item`,
        message: `Item "${p.item}" in unit ${unit} appears more than once`,
      });
    }
    seen.add(key);
    out.push({ item: p.item, rate: p.rate, unit });
  }
  if (issues.length) throw validationError(issues);
  return out;
}

const sideFlags = (side: PriceSide) => ({
  isSales: side !== 'Purchases',
  isPurchase: side !== 'Sales',
});

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'Price list name, e.g. "Retail 2026".',
  }),
  for: s.enum(PRICE_SIDES, 'Sales, Purchases or Both.'),
  prices: s.array(priceSpec, { min: 0, max: 2000 }),
});

export const createPriceListTool: WriteTool = {
  name: 'create_price_list',
  kind: 'write',
  description:
    "Create a price list for Sales, Purchases or Both, with a rate per item (and unit, by default the item's). Master data: posts nothing. A draft invoice or quote that names it takes a line's rate from it when the line gives none.",
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference &&
      (await loadRaw(fyo, PRICE_LIST, call.reference.name))
    ) {
      const doc = await loadDoc(fyo, PRICE_LIST, call.reference.name, 'name');
      return {
        result: serializePriceList(doc),
        reference: call.reference,
      };
    }
    if (await fyo.db.exists(PRICE_LIST, input.name)) {
      throw conflict(`Price list "${input.name}" already exists`, {
        field: 'name',
      });
    }
    const prices = await checkPrices(fyo, input.for, input.prices, 'prices');
    const doc = fyo.doc.getNewDoc(PRICE_LIST, {
      name: input.name,
      isEnabled: true,
      ...sideFlags(input.for),
    });
    for (const p of prices) {
      await doc.append('priceListItem', {
        item: p.item,
        unit: p.unit,
        rate: fyo.pesa(p.rate),
      });
    }
    await call.attach(PRICE_LIST, input.name);
    await doc.sync();
    const saved = await loadDoc(fyo, PRICE_LIST, input.name, 'name');
    return {
      result: serializePriceList(saved),
      reference: { schemaName: PRICE_LIST, name: input.name },
    };
  },
};

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'Price list name.' }),
  enabled: s.optional(
    s.boolean('false disables it: drafts can no longer name it.')
  ),
  for: s.optional(s.enum(PRICE_SIDES, 'Sales, Purchases or Both.')),
  setPrices: s.optional(
    s.array(priceSpec, {
      max: 2000,
      description:
        'Rates to add, or to replace for the same item and unit. Others stay.',
    })
  ),
  removePrices: s.optional(
    s.array(
      s.object({
        item: s.string({ max: 200 }),
        unit: s.optional(s.string({ max: 200 })),
      }),
      {
        max: 2000,
        description: "Rates to remove (item, and unit by default the item's).",
      }
    )
  ),
});

export const updatePriceListTool: WriteTool = {
  name: 'update_price_list',
  kind: 'write',
  description:
    'Change a price list: enable or disable it, change what it is for, add or replace rates (setPrices), remove rates (removePrices). Master data: posts nothing, and drafts already made keep the rates they were given. The result lists the rates before and after, and `warnings` (for example when the list changes side while it holds rates).',
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, PRICE_LIST, input.name, 'name');
    const before = serializePriceList(doc);
    const side = input.for ?? before.for;
    // #14 (verifier-2 r21): a list turned to the other side keeps its rates,
    // which then price the other side's drafts. Say so.
    const warnings: string[] = [];
    if (input.for && input.for !== before.for && before.prices.length) {
      warnings.push(
        `Price list "${input.name}" is now for ${input.for} (it was for ${
          before.for
        }); its ${before.prices.length} rate(s) now price ${
          input.for === 'Both'
            ? 'sales and purchase'
            : input.for === 'Sales'
            ? 'sales'
            : 'purchase'
        } drafts.`
      );
    }

    const rows = (doc.priceListItem as Doc[]) ?? [];
    const removeIssues: FieldIssue[] = [];
    for (const [i, r] of (input.removePrices ?? []).entries()) {
      const unit = r.unit ?? (await itemUnit(fyo, r.item));
      const idx = rows.findIndex(
        (row) =>
          row.item === r.item && ((row.unit as string) || 'Unit') === unit
      );
      if (idx === -1) {
        removeIssues.push({
          field: `removePrices[${i}]`,
          message: `The list has no rate for "${r.item}" in unit ${unit}`,
        });
        continue;
      }
      await doc.remove('priceListItem', idx);
    }
    if (removeIssues.length) throw validationError(removeIssues);

    const set = await checkPrices(
      fyo,
      side,
      input.setPrices ?? [],
      'setPrices'
    );
    for (const p of set) {
      const row = ((doc.priceListItem as Doc[]) ?? []).find(
        (r) => r.item === p.item && ((r.unit as string) || 'Unit') === p.unit
      );
      if (row) await row.set('rate', fyo.pesa(p.rate));
      else
        await doc.append('priceListItem', {
          item: p.item,
          unit: p.unit,
          rate: fyo.pesa(p.rate),
        });
    }

    // What it is for must still fit every rate it keeps.
    if (input.for) {
      await checkPrices(
        fyo,
        side,
        ((doc.priceListItem as Doc[]) ?? []).map((r) => ({
          item: r.item as string,
          rate: moneyToString(r.rate),
          unit: (r.unit as string) || 'Unit',
        })),
        'for'
      );
      await doc.setMultiple(sideFlags(side));
    }
    if (input.enabled !== undefined) await doc.set('isEnabled', input.enabled);

    await call.attach(PRICE_LIST, input.name);
    await doc.sync();
    const after = serializePriceList(
      await loadDoc(fyo, PRICE_LIST, input.name, 'name')
    );
    return {
      result: { ...after, before, warnings },
      reference: { schemaName: PRICE_LIST, name: input.name },
    };
  },
};

const getInput = s.object({
  name: s.string({ max: 140, description: 'Price list name.' }),
});

export const getPriceListTool: ReadTool = {
  name: 'get_price_list',
  kind: 'read',
  description:
    'One price list: what it is for (Sales, Purchases, Both), whether it is enabled, and its rates by item and unit.',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    return serializePriceList(
      await loadDoc(ctx.fyo, PRICE_LIST, input.name, 'name')
    );
  },
};

const listInput = s.object({
  for: s.optional(
    s.enum(['Sales', 'Purchases'] as const, 'Only lists usable for this side.')
  ),
  includeDisabled: s.optional(s.boolean('Default false.')),
});

export const listPriceListsTool: ReadTool = {
  name: 'list_price_lists',
  kind: 'read',
  description:
    'The price lists, by name: what each is for, whether it is enabled, and how many rates it has. Filter by `for` (Sales or Purchases: lists for that side or Both).',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const rows = (await ctx.fyo.db.getAllRaw(PRICE_LIST, {
      fields: ['name', 'isEnabled', 'isSales', 'isPurchase'],
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[];
    const lists = [];
    for (const r of rows) {
      const side = sideOf(r);
      if (!r.isEnabled && !input.includeDisabled) continue;
      if (input.for && side !== 'Both' && side !== input.for) continue;
      const prices = (await ctx.fyo.db.getAllRaw('PriceListItem', {
        fields: ['name'],
        filters: { parent: r.name as string },
      })) as unknown[];
      lists.push({
        name: r.name as string,
        for: side,
        enabled: Boolean(r.isEnabled),
        prices: prices.length,
      });
    }
    return { count: lists.length, priceLists: lists };
  },
};
