/**
 * Issues 328, 383: a cancel, or a draft, asked for again after it was rejected
 * (agent-tools/lastDecision.ts): the sentences above the decision, what of the
 * draft changed since, and why one can't be approved or its approval no longer
 * counts.
 */
import { amt, day, num, zonedDay } from './format';
import { exemptionWords } from './view';
import type { ApprovalView, Batch, RejectedBeforeView } from './view';

type Params = Record<string, string | number>;
export interface Words {
  t: (key: string, params?: Params) => string;
  tn: (key: string, count: number, params?: Params) => string;
}

/**
 * A reason in the sentence, which ends it with its own full stop; the whole
 * of it is in the list.
 */
const QUOTED = 160;
export function quoted(text: string): string {
  const one = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/([^.])\.$/, '$1');
  const letters = Array.from(one);
  return letters.length > QUOTED
    ? `${letters.slice(0, QUOTED).join('').trimEnd()}…`
    : one;
}

type Rejected = RejectedBeforeView['last'][number];

/**
 * Of a cancel, a draft, or only of other drafts like it (issue 383) or of the
 * cancel of what it undoes (issue 389).
 */
export function rejectedTitle(
  r: RejectedBeforeView,
  draft: boolean,
  t: Words['t']
): string {
  if (!draft) return t('rejectedBefore.title');
  const undoes = r.last[0]?.undoes;
  if (undoes && r.last.every((x) => x.undoes))
    return t('rejectedBefore.draft.titleUndoes', { name: undoes.name });
  return t(
    r.last.every((x) => x.as || x.undoes)
      ? 'rejectedBefore.draft.titleLike'
      : 'rejectedBefore.draft.title'
  );
}

/**
 * What was rejected, when it wasn't this draft; null when it was. `document`:
 * the draft by its kind and number, where the page doesn't show them beside it.
 */
export function rejectedInstead(
  r: Pick<Rejected, 'as' | 'undoes'>,
  t: Words['t'],
  document?: string
): string | null {
  if (r.undoes)
    return document
      ? t('rejectedBefore.draft.undoesNamed', {
          document,
          name: r.undoes.name,
        })
      : t('rejectedBefore.draft.undoes', { name: r.undoes.name });
  return r.as ? t('rejectedBefore.draft.as', { name: r.as }) : null;
}

const whoOf = (r: Rejected, t: Words['t']): string =>
  !r.by
    ? t('rejectedBefore.someone')
    : r.byKind === 'delegate'
    ? t('rejectedBefore.delegate', { id: r.by })
    : r.by;

/** "2 times, last on 23 December by Mai: “…”. The agent now writes: “…”." */
export function rejectedBeforeAbove(
  r: RejectedBeforeView,
  requestReason: string,
  { t, tn }: Words,
  document?: string
): string {
  const last = r.last[0];
  return [
    tn('rejectedBefore.above', r.count, {
      date: last.at ? zonedDay(last.at) : t('rejectedBefore.noDate'),
      who: whoOf(last, t),
      reason: quoted(last.reason ?? ''),
    }),
    t('rejectedBefore.now', { reason: quoted(requestReason) }),
    ...[rejectedInstead(last, t, document) ?? []].flat(),
    // A cancel changes nothing of its document (issue 328).
    ...(last.changed === undefined ? [] : [changedShort(last.changed, t)]),
  ].join(' ');
}

/* ---- issue 383: what changed since ---- */

type Changed = Rejected['changed'];
const PARTS = [
  'date',
  'invoiceDate',
  'party',
  'exemption',
  'items',
  'batches',
  'madeFrom',
  'remittance',
  'posting',
] as const;

/**
 * Issue 258: the rejected request showed no date on the invoice. A request
 * from before v0.4.69 never did, so whether the date changed isn't known.
 */
const isDateNew = (c: NonNullable<Changed>) =>
  !!c.invoiceDate && !c.invoiceDate.was;

/** So many rows of each, before and now; the document itself has them all. */
const ROWS = 5;
/** Issue 457: the batches that the rejected request didn't name: "L1, L2". */
function batchNames(c: NonNullable<Changed>, t: Words['t']): string {
  const names = [...new Set((c.batches?.now ?? []).map((b) => b.batch))];
  const said = names.slice(0, ROWS).join(', ');
  return names.length > ROWS
    ? `${said} ${t('rejectedBefore.more', { count: names.length - ROWS })}`
    : said;
}

