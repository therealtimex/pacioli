/**
 * task k113 (issue 113 C7 part 1; words: team/task/k113/plan.md, from
 * words-c1, words-m113 and Product/UX's earlier marks): a Vietnamese
 * cooperative's owner pages, their pure parts. The server
 * (agent-tools/cooperative.ts, coopChecks.ts) judges every write and makes
 * every figure; this file puts them into the page's language and checks
 * what it can before sending.
 */
import type {
  CooperativeSettings,
  CoopCharterView,
  CoopCharterWrite,
  CoopExternalBasis,
  CoopKind,
  CoopMemberKind,
  CoopUseMeasure,
} from './api';
import { percentNumber, shareHundredths, shareText } from './partners';
import type { CompanyView } from './views';

export const COOPERATIVE = 'cooperative';
/** A cooperative today (its pages in the navigation). */
export const isCooperative = (cv: CompanyView | null | undefined) =>
  cv?.organizationType === COOPERATIVE;
export const COOP_KINDS: readonly CoopKind[] = ['cooperative', 'union'];
export const MEMBER_KINDS: readonly CoopMemberKind[] = [
  'official',
  'associate-capital',
  'associate',
];
export const EXTERNAL_BASES: readonly CoopExternalBasis[] = ['capital', 'use'];
export const USE_MEASURES: readonly CoopUseMeasure[] = ['sales', 'purchases'];

/** The locale key of a member kind ("associate-capital" → associateCapital). */
export const memberKindKey = (k: string) =>
  k === 'official'
    ? 'coop.memberKind.official'
    : k === 'associate-capital'
    ? 'coop.memberKind.associateCapital'
    : k === 'associate'
    ? 'coop.memberKind.associate'
    : null;

type T = (key: string, params?: Record<string, string | number>) => string;

/** The server's "60%" / "33.33%" in the page's number format ("33,33%"). */
export function percentShown(
  server: string | null | undefined,
  num: (v: unknown) => string
): string {
  if (!server) return '—';
  const n = percentNumber(server);
  return Number.isFinite(n) ? `${num(n)}%` : server;
}

/* ------------------------------------------------------------ the charter */

/**
 * Product/UX k113 v2 S4: an account's stored name ("418-01 - Quỹ đầu tư
 * phát triển") as its code (in mono) and its name (wrapping at spaces).
 */
export function accountParts(account: string | null | undefined): {
  code: string;
  name: string;
} {
  const v = account ?? '';
  const m = /^(\S+) - (.+)$/.exec(v);
  return m ? { code: m[1], name: m[2] } : { code: '', name: v };
}

export interface FundRow {
  name: string;
  fromMembers: string;
  fromOthers: string;
  indivisible: boolean;
}

export interface CharterForm {
  date: string;
  kind: CoopKind;
  funds: FundRow[];
  useShare: string;
  externalBasis: CoopExternalBasis;
  useMeasure: CoopUseMeasure;
  /** Empty: none set. */
  minInternal: string;
}

const strip = (p: string | null | undefined) => (p ?? '').replace('%', '');

export const emptyFund = (): FundRow => ({
  name: '',
  fromMembers: '',
  fromOthers: '',
  indivisible: false,
});

/** The form, prefilled from the rules in force; a starting set when none. */
export function charterForm(
  inForce: CoopCharterView | null,
  date: string
): CharterForm {
  if (!inForce)
    return {
      date,
      kind: 'cooperative',
      funds: [{ ...emptyFund(), indivisible: true }],
      useShare: '',
      externalBasis: 'capital',
      useMeasure: 'sales',
      minInternal: '',
    };
  return {
    date,
    kind: inForce.kind,
    funds: inForce.funds.map((f) => ({
      name: f.name,
      fromMembers: strip(f.fromMembersPercent),
      fromOthers: strip(f.fromOthersPercent),
      indivisible: f.indivisible,
    })),
    useShare: strip(inForce.useSharePercent),
    externalBasis: inForce.externalBasis,
    useMeasure: inForce.useMeasure,
    minInternal: strip(inForce.minInternalPercent),
  };
}

