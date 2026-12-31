/**
 * Issue 268: what a person fills in to withdraw an approval, and what comes of
 * it, apart from the page (WithdrawPanel.vue). The server judges it again.
 */
import type {
  AfterWithdrawalView,
  ApprovalView,
  LaterMoneyView,
  MoneyLaterOfferView,
  WithdrawnView,
  WithdrawOfferView,
  WithdrawStateView,
} from '../../../agent-tools/viewTypes';
import { day } from './format';
export type { WithdrawnView };

type Doc = WithdrawOfferView['documents'][number];
export type Money = 'sent' | 'sentOther' | 'notSent' | 'unknown';
export type Then = 'wait' | 'change';
export const MONEY: readonly Money[] = [
  'sent',
  'sentOther',
  'notSent',
  'unknown',
];

/** What the server takes (withdrawSaid.ts), beside who withdraws it. */
export interface WithdrawSaid {
  reason: string;
  then: Then;
  money?: Money;
  documents?: {
    schemaName: string;
    name: string;
    money?: Money;
    then: Then;
  }[];
}

export interface Filled {
  /** Of a batch whose documents post one by one: those to stop. */
  picked: ReadonlySet<string>;
  /** By document; a payment that isn't in it has no answer yet. */
  money: Readonly<Record<string, Money | undefined>>;
  /** Null: not chosen yet. */
  then: Then | null;
  reason: string;
}

export const docKey = (d: { schemaName: string; name: string }) =>
  [d.schemaName, d.name].join(' ');
export const openOf = (offer: WithdrawOfferView): Doc[] =>
  offer.documents.filter((d) => d.state === 'open');

export interface Outcome {
  stops: (Doc & { money?: Money; then: Then | null })[];
  /** Its money was sent as approved: it stays approved, and posts. */
  stays: Doc[];
  /** Payments with no answer yet. */
  open: Doc[];
  /** Nothing can be withdrawn with these answers. */
  refused: boolean;
}

export function outcomeOf(offer: WithdrawOfferView, f: Filled): Outcome {
  const out: Outcome = { stops: [], stays: [], open: [], refused: false };
  for (const d of openOf(offer)) {
    if (!offer.together && !f.picked.has(docKey(d))) continue;
    const money = d.pays && f.money[docKey(d)];
    if (d.pays && !money) out.open.push(d);
    else if (money === 'sent') out.stays.push(d);
    else
      out.stops.push({
        ...d,
        ...(money ? { money } : {}),
        then: money === 'sentOther' ? 'change' : f.then,
      });
  }
  out.refused =
    out.stays.length > 0 &&
    (offer.together || (!out.stops.length && !out.open.length));
  return out;
}

/** What became of the documents that were to be stopped, as they stand now. */
export function standOf(
  all: { schemaName: string; name: string }[],
  states: WithdrawStateView[] | undefined
): Record<WithdrawStateView['state'], WithdrawStateView[]> {
  const its = (states ?? []).filter((x) =>
    all.some((d) => docKey(d) === docKey(x))
  );
  const of = (state: WithdrawStateView['state']) =>
    its.filter((x) => x.state === state);
  return {
    open: of('open'),
    done: of('done'),
    gone: of('gone'),
    withdrawn: of('withdrawn'),
  };
}

const same = <T>(all: T[]) => new Set(all).size === 1;

/**
 * What is sent. Documents are named only where they have to be: without names
 * it is for all that didn't post, also when one posts just before.
 */
export function withdrawBody(
  offer: WithdrawOfferView,
  f: Filled
): WithdrawSaid {
  const { stops: all, stays } = outcomeOf(offer, f);
  // The page asks for it first; without it, nothing is asked for again.
  const stops = all.map((d) => ({ ...d, then: d.then ?? ('change' as const) }));
  const reason = f.reason.trim();
  const paid = stops.flatMap((d) => d.money ?? []);
  const plain =
    !stays.length &&
    stops.length === openOf(offer).length &&
    same(stops.map((d) => d.then)) &&
    (!paid.length || same(paid));
  if (plain)
    return {
      reason,
      then: stops[0].then,
      ...(paid.length ? { money: paid[0] } : {}),
    };
  return {
    reason,
    then: f.then ?? 'change',
    documents: stops.map(({ schemaName, name, money, then }) => ({
      schemaName,
      name,
      ...(money ? { money } : {}),
      then,
    })),
  };
}

/** A word of its own where it isn't posting that is stopped. */
export const forAction = (key: string, action?: string) =>
  action === 'cancel'
    ? `${key}Cancel`
    : action === 'confirm'
    ? `${key}Confirm`
    : key;

type Tr = (key: string, vars?: Record<string, string | number>) => string;
/** Who may approve it now. */
export const decidersWords = (mayDecide: string | null, t: Tr) =>
  mayDecide ? t('withdrawn.who', { name: mayDecide }) : t('withdrawn.whoOwner');

