/**
 * Issue 265 (task co1 round 2 step 5): what the owner still has to say
 * before a cooperative's year can be split, as the Income distribution page
 * asks it. Pure: words come through `t`, money through `money`.
 *
 * The questions, and which purposes a line may have, are the server's
 * (agent-tools/splitQuestions.ts). Nothing here picks an answer: a field
 * starts empty, or with the owner's own earlier answer to look at again.
 */
import type { InjectionKey, Ref } from 'vue';
import { addAmounts } from './incomeDistribution';
import { formatAmount, typedAmount } from './money';
import type { Lang } from './money';
import { typedDong } from './vndStatements';
import type { CoopPurposeWrite, CoopYearWrite } from './api';
import type {
  SplitAnswerView,
  SplitQuestionLineView,
  SplitQuestionsView,
  SplitYearReached,
} from '../../../agent-tools/viewTypes';

export type { SplitAnswerView, SplitQuestionLineView, SplitQuestionsView };

type T = (key: string, params?: Record<string, string | number>) => string;
type Money = (v: string) => string;

export type SplitBlock = SplitQuestionsView['open'][number];
/** Agreements first: recording one can take lines off the second. */
export const SPLIT_BLOCKS: readonly SplitBlock[] = [
  'agreements',
  'lines',
  'management',
  'tax',
];

/** What a save sends of the settings request, without who and why. */
export interface SplitWrite {
  cooperativePurposes?: CoopPurposeWrite[];
  withdrawCooperativePurpose?: Pick<
    CoopPurposeWrite,
    'documentType' | 'document' | 'line'
  >;
  memberAgreement?: { party: string; began: string; ended?: string | null };
  noMemberAgreement?: { party: string; fiscalYear: string };
  withdrawMemberAgreement?: { change: string };
  cooperativeYear?: CoopYearWrite;
  withdrawCooperativeYear?: Pick<CoopYearWrite, 'fiscalYear' | 'kind'>;
}

/** The amount beside a block in the summary. The lines have none: they are
 * costs and income, whose sum means nothing; each account shows its own. For
 * the same reason the cost of goods shipped isn't in the members' business. */
export function blockAmount(
  q: SplitQuestionsView,
  b: SplitBlock
): string | null {
  if (b === 'agreements') {
    const business = q.agreements
      .flatMap((a) => a.documents)
      .filter((d) => d.schemaName !== 'Shipment');
    return business.length ? addAmounts(business.map((d) => d.amount)) : null;
  }
  if (b === 'lines') return null;
  return (b === 'management' ? q.management : q.tax)?.amount ?? '0';
}

/** A line's key on the page: a document can wait on several accounts. */
export const lineKey = (l: SplitQuestionLineView) =>
  [l.documentType, l.document, l.returned ?? '', l.account, ...l.lines].join(
    '\n'
  );

export interface LineGroup {
  account: string;
  lines: SplitQuestionLineView[];
  amount: string;
}
export function linesByAccount(
  lines: readonly SplitQuestionLineView[]
): LineGroup[] {
  const by = new Map<string, SplitQuestionLineView[]>();
  for (const l of lines) by.set(l.account, [...(by.get(l.account) ?? []), l]);
  return [...by.entries()].map(([account, of]) => ({
    account,
    lines: of,
    amount: addAmounts(of.map((l) => l.amount)),
  }));
}

/** What the owner chose for a line, not recorded yet. */
export interface LineChoice {
  /** A purpose, or for a whole account a side; empty: not chosen. */
  side: string;
  as: '' | 'member' | 'household';
  who: string;
}
export const noChoice = (): LineChoice => ({ side: '', as: '', who: '' });

/** Who must be named with the choice: nobody, or how it may be. */
export const namesOf = (l: SplitQuestionLineView, side: string) =>
  l.purposes.find((p) => p.purpose === side)?.names ?? [];

/** What is missing in a chosen line, or null; an empty one isn't sent. */
export function choiceIssue(
  l: SplitQuestionLineView,
  c: LineChoice
): 'as' | 'who' | null {
  const names = namesOf(l, c.side);
  if (!names.length) return null;
  if (names.length > 1 && !c.as) return 'as';
  return c.who ? null : 'who';
}

/** The marks of a chosen line: every one of its lines has the same purpose. */
export function marksOf(
  l: SplitQuestionLineView,
  c: LineChoice
): CoopPurposeWrite[] {
  const names = namesOf(l, c.side);
  const as = names.length === 1 ? names[0] : c.as;
  return l.lines.map((line) => ({
    documentType: l.documentType as CoopPurposeWrite['documentType'],
    document: l.document,
    line,
    purpose: c.side,
    ...(names.length && as ? { [as]: c.who } : {}),
  }));
}

type ListItem = { account: string; entry?: string; side: string };
/** The list of costs in force: a new one takes its place, so carries it. */
export function listInForce(answers: readonly SplitAnswerView[]): ListItem[] {
  const list = answers.find(
    (a) => a.what === 'statement' && a.kind === 'cost-list'
  );
  if (list?.what !== 'statement' || !list.value) return [];
  return (list.value.items as ListItem[]).map(({ account, entry, side }) => ({
    account,
    ...(entry ? { entry } : {}),
    side,
  }));
}

/** An amount as typed in the company's currency, or null. */
export function typedIn(
  currency: string | null,
  text: string,
  lang: Lang
): string | null {
  if (currency !== 'VND') return typedAmount(text);
  const read = typedDong(text, lang);
  return 'dong' in read ? read.dong : null;
}