export interface CharterIssues {
  date: boolean;
  funds: {
    name: 'missing' | 'twice' | null;
    members: boolean;
    others: boolean;
  }[];
  useShare: boolean;
  minInternal: boolean;
}

/** What the form can tell before sending; the server judges the floors. */
export function charterIssues(f: CharterForm): CharterIssues {
  const names = f.funds.map((x) => x.name.trim().toLowerCase());
  return {
    date: !f.date,
    funds: f.funds.map((x, i) => ({
      name: !names[i]
        ? 'missing'
        : names.indexOf(names[i]) !== i
        ? 'twice'
        : null,
      members: shareHundredths(x.fromMembers) === null,
      others: shareHundredths(x.fromOthers) === null,
    })),
    useShare: shareHundredths(f.useShare) === null,
    minInternal:
      f.minInternal.trim() !== '' && shareHundredths(f.minInternal) === null,
  };
}

export const charterOk = (i: CharterIssues) =>
  !i.date &&
  !i.useShare &&
  !i.minInternal &&
  i.funds.every((x) => !x.name && !x.members && !x.others);

/** The write, in the server's form ("12.5"). */
export function charterWrite(f: CharterForm): CoopCharterWrite {
  const p = (v: string) => shareText(shareHundredths(v)!);
  return {
    date: f.date,
    kind: f.kind,
    funds: f.funds.map((x) => ({
      name: x.name.trim(),
      fromMembersPercent: p(x.fromMembers),
      fromOthersPercent: p(x.fromOthers),
      ...(x.indivisible ? { indivisible: true } : {}),
    })),
    useSharePercent: p(f.useShare),
    externalBasis: f.externalBasis,
    useMeasure: f.useMeasure,
    minInternalPercent: f.minInternal.trim() === '' ? null : p(f.minInternal),
  };
}

/** The latest charter change's day (changes come latest first), else null. */
export const latestCharterDay = (c: CooperativeSettings | null) =>
  c?.charter.changes[0]?.effectiveFrom ?? null;

/* ------------------------------------------------------------ the members */

/**
 * The members register as GET /api/view/coop-members answers it
 * (get_members) and the settings carry it: members, who left, capital
 * contributed and the changes, latest first.
 */
export type CoopRegister = CooperativeSettings['members'];

/** A member's latest change's day, from the changes (latest first). */
export function latestMemberDay(
  r: CoopRegister | null,
  party: string
): string | null {
  return r?.changes.find((x) => x.party === party)?.effectiveFrom ?? null;
}

/** Every name in the register, for the party field's suggestions. */
export function memberNames(r: CoopRegister | null): string[] {
  return [
    ...new Set([
      ...(r?.members ?? []).map((m) => m.party),
      ...(r?.left ?? []).map((m) => m.party),
    ]),
  ];
}

/** One change to the register: admit, change a member's kind, leave. */
export type MemberAction = 'admit' | 'change' | 'leave';

/** Product/UX S2-1: the name filter shows from this many members on. */
export const MEMBERS_FILTER_FROM = 21;
/** Product/UX S2-1: the changes shown before "Show all". */
export const CHANGES_SHOWN = 12;

/** A name without its marks, for finding ("Nguyễn" by "nguyen"). */
export const plainName = (v: string) =>
  v
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

/** The members whose name has `text` (marks and case aside). */
export function filterMembers<M extends { party: string }>(
  list: readonly M[],
  text: string
): M[] {
  const want = plainName(text);
  return want
    ? list.filter((m) => plainName(m.party).includes(want))
    : [...list];
}

/** A change's line in the page's words. */
export function memberChangeWords(
  ch: CooperativeSettings['members']['changes'][number],
  t: T,
  day: (iso: string) => string
): string {
  if (ch.kind === 'left')
    return t('coop.members.change.left', {
      party: ch.party,
      date: day(ch.effectiveFrom),
    });
  const k = memberKindKey(ch.kind);
  return t('coop.members.change.kind', {
    party: ch.party,
    kind: k ? t(k) : ch.kind,
    date: day(ch.effectiveFrom),
  });
}

