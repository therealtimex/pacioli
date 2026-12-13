/**
 * Units of measure and an item's conversions (#17, v0.3).
 *
 * Every item has a stock unit (`Item.unit`, fixed once the item exists) and
 * may have conversions (`Item.uomConversions`): 1 Box = 12 Unit is the row
 * { uom: "Box", conversionFactor: 12 } on an item whose stock unit is Unit.
 * Units and conversions are master data: changing them posts nothing and
 * needs no approval.
 *
 * A draft line may give a `unit`: its `quantity` and `rate` are then in
 * that unit ("2 Box at 120.00 a Box"). The core keeps a line in the stock
 * unit (InvoiceItem: `quantity` and `rate` per stock unit, with
 * `transferUnit`, `transferQuantity` and `unitConversionFactor` beside
 * them), so the draft tools store quantity × factor and rate ÷ factor, and
 * check the stored amount is rate × quantity as stated, rounded to the
 * minor unit.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { FieldIssue, validationError } from '../errors';
import { conflict, loadDoc, loadRaw } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

export const UOM = 'UOM';

/** A line's unit: the stock unit (factor 1) or one of the item's. */
export interface LineUnit {
  unit: string;
  stockUnit: string;
  factor: number;
}

/**
 * The factor from `unit` to the item's stock unit, or null when the item
 * has no conversion to it. `unit` undefined means the stock unit.
 */
export async function lineUnitFor(
  fyo: Fyo,
  item: string,
  unit: string | undefined
): Promise<LineUnit | null> {
  const raw = await loadRaw(fyo, 'Item', item);
  const stockUnit = (raw?.unit as string) || 'Unit';
  if (unit === undefined || unit === stockUnit) {
    return { unit: stockUnit, stockUnit, factor: 1 };
  }
  const rows = (await fyo.db.getAllRaw('UOMConversionItem', {
    fields: ['uom', 'conversionFactor'],
    filters: { parent: item, uom: unit },
  })) as { uom: string; conversionFactor: number }[];
  const factor = Number(rows[0]?.conversionFactor ?? 0);
  return factor > 0 ? { unit, stockUnit, factor } : null;
}

export async function isWholeUnit(fyo: Fyo, unit: string): Promise<boolean> {
  const raw = await loadRaw(fyo, UOM, unit);
  return Boolean(raw?.isWhole);
}

const createUnitInput = s.object({
  ...writeFields,
  name: s.string({ max: 100, description: 'Unit name, e.g. "Box".' }),
  whole: s.boolean(
    'true: quantities in this unit are whole numbers (Box, Unit); false: they may be fractions (Kg, Hour).'
  ),
});

export const createUnitTool: WriteTool = {
  name: 'create_unit',
  kind: 'write',
  description:
    'Create a unit of measure (Box, Pack, Litre). Master data: posts nothing. Whole units take whole quantities only. Then give an item conversions to it with set_item_units.',
  input: createUnitInput,
  async run(ctx, input: InferShape<typeof createUnitInput.shape>, call) {
    const { fyo } = ctx;
    const out = { name: input.name, whole: input.whole };
    if (call.reference && (await loadRaw(fyo, UOM, call.reference.name))) {
      return { result: out, reference: call.reference };
    }
    if (await fyo.db.exists(UOM, input.name)) {
      throw conflict(`Unit "${input.name}" already exists`, { field: 'name' });
    }
    const doc = fyo.doc.getNewDoc(UOM, {
      name: input.name,
      isWhole: input.whole,
    });
    await call.attach(UOM, input.name);
    await doc.sync();
    return { result: out, reference: { schemaName: UOM, name: input.name } };
  },
};