/** A whole number as typed, for a basis such as revenue. */
export function typedWhole(text: string, lang: Lang): string | null {
  const read = typedDong(text, lang);
  return 'dong' in read && !read.dong.startsWith('-') ? read.dong : null;
}

/** The members' and others' part of an amount by a/b, or null. */
export function partsBy(
  amount: string,
  a: string | null,
  b: string | null
): { members: string; others: string } | null {
  if (a === null || b === null) return null;
  const [n, d] = [BigInt(a), BigInt(b)];
  if (d <= 0n || n > d) return null;
  const [i, f = ''] = amount.replace(/^-/, '').split('.');
  const units = BigInt(`${i}${f}`);
  const members = (units * n * 2n + d) / (2n * d);
  const back = (u: bigint) => {
    if (!f) return u.toString();
    const s = u.toString().padStart(f.length + 1, '0');
    return `${s.slice(0, -f.length)}.${s.slice(-f.length)}`;
  };
  return { members: back(members), others: back(units - members) };
}

/** Whether three typed parts make the year's tax, and their sum. */
export function taxSum(
  parts: readonly (string | null)[],
  tax: string
): { sum: string; fits: boolean } {
  const sum = addAmounts(parts.map((p) => p ?? '0'));
  const same = !/[1-9]/.test(addAmounts([sum, `-${tax}`.replace('--', '')]));
  return { sum, fits: same && parts.every((p) => p !== null) };
}

/** A figure to look at again, as the page writes a number in a field. */
export const inField = (v: string, lang: Lang) =>
  formatAmount(v.replace(/\.0+$/, ''), 0, lang).replace('\u2212', '-');

/** An answer the owner gave before, of a kind. */
export function statementOf(
  answers: readonly SplitAnswerView[],
  kind: string
): Extract<SplitAnswerView, { what: 'statement' }> | null {
  const a = answers.find((x) => x.what === 'statement' && x.kind === kind);
  return a?.what === 'statement' ? a : null;
}

type Fmt = { t: T; money: Money; day: (v: string) => string };

/** An answer in one sentence, in the page's language. */
export function answerWords(
  a: SplitAnswerView,
  year: string,
  { t, money, day }: Fmt
): string {
  if (a.what === 'agreement') {
    if (a.nothingIn)
      return t('dist.a.nothing', { name: a.party, year: a.nothingIn });
    return t(a.ended ? 'dist.a.agreementTo' : 'dist.a.agreement', {
      name: a.party,
      began: day(a.began),
      ended: day(a.ended ?? ''),
    });
  }
  if (a.what === 'mark') {
    const p = {
      document: a.document,
      account: a.account,
      amount: money(a.amount.replace(/^-/, '')),
      purpose: t(`dims.purpose.${a.purpose}`),
      name: a.member,
    };
    if (!a.member) return t('dist.a.mark', p);
    return t(a.ofHousehold ? 'dist.a.markHousehold' : 'dist.a.markMember', p);
  }
  const v = a.value;
  if (!v) return t('dist.a.unreadable', { year });
  const s = (k: string) => String(v[k] ?? '');
  switch (a.kind) {
    case 'tax':
      return t('dist.a.tax', {
        members: money(s('members')),
        others: money(s('others')),
        fund: money(s('fund')),
      });
    case 'management-basis':
      return t('dist.a.management', {
        a: money(s('numerator')),
        b: money(s('denominator')),
        words: s('words'),
      });
    case 'cost-list':
      return t('dist.a.list', {
        accounts: ((v.items ?? []) as ListItem[])
          .map((i) => `${i.account}: ${sideWords(i.side, t)}`)
          .join('; '),
      });
    case 'not-separable':
      return t('dist.a.notSeparable', { year });
    default:
      return t(v.answer === 'yes' ? 'dist.a.interestYes' : 'dist.a.interestNo');
  }
}

export const sideWords = (side: string, t: T) =>
  t(side === 'shared' ? 'dist.q.lines.shared' : `dims.purpose.${side}`);

/** The settings answer's `cooperativeSplitRequest`, as far as this reads. */
export interface SplitSaved {
  cooperativeSplitRequest?: Record<
    string,
    { changed: boolean; reaches?: SplitYearReached[] }
  >;
}

/** That an answer counts in a year with a distribution, and what of it. */
export const reachWords = (r: SplitYearReached, t: T) =>
  t(r.state === 'draft' ? 'dist.q.reaches.draft' : 'dist.q.reaches.posted', {
    year: r.fiscalYear,
    entry: r.entry,
  });

/** The page's: the reason last given on it, offered for the next answer. */
export const LAST_REASON: InjectionKey<Ref<string>> = Symbol('last reason');
/** It, short enough for a button. */
export const shortReason = (reason: string) =>
  reason.length > 60 ? `${reason.slice(0, 60).trimEnd()}…` : reason;

/** What was recorded, with the distributions it reaches. */
export function savedWords(saved: SplitSaved, back: boolean, t: T): string {
  const all = Object.values(saved.cooperativeSplitRequest ?? {});
  if (all.length && all.every((r) => !r.changed)) return t('dist.q.same');
  return [
    t(back ? 'dist.q.takenBack' : 'dist.q.recorded'),
    ...all.flatMap((r) => r.reaches ?? []).map((r) => reachWords(r, t)),
  ].join(' ');
}

/** Why the year's own answers can't change, or ''. */
export function closedWords(
  entries: readonly { name: string; status: string; named?: unknown }[],
  year: string,
  t: T
): string {
  const e = entries.find((x) => x.status === 'posted');
  if (!e) return '';
  return t(e.named ? 'dist.q.closed.named' : 'dist.q.closed.posted', {
    year,
    entry: e.name,
  });
}