/** "Changed since then: date, lines." */
export function changedShort(c: Changed, t: Words['t']): string {
  if (!c) return t('rejectedBefore.changedUnknown');
  const notShown = [
    ...(isDateNew(c)
      ? [t('rejectedBefore.dateNew', { date: day(c.invoiceDate?.now ?? '') })]
      : []),
    ...(c.batches?.notNamed
      ? [t('rejectedBefore.batchesNew', { batches: batchNames(c, t) })]
      : []),
    ...(c.madeFrom?.now && !c.madeFrom.was
      ? [t('rejectedBefore.madeFromNew', { name: c.madeFrom.now })]
      : []),
    ...(c.remittance?.now && !c.remittance.was
      ? [t('rejectedBefore.remittanceNew', { year: c.remittance.now.year })]
      : []),
  ];
  const what = PARTS.filter(
    (p) =>
      c[p] &&
      !(p === 'invoiceDate' && isDateNew(c)) &&
      !(p === 'batches' && c.batches?.notNamed) &&
      !((p === 'madeFrom' || p === 'remittance') && !c[p]?.was)
  ).map((p) => t(`rejectedBefore.part.${p}`));
  if (!what.length && !notShown.length) return t('rejectedBefore.changedNot');
  return [
    ...(what.length
      ? [t('rejectedBefore.changed', { what: what.join(', ') })]
      : []),
    ...notShown,
  ].join(' ');
}

/** What it was and what it is now, for each kind of change. */
export interface ChangedRows {
  what: string;
  was: string[];
  now: string[];
}
export function changedRows(c: Changed, t: Words['t']): ChangedRows[] {
  if (!c) return [];
  const none = t('rejectedBefore.nothing');
  const rows = <T>(all: T[], one: (r: T) => string) =>
    !all.length
      ? [none]
      : [
          ...all.slice(0, ROWS).map(one),
          ...(all.length > ROWS
            ? [t('rejectedBefore.more', { count: all.length - ROWS })]
            : []),
        ];
  const parts = (...all: (string | null)[]) => all.filter(Boolean).join(', ');
  const remitted = (r: NonNullable<typeof c.remittance>['now']) =>
    !r
      ? [none]
      : [
          `${t('field.profitRemittanceYear')}: ${r.year}`,
          ...(r.noticeDate
            ? [`${t('field.remittanceNoticeDate')}: ${day(r.noticeDate)}`]
            : []),
        ];
  const said = {
    date: c.date && { was: [day(c.date.was)], now: [day(c.date.now)] },
    invoiceDate: c.invoiceDate &&
      !isDateNew(c) && {
        was: [day(c.invoiceDate.was ?? '')],
        now: [c.invoiceDate.now ? day(c.invoiceDate.now) : none],
      },
    party: c.party && {
      was: [c.party.was ?? none],
      now: [c.party.now ?? none],
    },
    // Issue 407: whether a US sale counts as tax-exempt.
    exemption: c.exemption && {
      was: [exemptionWords(c.exemption.was, t)],
      now: [exemptionWords(c.exemption.now, t)],
    },
    items:
      c.items &&
      both(c.items, (all) =>
        rows(all, (r) =>
          parts(
            r.item,
            r.quantity === null
              ? r.rate && num(r.rate)
              : `${num(r.quantity)} × ${num(r.rate)}`,
            r.tax,
            r.account
          )
        )
      ),
    // Issue 457: which batch of the goods a line is for.
    batches:
      c.batches &&
      !c.batches.notNamed &&
      both(c.batches, (all) =>
        rows(all, (r) =>
          parts(
            r.item,
            r.quantity && num(r.quantity),
            t('doc.line.batch', { batch: r.batch })
          )
        )
      ),
    // Issue 457: what it was made from; a profit remittance's year and notice.
    madeFrom: c.madeFrom?.was && {
      was: [c.madeFrom.was],
      now: [c.madeFrom.now ?? none],
    },
    remittance: c.remittance?.was && {
      was: remitted(c.remittance.was),
      now: remitted(c.remittance.now),
    },
    posting:
      c.posting &&
      both(c.posting, (all) =>
        rows(all, (r) =>
          parts(
            r.account,
            r.party,
            Number(r.debit) ? `${amt(r.debit)} ${t('side.dr')}` : null,
            Number(r.credit) ? `${amt(r.credit)} ${t('side.cr')}` : null
          )
        )
      ),
  };
  return PARTS.flatMap((p) => {
    const s = said[p];
    return s ? [{ what: t(`rejectedBefore.label.${p}`), ...s }] : [];
  });
}
const both = <T>(c: { was: T[]; now: T[] }, say: (all: T[]) => string[]) => ({
  was: say(c.was),
  now: say(c.now),
});

/* ---- issue 383: a batch ---- */

/** "3 of its documents were rejected before, the last … by Mai: “…”." */
export function batchRejectedAbove(
  r: NonNullable<Batch['rejectedBefore']>,
  { t, tn }: Words
): string {
  const one = r.documents[0];
  if (one.undoes)
    return [
      t('rejectedBefore.batchUndoes', {
        name: one.name,
        undone: one.undoes.name,
        who: whoOf(one, t),
        reason: quoted(one.reason ?? ''),
      }),
      ...(r.count > 1 ? [tn('rejectedBefore.batchMore', r.count - 1)] : []),
    ].join(' ');
  const said = tn('rejectedBefore.batchAbove', r.count, {
    name: one.name,
    who: whoOf(one, t),
    reason: quoted(one.reason ?? ''),
  });
  return one.as
    ? `${said} ${t('rejectedBefore.draft.as', { name: one.as })}`
    : said;
}