/** Approve isn't offered to who may not decide it any more; the server checks. */
export const withdrawnBlockers = (
  r: { afterWithdrawal?: ApprovalView['afterWithdrawal'] },
  isOwner: boolean,
  name: string
): string[] =>
  !isOwner && r.afterWithdrawal?.some((w) => w.mayDecide !== name)
    ? ['block.withdrawn']
    : [];

/** For the badge: nothing of it posts any more, as it was withdrawn whole. */
export const withdrawnAs = (r: {
  withdrawn?: ApprovalView['withdrawn'];
  lapsed?: { code: string | null } | null;
}): 'own' | 'owner' | undefined =>
  r.lapsed?.code === 'WITHDRAWN' ? r.withdrawn?.[0]?.scope : undefined;

/** What is said of the money later (withdrawalAnswers.ts); No first. */
export type LaterMoney = LaterMoneyView['said'];
export const LATER: readonly LaterMoney[] = ['notSent', 'sent', 'sentOther'];
export interface LaterSaid {
  withdrawal: string;
  document: { schemaName: string; name: string };
  money: LaterMoney;
  on?: string;
  payments?: { schemaName: string; name: string }[];
}

type Dated = NonNullable<MoneyLaterOfferView['otherDay']>;
/** Posted payments, each with its day in the books. */
export const withDays = (its: Dated = []): string =>
  its.map((p) => `${p.name} (${day(p.date)})`).join(', ');

/** What is to do now, by what was said, the books, and how the draft stands. */
export function laterNext(
  d: Pick<
    MoneyLaterOfferView,
    | ('said' | 'on' | 'draft' | 'request' | 'dated')
    | ('inBooks' | 'otherDay' | 'wrongDay' | 'entered')
  >
): string[] {
  const next = (...keys: string[]) => keys.map((k) => `moneyLater.next.${k}`);
  if (d.said === 'sentOther') return d.request ? next('reject') : [];
  if (d.said === 'unknown') return d.draft === 'posted' ? next('twice') : [];
  if (d.said !== 'sent') return [];
  const isDraft = d.draft === 'same' || d.draft === 'changed';
  if (d.inBooks) {
    const books = d.wrongDay ? ['wrongDay'] : d.request ? [] : ['inBooks'];
    return next(
      ...books,
      ...(d.request ? ['already'] : isDraft ? ['spare'] : [])
    );
  }
  // No tool changes a payment: with another day it is entered again.
  const waits = d.request
    ? d.draft === 'changed'
      ? 'waitsChanged'
      : d.dated
      ? 'waitsDated'
      : 'waits'
    : d.draft === 'same' && d.dated
    ? 'sameDated'
    : d.draft === 'cancelled'
    ? 'enter'
    : d.draft;
  // Entered again already, it isn't entered once more: only what is left of
  // the old one goes. With the right day, the old one is still the one to post.
  const again = (key: string): string[] =>
    !d.entered || ['waits', 'same', 'posted'].includes(key)
      ? [key]
      : ['waitsDated', 'waitsChanged'].includes(key)
      ? ['entered', 'rejectOld']
      : ['sameDated', 'changed'].includes(key)
      ? ['entered', 'spare']
      : ['entered'];
  // The books have as much already: only the person knows if it's it.
  return d.otherDay
    ? next(
        'otherDay',
        d.otherDay.some((p) => p.date !== d.on)
          ? 'otherDayYes'
          : 'otherDayYesSame',
        'otherDayNo',
        ...again(d.draft === 'posted' ? 'enter' : waits)
      )
    : next(...again(waits));
}

/** What stands directly above the decision, of money that was sent already. */
export function moneyAbove(
  after: AfterWithdrawalView[] | undefined,
  t: (key: string, values?: Record<string, string>) => string,
  isBatch = false
): string {
  const out = new Set<string>();
  const all = (after ?? []).flatMap((w) =>
    (w.money ?? []).map((m) => ({ ...m, isOther: !!w.as }))
  );
  for (const { name, isOther, ...m } of all) {
    // With the wrong day it is rejected, whatever the books have.
    const kind = m.inBooks
      ? 'inBooks'
      : m.dated && !m.changed && !isOther
      ? 'dated'
      : m.otherDay
      ? 'maybe'
      : '';
    if (!kind) continue;
    const words = t(`withdrawn.above.${kind}`, {
      on: m.on ? day(m.on) : '',
      dated: m.dated ? day(m.dated) : '',
      payments: m.inBooks?.join(', ') ?? withDays(m.otherDay),
    });
    out.add(isBatch ? `${name}: ${words}` : words);
  }
  return [...out].join(' ');
}
