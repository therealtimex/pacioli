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
    if (
      (await conversionFactorOf(doc.fyo, line.item, line.transferUnit)) ===
      undefined
    ) {
      messages.push(
        doc.fyo.t`Row ${i + 1}: item ${
          line.item
        } has no conversion for the unit ${
          line.transferUnit
        }. Add it to the item's unit conversions, or enter the line in ${
          line.unit ?? ''
        }.`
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
