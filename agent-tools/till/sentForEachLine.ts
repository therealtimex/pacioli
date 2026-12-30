/**
 * Issue 464: until each line of a sale had its own box, the till's return form
 * had one for an item, and sent what was typed in it for every line of the
 * item: 1 typed, 2 recorded, and twice the money paid back. Each till request
 * is kept as it was sent (AgentToolCall), so those returns are known for
 * certain: the item is in the request more than once, at the same quantity,
 * and no line is named. Whether it was too much only the shop knows: somebody
 * may have typed half on purpose. Read only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { dateToISO, moneyToString } from '../money';
import { AGENT_TOOL_CALL } from '../store';

type Raw = Record<string, unknown>;
export interface SentForEachLine {
  name: string;
  date: string;
  returnAgainst: string;
  session: string;
  /** Not yet: it can still be discarded in its session. */
  posted: boolean;
  /** Paid back or credited for the whole return. */
  total: string;
  goods: { item: string; typed: number; recorded: number }[];
}

const goodsOf = (request: unknown): SentForEachLine['goods'] => {
  let lines: Raw[] = [];
  try {
    lines = ((JSON.parse(String(request)) as Raw)?.lines as Raw[]) ?? [];
  } catch {
    // Nothing is known of it.
  }
  if (!Array.isArray(lines)) return [];
  const byItem = new Map<string, number[]>();
  for (const l of lines)
    if ((l.line ?? null) === null)
      byItem.set(String(l.item), [
        ...(byItem.get(String(l.item)) ?? []),
        Math.abs(Number(l.quantity)),
      ]);
  return [...byItem]
    .filter(([, sent]) => sent.length > 1 && sent.every((q) => q === sent[0]))
    .map(([item, sent]) => ({
      item,
      typed: sent[0],
      recorded: Number((sent[0] * sent.length).toFixed(9)),
    }));
};

export async function sentForEachLine(
  fyo: Fyo,
  { fromDate, toDate }: { fromDate: string; toDate: string }
): Promise<SentForEachLine[]> {
  const calls = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['referenceName', 'request'],
    filters: { tool: 'till_return', status: 'completed' },
  })) as Raw[];
  const found: SentForEachLine[] = [];
  for (const call of calls) {
    const goods = goodsOf(call.request);
    if (!goods.length) continue;
    // None any more, where it was discarded in its session.
    const [r] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: [
        'name',
        'date',
        'returnAgainst',
        'tillSession',
        'submitted',
        'grandTotal',
      ],
      filters: { name: String(call.referenceName), cancelled: false },
    })) as Raw[];
    const date = r && dateToISO(r.date);
    if (!date || date < fromDate || date > toDate) continue;
    found.push({
      name: String(r.name),
      date,
      returnAgainst: String(r.returnAgainst),
      session: String(r.tillSession),
      posted: !!Number(r.submitted),
      total: moneyToString(fyo.pesa(String(r.grandTotal)).abs()),
      goods,
    });
  }
  return found.sort((a, b) =>
    a.date === b.date
      ? a.name.localeCompare(b.name)
      : a.date.localeCompare(b.date)
  );
}