/* ------------------------------------------------- checks on the approval */

export const COOP_CHECKS = [
  'memberCap',
  'associatesCap',
  'foreignCap',
  'art90',
  'transferRule',
  'indivisibleDisposal',
] as const;
export type CoopCheckName = typeof COOP_CHECKS[number];

export interface CoopCheck {
  check: string;
  status: string;
  words: string;
  source?: string;
  details?: Record<string, unknown> | null;
}

/** A cooperative's checks (agent-tools/coopChecks.ts), not issue 101's. */
export const isCoopCheck = (c: CoopCheck) =>
  (COOP_CHECKS as readonly string[]).includes(c.check);

export const COOP_STATUSES = ['listed', 'clear', 'notChecked'] as const;
export type CoopStatus = typeof COOP_STATUSES[number];
export const coopStatusOf = (c: CoopCheck): CoopStatus | null =>
  (COOP_STATUSES as readonly string[]).includes(c.status)
    ? (c.status as CoopStatus)
    : null;

/** Art. 74's caps: listed means above, clear means within. */
const CAPS: readonly string[] = ['memberCap', 'associatesCap', 'foreignCap'];
/**
 * Product/UX Q6: a check's badge. A cap above is "Above" (danger), another
 * listed check "Check this"; a cap within is "Within", another clear
 * "Clear"; null for a status the page doesn't know.
 */
export type CoopBadge = 'above' | 'listed' | 'notChecked' | 'within' | 'clear';
export function coopBadge(c: CoopCheck): CoopBadge | null {
  const s = coopStatusOf(c);
  if (!s) return null;
  if (s === 'notChecked') return s;
  const cap = CAPS.includes(c.check);
  return s === 'listed' ? (cap ? 'above' : 'listed') : cap ? 'within' : 'clear';
}
const RANK: Record<CoopBadge, number> = {
  above: 0,
  listed: 1,
  notChecked: 2,
  within: 3,
  clear: 3,
};
const WITHIN_RANK = 3;
/** Product/UX Q6: folded once there are more than this many within lines. */
export const WITHIN_FOLD_OVER = 3;
/**
 * Product/UX Q6 and k113 v2 S4: Above first, then Check this (and any check
 * the page doesn't know), then Not checked, Within and Clear last, each kept in the server's order; the within lines folded when
 * there are more than three.
 */
export function arrangeCoopChecks(checks: readonly CoopCheck[]): {
  shown: CoopCheck[];
  folded: CoopCheck[];
} {
  const rank = (c: CoopCheck) => {
    const b = coopBadge(c);
    return b ? RANK[b] : 1;
  };
  // Array.prototype.sort is stable: each rank keeps the server's order.
  const sorted = [...checks].sort((a, b) => rank(a) - rank(b));
  const within = sorted.filter((c) => rank(c) === WITHIN_RANK);
  return within.length > WITHIN_FOLD_OVER
    ? { shown: sorted.filter((c) => rank(c) !== WITHIN_RANK), folded: within }
    : { shown: sorted, folded: [] };
}

/** The articles a check cites, for its rule line; null for none. */
export const COOP_ARTICLES: Record<CoopCheckName, string | null> = {
  memberCap: '74',
  associatesCap: '74',
  foreignCap: '74',
  art90: '90',
  transferRule: null,
  indivisibleDisposal: '84, 88',
};

export interface Shown {
  amt: (v: string) => string;
  day: (iso: string) => string;
  /** A share as the server gives it ("34.52%", "60%"), the page's way. */
  pct: (p: string) => string;
  /** A whole percent number (30), the page's way. */
  whole: (n: number) => string;
}

const s = (v: unknown) =>
  typeof v === 'string' ? v : v == null ? '' : String(v);
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v));

