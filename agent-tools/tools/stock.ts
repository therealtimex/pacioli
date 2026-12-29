/**
 * #18, the agent side of the v0.4 stock core: locations, stock documents
 * drafted and changed by field, the stock reads, and the inventory settings.
 *
 * Stock documents (PurchaseReceipt, Shipment, StockMovement) post like the
 * others: draft here, request_approval, the Human approves, submit_document.
 * Their approval signs `posting`, the accounts and amounts they will post
 * (the core's postingPreview), so a cost or account that moves after
 * approval makes the approval stale.
 *
 * Rates. A purchase receipt's and a material receipt's line rate is the
 * value the stock comes in at, so it is required. On the other lines
 * (shipment, issue, transfer, manufacture) the posting uses the stock's
 * stored cost (models/inventory/valuation.ts); a rate there is only a
 * reference price and defaults to 0.00. Nothing is taken from the item master.
 *
 * Units (#17): a line in another unit is stored in the stock unit
 * (quantity × factor, rate ÷ factor), as on invoices; `inUnit` shows it as
 * given. Batches and serial numbers (#20): stockTrace.ts.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { costsOfCancelled } from 'models/inventory/costsTaken';
import { inventorySettingsNotices } from 'models/inventory/stockAccounts';
import {
  stockBalance,
  stockLedger,
  oneWayMovements,
  stockValueTie,
  valuationMethodOf,
} from 'models/inventory/stockReads';
import { Money } from 'pesa';
import {
  approvalContent,
  contentMatches,
  documentHash,
  listApprovalRecords,
} from '../approvals';
import {
  FieldIssue,
  fieldError,
  toAgentToolError,
  validationError,
} from '../errors';
import { isRawDatabaseError } from 'utils/sqlError';
import { dimensionInputs } from '../dimensionInputs';
import { checkRowDimensions, setLineDimensions } from '../lineDimensions';
import {
  conflict,
  dimensionsOfRow,
  ledgerEntriesFor,
  lineInUnit,
  loadDoc,
  loadRaw,
} from '../helpers';
import { openingStock } from 'models/openings/openingStock';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { openingStockView } from '../openings';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { typeRootProblem } from '../accountTypeRoots';
import { freeGoodsField } from '../freeGoodsNote';
import { goodsBackField, returnedField } from '../goodsBackNote';
import { orderVatField } from '../orderVatNote';
import {
  INVOICE_OF,
  ledgerLinks,
  stockLinksOf,
  transferPastInvoice,
} from '../stockLinkView';
import { orderLinesFor } from '../stockOrderLines';
import { beforeItsBillIn } from '../beforeItsBill';
import { costsNothingIn } from '../costsNothing';
import { creditedField } from '../creditedBeforeSent';
import { outflowWarnings } from '../outflowsPostable';
import { resolveAccountRef } from '../imports/accounts';
import { coreChanged } from './invoices';
import { LineUnit, isWholeUnit, lineUnitFor } from './units';
import { traceIssues } from './stockTrace';
import { assertNotTillDocument } from '../till/tillWall';
import { assertNotWaitingAfterWithdrawal } from '../withdrawnLock';

export const PURCHASE_RECEIPT = 'PurchaseReceipt';
export const SHIPMENT = 'Shipment';
export const STOCK_MOVEMENT = 'StockMovement';
export const STOCK_SCHEMAS = [
  PURCHASE_RECEIPT,
  SHIPMENT,
  STOCK_MOVEMENT,
] as const;
export type StockSchema = typeof STOCK_SCHEMAS[number];

export const MOVEMENT_TYPES = [
  'MaterialReceipt',
  'MaterialIssue',
  'MaterialTransfer',
  'Manufacture',
] as const;
type MovementType = typeof MOVEMENT_TYPES[number];

export function isStockSchema(schemaName: string): schemaName is StockSchema {
  return (STOCK_SCHEMAS as readonly string[]).includes(schemaName);
}

/* ------------------------------------------------------------------ */
/* Locations                                                           */
/* ------------------------------------------------------------------ */

const locationInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'Location name, e.g. "Main Store".',
  }),
});

export const createLocationTool: WriteTool = {
  name: 'create_location',
  kind: 'write',
  description:
    '#18: a place stock is kept (a warehouse, a store, a van). Stock documents name one per line. Master data: posts nothing. Refuses an existing name (CONFLICT).',
  input: locationInput,
  async run(ctx, input: InferShape<typeof locationInput.shape>, call) {
    const { fyo } = ctx;
    const name = input.name.trim();
    if (await fyo.db.exists('Location', name)) {
      if (
        call.reference?.schemaName === 'Location' &&
        call.reference.name === name
      ) {
        return {
          result: { schemaName: 'Location', name },
          reference: call.reference,
        };
      }
      throw conflict(`Location "${name}" already exists`, { field: 'name' });
    }
    const doc = fyo.doc.getNewDoc('Location', { name });
    await doc.sync();
    await call.attach('Location', name);
    return {
      result: { schemaName: 'Location', name },
      reference: { schemaName: 'Location', name },
    };
  },
};

