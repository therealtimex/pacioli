/**
 * #20, the agent side of models/inventory/traceReads.ts: where each batch
 * and serial number is, as at a date; and the batch and serial numbers on a
 * stock document's lines, checked by field before the core sees them.
 *
 * The core (models/inventory/helpers.ts) requires a batch on a batched
 * item's line and refuses one on any other; creates a new batch named on a
 * line coming in; needs one serial number per unit of a serialised item;
 * creates incoming serial numbers at submit; and refuses a receipt of a
 * serial number that is not Inactive or a shipment of one that is not
 * Active. The tools add, each on its own path:
 * - the settings: a batch or serial number while Inventory Settings has
 *   them off;
 * - a batch of another item, and a batch going out that does not exist or
 *   has too little at that location as at the document's date (summed over
 *   the document's lines);
 * - a serial number given twice in one document;
 * - a serial number coming in that is already in stock (any document type,
 *   not only a purchase receipt);
 * - a serial number going out that the ledger does not have at the line's
 *   location as at the document's date.
 */
import { Fyo } from 'fyo';
import { isShort, shortBy, Total } from 'models/inventory/quantities';
import { stockQuantityAround } from 'models/inventory/valuation';
import {
  BatchWhere,
  SerialWhere,
  batchWhere,
  batchesOf,
  serialWhere,
  serialsOf,
} from 'models/inventory/traceReads';
import { FieldIssue, fieldError } from '../errors';
import { loadRaw } from '../helpers';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import type { StockContent, StockLine } from './stock';

/** Where a line's stock goes: out of one location, into another, or both. */
function sidesOf(
  content: StockContent,
  line: StockLine
): { out: string | null; in: string | null } {
  switch (content.schemaName) {
    case 'PurchaseReceipt':
      return { out: null, in: line.location ?? null };
    case 'Shipment':
      return { out: line.location ?? null, in: null };
    default:
      return {
        out: line.fromLocation ?? null,
        in: line.toLocation ?? null,
      };
  }
}

const stockQuantity = (line: StockLine) =>
  line.conversion ? line.quantity * line.conversion.factor : line.quantity;

