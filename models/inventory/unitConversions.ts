/**
 * Pacioli (#17, #18, lead core2-task r8 add item 6): a stock line's unit
 * conversion is the item's conversion row for the line's unit
 * (`transferUnit`). Frappe Books' StockTransferItem and StockMovementItem
 * took the item's first conversion row whatever the unit, so with Pack (5)
 * listed before Box (10) a receipt of 2 Box saved and posted 10 units, not
 * 20. InvoiceItem already filtered by the unit.
 */
import { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { safeParseFloat } from 'utils/index';

/** The item's conversion factor for `unit`, or undefined with no row. */
export async function conversionFactorOf(
  fyo: Fyo,
  item: string,
  unit: string
): Promise<number | undefined> {
  const rows = (await fyo.db.getAll(ModelNameEnum.UOMConversionItem, {
    fields: ['conversionFactor'],
    filters: { parent: item, uom: unit },
  })) as { conversionFactor?: number }[];
  return rows.length ? safeParseFloat(rows[0].conversionFactor) : undefined;
}

interface UnitLine {
  item?: string;
  unit?: string;
  transferUnit?: string;
  quantity?: number;
  transferQuantity?: number;
  unitConversionFactor?: number;
}

/** Decimals of a unit's minor unit: 0 for a whole unit (UOM isWhole). */
async function unitDecimals(fyo: Fyo, unit: string): Promise<number> {
  if (await fyo.getValue(ModelNameEnum.UOM, unit, 'isWhole')) {
    return 0;
  }
  return Number(fyo.singles.SystemSettings?.displayPrecision ?? 2);
}

const near = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * Pacioli (lead core2-task r9 item 5a): a quantity entered in the stock
 * unit on a line in another unit, as that unit: quantity ÷ factor, when it
 * comes out at the unit's minor unit (whole for a whole unit). Undefined
 * when it doesn't divide; the line is then refused at save.
 */
export async function quantityInTransferUnit(
  fyo: Fyo,
  quantity: number,
  factor: number,
  transferUnit: string
): Promise<number | undefined> {
  if (!(factor > 0)) {
    return undefined;
  }
  const scale = 10 ** (await unitDecimals(fyo, transferUnit));
  const q = Math.round((quantity / factor) * scale) / scale;
  return near(q * factor, quantity) ? q : undefined;
}

/** The stock quantity a line's transfer quantity gives (as the formula). */
async function stockQuantityOf(fyo: Fyo, line: UnitLine): Promise<number> {
  const q = Number(line.transferQuantity) * Number(line.unitConversionFactor);
  const whole =
    !!line.unit &&
    !!(await fyo.getValue(ModelNameEnum.UOM, line.unit, 'isWhole'));
  return whole ? Math.round(q) : q;
}

/**
 * Refuses a draft line in a unit the item has no conversion for, naming the
 * unit and the item (no fall back to the first row or to 1). Drafts only:
 * posted lines are never rewritten (see stockLinesWithWrongFactor).
 */
export async function validateLineUnits(doc: {
  fyo: Fyo;
  submitted?: boolean;
  items?: UnitLine[];
}) {
  if (doc.submitted) {
    return;
  }
  const messages: string[] = [];
  for (const [i, line] of (doc.items ?? []).entries()) {
    if (!line.item || !line.transferUnit || line.transferUnit === line.unit) {
      continue;
    }
    const factor = await conversionFactorOf(
      doc.fyo,
      line.item,
      line.transferUnit
    );
    if (factor === undefined) {
      messages.push(
        doc.fyo.t`Row ${i + 1}: item ${
          line.item
        } has no conversion for the unit ${
          line.transferUnit
        }. Add it to the item's unit conversions, or enter the line in ${
          line.unit ?? ''
        }.`
      );
      continue;
    }
    // r9 item 5a: the stock quantity must be what the line's quantity in
    // its unit gives (a direct edit of the stock quantity that doesn't
    // divide into the unit).
    if (
      typeof line.quantity === 'number' &&
      typeof line.transferQuantity === 'number' &&
      typeof line.unitConversionFactor === 'number' &&
      !near(await stockQuantityOf(doc.fyo, line), line.quantity)
    ) {
      const unit = line.unit ?? '';
      messages.push(
        doc.fyo.t`Row ${i + 1}: ${line.quantity} ${unit} doesn't divide into ${
          line.transferUnit
        } (1 ${line.transferUnit} = ${factor} ${unit}, to ${await unitDecimals(
          doc.fyo,
          line.transferUnit
        )} decimals). Enter the line's quantity in ${
          line.transferUnit
        }, or a multiple of ${factor} ${unit}.`
      );
    }
  }
  if (messages.length) {
    throw new ValidationError(messages.join(' '));
  }
}

export interface WrongFactorLine {
  schemaName: string;
  name: string;
  row: number;
  item: string;
  unit: string;
  transferUnit: string;
  factor: number;
  /** The item's conversion row for transferUnit; null when it has none. */
  expected: number | null;
}

const STOCK_LINES: [parent: string, child: string][] = [
  [ModelNameEnum.PurchaseReceipt, ModelNameEnum.PurchaseReceiptItem],
  [ModelNameEnum.Shipment, ModelNameEnum.ShipmentItem],
  [ModelNameEnum.StockMovement, ModelNameEnum.StockMovementItem],
];

/**
 * Read-only: lines of posted (not cancelled) stock documents in a unit
 * other than the stock unit whose stored factor is not that unit's
 * conversion row, as the first-row factor saved them. Nothing is changed;
 * a correction is a new document through approval.
 */
export async function stockLinesWithWrongFactor(
  fyo: Fyo
): Promise<WrongFactorLine[]> {
  const found: WrongFactorLine[] = [];
  for (const [parent, child] of STOCK_LINES) {
    const posted = new Set(
      (
        (await fyo.db.getAllRaw(parent, {
          fields: ['name'],
          filters: { submitted: true, cancelled: false },
        })) as { name: string }[]
      ).map((d) => d.name)
    );
    if (!posted.size) {
      continue;
    }
    const lines = (await fyo.db.getAllRaw(child, {
      fields: [
        'parent',
        'idx',
        'item',
        'unit',
        'transferUnit',
        'unitConversionFactor',
      ],
      orderBy: 'idx',
      order: 'asc',
    })) as {
      parent: string;
      idx: number;
      item: string;
      unit: string;
      transferUnit: string | null;
      unitConversionFactor: number | null;
    }[];
    for (const l of lines) {
      if (!posted.has(l.parent) || !l.transferUnit) continue;
      if (l.transferUnit === l.unit) continue;
      const expected =
        (await conversionFactorOf(fyo, l.item, l.transferUnit)) ?? null;
      const factor = safeParseFloat(l.unitConversionFactor ?? 0);
      if (expected !== null && factor === expected) continue;
      found.push({
        schemaName: parent,
        name: l.parent,
        row: Number(l.idx) + 1,
        item: l.item,
        unit: l.unit,
        transferUnit: l.transferUnit,
        factor,
        expected,
      });
    }
  }
  return found.sort(
    (a, b) =>
      a.schemaName.localeCompare(b.schemaName) ||
      a.name.localeCompare(b.name) ||
      a.row - b.row
  );
}