/** Beside a batch's ledger rows: what they still include that won't post. */
export function rowsLeftOut(
  left: NonNullable<Batch['leftOut']>,
  t: Words['t']
): string {
  if (left.nothingPosts) return t('rejectedBefore.rowsNothing');
  const names = left.documents.slice(0, 3).map((d) => d.name);
  const more = left.count - names.length;
  return t('rejectedBefore.rowsLeftOut', {
    names: `${names.join(', ')}${
      more > 0 ? ` ${t('rejectedBefore.more', { count: more })}` : ''
    }`,
  });
}

/**
 * Approved, but a rejection counts instead: it cancels nothing, or (`draft`,
 * issue 383) the draft's approval no longer counts. How to go on is left out
 * once it was asked for again: the page links that request, `newer`. Not when
 * that is only the one whose rejection counts.
 */
export function overruledWords(
  o: NonNullable<ApprovalView['overruled']>,
  t: Words['t'],
  newer: string | null,
  draft = false
): string {
  // Issue 268: of its own withdrawal the page says more (WithdrawnNotice).
  if (o.why === 'WITHDRAWN' || o.why === 'NEEDS_WITHDRAWER')
    return o.as
      ? t('withdrawn.overruledAs', { name: o.as })
      : t('withdrawn.overruled');
  const person = o.why === 'NEEDS_PERSON';
  const of = draft ? 'rejectedBefore.draft' : 'rejectedBefore';
  const says = o.undoes
    ? t('rejectedBefore.draft.overruledUndoes', {
        id: o.by,
        name: o.undoes.name,
      })
    : o.as
    ? t('rejectedBefore.draft.overruledAs', { id: o.by, name: o.as })
    : t(person ? `${of}.overruledPerson` : `${of}.overruledLater`, {
        id: o.by,
      });
  if (newer && newer !== o.by) return says;
  return `${says} ${t(person ? `${of}.askAgainPerson` : `${of}.askAgain`)}`;
}

/** Why approving it was refused, or null for any other refusal. */
export function cancelNotApprovable(
  details: unknown,
  t: Words['t']
): string | null {
  const d = (details ?? {}) as {
    reason?: unknown;
    rejected?: unknown;
    laterThanNow?: unknown;
    documents?: { schemaName?: string; name: string }[];
    notPosted?: { name: string }[];
    overruledBy?: { by?: string; as?: string; undoes?: { name: string } };
  };
  if (d.reason === 'CANCEL_NEEDS_PERSON') return t('rejectedBefore.personOnly');
  if (d.reason === 'EXEMPTION_NEEDS_PERSON')
    return t('exemptionMoved.personOnly');
  if (d.reason === 'TAX_LEFT_OUT_NEEDS_PERSON')
    return t('taxLeftOut.personOnly');
  if (d.reason === 'DRAFT_NEEDS_PERSON')
    return t('rejectedBefore.draft.personOnly', {
      name: (d.documents ?? []).map((x) => x.name).join(', '),
    });
  // Issue 383: posting it, not approving it.
  if (d.reason === 'JOURNAL_ENTRY_TAKEN_BACK')
    return t('rejectedBefore.draft.nothingPosts', {
      name: d.notPosted?.[0]?.name ?? '',
    });
  if (d.overruledBy?.undoes)
    return t('rejectedBefore.draft.overruledUndoes', {
      id: String(d.overruledBy.by ?? ''),
      name: d.overruledBy.undoes.name,
    });
  if (d.overruledBy?.as)
    return t('rejectedBefore.draft.overruledAs', {
      id: String(d.overruledBy.by ?? ''),
      name: d.overruledBy.as,
    });
  if (d.overruledBy)
    return t(
      d.reason === 'NEEDS_PERSON'
        ? 'rejectedBefore.draft.overruledPerson'
        : 'rejectedBefore.draft.overruledLater',
      { id: String(d.overruledBy.by ?? '') }
    );
  // A draft or an order can be made again; a cancel can only wait.
  if (d.reason === 'REJECTED_LATER' && d.laterThanNow === true && d.documents)
    return t(
      d.documents[0]?.schemaName === 'PurchaseOrder'
        ? 'rejectedBefore.order.clock'
        : 'rejectedBefore.draft.clock',
      { id: String(d.rejected ?? '') }
    );
  if (d.reason === 'REJECTED_LATER')
    return t(
      d.laterThanNow === true
        ? 'rejectedBefore.clock'
        : 'rejectedBefore.notLast',
      { id: String(d.rejected ?? '') }
    );
  return null;
}