export const listLocationsTool: ReadTool = {
  name: 'list_locations',
  kind: 'read',
  description:
    '#18: the stock locations by name, and the default location (Inventory Settings).',
  input: s.object({}),
  async run(ctx) {
    const { fyo } = ctx;
    const rows = (await fyo.db.getAllRaw('Location', {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    return {
      count: rows.length,
      locations: rows.map((r) => r.name),
      defaultLocation:
        (fyo.singles.InventorySettings?.defaultLocation as string) || null,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Drafting                                                            */
/* ------------------------------------------------------------------ */

const lineFields = {
  // #42 P4: the line's cost centre and project (a shipment's cost of
  // sales, a movement's adjustment row; nothing else).
  ...dimensionInputs,
  item: s.string({
    max: 200,
    description: 'A stock item (create_item with trackItem: true).',
  }),
  quantity: s.quantity('Quantity, in `unit` (default the stock unit).'),
  unit: s.optional(
    s.string({
      max: 100,
      description:
        "Unit the quantity and rate are in (see get_item_units). Default: the item's stock unit. In another unit the line is stored in the stock unit: quantity × factor, rate ÷ factor.",
    })
  ),
  // #20.
  batch: s.optional(
    s.string({
      max: 200,
      description:
        "A batched item's batch (required for one, refused for any other). Coming in, a new name creates the batch; going out, it must be in stock at the line's location (batches_of).",
    })
  ),
  serialNumbers: s.optional(
    s.array(
      s.string({
        max: 140,
        pattern: /^[^\n\r]+$/,
        description: 'One serial number.',
      }),
      {
        min: 1,
        max: 1000,
        description:
          "A serialised item's serial numbers, one per unit in the stock unit (required for one, refused for any other). Coming in, new ones (created when it posts); going out, ones the ledger has at the line's location (serials_of).",
      }
    )
  ),
};
const rateField = (required: boolean) =>
  required
    ? s.money({
        description:
          'The value one unit comes in at, in the company currency, e.g. "30.00". Required: it is what the stock is valued at.',
      })
    : s.optional(
        s.money({
          description:
            "A reference price only (e.g. the sale price on a shipment). The posting uses the stock's stored cost. Default 0.00.",
        })
      );

const transferLine = (rateRequired: boolean) =>
  s.object({
    ...lineFields,
    location: s.string({
      max: 140,
      description: 'Where the stock comes in or goes out (list_locations).',
    }),
    rate: rateField(rateRequired),
  });

const movementLine = s.object({
  ...lineFields,
  fromLocation: s.optional(
    s.string({
      max: 140,
      description:
        'Where it leaves: an issue, a transfer, a manufacture line consumed.',
    })
  ),
  toLocation: s.optional(
    s.string({
      max: 140,
      description:
        'Where it arrives: a receipt, a transfer, a manufacture line produced.',
    })
  ),
  rate: s.optional(
    s.money({
      description:
        "A material receipt's value per unit (required there). Elsewhere a reference price only; the posting uses the stock's stored cost. Default 0.00.",
    })
  ),
  account: s.optional(
    s.string({
      max: 200,
      description:
        "A receipt's or issue's other side, overriding Inventory Settings' stockReceiptAdjustment / stockIssueAdjustment: a leaf account, not stock in hand.",
    })
  ),
});

const transferFields = (rateRequired: boolean, partyNoun: string) => ({
  party: s.string({ max: 200, description: partyNoun }),
  date: s.date(
    'Document date, YYYY-MM-DD. Required; there is no "today" default.'
  ),
  items: s.array(transferLine(rateRequired), { min: 1, max: 200 }),
  terms: s.optional(s.string({ max: 5000 })),
});
const movementFields = {
  movementType: s.enum(
    MOVEMENT_TYPES,
    'MaterialReceipt (stock in from elsewhere: toLocation), MaterialIssue (stock out to an account: fromLocation), MaterialTransfer (fromLocation → toLocation), Manufacture (lines consumed from fromLocation, lines produced into toLocation).'
  ),
  date: s.date(
    'Document date, YYYY-MM-DD. Required; there is no "today" default.'
  ),
  items: s.array(movementLine, { min: 1, max: 200 }),
};

export interface StockLine {
  item: string;
  quantity: number;
  unit?: string;
  batch?: string;
  serialNumbers?: string[];
  rate?: string;
  location?: string;
  fromLocation?: string;
  toLocation?: string;
  account?: string;
  conversion?: LineUnit;
  /** #42 P4: when given. */
  costCenter?: string | null;
  project?: string | null;
}
export interface StockContent {
  schemaName: StockSchema;
  party?: string;
  date: string;
  movementType?: MovementType;
  terms?: string;
  items: StockLine[];
}

const SIDE = {
  [PURCHASE_RECEIPT]: {
    roles: ['Supplier', 'Both'],
    noun: 'a supplier',
    itemFor: ['Purchases', 'Both'],
    verb: 'bought',
  },
  [SHIPMENT]: {
    roles: ['Customer', 'Both'],
    noun: 'a customer',
    itemFor: ['Sales', 'Both'],
    verb: 'sold',
  },
} as const;

async function validateStock(fyo: Fyo, content: StockContent) {
  const issues: FieldIssue[] = [];
  const { schemaName } = content;
  const movement = schemaName === STOCK_MOVEMENT;
  const settings = fyo.singles.InventorySettings;
  if (!settings?.stockInHand) {
    issues.push({
      field: 'schemaName',
      message:
        'Inventory Settings has no stockInHand account; set it with update_inventory_settings',
    });
  }

  if (!movement) {
    const side = SIDE[schemaName];
    const party = await loadRaw(fyo, 'Party', content.party ?? '');
    if (!party) {
      issues.push({
        field: 'party',
        message: `Party "${String(
          content.party
        )}" does not exist; create it with create_party`,
      });
    } else if (
      !(side.roles as readonly string[]).includes(party.role as string)
    ) {
      issues.push({
        field: 'party',
        message: `Party "${String(content.party)}" has role ${String(
          party.role
        )}; a ${schemaName} needs ${side.noun}`,
      });
    }
    if (
      schemaName === PURCHASE_RECEIPT &&
      !settings?.stockReceivedButNotBilled
    ) {
      issues.push({
        field: 'schemaName',
        message:
          "Inventory Settings has no stockReceivedButNotBilled account (the receipt's other side until the bill); set it with update_inventory_settings",
      });
    }
    if (schemaName === SHIPMENT && !settings?.costOfGoodsSold) {
      issues.push({
        field: 'schemaName',
        message:
          'Inventory Settings has no costOfGoodsSold account; set it with update_inventory_settings',
      });
    }
  }

  const type = content.movementType;
  let consumed = 0;
  let produced = 0;
  const location = async (
    path: string,
    name: string | undefined,
    needed: boolean,
    label: string
  ) => {
    if (!name) {
      if (needed) issues.push({ field: path, message: `${label} is required` });
      return;
    }
    if (!(await fyo.db.exists('Location', name))) {
      issues.push({
        field: path,
        message: `Location "${name}" does not exist; see list_locations or create_location`,
      });
    }
  };

  for (const [i, line] of content.items.entries()) {
    const path = `items[${i}]`;
    const item = await loadRaw(fyo, 'Item', line.item);
    if (!item) {
      issues.push({
        field: `${path}.item`,
        message: `Item "${line.item}" does not exist; create it with create_item`,
      });
      continue;
    }
    if (!item.trackItem || item.itemType !== 'Product') {
      issues.push({
        field: `${path}.item`,
        message: `Item "${line.item}" is not a stock item; a stock document takes Products created with trackItem: true`,
      });
    }
    if (!movement) {
      const side = SIDE[schemaName];
      if (!(side.itemFor as readonly string[]).includes(item.for as string)) {
        issues.push({
          field: `${path}.item`,
          message: `Item "${line.item}" is for ${String(
            item.for
          )}; it cannot be ${side.verb}`,
        });
      }
      await location(`${path}.location`, line.location, true, 'location');
    } else {
      const from = line.fromLocation;
      const to = line.toLocation;
      if (type === 'MaterialReceipt') {
        if (from)
          issues.push({
            field: `${path}.fromLocation`,
            message:
              'a material receipt has no fromLocation: stock comes in to toLocation',
          });
        await location(`${path}.toLocation`, to, true, 'toLocation');
      } else if (type === 'MaterialIssue') {
        if (to)
          issues.push({
            field: `${path}.toLocation`,
            message:
              'a material issue has no toLocation: stock goes out from fromLocation',
          });
        await location(`${path}.fromLocation`, from, true, 'fromLocation');
      } else if (type === 'MaterialTransfer') {
        await location(`${path}.fromLocation`, from, true, 'fromLocation');
        await location(`${path}.toLocation`, to, true, 'toLocation');
        if (from && to && from === to) {
          issues.push({
            field: `${path}.toLocation`,
            message:
              'a transfer moves stock between two locations: toLocation must differ from fromLocation',
          });
        }
      } else if (type === 'Manufacture') {
        if (Boolean(from) === Boolean(to)) {
          issues.push({
            field: path,
            message:
              'a manufacture line is either consumed (fromLocation) or produced (toLocation), not both or neither',
          });
        }
        if (from) {
          consumed++;
          await location(`${path}.fromLocation`, from, false, 'fromLocation');
        }
        if (to) {
          produced++;
          await location(`${path}.toLocation`, to, false, 'toLocation');
        }
      }
      if (line.account) {
        const acc = await loadRaw(fyo, 'Account', line.account);
        if (type !== 'MaterialReceipt' && type !== 'MaterialIssue') {
          issues.push({
            field: `${path}.account`,
            message: `a ${String(
              type
            )} posts nothing to the books; it takes no account`,
          });
        } else if (!acc) {
          issues.push({
            field: `${path}.account`,
            message: `Account "${line.account}" does not exist`,
          });
        } else if (acc.isGroup) {
          issues.push({
            field: `${path}.account`,
            message: `Account "${line.account}" is a group; give a leaf account`,
          });
        } else if (CONTROL_TYPES.includes(acc.accountType as string)) {
          issues.push({
            field: `${path}.account`,
            message: `Account "${line.account}" is a ${String(
              acc.accountType
            )} control account; a stock movement names no party, so give the account the stock comes from or goes to`,
          });
        } else if (
          line.account === settings?.stockInHand ||
          acc.accountType === 'Stock'
        ) {
          // verifier-2 r43: any stock account, not only stock in hand: the
          // value would move between stock accounts while the units leave,
          // and the tie would break.
          issues.push({
            field: `${path}.account`,
            message:
              line.account === settings?.stockInHand
                ? `Account "${line.account}" is the stock in hand account itself; give the account the stock comes from or goes to`
                : `Account "${line.account}" is a stock account; a receipt or issue moves stock against a non-stock account, so give the account the stock comes from or goes to`,
          });
        }
      }
      if (type === 'MaterialReceipt' && line.rate === undefined) {
        issues.push({
          field: `${path}.rate`,
          message:
            'a material receipt line needs its rate: the value the stock comes in at',
        });
      }
    }

    // #17: the line's unit.
    const lineUnit = await lineUnitFor(fyo, line.item, line.unit);
    if (!lineUnit) {
      issues.push({
        field: `${path}.unit`,
        message: `Item "${line.item}" has no conversion to unit ${String(
          line.unit
        )}; add one with set_item_units (see get_item_units)`,
      });
      continue;
    }
    if (
      (await isWholeUnit(fyo, lineUnit.unit)) &&
      !Number.isInteger(line.quantity)
    ) {
      issues.push({
        field: `${path}.quantity`,
        message: `${lineUnit.unit} is a whole unit: the quantity must be a whole number`,
      });
    }
    if (lineUnit.factor !== 1) {
      line.conversion = lineUnit;
      if (
        (await isWholeUnit(fyo, lineUnit.stockUnit)) &&
        !Number.isInteger(line.quantity * lineUnit.factor)
      ) {
        issues.push({
          field: `${path}.quantity`,
          message: `${line.quantity} ${lineUnit.unit} is ${
            line.quantity * lineUnit.factor
          } ${lineUnit.stockUnit}, and ${lineUnit.stockUnit} is a whole unit`,
        });
      }
    }
  }
  if (movement && type === 'Manufacture' && (!consumed || !produced)) {
    issues.push({
      field: 'items',
      message:
        'a manufacture needs at least one line consumed (fromLocation) and one produced (toLocation)',
    });
  }
  // #20: batches and serial numbers (stockTrace.ts).
  issues.push(...(await traceIssues(fyo, content)));
  if (issues.length) throw validationError(issues);
}

const zero = '0.00';
const stockRate = (fyo: Fyo, line: StockLine) => {
  const rate = fyo.pesa(line.rate ?? zero);
  return line.conversion ? rate.div(line.conversion.factor) : rate;
};

async function applyStock(fyo: Fyo, doc: Doc, content: StockContent) {
  if (content.schemaName === STOCK_MOVEMENT) {
    await doc.set('movementType', content.movementType);
  } else {
    await doc.set('party', content.party);
    if (content.terms !== undefined) await doc.set('terms', content.terms);
  }
  await doc.set('date', dateFromISO(content.date));
  for (let idx = ((doc.items as Doc[]) ?? []).length - 1; idx >= 0; idx--) {
    await doc.remove('items', idx);
  }
  for (const line of content.items) {
    await doc.append('items', {});
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('item', line.item);
    // #20: the batch as given (none for an item without), set over any the
    // core suggests.
    await row.set('batch', line.batch ?? null);
    const conv = line.conversion;
    if (conv) {
      // #17, as on invoices: the core gives quantity = transferQuantity ×
      // factor; setting quantity itself would reset transferQuantity.
      // The factor first: the core's own formula takes the item's first
      // conversion row whatever the unit, and quantity is computed from
      // transferQuantity × factor only when transferQuantity is set.
      // verifier-2 r41 item 2: the formula multiplies only on a change of
      // transferQuantity, and a new row's is already 1; so through 0 first,
      // or "1 Box" stays 1 unit.
      await row.set('transferUnit', conv.unit);
      await row.set('unitConversionFactor', conv.factor);
      await row.set('transferQuantity', 0);
      await row.set('transferQuantity', line.quantity);
    } else {
      await row.set('quantity', line.quantity);
    }
    await row.set('rate', stockRate(fyo, line));
    await row.set('serialNumber', (line.serialNumbers ?? []).join('\n'));
    if (content.schemaName === STOCK_MOVEMENT) {
      await row.set('fromLocation', line.fromLocation ?? null);
      await row.set('toLocation', line.toLocation ?? null);
      await row.set('account', line.account ?? null);
    } else {
      await row.set('location', line.location);
    }
    // #42 P4: as given; omitted, the core's default at save.
    await setLineDimensions(row, line);
  }
  await checkRowDimensions(fyo, (doc.items as Doc[]) ?? [], 'items');
}

/** Differences between the draft as given and as the core holds it. */
function checkStock(fyo: Fyo, doc: Doc, content: StockContent): string[] {
  const problems: string[] = [];
  const rows = (doc.items as Doc[]) ?? [];
  if (rows.length !== content.items.length) {
    problems.push(
      `the draft has ${rows.length} lines, not ${content.items.length}`
    );
  }
  for (const [i, line] of content.items.entries()) {
    const row = rows[i];
    if (!row) break;
    const conv = line.conversion;
    const quantity = conv ? line.quantity * conv.factor : line.quantity;
    if (row.item !== line.item)
      problems.push(`items[${i}].item is ${String(row.item)}`);
    if (Number(row.quantity) !== quantity)
      problems.push(
        `items[${i}].quantity is ${String(row.quantity)}, not ${quantity}`
      );
    if (!(row.rate as Money)?.eq(stockRate(fyo, line)))
      problems.push(`items[${i}].rate is ${moneyToString(row.rate)}`);
    if (conv) {
      if (row.transferUnit !== conv.unit)
        problems.push(
          `items[${i}].transferUnit is ${String(row.transferUnit)}`
        );
      if (Number(row.unitConversionFactor) !== conv.factor) {
        problems.push(
          `items[${i}].unitConversionFactor is ${String(
            row.unitConversionFactor
          )}, not ${conv.factor}`
        );
      }
    }
    if (((row.batch as string) || undefined) !== line.batch)
      problems.push(`items[${i}].batch is ${String(row.batch || null)}`);
    const serials = String(row.serialNumber ?? '');
    if (serials !== (line.serialNumbers ?? []).join('\n'))
      problems.push(
        `items[${i}].serialNumbers are ${JSON.stringify(
          serials.split('\n').filter(Boolean)
        )}`
      );
    if (content.schemaName === STOCK_MOVEMENT) {
      for (const f of ['fromLocation', 'toLocation', 'account'] as const) {
        if (((row[f] as string) || undefined) !== line[f])
          problems.push(`items[${i}].${f} is ${String(row[f] ?? null)}`);
      }
    } else if (row.location !== line.location) {
      problems.push(`items[${i}].location is ${String(row.location)}`);
    }
  }
  return problems;
}

function contentOf(
  schemaName: StockSchema,
  input: Record<string, unknown>
): StockContent {
  return {
    schemaName,
    party: input.party as string | undefined,
    date: input.date as string,
    movementType: input.movementType as MovementType | undefined,
    terms: input.terms as string | undefined,
    items: (input.items as StockLine[]).map((l) => ({ ...l })),
  };
}

/** A stock document as the tools and the view show it: no invoice fields. */
export async function serializeStockDocument(fyo: Fyo, doc: Doc) {
  const movement = doc.schemaName === STOCK_MOVEMENT;
  const submitted = Boolean(doc.submitted);
  const name = doc.name as string;
  const ledgerEntries = submitted
    ? await ledgerEntriesFor(fyo, doc.schemaName, name)
    : [];
  const stockEntries = submitted
    ? ((await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: [
          'date',
          'item',
          'location',
          'quantity',
          'value',
          'batch',
          'serialNumber',
        ],
        filters: { referenceType: doc.schemaName, referenceName: name },
        orderBy: 'name',
        order: 'asc',
      })) as Record<string, unknown>[])
    : [];
  let posting: unknown = null;
  try {
    posting = doc.postingPreview
      ? (JSON.parse(String(doc.postingPreview)) as unknown)
      : null;
  } catch {
    posting = null;
  }
  return {
    // Issue 208: why its cost is 0.
    ...(await costsNothingIn(doc)),
    // Issue 326: dated before a bill that is in the books already.
    ...(await beforeItsBillIn(doc)),
    schemaName: doc.schemaName,
    name,
    status: doc.cancelled ? 'Cancelled' : submitted ? 'Posted' : 'Draft',
    submitted,
    cancelled: Boolean(doc.cancelled),
    date: dateToISO(doc.date),
    ...(movement
      ? { movementType: doc.movementType as string }
      : {
          party: doc.party as string,
          ...(doc.backReference
            ? { backReference: doc.backReference as string }
            : {}),
          ...(doc.returnAgainst
            ? { isReturn: true, returnAgainst: doc.returnAgainst as string }
            : {}),
          // #47 (lead r80): a shipment or receipt made from an order names it.
          ...(doc.order ? { order: doc.order as string } : {}),
          // #19: its invoice (madeFrom), or the invoices made from it.
          ...(await stockLinksOf(fyo, doc)),
          // Issue 364: what went back, by line; a return, what it takes.
          ...(await returnedField(doc)),
          ...(await goodsBackField(doc)),
          // Issue 422: free goods that its bill leaves out.
          ...(await freeGoodsField(doc)),
          // Issue 474: a bill of the same order has these goods.
          ...(await orderVatField(doc)),
        }),
    items: ((doc.items as Doc[]) ?? []).map((row) => ({
      item: row.item as string,
      ...(movement
        ? {
            fromLocation: (row.fromLocation as string) || null,
            toLocation: (row.toLocation as string) || null,
            account: (row.account as string) || null,
          }
        : { location: (row.location as string) || null }),
      // Issue 460: a line of an order names its line there.
      ...(row.orderItem ? { orderItem: row.orderItem as string } : {}),
      quantity: Number(row.quantity),
      unit: (row.unit as string) || null,
      // As many decimals as the tools take back: a case's price can have more.
      rate: moneyToString((row.rate as Money | undefined)?.clip(6)),
      amount: moneyToString(row.amount),
      // #42 P4: only when set.
      ...dimensionsOfRow(row),
      ...(row.batch ? { batch: row.batch as string } : {}),
      // #20: one per unit, as given.
      ...(row.serialNumber
        ? {
            serialNumbers: String(row.serialNumber)
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
          }
        : {}),
      ...lineInUnit(row),
    })),
    total: moneyToString(movement ? doc.amount : doc.grandTotal),
    // What it posts (or will post, as its approval signs it).
    posting,
    // #63 (lead r94): a draft valuation would refuse at posting says so
    // (request_approval refuses it); no key otherwise.
    ...(await outflowWarnings(doc)),
    contentHash: documentHash(doc),
    postedToLedger: ledgerEntries.length > 0,
    ledgerEntries,
    stockLedgerEntries: stockEntries.map((e) => ({
      date: dateToISO(e.date),
      item: e.item as string,
      location: e.location as string,
      quantity: Number(e.quantity),
      value: moneyToString(fyo.pesa(String(e.value ?? 0))),
      ...(e.batch ? { batch: e.batch as string } : {}),
      ...(e.serialNumber ? { serialNumber: e.serialNumber as string } : {}),
    })),
  };
}

/**
 * Task vn12 (issue 116): a material receipt of stock an opening already
 * holds says so, with the entry still to come.
 */
async function openingStockOf(fyo: Fyo, doc: Doc) {
  if (doc.movementType !== 'MaterialReceipt') return {};
  const stock = await openingStock(fyo);
  if (!stock) return {};
  // Another day, and none of the opening's items received yet.
  if (
    stock.state === 'none' &&
    stock.otherReceipts.some((r) => r.name === doc.name)
  )
    return {
      openingStockNote: `The opening of ${stock.date} already holds stock. If these items are part of it, they are counted twice: discard this draft and receive them dated ${stock.date}.`,
    };
  if (!stock.receipts.some((r) => r.name === doc.name)) return {};
  return { openingStock: openingStockView(stock) };
}

function createStockTool(schemaName: StockSchema): WriteTool {
  const movement = schemaName === STOCK_MOVEMENT;
  const receipt = schemaName === PURCHASE_RECEIPT;
  const input = s.object({
    ...writeFields,
    ...(movement
      ? movementFields
      : transferFields(
          receipt,
          receipt
            ? 'The supplier the goods come from.'
            : 'The customer the goods go to.'
        )),
  });
  const toolName = movement
    ? 'create_draft_stock_movement'
    : receipt
    ? 'create_draft_purchase_receipt'
    : 'create_draft_shipment';
  const what = movement
    ? 'a DRAFT stock movement: a material receipt or issue (Dr/Cr stock in hand against the adjustment account), a transfer between locations, or a manufacture (posts nothing to the books)'
    : receipt
    ? 'a DRAFT purchase receipt: goods in from a supplier (posts Dr stock in hand / Cr stock received but not billed)'
    : "a DRAFT shipment: goods out to a customer (posts Dr cost of goods sold / Cr stock in hand at the stock's cost)";
  return {
    name: toolName,
    kind: 'write',
    description: `#18: create ${what}. Each line names a stock item, a quantity and its location(s). The result shows \`posting\`, what it will post, and \`warnings\` (NOT_POSTABLE) when valuation would refuse posting it as it stands (#63: an outflow dated before later outflows that already took its stock; request_approval refuses it as it stands).${
      movement
        ? ' A material receipt on the day of an opening entry that already holds stock returns `openingStock`: read its `note`, the same stock may now be counted twice.'
        : ''
    } \`beforeItsBill\` (Vietnam) when goods go out on a day before a supplier's bill that is posted already: tell the owner its \`words\` before you ask for approval. To post it: request_approval, wait for the approver, then submit_document.`,
    input,
    async run(ctx, raw: Record<string, unknown>, call) {
      const { fyo } = ctx;
      if (
        call.reference &&
        (await loadRaw(fyo, schemaName, call.reference.name))
      ) {
        const doc = await loadDoc(
          fyo,
          schemaName,
          call.reference.name,
          'idempotencyKey'
        );
        return {
          result: await serializeStockDocument(fyo, doc),
          reference: call.reference,
        };
      }
      const content = contentOf(schemaName, raw);
      await validateStock(fyo, content);
      const doc = fyo.doc.getNewDoc(schemaName, {}, false);
      await applyStock(fyo, doc, content);
      const before = checkStock(fyo, doc, content);
      if (before.length)
        throw coreChanged(
          before,
          'before saving; nothing was saved',
          'stock document'
        );
      const saved = await withDbTransaction(fyo, async () => {
        await doc.sync();
        const name = doc.name as string;
        await call.attach(schemaName, name);
        const stored = await loadDoc(fyo, schemaName, name, 'idempotencyKey');
        const after = checkStock(fyo, stored, content);
        if (after.length)
          throw coreChanged(
            after,
            'while saving; nothing was saved',
            'stock document'
          );
        return stored;
      });
      const result = await serializeStockDocument(fyo, saved);
      return {
        result: {
          ...result,
          ...(await openingStockOf(fyo, saved)),
        },
        reference: { schemaName, name: saved.name as string },
      };
    },
  };
}

export const createDraftPurchaseReceipt = createStockTool(PURCHASE_RECEIPT);
export const createDraftShipment = createStockTool(SHIPMENT);
export const createDraftStockMovement = createStockTool(STOCK_MOVEMENT);

const updateInput = s.object({
  ...writeFields,
  schemaName: s.enum(
    STOCK_SCHEMAS,
    'Type of the draft stock document to change.'
  ),
  name: s.string({
    max: 200,
    description: 'Draft name, e.g. "PREC-1001", "SHPM-1001", "SMOV-1001".',
  }),
  party: s.optional(
    s.string({
      max: 200,
      description:
        'PurchaseReceipt: the supplier; Shipment: the customer. Not for a StockMovement.',
    })
  ),
  movementType: s.optional(s.enum(MOVEMENT_TYPES, 'StockMovement only.')),
  date: s.date('Document date, YYYY-MM-DD.'),
  items: s.array(
    s.object({
      ...lineFields,
      location: s.optional(
        s.string({
          max: 140,
          description: 'PurchaseReceipt and Shipment lines.',
        })
      ),
      fromLocation: s.optional(
        s.string({ max: 140, description: 'StockMovement lines.' })
      ),
      toLocation: s.optional(
        s.string({ max: 140, description: 'StockMovement lines.' })
      ),
      rate: s.optional(
        s.money({
          description:
            'As on create: required on purchase receipt and material receipt lines.',
        })
      ),
      account: s.optional(
        s.string({
          max: 200,
          description: 'StockMovement receipt or issue lines.',
        })
      ),
      orderItem: s.optional(
        s.string({
          max: 200,
          description:
            'Only for a draft made from an order, where the order has the item on several lines: which of them.',
        })
      ),
    }),
    { min: 1, max: 200 }
  ),
  terms: s.optional(s.string({ max: 5000 })),
});

export const updateDraftStockDocument: WriteTool = {
  name: 'update_draft_stock_document',
  kind: 'write',
  description:
    "#18: replace the content of a DRAFT purchase receipt, shipment or stock movement (party or movement type, date, all lines), validated as on create. Posts nothing. An approval for the previous content becomes stale (approvalsInvalidated). One made from an order stays linked to it: its party and items stay the order's.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const schemaName = input.schemaName;
    const doc = await loadDoc(fyo, schemaName, input.name, 'name');
    // #21: a till session's shipment is changed by the till only.
    await assertNotTillDocument(fyo, schemaName, input.name, "it's changed");
    // Issue 268: withdrawn, and it waits as it is for a person.
    await assertNotWaitingAfterWithdrawal(fyo, schemaName, input.name);
    if (doc.submitted || doc.cancelled) {
      throw conflict(
        `${schemaName} ${input.name} is ${
          doc.cancelled ? 'cancelled' : 'submitted'
        }; only drafts can be changed`,
        {
          field: 'name',
          status: doc.cancelled ? 'Cancelled' : 'Submitted',
        }
      );
    }
    if (doc.returnAgainst) {
      throw fieldError(
        'name',
        `${input.name} is a return against ${String(
          doc.returnAgainst
        )}; it cannot be changed here`,
        'BUSINESS_RULE_VIOLATION'
      );
    }
    const issues: FieldIssue[] = [];
    const movement = schemaName === STOCK_MOVEMENT;
    if (movement && input.party !== undefined)
      issues.push({ field: 'party', message: 'a stock movement has no party' });
    if (!movement && input.movementType !== undefined)
      issues.push({
        field: 'movementType',
        message: `a ${schemaName} has no movement type`,
      });
    if (!movement && input.party === undefined)
      issues.push({ field: 'party', message: 'party is required' });
    if (movement && input.movementType === undefined)
      issues.push({
        field: 'movementType',
        message: 'movementType is required',
      });
    for (const [i, l] of input.items.entries()) {
      if (movement && l.location !== undefined)
        issues.push({
          field: `items[${i}].location`,
          message: 'a stock movement line uses fromLocation / toLocation',
        });
      if (
        !movement &&
        (l.fromLocation !== undefined ||
          l.toLocation !== undefined ||
          l.account !== undefined)
      ) {
        issues.push({
          field: `items[${i}]`,
          message: `a ${schemaName} line has one location and no account`,
          // agent r222 (Product/UX on ui r175): for a page's own words.
          code: 'STOCK_LINE_ONE_LOCATION',
          params: { lineNumber: i + 1, item: l.item, documentType: schemaName },
        });
      }
      if (schemaName === PURCHASE_RECEIPT && l.rate === undefined) {
        issues.push({
          field: `items[${i}].rate`,
          message:
            'a purchase receipt line needs its rate: the value the stock comes in at',
        });
      }
    }
    if (issues.length) throw validationError(issues);
    // Issue 460: one made from an order keeps its order lines.
    const orderLines = await orderLinesFor(fyo, doc, input.items, input.party);
    const content = contentOf(schemaName, input as Record<string, unknown>);
    await validateStock(fyo, content);
    const hashBefore = documentHash(doc);
    await applyStock(fyo, doc, content);
    for (const [i, row] of ((doc.items as Doc[]) ?? []).entries())
      if (orderLines[i]) await row.set('orderItem', orderLines[i]);
    // #19: a receipt or shipment made from an invoice stays within it.
    const past = await transferPastInvoice(fyo, doc);
    if (past.length) throw validationError(past);
    const before = checkStock(fyo, doc, content);
    if (before.length)
      throw coreChanged(
        before,
        'before saving; nothing was saved',
        'stock document'
      );
    const saved = await withDbTransaction(fyo, async () => {
      await call.attach(schemaName, input.name);
      await doc.sync();
      const stored = await loadDoc(fyo, schemaName, input.name, 'name');
      const after = checkStock(fyo, stored, content);
      if (after.length)
        throw coreChanged(
          after,
          'while saving; the draft is unchanged',
          'stock document'
        );
      return stored;
    });
    const hashAfter = documentHash(saved);
    const approvalsInvalidated = (
      await listApprovalRecords(fyo, { schemaName, name: input.name })
    )
      .filter(
        (a) =>
          (a.status === 'approved' || a.status === 'pending') &&
          a.contentHash !== hashAfter &&
          !contentMatches(a, approvalContent(saved, a.action))
      )
      .map((a) => a.id);
    return {
      result: {
        ...(await serializeStockDocument(fyo, saved)),
        changed: hashBefore !== hashAfter,
        approvalsInvalidated,
        ...(await creditedField(saved)),
      },
      reference: { schemaName, name: input.name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const optionalItemLocation = {
  item: s.optional(s.string({ max: 200, description: 'Only this item.' })),
  location: s.optional(
    s.string({ max: 140, description: 'Only this location.' })
  ),
};

async function checkFilters(
  fyo: Fyo,
  input: { item?: string; location?: string }
) {
  const issues: FieldIssue[] = [];
  if (input.item && !(await fyo.db.exists('Item', input.item)))
    issues.push({
      field: 'item',
      message: `Item "${input.item}" does not exist`,
      // Task vf1 (issue 153): the rule, for a page's own words.
      rule: 'unknown',
      params: { value: input.item },
    });
  if (input.location && !(await fyo.db.exists('Location', input.location))) {
    issues.push({
      field: 'location',
      message: `Location "${input.location}" does not exist`,
      // Task vf1 (issue 153): the rule, for a page's own words.
      rule: 'unknown',
      params: { value: input.location },
    });
  }
  if (issues.length) throw validationError(issues);
}

const ledgerInput = s.object({
  fromDate: s.optional(
    s.date('First day (inclusive); default: the first entry.')
  ),
  toDate: s.date('Last day (inclusive).'),
  ...optionalItemLocation,
});

export const getStockLedgerTool: ReadTool = {
  name: 'get_stock_ledger',
  kind: 'read',
  description:
    "#18: the stock ledger: every stock entry to toDate (from fromDate), in valuation order: date, item, location, quantity (+ in, − out), the value it adds, and the item's balance quantity and value at that location after it, with the document. Issue 221: an entry of quantity 0 from a purchase invoice (what: discountInStock) is the purchase invoice's discount on goods still in stock: a Vietnamese invoice's discount before tax on goods of the receipt it was made from, taken off their value. Issue 323: with what: notedInStock and a value of 0, it is a debit note's, for units still in stock: they keep their value until they go back to the supplier. Issue 358: with what: otherLineInStock it is from a purchase invoice, a debit note or a goods return: other goods of the receipt went back to the supplier than the document names, and it is what the goods still in stock change by. Issue 404: with what: averageInStock it is a goods return's at average cost: the difference between the supplier's price and what the books had the goods at, which went to the cost of the goods that are gone. A row of a Shipment or PurchaseReceipt has `invoices` ([{ schemaName, name, status }]: the one it was made from, or those made from it; empty for none), and one of a goods return `returnAgainst` and its credit or debit `note`.",
  input: ledgerInput,
  async run(ctx, input: InferShape<typeof ledgerInput.shape>) {
    const { fyo } = ctx;
    await checkFilters(fyo, input);
    if (input.fromDate && input.fromDate > input.toDate) {
      throw validationError([
        {
          field: 'toDate',
          message: `must be on or after fromDate (${input.fromDate})`,
          // Task vf1 (issue 153): the rule, for a page's own words.
          rule: 'onOrAfter',
          params: { after: 'fromDate', date: input.fromDate },
        },
      ]);
    }
    const rows = await stockLedger(fyo, {
      fromDate: input.fromDate,
      toDate: input.toDate,
      item: input.item,
      location: input.location,
    });
    const links = new Map<string, Awaited<ReturnType<typeof ledgerLinks>>>();
    for (const type of Object.keys(INVOICE_OF))
      links.set(
        type,
        await ledgerLinks(
          fyo,
          type,
          rows.flatMap((r) =>
            r.referenceType === type ? [r.referenceName] : []
          )
        )
      );
    return {
      fromDate: input.fromDate ?? null,
      toDate: input.toDate,
      count: rows.length,
      entries: rows.map((r) => ({
        date: r.date,
        item: r.item,
        location: r.location,
        ...(r.batch ? { batch: r.batch } : {}),
        quantity: r.quantity,
        valueChange: moneyToString(r.valueChange),
        balanceQuantity: r.balanceQuantity,
        balanceValue: moneyToString(r.balanceValue),
        referenceType: r.referenceType,
        referenceName: r.referenceName,
        ...links.get(r.referenceType)?.get(r.referenceName),
        // Issue 221: a purchase invoice's entry of no quantity.
        ...(r.moved
          ? { what: 'otherLineInStock' }
          : r.average
          ? { what: 'averageInStock' }
          : r.quantity === 0 && r.referenceType === 'PurchaseInvoice'
          ? { what: r.noted ? 'notedInStock' : 'discountInStock' }
          : {}),
      })),
    };
  },
};

const balanceInput = s.object({
  asOf: s.date('As at, YYYY-MM-DD (inclusive).'),
  ...optionalItemLocation,
});

export const getStockBalanceTool: ReadTool = {
  name: 'get_stock_balance',
  kind: 'read',
  description:
    '#18: quantity and value of each stock item per location as at asOf, and the total value.',
  input: balanceInput,
  async run(ctx, input: InferShape<typeof balanceInput.shape>) {
    const { fyo } = ctx;
    await checkFilters(fyo, input);
    const out = await stockBalance(fyo, input);
    return {
      asOf: out.asOf,
      valuationMethod: valuationMethodOf(fyo),
      rows: out.rows.map((r) => ({
        item: r.item,
        location: r.location,
        ...(r.batch ? { batch: r.batch } : {}),
        quantity: r.quantity,
        value: moneyToString(r.value),
      })),
      total: moneyToString(out.total),
    };
  },
};

const tieInput = s.object({ asOf: s.date('As at, YYYY-MM-DD (inclusive).') });

export const getStockValueTieTool: ReadTool = {
  name: 'get_stock_value_tie',
  kind: 'read',
  description:
    "#18: the stock's value (get_stock_balance's total) against the ledger balance of the stock in hand accounts as at asOf: `ties` true when they agree, else the difference. `oneWayMovements`, when there are any: posted material issues with a toLocation and receipts with a fromLocation, which moved goods while the ledger changed stock in hand: ask the Human whether the goods really went there (or came from there), even if they were sold since. If so, the stock is right and the accountant corrects the stock account with a journal entry. If not, cancel it (documents that used those goods since come first) and enter it again without that location. In a closed or filed period the accountant comes first. `ties` can be true with a wrong value in the stock: get_period_close_check has `stockOffValue` at a year's end. `costsOfCancelled` (issue 281), when there are any: posted documents that keep the cost of goods whose document was cancelled since (`cancelled`), while goods of the item, or a value, are left. It doesn't change `ties`. Say \"check\", never \"wrong\": it can have been kept on purpose. Later sales can move the difference into the cost of goods sold, but they don't correct earlier periods. With no goods left, the amount stays on the stock account until more come in: the Human asks the accountant about it before the year end. Never offer a journal entry alone for it: it can't change the cost that Pacioli carries in stock. The list can miss some: with average cost, and after a customer's return was cancelled.",
  input: tieInput,
  async run(ctx, input: InferShape<typeof tieInput.shape>) {
    const tie = await stockValueTie(ctx.fyo, input.asOf);
    const moved = await oneWayMovements(ctx.fyo, input.asOf);
    const kept = await costsOfCancelled(ctx.fyo, input.asOf);
    return {
      asOf: tie.asOf,
      stockValue: moneyToString(tie.stockValue),
      ledger: moneyToString(tie.ledger),
      accounts: tie.accounts.map((a) => ({
        account: a.account,
        balance: moneyToString(a.balance),
      })),
      difference: moneyToString(tie.difference),
      ties: tie.ties,
      ...(moved.length ? { oneWayMovements: moved } : {}),
      ...(kept.length
        ? {
            costsOfCancelled: kept.map(
              ({ referenceType, referenceName, cost, ...k }) => ({
                schemaName: referenceType,
                name: referenceName,
                ...k,
                cost: moneyToString(cost),
              })
            ),
          }
        : {}),
    };
  },
};

/* ------------------------------------------------------------------ */
/* Inventory settings                                                  */
/* ------------------------------------------------------------------ */

const SETTING_ACCOUNTS = [
  'stockInHand',
  'stockReceivedButNotBilled',
  'costOfGoodsSold',
  'stockReceiptAdjustment',
  'stockIssueAdjustment',
] as const;

/*
 * verifier-2 r41 item 1: the account type each stock account needs, as the
 * core's InventorySettings.filters declare it (the UI offers only those).
 * The adjustment accounts have no core filter; a receivable, payable or
 * stock account there would post to a control account or to the stock
 * itself, so they are refused.
 */
const SETTING_TYPES: Partial<Record<typeof SETTING_ACCOUNTS[number], string>> =
  {
    stockInHand: 'Stock',
    stockReceivedButNotBilled: 'Stock Received But Not Billed',
    costOfGoodsSold: 'Cost of Goods Sold',
  };
const CONTROL_TYPES = ['Receivable', 'Payable'];

function settingAccountProblem(
  setting: typeof SETTING_ACCOUNTS[number],
  name: string,
  acc: Record<string, unknown>
): string | null {
  if (acc.isGroup) return `Account "${name}" is a group; give a leaf account`;
  const type = (acc.accountType as string) || '';
  // #18: a second guard on the type's root (accountTypeRoots.ts): a Stock
  // account under Income would make the tie count income as stock.
  const rootProblem = typeRootProblem(name, type, acc.rootType as string);
  if (rootProblem) return `Account ${rootProblem}; ${setting} cannot be it`;
  const needed = SETTING_TYPES[setting];
  if (needed && type !== needed) {
    return `Account "${name}" is of type ${
      type || '(none)'
    }; ${setting} needs an account of type ${needed}. See get_chart_of_accounts for the types; change_account_type or create_account makes one`;
  }
  if (!needed && [...CONTROL_TYPES, 'Stock'].includes(type)) {
    return `Account "${name}" is of type ${type}; ${setting} is the other side of a stock movement, not ${
      type === 'Stock'
        ? 'a stock account'
        : 'a receivable or payable control account'
    }`;
  }
  return null;
}

async function inventorySettings(fyo: Fyo) {
  const st = fyo.singles.InventorySettings;
  const stockPosted = (await fyo.db.count('StockLedgerEntry')) > 0;
  return {
    valuationMethod: (st?.valuationMethod as string) || 'FIFO',
    valuationMethodLocked: stockPosted,
    defaultLocation: (st?.defaultLocation as string) || null,
    // #20.
    enableBatches: Boolean(st?.enableBatches),
    enableSerialNumber: Boolean(st?.enableSerialNumber),
    ...Object.fromEntries(
      SETTING_ACCOUNTS.map((k) => [k, (st?.[k] as string) || null])
    ),
    // core-dev-2 (lead r9 item 2): a stock in hand or cost of goods sold
    // that is a group, and what happens to it (the core's read).
    groupSettings: await inventorySettingsNotices(fyo),
  };
}

export const getInventorySettingsTool: ReadTool = {
  name: 'get_inventory_settings',
  kind: 'read',
  description:
    "#18: the inventory settings: valuationMethod (FIFO or MovingAverage; locked once stock has posted), the default location, and the accounts stock documents post to: stockInHand, stockReceivedButNotBilled (a receipt's other side until the bill), costOfGoodsSold (a shipment's), stockReceiptAdjustment and stockIssueAdjustment (a material receipt's and issue's). groupSettings lists a stockInHand or costOfGoodsSold that is a group account: state locked (stock has posted; set it to one of its accounts, the only change allowed), choose (none or several accounts under it) or moves (its one account is used on the next open), with the accounts under it.",
  input: s.object({}),
  async run(ctx) {
    return inventorySettings(ctx.fyo);
  },
};

const settingsInput = s.object({
  ...writeFields,
  valuationMethod: s.optional(
    s.enum(['FIFO', 'MovingAverage'] as const, 'Refused once stock has posted.')
  ),
  defaultLocation: s.optional(
    s.nullable(s.string({ max: 140 }), 'A location, or null for none.')
  ),
  enableBatches: s.optional(
    s.boolean(
      '#20: batches on stock lines (create_item hasBatch). Turning it off is refused while an item is batched.'
    )
  ),
  enableSerialNumber: s.optional(
    s.boolean(
      '#20: serial numbers on stock lines (create_item hasSerialNumber). Turning it off is refused while an item has serial numbers.'
    )
  ),
  stockInHand: s.optional(
    s.string({
      max: 200,
      description: 'The stock account (TT133 code or name; a leaf account).',
    })
  ),
  stockReceivedButNotBilled: s.optional(
    s.string({
      max: 200,
      description:
        "A purchase receipt's other side until the supplier's bill (TT133 code or name; a leaf account).",
    })
  ),
  costOfGoodsSold: s.optional(
    s.string({
      max: 200,
      description: "A shipment's debit (TT133 code or name; a leaf account).",
    })
  ),
  stockReceiptAdjustment: s.optional(
    s.string({
      max: 200,
      description:
        "A material receipt's credit when its line names none (TT133 code or name; a leaf account).",
    })
  ),
  stockIssueAdjustment: s.optional(
    s.string({
      max: 200,
      description:
        "A material issue's debit when its line names none (TT133 code or name; a leaf account).",
    })
  ),
});

export const updateInventorySettingsTool: WriteTool = {
  name: 'update_inventory_settings',
  kind: 'write',
  description:
    "#18: change the inventory settings: valuationMethod (refused once stock has posted, in the core's words), the default location, and the stock accounts. Give at least one. Master data: posts nothing; a stock draft whose posting changes becomes stale. Returns before and after.",
  input: settingsInput,
  async run(ctx, input: InferShape<typeof settingsInput.shape>, call) {
    const { fyo } = ctx;
    const values: Record<string, string | boolean> = {};
    const issues: FieldIssue[] = [];
    for (const k of SETTING_ACCOUNTS) {
      const ref = input[k];
      if (ref === undefined) continue;
      const res = await resolveAccountRef(fyo, ref);
      if (!res.ok) {
        issues.push({ field: k, message: res.message });
        continue;
      }
      const acc = await loadRaw(fyo, 'Account', res.name);
      const problem = acc ? settingAccountProblem(k, res.name, acc) : null;
      if (problem) issues.push({ field: k, message: problem });
      else values[k] = res.name;
    }
    if (input.defaultLocation !== undefined) {
      const loc = input.defaultLocation;
      if (loc && !(await fyo.db.exists('Location', loc))) {
        issues.push({
          field: 'defaultLocation',
          message: `Location "${loc}" does not exist`,
        });
      } else values.defaultLocation = loc ?? '';
    }
    if (input.valuationMethod !== undefined)
      values.valuationMethod = input.valuationMethod;
    // #20: off only while no item uses it.
    for (const [k, flag] of [
      ['enableBatches', 'hasBatch'],
      ['enableSerialNumber', 'hasSerialNumber'],
    ] as const) {
      const on = input[k];
      if (on === undefined) continue;
      const users = on
        ? []
        : ((await fyo.db.getAllRaw('Item', {
            fields: ['name'],
            filters: { [flag]: true },
            limit: 3,
          })) as { name: string }[]);
      if (users.length) {
        issues.push({
          field: k,
          message: `items use it (${users
            .map((u) => u.name)
            .join(', ')}); it can't be turned off while one does`,
        });
      } else values[k] = on;
    }
    if (!Object.keys(values).length && !issues.length) {
      issues.push({
        field: 'valuationMethod',
        message: 'give at least one setting to change',
      });
    }
    if (issues.length) throw validationError(issues);

    const before = await inventorySettings(fyo);
    const settings = await fyo.doc.getDoc('InventorySettings');
    await call.attach('InventorySettings', 'InventorySettings');
    // A single can't store an empty value (SingleValue.value is NOT NULL):
    // no default location is its row deleted.
    const clearLocation =
      values.defaultLocation === '' && before.defaultLocation !== null;
    if (values.defaultLocation === '') delete values.defaultLocation;
    try {
      for (const [k, v] of Object.entries(values)) {
        if ((before as Record<string, unknown>)[k] !== (v || null))
          await settings.set(k, v);
      }
      await settings.sync();
      if (clearLocation) {
        await fyo.db.delete('InventorySettings', 'defaultLocation');
        await settings.load();
      }
    } catch (err) {
      // Spike 04 r2: raw SQL text is logged, never returned.
      if (isRawDatabaseError(err)) {
        await settings.load();
        throw toAgentToolError(err);
      }
      // The core's refusal (the valuation method once stock has posted),
      // in its words, on the field it is about; nothing is kept.
      await settings.load();
      const message = (err as Error).message;
      throw validationError([
        {
          field: /valuation/i.test(message)
            ? 'valuationMethod'
            : Object.keys(values)[0],
          message,
        },
      ]);
    }
    return {
      result: { before, after: await inventorySettings(fyo) },
      reference: { schemaName: 'InventorySettings', name: 'InventorySettings' },
    };
  },
};
