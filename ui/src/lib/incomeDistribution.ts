/**
 * task d113 (issue 113 C7 part 2; plan team/task/d113/plan.md, Product/UX
 * PRODUCTUX-1): a cooperative's income distribution, as the Income
 * distribution page and the approval page word it. Pure: the words come
 * through `t`, money through `money`.
 *
 * - The year's entries, in Product/UX S2-1's order: posted, the current
 *   draft, then each stale draft, each with its own fact and way out.
 * - A stale draft's fact (DISTRIBUTION_STALE's, as facts), and the year's
 *   refusals, in the page's language (Product/UX S3-3); any other refusal
 *   is the server's English, marked.
 */
import { memberKindKey } from './cooperative';
import type {
  DistributionEntryView,
  DistributionStale,
  DistributionStaleFact,
  IncomeDistributionPageView,
  IncomeDistributionView,
  MemberAgreementLine,
} from '../../../agent-tools/viewTypes';

export type {
  DistributionEntryView,
  DistributionStale,
  DistributionStaleFact,
  IncomeDistributionPageView,
  IncomeDistributionView,
  MemberAgreementLine,
};

type Translate = (
  key: string,
  params?: Record<string, string | number>
) => string;
type Money = (v: string) => string;

/** Product/UX S3-2: the members shown before "Show all". */
export const DIST_MEMBERS_SHOWN = 20;

const REFERENCE = /^Income distribution (\d{4})$/;
/** The fiscal year a distribution entry's reference names, or null. */
export const distributionYearOfReference = (v: unknown): string | null =>
  REFERENCE.exec(String(v ?? '').trim())?.[1] ?? null;

/** numerator/denominator in hundredths of a percent, half up (2050 = 20.5%). */
export function fractionHundredths(f: {
  numerator: string;
  denominator: string;
}): number {
  const n = BigInt(f.numerator || '0');
  const d = BigInt(f.denominator || '0');
  if (d <= 0n || n <= 0n) return 0;
  return Number((n * 20000n + d) / (2n * d));
}