/** A check's heading. */
export function coopCheckName(c: CoopCheck, t: T): string {
  const d = c.details ?? {};
  switch (c.check) {
    case 'memberCap':
      return t('coop.check.name.memberCap', { party: s(d.party) });
    case 'associatesCap':
    case 'foreignCap':
    case 'art90':
    case 'transferRule':
      return t(`coop.check.name.${c.check}`);
    case 'indivisibleDisposal':
      return t('coop.check.name.indivisibleDisposal', { asset: s(d.asset) });
    default:
      return c.check;
  }
}

/**
 * A check in the page's words, from its figures; null when the shape isn't
 * known (the page then shows the server's words as they are, in English).
 */
export function coopCheckWords(c: CoopCheck, t: T, sh: Shown): string | null {
  const d = c.details ?? {};
  const limit = n(d.limitPercent);
  const above = c.status === 'listed';
  switch (c.check) {
    case 'memberCap': {
      if (!s(d.party) || !s(d.percent) || !Number.isFinite(limit)) return null;
      const p = {
        party: s(d.party),
        percent: sh.pct(s(d.percent)),
        limit: sh.whole(limit),
      };
      return above
        ? `${t('coop.check.memberCap.above', {
            ...p,
            kind: t(
              limit === 40 ? 'coop.kindIn.union' : 'coop.kindIn.cooperative'
            ),
          })} ${t('coop.check.capEnding')}`
        : t('coop.check.memberCap.within', p);
    }
    case 'associatesCap': {
      if (!s(d.percent) || !Number.isFinite(limit)) return null;
      const p = { percent: sh.pct(s(d.percent)), limit: sh.whole(limit) };
      return above
        ? `${t('coop.check.associatesCap.above', p)} ${t(
            'coop.check.capEnding'
          )}`
        : t('coop.check.associatesCap.within', p);
    }
    case 'foreignCap':
      if (!Number.isFinite(limit)) return null;
      return t('coop.check.foreignCap', { limit: sh.whole(limit) });
    case 'art90': {
      const party = s(d.party);
      const date = s(d.date);
      if (!party || !date || d.receivable == null || d.payable == null)
        return null;
      const owes = s(d.receivable);
      const owed = s(d.payable);
      const zero = (v: string) => !/[1-9]/.test(v);
      const parts = [t('coop.check.art90.lead')];
      if (zero(owes) && zero(owed))
        parts.push(
          t('coop.check.art90.nothing', { party, date: sh.day(date) })
        );
      else {
        if (!zero(owes))
          parts.push(
            t('coop.check.art90.owes', {
              party,
              date: sh.day(date),
              amount: sh.amt(owes),
            })
          );
        if (!zero(owed))
          parts.push(
            t('coop.check.art90.owed', {
              party,
              date: sh.day(date),
              amount: sh.amt(owed),
            })
          );
      }
      parts.push(t('coop.check.art90.only'));
      return parts.join(' ');
    }
    case 'transferRule':
      return t('coop.check.transferRule', {
        from: s(d.from),
        to: s(d.to),
      });
    case 'indivisibleDisposal': {
      const base = t('coop.check.indivisibleDisposal');
      const acc = s(d.proceedsAccount);
      return acc && d.proceedsInFund === false
        ? `${base} ${t('coop.check.indivisibleDisposal.notInFund', {
            account: acc,
          })}`
        : base;
    }
    default:
      return null;
  }
}

/* ------------------------------------------------- business with members */

/** A ratio in hundredths of a percent (2200) as "22.00" for formatting. */
export const ratioNumber = (h: number) => h / 100;

/** Product/UX S3: the unmarked invoices shown before "Show all". */
export const UNMARKED_SHOWN = 20;

/** The invoice's mark's locale key; null when none. */
export const memberTransactionKey = (v: string) =>
  v === 'internal'
    ? 'coop.business.internal'
    : v === 'external'
    ? 'coop.business.external'
    : null;
