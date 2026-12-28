/**
 * Task small75: a shipment that was drafted from an invoice without a date
 * has the invoice's (stockLinks.ts). Nobody said that the goods leave on that
 * day, so its approval says it in a plain note.
 *
 * Read from the recorded answer of the call that made the draft, as
 * taxChosen.ts reads its choices: with a `dateNote` no date was given. The
 * note goes once the draft has another date. No record, or one that can't be
 * read: no note, and the page still opens. Not signed, never a refusal.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { dateToISO } from './money';
import { AGENT_TOOL_CALL } from './store';
import type { DatedAsInvoiceView } from './viewTypes';

const SHIPMENT = ModelNameEnum.Shipment;
type Named = { schemaName: string; name: string; action?: string };

/** What the agent is told when it gave no date. */
export const dateNoteOf = (date: string, receipt: boolean): string =>
  `Dated ${date}, as the ${
    receipt ? 'bill' : 'invoice'
  }, because no date was given. Ask the Human on which day the goods ${
    receipt ? 'came in' : 'leave or left'
  }. If it is that day, change nothing. If it is another day, change it with update_draft_stock_document before request_approval: its \`party\` (the ${
    receipt ? 'supplier' : 'customer'
  }), the new \`date\`, and as \`items\` all its lines, of each only \`item\`, \`quantity\`, \`location\` and \`rate\`, and \`batch\`, \`serialNumbers\`, \`costCenter\` and \`project\` where it has them.`;

/** One that can't be read takes the note from its own shipment only. */
function answerOf(response: unknown): Record<string, unknown> | null {
  try {
    return JSON.parse(String(response)) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

/** Each of the documents that it is so of. */
export async function datedAsInvoice(
  fyo: Fyo,
  documents: Named[]
): Promise<(DatedAsInvoiceView & { schemaName: string; name: string })[]> {
  const names = documents
    // A cancellation takes the goods back on the shipment's own day.
    .filter((d) => d.schemaName === SHIPMENT && d.action !== 'cancel')
    .map((d) => d.name);
  if (!names.length) return [];
  try {
    const calls = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
      fields: ['response', 'referenceName'],
      filters: {
        tool: 'draft_shipment_from_invoice',
        referenceType: SHIPMENT,
        referenceName: ['in', names],
      },
    })) as { response: unknown; referenceName: string }[];
    const given = new Map<string, string>();
    for (const { response, referenceName } of calls) {
      const answer = answerOf(response);
      if (answer?.dateNote && typeof answer.date === 'string')
        given.set(referenceName, answer.date);
    }
    if (!given.size) return [];
    const rows = (await fyo.db.getAllRaw(SHIPMENT, {
      fields: ['name', 'date', 'backReference'],
      filters: { name: ['in', [...given.keys()]] },
    })) as { name: string; date: string; backReference: string | null }[];
    const byName = new Map(rows.map((r) => [r.name, r]));
    return names.flatMap((name) => {
      const row = byName.get(name);
      const date = row && dateToISO(row.date);
      return row?.backReference && date && date === given.get(name)
        ? [{ schemaName: SHIPMENT, name, date, invoice: row.backReference }]
        : [];
    });
  } catch {
    return [];
  }
}

/** `{ datedAsInvoice }` for one approval, or nothing. */
export async function withDatedAsInvoice(
  fyo: Fyo,
  document: Named
): Promise<{ datedAsInvoice?: DatedAsInvoiceView }> {
  const [one] = await datedAsInvoice(fyo, [document]);
  return one
    ? { datedAsInvoice: { date: one.date, invoice: one.invoice } }
    : {};
}
