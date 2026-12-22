/**
 * Issues 256 and 261: `taxChosen`, the taxes Pacioli chose on an invoice
 * drafted from a receipt, a shipment or an order
 * (models/baseModels/Tax/counterpartTax.ts), for the person who approves it.
 *
 * Read from the recorded answer of the call that made the draft, never
 * worked out again: a tax the agent stated is not Pacioli's choice, and the
 * item may have changed since. A line's note goes once that row is gone (the
 * lines were sent again) or carries another item or tax. No record, or one
 * that can't be read: no note, and the page still opens.
 *
 * For display only: not in contentHash, the snapshot, the posting or the
 * signature, and never a reason to refuse.
 */
import type { Fyo } from 'fyo';
import { CHOSEN_FROM, ChosenTax } from 'models/baseModels/Tax/counterpartTax';
import { ModelNameEnum } from 'models/types';
import { AGENT_TOOL_CALL } from './store';
import type { TaxChosenView } from './viewTypes';

const TOOLS: Record<string, string[]> = {
  [ModelNameEnum.PurchaseInvoice]: [
    'draft_invoice_from_receipt',
    'draft_invoice_from_order',
  ],
  [ModelNameEnum.SalesInvoice]: [
    'draft_invoice_from_shipment',
    'draft_invoice_from_order',
  ],
};

const TEXT = ['row', 'item', 'tax'] as const;

/** The choices in a call's answer or its checkpoint; [] when unreadable. */
export function chosenIn(recorded: unknown): ChosenTax[] {
  const list = (recorded as { taxChosen?: unknown } | null)?.taxChosen;
  if (!Array.isArray(list)) return [];
  return (list as (Partial<ChosenTax> | null)[]).filter(
    (c): c is ChosenTax =>
      !!c &&
      Number.isInteger(c.line) &&
      TEXT.every((k) => typeof c[k] === 'string' && c[k]) &&
      typeof c.itemTax === 'string' &&
      (CHOSEN_FROM as readonly string[]).includes(String(c.from))
  );
}

/** One choice in the agent's words. */
function noteOf(c: ChosenTax, bill: boolean): string {
  const { line, item, itemTax, tax } = c;
  const order = String(c.order);
  const orderTax = String(c.orderTax);
  const other = bill ? 'sales' : 'purchases';
  const check = bill
    ? "Check it against the supplier's invoice."
    : 'Check that it is right for this sale.';
  const matched = `is for ${other}, so Pacioli used the ${
    bill ? 'purchase' : 'sales'
  } template of the same rate and kind. ${check}`;
  const asOrdered = `, as on order ${order}.`;
  const itemsOwn = ", the item's tax.";
  const said: Record<ChosenTax['from'], string> = {
    counterpart: `. The item's own tax, ${itemTax}, ${matched}`,
    order: `${asOrdered} The item's own tax, ${itemTax}, is for ${other}.`,
    orderDiffers: `${asOrdered} The item's tax is ${itemTax}. ${check}`,
    orderOnly: `${asOrdered} The item has no tax. ${check}`,
    orderCounterpart: `. The tax on order ${order}, ${orderTax}, ${matched}`,
    itemCutEnded: `${itemsOwn} Order ${order} says ${orderTax}, but ${String(
      c.why
    )}. ${check}`,
    itemOrderNoGst: `${itemsOwn} Order ${order} says ${orderTax}, which needs a GST registration number, and this company has none in Settings. ${check}`,
    itemOrderOther: `${itemsOwn} Order ${order} says ${orderTax}, which is for ${other}, and Pacioli can't tell which ${
      bill ? 'purchase' : 'sales'
    } template stands for it. ${check}`,
    itemOrderNone: `${itemsOwn} Order ${order} has no tax on this line, so ${
      bill
        ? "check whether the supplier's invoice charges it."
        : 'check whether this sale is taxed.'
    }`,
  };
  return `Line ${line}, ${item}: ${tax}${said[c.from]}`;
}

/** The agent's words for each choice; the pages word it from the fields. */
export function withNotes(
  schemaName: string,
  chosen: ChosenTax[]
): TaxChosenView[] {
  const bill = schemaName === ModelNameEnum.PurchaseInvoice;
  return chosen.map((c) => {
    const { line, row, item, itemTax, tax, from, order, orderTax, why } = c;
    return {
      line,
      row,
      item,
      itemTax,
      tax,
      from,
      ...(order ? { order } : {}),
      ...(orderTax ? { orderTax } : {}),
      ...(why ? { why } : {}),
      note: noteOf(c, bill),
    };
  });
}

function parsed(response: unknown): unknown {
  if (typeof response !== 'string') return null;
  const answer = JSON.parse(response) as { checkpoint?: unknown } | null;
  // A call interrupted after its draft was saved kept them as a checkpoint.
  return answer?.checkpoint ?? answer;
}

/** `{ taxChosen }` for an invoice Pacioli chose a tax on; else nothing. */
export async function withTaxChosen(
  fyo: Fyo,
  doc: { schemaName: string; name: string; action?: string }
): Promise<{ taxChosen?: TaxChosenView[] }> {
  const tools = TOOLS[doc.schemaName];
  // A cancellation posts no tax to check.
  if (!tools || doc.action === 'cancel') return {};
  try {
    const calls = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
      fields: ['response'],
      filters: {
        tool: ['in', tools],
        referenceType: doc.schemaName,
        referenceName: doc.name,
      },
    })) as { response: unknown }[];
    const recorded = calls.flatMap((c) => chosenIn(parsed(c.response)));
    if (!recorded.length) return {};
    const rows = (await fyo.db.getAllRaw(`${doc.schemaName}Item`, {
      fields: ['name', 'item', 'tax'],
      filters: { parent: doc.name },
      orderBy: 'idx',
      order: 'asc',
    })) as { name: string; item: string; tax: string | null }[];
    const still = recorded.flatMap((c) => {
      const at = rows.findIndex((r) => r.name === c.row);
      const row = rows[at];
      return row && row.item === c.item && row.tax === c.tax
        ? [{ ...c, line: at + 1 }]
        : [];
    });
    return still.length ? { taxChosen: withNotes(doc.schemaName, still) } : {};
  } catch {
    return {};
  }
}
