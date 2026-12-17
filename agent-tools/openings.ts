/**
 * Task vn12 (issue 116): live Opening Entries side by side, and the opening's
 * stock (models/openings/openingStock.ts) in the tools' shape.
 *
 * An opening may be split over two entries (models/openings/bookStart.ts),
 * but the same balances entered twice double the books. `openingBeside` says
 * what two live ones share, for the person who approves.
 *
 * Read-only: nothing here posts, drafts, or changes what an approver signs.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  JournalLine,
  OpeningStock,
  journalLinesOf,
  liveOpeningEntries,
  openingStock,
} from 'models/openings/openingStock';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { OpeningBesideView } from './viewTypes';

const OPENING_ENTRY = 'Opening Entry';

/**
 * What the state means and what is still to do, for the agent to tell the
 * owner; null when there is nothing to say.
 */
export function openingStockNote(s: OpeningStock): string | null {
  const drafts = s.takenOutBy.filter((e) => !e.submitted).map((e) => e.name);
  const parts: string[] = [];
  if (s.state === 'twice')
    parts.push(
      `${moneyToString(
        s.twice
      )} of opening stock is counted twice: it is in the opening and was also received item by item. The entry that takes it out is still to come: in Vietnam, create_draft_opening_stock_offset.`
    );
  if (s.state === 'waiting')
    parts.push(
      `The opening’s stock stays counted twice until ${drafts.join(
        ', '
      )} posts.`
    );
  if (s.state === 'changed') {
    const tools = s.takenOutBy.filter((e) => e.byTool);
    const posted = tools.filter((e) => e.submitted).map((e) => e.name);
    const unposted = tools.filter((e) => !e.submitted).map((e) => e.name);
    parts.push(
      `The opening’s stock has changed since it was taken out: ${s.accounts
        .flatMap((a) =>
          a.mismatch
            ? [
                `on ${a.account} ${moneyToString(
                  a.mismatch.taken
                )} is taken out and the opening holds ${moneyToString(
                  a.mismatch.holds
                )}`,
              ]
            : []
        )
        .join(
          '; '
        )}. So the stock in the books isn’t the items’ value. To correct it: ${[
        posted.length ? `cancel ${posted.join(', ')}` : '',
        unposted.length ? `discard ${unposted.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join(' and ')}${
        s.entries.length
          ? ', then create_draft_opening_stock_offset again.'
          : '. Once an opening entry holds the stock again, create_draft_opening_stock_offset.'
      }`
    );
  }
  if (s.state !== 'changed' && s.takenOutBy.length && !s.difference.isZero())
    parts.push(
      `The items come to ${moneyToString(
        s.received
      )} and the opening’s stock taken out to ${moneyToString(
        s.takenOut
      )}, so this left ${moneyToString(s.difference.abs())} on ${String(
        s.receiptAccount
      )} in ${
        s.difference.isPositive()
          ? 'debit (fewer goods than the opening said)'
          : 'credit (more goods than the opening said)'
      }. Pacioli doesn’t write it off: if that isn’t done yet, check the items, then ask the accountant.`
    );
  return parts.length ? parts.join(' ') : null;
}

/** `openingStock` as the tools return it: amounts as decimal strings. */
export function openingStockView(s: OpeningStock) {
  return {
    date: s.date,
    entries: s.entries,
    state: s.state,
    accounts: s.accounts.map((a) => ({
      account: a.account,
      opening: moneyToString(a.opening),
      takenOut: moneyToString(a.takenOut),
      left: moneyToString(a.left),
      usuallyByItem: a.byItem,
    })),
    receiptAccount: s.receiptAccount,
    receipts: s.receipts.map((r) => ({
      name: r.name,
      submitted: r.submitted,
      value: moneyToString(r.value),
      items: r.items.map((i) => ({ ...i, value: moneyToString(i.value) })),
    })),
    received: moneyToString(s.received),
    takenOutBy: s.takenOutBy,
    countedTwice: moneyToString(s.twice),
    leftOnReceiptAccount: moneyToString(s.difference),
    note: openingStockNote(s),
  };
}

/**
 * What an unposted Opening Entry shares with the other live ones; null when
 * it is alone and its stock is counted once. Worked out when it is shown, so
 * it doesn't matter how the draft was made or which came first.
 */
export async function openingBeside(
  fyo: Fyo,
  doc: Doc
): Promise<OpeningBesideView | null> {
  if (
    doc.schemaName !== ModelNameEnum.JournalEntry ||
    doc.entryType !== OPENING_ENTRY ||
    doc.submitted ||
    doc.cancelled
  )
    return null;
  const others = (await liveOpeningEntries(fyo)).filter(
    (o) => o.name !== doc.name
  );
  const lines = await journalLinesOf(fyo, [
    String(doc.name),
    ...others.map((o) => o.name),
  ]);
  const key = (l: JournalLine) => `${l.account}\u0000${l.party ?? ''}`;
  const totals = (entry: string) => {
    const m = new Map<string, JournalLine>();
    for (const l of lines.filter((x) => x.entry === entry)) {
      const had = m.get(key(l));
      m.set(key(l), had ? { ...had, net: had.net.add(l.net) } : l);
    }
    return m;
  };
  const here = totals(String(doc.name));
  const both: OpeningBesideView['both'] = [];
  for (const o of others)
    for (const [k, l] of totals(o.name)) {
      const own = here.get(k);
      if (own)
        both.push({
          account: l.account,
          party: l.party,
          here: moneyToString(own.net),
          there: moneyToString(l.net),
          entry: o.name,
        });
    }
  const stock = await openingStock(fyo);
  const holds = stock?.entries.map((e) => e.name) ?? [];
  let mark: OpeningBesideView['stock'] = null;
  if (holds.includes(String(doc.name))) {
    if (holds.length > 1)
      mark = {
        why: 'openings',
        entries: holds.filter((n) => n !== doc.name),
      };
    else if (stock!.state === 'twice')
      mark = {
        why: 'receipts',
        here: true,
        value: moneyToString(stock!.twice),
        receipts: stock!.receipts.map((r) => r.name),
      };
  }
  // Another opening holds the stock and it was received item by item too.
  else if (others.length && stock?.state === 'twice')
    mark = {
      why: 'receipts',
      here: false,
      value: moneyToString(stock.twice),
      receipts: stock.receipts.map((r) => r.name),
    };
  return others.length || mark ? { others, both, stock: mark } : null;
}
