/**
 * Issue 256: `taxChosen`, the taxes Pacioli chose on an invoice drafted from
 * a receipt or a shipment (models/baseModels/Tax/counterpartTax.ts), for the
 * person who approves it.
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
import type { ChosenTax } from 'models/baseModels/Tax/counterpartTax';
import { ModelNameEnum } from 'models/types';
import { AGENT_TOOL_CALL } from './store';
import type { TaxChosenView } from './viewTypes';

const TOOL: Record<string, string> = {
  [ModelNameEnum.PurchaseInvoice]: 'draft_invoice_from_receipt',
  [ModelNameEnum.SalesInvoice]: 'draft_invoice_from_shipment',
};

const FROM = ['counterpart', 'order', 'orderCounterpart'];
const TEXT = ['row', 'item', 'itemTax', 'tax'] as const;

/** The choices in a call's answer or its checkpoint; [] when unreadable. */
export function chosenIn(recorded: unknown): ChosenTax[] {
  const list = (recorded as { taxChosen?: unknown } | null)?.taxChosen;
  if (!Array.isArray(list)) return [];
  return (list as (Partial<ChosenTax> | null)[]).filter(
    (c): c is ChosenTax =>
      !!c &&
      Number.isInteger(c.line) &&
      TEXT.every((k) => typeof c[k] === 'string' && c[k]) &&
      FROM.includes(String(c.from))
  );
}

/** The agent's words for each choice; the pages word it from the fields. */
export function withNotes(
  schemaName: string,
  chosen: ChosenTax[]
): TaxChosenView[] {
  const bill = schemaName === ModelNameEnum.PurchaseInvoice;
  return chosen.map((c) => {
    const { line, row, item, itemTax, tax, from, order, orderTax } = c;
    const head = `Line ${line}, ${item}: ${tax}`;
    const start =
      from === 'orderCounterpart'
        ? `The tax on order ${String(order)}, ${String(orderTax)}`
        : `The item's own tax, ${itemTax}`;
    const note =
      from === 'order'
        ? `${head}, as on order ${String(
            order
          )}. The item's own tax, ${itemTax}, is for ${
            bill ? 'sales' : 'purchases'
          }.`
        : `${head}. ${start}, is for ${
            bill ? 'sales' : 'purchases'
          }, so Pacioli used the ${
            bill ? 'purchase' : 'sales'
          } template of the same rate and kind. ${
            bill
              ? "Check it against the supplier's invoice."
              : 'Check that it is right for this sale.'
          }`;
    return {
      line,
      row,
      item,
      itemTax,
      tax,
      from,
      ...(order ? { order } : {}),
      ...(orderTax ? { orderTax } : {}),
      note,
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
  const tool = TOOL[doc.schemaName];
  // A cancellation posts no tax to check.
  if (!tool || doc.action === 'cancel') return {};
  try {
    const calls = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
      fields: ['response'],
      filters: {
        tool,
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