export const listUnitsTool: ReadTool = {
  name: 'list_units',
  kind: 'read',
  description:
    'The units of measure, by name, and whether each takes whole quantities only; and every item conversion (item, its stock unit, the other unit, factor).',
  input: s.object({}),
  async run(ctx) {
    const rows = (await ctx.fyo.db.getAllRaw(UOM, {
      fields: ['name', 'isWhole', 'uneceCode'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string; isWhole: unknown; uneceCode?: string }[];
    const conversions = (await ctx.fyo.db.getAllRaw('UOMConversionItem', {
      fields: ['parent', 'uom', 'conversionFactor'],
      orderBy: 'parent',
      order: 'asc',
    })) as { parent: string; uom: string; conversionFactor: number }[];
    const items = [];
    for (const c of conversions) {
      const item = await loadRaw(ctx.fyo, 'Item', c.parent);
      items.push({
        item: c.parent,
        stockUnit: (item?.unit as string) || 'Unit',
        unit: c.uom,
        factor: Number(c.conversionFactor),
      });
    }
    return {
      count: rows.length,
      units: rows.map((r) => ({
        name: r.name,
        whole: Boolean(r.isWhole),
        uneceCode: r.uneceCode || null,
      })),
      conversions: items,
    };
  },
};

function itemUnits(doc: Doc) {
  return {
    item: doc.name as string,
    stockUnit: (doc.unit as string) || 'Unit',
    conversions: ((doc.uomConversions as Doc[]) ?? []).map((r) => ({
      unit: r.uom as string,
      factor: Number(r.conversionFactor),
    })),
  };
}

const setInput = s.object({
  ...writeFields,
  item: s.string({ max: 200, description: 'Item name.' }),
  conversions: s.array(
    s.object({
      unit: s.string({ max: 100, description: 'Another unit, e.g. "Box".' }),
      factor: s.quantity(
        'How many stock units one of it holds, > 0: 12 for a Box of 12 Unit.'
      ),
    }),
    {
      max: 50,
      description:
        "The item's conversions, all of them: this replaces the list. [] removes them all.",
    }
  ),
});

export const setItemUnitsTool: WriteTool = {
  name: 'set_item_units',
  kind: 'write',
  description:
    "Set an item's unit conversions: how many of its stock unit one of another unit holds (Box = 12 Unit). Replaces the item's list. Master data: posts nothing, and drafts already made keep their quantities. Draft lines can then give `unit`. The stock unit itself is fixed when the item is created (create_item `unit`).",
  input: setInput,
  async run(ctx, input: InferShape<typeof setInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, 'Item', input.item, 'item');
    const before = itemUnits(doc);
    const issues: FieldIssue[] = [];
    const seen = new Set<string>();
    for (const [i, c] of input.conversions.entries()) {
      const at = `conversions[${i}]`;
      if (!(await fyo.db.exists(UOM, c.unit))) {
        issues.push({
          field: `${at}.unit`,
          message: `Unit "${c.unit}" does not exist; create it with create_unit`,
        });
      } else if (c.unit === before.stockUnit) {
        issues.push({
          field: `${at}.unit`,
          message: `"${c.unit}" is the item's stock unit; its factor is always 1`,
        });
      }
      if (seen.has(c.unit)) {
        issues.push({
          field: `${at}.unit`,
          message: `Unit "${c.unit}" appears more than once`,
        });
      }
      seen.add(c.unit);
      if (
        (await isWholeUnit(fyo, before.stockUnit)) &&
        !Number.isInteger(c.factor)
      ) {
        issues.push({
          field: `${at}.factor`,
          message: `The stock unit ${before.stockUnit} is whole: one ${c.unit} must hold a whole number of them`,
        });
      }
    }
    if (issues.length) throw validationError(issues);

    for (
      let i = ((doc.uomConversions as Doc[]) ?? []).length - 1;
      i >= 0;
      i--
    ) {
      await doc.remove('uomConversions', i);
    }
    for (const c of input.conversions) {
      await doc.append('uomConversions', {
        uom: c.unit,
        conversionFactor: c.factor,
      });
    }
    await call.attach('Item', input.item);
    await doc.sync();
    const after = itemUnits(await loadDoc(fyo, 'Item', input.item, 'item'));
    return {
      result: { ...after, before: before.conversions },
      reference: { schemaName: 'Item', name: input.item },
    };
  },
};

const getInput = s.object({
  item: s.string({ max: 200, description: 'Item name.' }),
});

export const getItemUnitsTool: ReadTool = {
  name: 'get_item_units',
  kind: 'read',
  description:
    "An item's stock unit and its conversions (unit, factor: how many stock units one holds). A draft line may give any of these units.",
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    return itemUnits(await loadDoc(ctx.fyo, 'Item', input.item, 'item'));
  },
};