/** The batch and serial-number issues of a stock document's lines. */
export async function traceIssues(
  fyo: Fyo,
  content: StockContent
): Promise<FieldIssue[]> {
  const issues: FieldIssue[] = [];
  const settings = fyo.singles.InventorySettings;
  const batchesOn = Boolean(settings?.enableBatches);
  const serialsOn = Boolean(settings?.enableSerialNumber);
  // Batch quantities going out, per batch and location, and the first
  // line asking for each (the path an issue is reported on).
  // lead (r53 n1): every line going out, by item, location and batch (a
  // batched item) or item and location, checked against later entries too.
  // Issue 194: in line order, with what the document's own lines bring in:
  // `quantity` is the most it takes at once, `change` what it leaves.
  const goingOut = new Map<
    string,
    {
      item: string;
      location: string;
      batch: string | null;
      quantity: number;
      change: Total;
      path: string;
    }
  >();
  const seenSerials = new Map<string, string>();

  for (const [i, line] of content.items.entries()) {
    const path = `items[${i}]`;
    const item = await loadRaw(fyo, 'Item', line.item);
    if (!item) continue;
    const sides = sidesOf(content, line);
    if (!item.hasSerialNumber) {
      const b = item.hasBatch && line.batch ? line.batch : null;
      for (const [location, sign] of [
        [sides.out, -1],
        [sides.in, 1],
      ] as const) {
        if (!location) continue;
        const key = `${line.item}\u0000${location}\u0000${b ?? ''}`;
        const g = goingOut.get(key) ?? {
          item: line.item,
          location,
          batch: b,
          quantity: 0,
          change: new Total(),
          path,
        };
        if (sign < 0 && !g.quantity) g.path = path;
        g.change.add(sign * stockQuantity(line));
        g.quantity = Math.max(g.quantity, -g.change.value);
        goingOut.set(key, g);
      }
    }

    // Batches.
    const batch = line.batch;
    if (batch !== undefined && !batchesOn) {
      issues.push({
        field: `${path}.batch`,
        message:
          'batches are off in Inventory Settings; turn them on with update_inventory_settings enableBatches',
      });
    } else if (item.hasBatch && !batch) {
      issues.push({
        field: `${path}.batch`,
        message: `Item "${line.item}" is batched: give the line's batch`,
      });
    } else if (!item.hasBatch && batch) {
      issues.push({
        field: `${path}.batch`,
        message: `Item "${line.item}" is not batched; a line of it takes no batch`,
      });
    } else if (batch) {
      const row = await loadRaw(fyo, 'Batch', batch);
      if (row && row.item !== line.item) {
        issues.push({
          field: `${path}.batch`,
          message: `batch ${batch} is of item ${String(row.item)}, not ${
            line.item
          }`,
        });
      } else if (!row && sides.out) {
        issues.push({
          field: `${path}.batch`,
          message: `batch ${batch} does not exist; a line going out names a batch in stock (batches_of)`,
        });
      }
    }

    // Serial numbers.
    const serials = line.serialNumbers;
    if (serials !== undefined && !serialsOn) {
      issues.push({
        field: `${path}.serialNumbers`,
        message:
          'serial numbers are off in Inventory Settings; turn them on with update_inventory_settings enableSerialNumber',
      });
      continue;
    }
    if (item.hasSerialNumber && !serials?.length) {
      issues.push({
        field: `${path}.serialNumbers`,
        message: `Item "${line.item}" has serial numbers: give one per unit`,
      });
      continue;
    }
    if (!item.hasSerialNumber) {
      if (serials?.length)
        issues.push({
          field: `${path}.serialNumbers`,
          message: `Item "${line.item}" has no serial numbers; a line of it takes none`,
        });
      continue;
    }
    const units = stockQuantity(line);
    if (serials!.length !== units) {
      issues.push({
        field: `${path}.serialNumbers`,
        message: `${
          serials!.length
        } serial numbers for ${units} units (stock unit): give one per unit`,
      });
    }
    for (const [j, serial] of serials!.entries()) {
      const at = `${path}.serialNumbers[${j}]`;
      const earlier = seenSerials.get(serial);
      if (earlier) {
        issues.push({
          field: at,
          message: `serial number ${serial} is given twice (also ${earlier})`,
        });
        continue;
      }
      seenSerials.set(serial, at);
      const row = await loadRaw(fyo, 'SerialNumber', serial);
      if (row && row.item !== line.item) {
        issues.push({
          field: at,
          message: `serial number ${serial} is of item ${String(
            row.item
          )}, not ${line.item}`,
        });
        continue;
      }
      const where = row
        ? await serialWhere(fyo, { serialNumber: serial, asOf: content.date })
        : null;
      if (sides.out) {
        if (!row) {
          issues.push({
            field: at,
            message: `serial number ${serial} does not exist; a line going out names one in stock (serials_of)`,
          });
        } else if (where?.location !== sides.out) {
          issues.push({
            field: at,
            message: `serial number ${serial} is ${
              where?.location ? `at ${where.location}` : 'not in stock'
            } on ${content.date}, not at ${sides.out}`,
          });
        } else {
          // lead (r53 n1): a later posted movement already took it.
          const later = (
            await serialWhere(fyo, { serialNumber: serial })
          )?.movements.find((m) => m.date > content.date);
          if (later) {
            issues.push({
              field: at,
              message: `serial number ${serial} moves later (${later.referenceType} ${later.referenceName} on ${later.date}); a line going out on ${content.date} can't take it`,
            });
          }
        }
      } else if (where?.inStock) {
        issues.push({
          field: at,
          message: `serial number ${serial} is already in stock at ${String(
            where.location
          )} on ${content.date}; a line coming in names a new one`,
        });
      }
    }
  }

  // lead (r53 n1): the rule the core applies at submit (StockManager,
  // stockQuantityAround): enough on the document's date, and the running
  // balance never below 0 at a later posted entry, so a back-dated line is
  // refused at draft, before an approval.
  for (const g of goingOut.values()) {
    if (!g.quantity) continue;
    // An unknown batch is refused above ("does not exist").
    if (g.batch && !(await loadRaw(fyo, 'Batch', g.batch))) continue;
    const around = await stockQuantityAround(fyo, {
      item: g.item,
      location: g.location,
      batch: g.batch ?? undefined,
      date: content.date,
    });
    const what = g.batch ? `batch ${g.batch}` : `Item "${g.item}"`;
    const field = g.batch ? `${g.path}.batch` : `${g.path}.quantity`;
    const balance = new Total(around.before).add(g.change.value);
    if (isShort(g.quantity, around.before)) {
      issues.push({
        field,
        message: `${what} has ${around.before} at ${g.location} on ${content.date}; the document takes ${g.quantity}`,
      });
      continue;
    }
    for (const later of around.later) {
      balance.add(later.quantity);
      if (isShort(0, balance.value)) {
        issues.push({
          field,
          message: `${what}: taking ${g.quantity} from ${g.location} on ${
            content.date
          } would leave ${later.referenceType} ${later.referenceName} (${
            later.date
          }) short by ${shortBy(
            0,
            balance.value
          )}: a later-dated entry already uses that stock. Check the date and quantity of both documents, and whether a receipt or transfer is missing from the books. If ${
            content.date
          } is correct, keep it and ask your accountant`,
        });
        break;
      }
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const movements = (w: BatchWhere | SerialWhere) =>
  w.movements.map((m) => ({
    date: m.date,
    referenceType: m.referenceType,
    referenceName: m.referenceName,
    location: m.location,
    quantity: m.quantity,
    value: moneyToString(m.value),
  }));

export const batchOut = (w: BatchWhere) => ({
  batch: w.batch,
  item: w.item,
  expiryDate: w.expiryDate,
  manufactureDate: w.manufactureDate,
  asOf: w.asOf,
  locations: w.locations.map((l) => ({
    location: l.location,
    quantity: l.quantity,
    value: moneyToString(l.value),
  })),
  quantity: w.quantity,
  value: moneyToString(w.value),
  movements: movements(w),
});

export const serialOut = (w: SerialWhere) => ({
  serialNumber: w.serialNumber,
  item: w.item,
  status: w.status,
  location: w.location,
  inStock: w.inStock,
  consistent: w.consistent,
  asOf: w.asOf,
  movements: movements(w),
});

const asOfField = s.optional(
  s.date(
    'As at, YYYY-MM-DD (inclusive). Default: every posted entry, as at today.'
  )
);

async function itemOf(fyo: Fyo, item: string) {
  if (!(await fyo.db.exists('Item', item)))
    throw fieldError('item', `Item "${item}" does not exist`, 'NOT_FOUND');
}

const batchInput = s.object({
  batch: s.string({ max: 200, description: 'The batch name.' }),
  asOf: asOfField,
});

export const whereIsBatchTool: ReadTool = {
  name: 'where_is_batch',
  kind: 'read',
  description:
    '#20: where a batch is as at asOf, from the stock ledger: its quantity and value per location, the totals, its item, expiry and manufacture dates, and its movements (date, document, location, quantity, value). NOT_FOUND for an unknown batch.',
  input: batchInput,
  async run(ctx, input: InferShape<typeof batchInput.shape>) {
    const w = await batchWhere(ctx.fyo, input);
    if (!w)
      throw fieldError(
        'batch',
        `batch "${input.batch}" does not exist`,
        'NOT_FOUND'
      );
    return batchOut(w);
  },
};

const serialInput = s.object({
  serialNumber: s.string({ max: 200, description: 'The serial number.' }),
  asOf: asOfField,
});

export const whereIsSerialTool: ReadTool = {
  name: 'where_is_serial',
  kind: 'read',
  description:
    '#20: where a serial number is as at asOf, from the stock ledger: its location (null when not in stock), inStock, its stored status (Active, Inactive, Delivered), `consistent` (without asOf: Active exactly when in stock; a false here means the status and the ledger disagree), and its movements. NOT_FOUND for an unknown serial number.',
  input: serialInput,
  async run(ctx, input: InferShape<typeof serialInput.shape>) {
    const w = await serialWhere(ctx.fyo, input);
    if (!w)
      throw fieldError(
        'serialNumber',
        `serial number "${input.serialNumber}" does not exist`,
        'NOT_FOUND'
      );
    return serialOut(w);
  },
};

const itemInput = s.object({
  item: s.string({ max: 200, description: 'A stock item.' }),
  asOf: asOfField,
});

export const batchesOfTool: ReadTool = {
  name: 'batches_of',
  kind: 'read',
  description:
    '#20: every batch of an item, each as where_is_batch gives it (empty batches included, with quantity 0), as at asOf.',
  input: itemInput,
  async run(ctx, input: InferShape<typeof itemInput.shape>) {
    await itemOf(ctx.fyo, input.item);
    const list = await batchesOf(ctx.fyo, input);
    return { item: input.item, batches: list.map(batchOut) };
  },
};

export const serialsOfTool: ReadTool = {
  name: 'serials_of',
  kind: 'read',
  description:
    '#20: every serial number of an item, each as where_is_serial gives it, as at asOf; `inStock` counts those in stock.',
  input: itemInput,
  async run(ctx, input: InferShape<typeof itemInput.shape>) {
    await itemOf(ctx.fyo, input.item);
    const list = (await serialsOf(ctx.fyo, input)).map(serialOut);
    return {
      item: input.item,
      inStock: list.filter((w) => w.inStock).length,
      serialNumbers: list,
    };
  },
};
