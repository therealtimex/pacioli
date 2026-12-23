/**
 * Issue 317: what an approval says about a refund before it posts, from the
 * server's facts (agent-tools/refunds.ts): every other refund to the same
 * party that could be this one, the notes a payment on account may refund,
 * and what a tie leaves unexplained. Told, never a stop: Approve stays.
 *
 * A customer's refund and a supplier's are worded apart: they aren't one
 * word in Vietnamese or Polish.
 */
import type { RefundCheckView } from '../../../agent-tools/viewTypes';

export type RefundCheck = RefundCheckView;
type Ref = { schemaName: string; name: string };
type T = (key: string, params?: Record<string, string | number>) => string;
type Words = {
  t: T;
  money: (value: string) => string;
  day: (date: string | null) => string;
};

export interface RefundLine {
  text: string;
  /** The documents the sentence names, each a link. */
  documents: Ref[];
  /** false: a fact, not something to check. */
  check: boolean;
}

/** `refundCheck.x.customer` or `refundCheck.x.supplier`. */
const sided = (c: RefundCheck, key: string) =>
  `refundCheck.${key}.${c.sales ? 'customer' : 'supplier'}`;

type Other = RefundCheck['others'][number];

/** `last`: what the account shows is said once, after the last refund. */
function otherLine(
  c: RefundCheck,
  o: Other,
  { t, money, day }: Words,
  last: boolean
) {
  const params = {
    party: c.party,
    account: c.account,
    doc: o.name,
    date: day(o.date),
    amount: money(o.amount),
    owed: money(c.owed),
    notes: money(c.notesOwe),
    note: o.note ?? '',
  };
  const documents = [{ schemaName: o.schemaName, name: o.name }];
  if (o.note) {
    documents.push({ schemaName: c.noteType, name: o.note });
    return { text: t('refundCheck.sameAmount', params), documents };
  }
  if (o.state !== 'posted') {
    const state = t(`refundCheck.state.${o.state}`);
    const key = o.tie ? 'unpostedTie' : 'unposted';
    return { text: t(sided(c, key), { ...params, state }), documents };
  }
  return {
    text: [
      t(sided(c, c.strong ? 'maybe' : 'also'), params),
      ...(o.left ? [t('refundCheck.left', { left: money(o.left) })] : []),
      ...(c.strong && last ? [t(sided(c, 'less'), params)] : []),
    ].join(' '),
    documents,
  };
}

/** A check in sentences, what to check first. */
export function refundLines(c: RefundCheck, w: Words): RefundLine[] {
  const { t, money, day } = w;
  const maybe = c.others.filter((o) => !o.note && o.state === 'posted');
  const out: RefundLine[] = c.others.map((o) => ({
    ...otherLine(c, o, w, o === maybe[maybe.length - 1]),
    check: true,
  }));
  const add = (text: string, documents: Ref[] = [], check = false) =>
    out.push({ text, documents, check });

  if (c.kind === 'onAccount') {
    const notes = c.notes
      .map((n) => `${n.name}, ${money(n.amount)}`)
      .join('; ');
    add(
      t(sided(c, c.notes.length ? 'toRefund' : 'noneToRefund'), {
        party: c.party,
        notes,
      }),
      c.notes.map((n) => ({ schemaName: c.noteType, name: n.name })),
      c.notes.length > 0
    );
  }
  const { tie } = c;
  if (tie) {
    const refund = { schemaName: tie.schemaName, name: tie.name };
    if (tie.unexplained)
      add(
        t(sided(c, 'unexplained'), {
          party: c.party,
          owed: money(tie.unexplained),
          doc: tie.name,
        }),
        [refund],
        true
      );
    add(
      t('refundCheck.tie', {
        doc: tie.name,
        date: day(tie.date),
        note: c.note ?? '',
      }),
      [refund, ...(c.note ? [{ schemaName: c.noteType, name: c.note }] : [])]
    );
    if (tie.heldTax)
      add(
        t('refundCheck.heldTax', {
          amount: money(tie.heldTax.amount),
          date: day(tie.heldTax.date),
          due: day(tie.heldTax.insteadOf),
        })
      );
  }
  if (c.restMayBeTax)
    add(
      t('refundCheck.withheldTax', {
        amount: money(c.restMayBeTax),
        party: c.party,
      })
    );
  return out;
}

/** The checks to look at before deciding. */
export const toCheck = (checks: RefundCheck[] | undefined) =>
  (checks ?? []).filter((c) => c.toCheck);

/** An entry that ties a refund: its check names both documents already. */
export const tiesRefund = (checks: RefundCheck[] | undefined) =>
  (checks ?? []).some((c) => c.kind === 'tie');

/** One line above the decision for what there is to check; null: nothing. */
export function refundShort(
  checks: RefundCheck[] | undefined,
  t: T
): string | null {
  const [c] = toCheck(checks);
  if (!c) return null;
  const key = c.others.length
    ? 'others'
    : c.tie?.unexplained
    ? 'deposit'
    : 'notes';
  return t(`refundCheck.short.${key}`, {
    party: c.party,
    doc: c.tie?.name ?? '',
  });
}