/** Decimal strings added exactly (the company's currency, any scale). */
export function addAmounts(values: readonly string[]): string {
  let scale = 0;
  for (const v of values) {
    const dot = v.indexOf('.');
    if (dot >= 0) scale = Math.max(scale, v.length - dot - 1);
  }
  let sum = 0n;
  for (const v of values) {
    const [i, f = ''] = v.replace(/^-/, '').split('.');
    const u = BigInt(`${i || '0'}${f.padEnd(scale, '0')}`);
    sum += v.startsWith('-') ? -u : u;
  }
  if (!scale) return sum.toString();
  const neg = sum < 0n;
  const s = (neg ? -sum : sum).toString().padStart(scale + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -scale)}.${s.slice(-scale)}`;
}

/** The refusals this page words itself (Product/UX S3-3). */
const REFUSAL_KEYS: Record<string, string> = {
  DISTRIBUTION_LOSS: 'dist.refusal.loss',
  DISTRIBUTION_NOTHING: 'dist.refusal.nothing',
  DISTRIBUTION_NO_CHARTER: 'dist.refusal.noCharter',
  DISTRIBUTION_NO_BASIS: 'dist.refusal.noBasis',
  // Issue 265: the split by the decree.
  DISTRIBUTION_NOT_KNOWN: 'dist.refusal.notKnown',
  DISTRIBUTION_SPLIT_CORRECTED: 'dist.refusal.splitCorrected',
  DISTRIBUTION_NO_FUND: 'dist.refusal.noFund',
};

/**
 * A year's refusal in the page's language; `en` when it is the server's
 * English (a code this page doesn't word, such as NOT_A_COOPERATIVE).
 */
export function refusalWords(
  r: { code: string; message: string; loss?: string },
  year: { fiscalYear: string; toDate: string },
  t: Translate,
  money: Money,
  day: (v: string) => string
): { text: string; en: boolean } {
  const key = REFUSAL_KEYS[r.code];
  if (!key) return { text: r.message, en: true };
  return {
    text: t(key, {
      year: year.fiscalYear,
      amount: money(r.loss ?? '0'),
      date: day(year.toDate),
    }),
    en: false,
  };
}

/** A stale draft's fact: what no longer matches, in the page's language. */
export function staleFactWords(
  fact: DistributionStaleFact,
  t: Translate,
  money: Money
): string {
  switch (fact.what) {
    case 'income':
      return t('dist.fact.income', {
        now: money(fact.now),
        was: money(fact.was),
      });
    case 'fund':
    case 'member':
      return t('dist.fact.share', {
        name: fact.name,
        now: money(fact.now),
        was: money(fact.was),
      });
    case 'split':
      return t('dist.fact.split');
    case 'membership':
      return t('dist.fact.membership', { parties: fact.parties.join(', ') });
    case 'rows':
      return t('dist.fact.rows', { accounts: fact.accounts.join(', ') });
    default:
      return '';
  }
}

/** Issue 265: the books are the same; who counts as a member, or how
 * Pacioli splits the income, isn't. */
const splitMoved = (s: DistributionStale) =>
  s.fact.what === 'membership' || s.fact.what === 'split';

/** Why a draft can't post when the year itself refuses now. */
function refusedWords(
  fact: Extract<DistributionStaleFact, { what: 'refused' }>,
  year: { fiscalYear: string; toDate: string },
  t: Translate,
  money: Money,
  day: (v: string) => string,
  why: string
) {
  return refusalWords(
    { code: fact.code, message: why, loss: fact.loss },
    { fiscalYear: year.fiscalYear, toDate: fact.date ?? year.toDate },
    t,
    money,
    day
  );
}

/** At most this many of a party's invoices are named one by one. */
const NOT_COUNTED_SHOWN = 5;

/** Invoices by name, date and amount, the ones past the first few summed. */
function invoiceWords(
  all: IncomeDistributionView['notCounted'][number]['invoices'],
  t: Translate,
  money: Money,
  day: (v: string) => string
): string {
  const rest = all.slice(NOT_COUNTED_SHOWN);
  const words = all.slice(0, NOT_COUNTED_SHOWN).map((i) =>
    t('dist.notCounted.invoice', {
      name: i.name,
      date: day(i.date),
      amount: money(i.amount),
    })
  );
  if (rest.length)
    words.push(
      t('dist.notCounted.rest', {
        count: rest.length,
        amount: money(addAmounts(rest.map((i) => i.amount))),
      })
    );
  return words.join('; ');
}

/**
 * Issue 265: each party whose invoices don't count as with members, with
 * the invoices' dates and what the members register says of them.
 */
export function notCountedLines(
  d: Pick<IncomeDistributionView, 'notCounted'>,
  t: Translate,
  money: Money,
  day: (v: string) => string
): { party: string; text: string }[] {
  return d.notCounted.map((n) => {
    const membership = n.membership.map((m) => {
      const kind = memberKindKey(m.kind);
      return kind
        ? t('dist.notCounted.since', { kind: t(kind), date: day(m.from) })
        : t('dist.notCounted.left', { date: day(m.from) });
    });
    return {
      party: n.party,
      text: t('dist.notCounted.party', {
        party: n.party,
        invoices: invoiceWords(n.invoices, t, money, day),
        membership: membership.join('; ') || t('dist.notCounted.never'),
      }),
    };
  });
}

/**
 * Issue 265: each member's invoices on days their written agreement doesn't
 * cover, with the agreement's days.
 */
export function outsideAgreementLines(
  d: Pick<IncomeDistributionView, 'outsideAgreement'>,
  t: Translate,
  money: Money,
  day: (v: string) => string
): { party: string; text: string }[] {
  return d.outsideAgreement.map((n) => ({
    party: n.party,
    text: t('dist.outsideAgreement.party', {
      party: n.party,
      invoices: invoiceWords(n.invoices, t, money, day),
      agreements: [
        ...n.agreements.map((a) => agreementDays(a, t, day)),
        ...n.nothingIn.map((year) =>
          t('dist.outsideAgreement.nothing', { year })
        ),
      ].join('; '),
    }),
  }));
}

/** An agreement's days, for a list of them. */
const agreementDays = (
  a: { began: string; ended: string | null },
  t: Translate,
  day: (v: string) => string
) =>
  a.ended
    ? t('dist.outsideAgreement.fromTo', {
        began: day(a.began),
        ended: day(a.ended),
      })
    : t('dist.outsideAgreement.from', { began: day(a.began) });

/** A member's agreements in the register, in one line; '' when none. */
export function memberAgreementWords(
  all: readonly MemberAgreementLine[],
  party: string,
  t: Translate,
  day: (v: string) => string
): string {
  const agreements = all
    .filter((a) => a.party === party)
    .map((a) =>
      a.nothingIn
        ? t('dist.outsideAgreement.nothing', { year: a.nothingIn })
        : agreementDays(a, t, day)
    )
    .join('; ');
  return agreements && t('coop.members.agreement', { agreements });
}

/** Issue 265: each member's entries that no use counts. */
export function notInUseLines(
  d: Pick<IncomeDistributionView, 'entriesNotInUse'>,
  t: Translate,
  money: Money,
  day: (v: string) => string
): { party: string; text: string }[] {
  return d.entriesNotInUse.map((n) => ({
    party: n.party,
    text: `${n.party}: ${invoiceWords(n.invoices, t, money, day)}`,
  }));
}

export type EntryLine = {
  entry: DistributionEntryView;
  /** neutral: not stale; warn: stale (Product/UX Q2). */
  tone: 'neutral' | 'warn';
  /** The line, in the page's language. */
  text: string;
  /** The server's English inside `text` (a refusal this page doesn't word). */
  en: boolean;
  /** The way out for the owner, or null (a viewer: facts only, S3-1). */
  wayOut: string | null;
};

/**
 * Product/UX S2-1: one line per entry, posted first, then the current
 * draft, then each stale draft. After a redraft (a current draft or a
 * posted entry above), a stale draft's way out no longer says the agent
 * drafts again.
 */
export function entryLines(
  page: Pick<IncomeDistributionPageView, 'entries' | 'fiscalYear' | 'toDate'>,
  t: Translate,
  money: Money,
  day: (v: string) => string,
  owner: boolean
): EntryLine[] {
  const rank = (e: DistributionEntryView) =>
    e.status === 'posted' ? 0 : e.stale ? 2 : 1;
  const ordered = [...page.entries].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)
  );
  const replaced = ordered.some((e) => rank(e) < 2);
  return ordered.map((e): EntryLine => {
    const p = { entry: e.name, date: day(e.date), year: page.fiscalYear };
    if (e.status === 'posted') {
      if (e.named)
        return {
          entry: e,
          tone: 'neutral',
          text: t('dist.entry.named', p),
          en: false,
          wayOut: null,
        };
      if (!e.stale)
        return {
          entry: e,
          tone: 'neutral',
          text: t('dist.entry.posted', p),
          en: false,
          wayOut: null,
        };
      // Issue 265: its split was corrected, or nobody can say it matches.
      if (e.stale.fact.what === 'refused')
        return {
          entry: e,
          tone: 'warn',
          text: t(
            e.stale.fact.code === 'DISTRIBUTION_SPLIT_CORRECTED'
              ? 'dist.entry.postedSplit'
              : 'dist.entry.postedNotKnown',
            { ...p, fact: t('dist.fact.split') }
          ),
          en: false,
          // The note above it says what to do about a posted one.
          wayOut: null,
        };
      return {
        entry: e,
        tone: 'neutral',
        text: t(
          splitMoved(e.stale)
            ? 'dist.entry.postedSplit'
            : 'dist.entry.postedMoved',
          {
            ...p,
            fact: staleFactWords(e.stale.fact, t, money),
          }
        ),
        en: false,
        wayOut: null,
      };
    }
    if (!e.stale)
      return {
        entry: e,
        tone: 'neutral',
        text: t('dist.entry.current', p),
        en: false,
        wayOut: null,
      };
    const fact = e.stale.fact;
    const out = (key: string) => (owner ? t(key) : null);
    // task g113 (d113 FU 6): only a pending approval can be rejected; a
    // rejected one leaves the draft to discard. Issue 265: an approved one
    // is discarded only once posting was refused, so the words say the
    // whole way. Only here, where posting would refuse it: a draft that is
    // still right would post.
    const ask =
      e.approval?.status === 'pending'
        ? 'Reject'
        : e.approval?.status === 'approved'
        ? 'Approved'
        : 'Discard';
    if (fact.what === 'posted')
      return {
        entry: e,
        tone: 'warn',
        text: t('dist.entry.stalePosted', {
          ...p,
          entries: fact.entries.join(', '),
        }),
        en: false,
        wayOut: out(`dist.wayOut.${ask}Only`),
      };
    if (fact.what === 'refused') {
      const r = refusedWords(fact, page, t, money, day, e.stale.why);
      return {
        entry: e,
        tone: 'warn',
        text: t('dist.entry.staleRefused', { ...p, reason: r.text }),
        en: r.en,
        wayOut: out(`dist.wayOut.${ask}Only`),
      };
    }
    return {
      entry: e,
      tone: 'warn',
      text: t(
        splitMoved(e.stale) ? 'dist.entry.staleSplit' : 'dist.entry.stale',
        {
          ...p,
          fact: staleFactWords(fact, t, money),
        }
      ),
      en: false,
      wayOut: out(
        replaced ? `dist.wayOut.${ask}Replaced` : `dist.wayOut.${ask}Again`
      ),
    };
  });
}

/**
 * task g113 (d113 FU 6): a draft's latest approval as a sentence around
 * its link ("{approval} was rejected."): the words before and after the
 * link, and the link's own words. Null for a status this page doesn't word.
 */
export function approvalStateParts(
  approval: { id: string; status: string },
  t: Translate
): { before: string; link: string; after: string } | null {
  if (!['pending', 'approved', 'rejected'].includes(approval.status))
    return null;
  const mark = '\u0001';
  const [before, after = ''] = t(
    `dist.entry.approvalState.${approval.status}`,
    { approval: mark }
  ).split(mark);
  return {
    before,
    link: t('dist.entry.approval', { id: approval.id }),
    after,
  };
}

/**
 * task g113 (d113 FU 7): a posted entry the books have moved from since,
 * whose figures the page no longer shows; null when there is none.
 */
export function postedMovedEntry(
  page: Pick<IncomeDistributionPageView, 'entries'>
): DistributionEntryView | null {
  return page.entries.find((e) => e.status === 'posted' && e.stale) ?? null;
}

/** "0", "0.00", "-0": an amount that is zero. */
export const isZeroAmount = (v: string | null | undefined) =>
  /^-?0*(\.0*)?$/.test(String(v ?? '').trim() || '0');

/**
 * task g113 (d113 FU 8): under NO_USE nobody's use is recorded, so the By
 * use column is all zeros: it drops out (only then, every amount zero).
 */
export function byUseShown(
  d: Pick<
    IncomeDistributionView,
    'fallbacks' | 'fromMembersByUse' | 'fromOthersByUse' | 'members'
  >
): boolean {
  const noUse = d.fallbacks.some((f) => f.code === 'NO_USE');
  return !(
    noUse &&
    isZeroAmount(d.fromMembersByUse) &&
    isZeroAmount(d.fromOthersByUse) &&
    d.members.every((m) => isZeroAmount(m.byUse))
  );
}

/**
 * task g113 (d113 FU 3): a distribution out of date inside a batch, as a
 * clause after its state: what no longer matches, in the page's language.
 */
export function batchStaleClause(
  stale: DistributionStale & { fiscalYear: string },
  t: Translate,
  money: Money,
  day: (v: string) => string
): { text: string; en: boolean } {
  const fact = stale.fact;
  if (fact.what === 'posted')
    return {
      text: t('dist.fact.posted', {
        year: stale.fiscalYear,
        entries: fact.entries.join(', '),
      }),
      en: false,
    };
  if (fact.what === 'refused')
    return refusedWords(
      fact,
      { fiscalYear: stale.fiscalYear, toDate: fact.date ?? '' },
      t,
      money,
      day,
      stale.why
    );
  return { text: staleFactWords(fact, t, money), en: false };
}

/**
 * The approval page's stale line for a distribution draft (Product/UX Q2:
 * as a year-end close out of date): the fact and the way out.
 */
export function approvalStaleWords(
  stale: DistributionStale & {
    fiscalYear: string;
    replacedBy?: { entry: string; approvalId: string | null };
  },
  t: Translate,
  money: Money,
  day: (v: string) => string
): {
  text: string;
  /**
   * task g113 (d113 FU 9): the same once approved, without "so it can't
   * be approved" (it was, before the books moved).
   */
  textApproved: string;
  en: boolean;
  /** While it waits: reject it. */
  wayOut: string;
  /** task g113 (d113 FU 9): once approved: it won't post, and why not. */
  wayOutApproved: string;
  replacedBy: { entry: string; approvalId: string | null } | null;
} {
  const fact = stale.fact;
  if (fact.what === 'posted')
    return {
      text: t('dist.approval.stalePosted', {
        year: stale.fiscalYear,
        entries: fact.entries.join(', '),
      }),
      textApproved: t('dist.approval.stalePostedApproved', {
        year: stale.fiscalYear,
        entries: fact.entries.join(', '),
      }),
      en: false,
      wayOut: t('dist.approval.wayOutDiscard'),
      wayOutApproved: t('dist.approval.wayOutApprovedDiscard'),
      replacedBy: null,
    };
  if (fact.what === 'refused') {
    const r = refusedWords(
      fact,
      { fiscalYear: stale.fiscalYear, toDate: fact.date ?? '' },
      t,
      money,
      day,
      stale.why
    );
    return {
      text: t('dist.approval.staleRefused', { reason: r.text }),
      textApproved: t('dist.approval.staleRefusedApproved', {
        reason: r.text,
      }),
      en: r.en,
      wayOut: t('dist.approval.wayOutDiscard'),
      wayOutApproved: t('dist.approval.wayOutApprovedDiscard'),
      replacedBy: null,
    };
  }
  return {
    text: t(
      splitMoved(stale) ? 'dist.approval.staleSplit' : 'dist.approval.stale',
      {
        fact: staleFactWords(fact, t, money),
      }
    ),
    textApproved: t(
      splitMoved(stale)
        ? 'dist.approval.staleSplitApproved'
        : 'dist.approval.staleApproved',
      {
        fact: staleFactWords(fact, t, money),
      }
    ),
    en: false,
    // Product/UX d113-2 S3-1: a newer draft already matches: name it, so
    // nobody asks the agent for a third.
    wayOut: stale.replacedBy
      ? t('dist.approval.wayOutReplaced', { entry: stale.replacedBy.entry })
      : t('dist.approval.wayOutAgain'),
    wayOutApproved: stale.replacedBy
      ? t('dist.approval.wayOutApprovedReplaced', {
          entry: stale.replacedBy.entry,
        })
      : t('dist.approval.wayOutApprovedAgain'),
    replacedBy: stale.replacedBy ?? null,
  };
}

/** Product/UX S3-5: a fallback's words, by where it sits on the page. */
export const FALLBACK_PLACE: Record<string, 'split' | 'members' | 'others'> = {
  MEMBERS_NO_INCOME: 'split',
  OTHERS_NO_INCOME: 'split',
  NO_MEMBER_SALES: 'split',
  NOT_MEMBER_THAT_DAY: 'split',
  OUTSIDE_AGREEMENT: 'split',
  NO_USE: 'members',
  NO_CAPITAL: 'members',
  UNNAMED_CAPITAL: 'members',
  OTHERS_BY_USE: 'others',
  OTHERS_BY_CAPITAL: 'others',
};
