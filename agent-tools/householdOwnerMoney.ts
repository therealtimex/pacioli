/**
 * Pacioli (issue 138, VN-5, task vn9): a Vietnamese household owner's own
 * money, as the books have it, and the entries that may be it but are
 * booked as costs or revenue. Read-only; regional/vnHouseholdOwner.ts has
 * the rule and the words, models/regionalModels/vn/householdOwnerMoney.ts
 * the accounts and the kinds.
 *
 * **Beside S2c-HKD, never in it.** The lists come with the book as
 * `beside`; the form's figures and its ties to the ledger don't move. A
 * word match is a question to the owner: it changes no figure (the lead's
 * L-1). The PIT shown is for every entry of a group together: the costs'
 * and the sales' apart, never netted (they move the tax opposite ways). An
 * entry answered "the business's" leaves the question and its figures
 * (householdOwnerAnswers.ts); one answered "the owner's" stays counted
 * until it is corrected.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  householdOwnerAccounts,
  isOwnerMoneyKind,
  OWNER_MONEY_FIELD,
  OWNER_MONEY_REMARK,
  OWNER_MONEY_RULE,
} from 'models/regionalModels/vn/householdOwnerMoney';
import type { OwnerMoneyKind } from 'models/regionalModels/vn/householdOwnerMoney';
import { organizationTypeOn } from 'models/organizationType';
import { decimalsOf } from 'models/inventory/valuation';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import {
  HOUSEHOLD_OWNER_SOURCE,
  HOUSEHOLD_OWNER_WORDS,
  OWNER_INSURANCE_PHRASES,
  OWNER_MONEY_PHRASES,
  OWNER_MONEY_RULE_WORDS,
  OWNER_PAY_PHRASES,
} from 'regional/vnHouseholdOwner';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import { householdAmountWords } from 'regional/vnHouseholdTax';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
} from 'reports/statements/ledger';
import type { LedgerEntry } from 'reports/types';
import { householdStatusSpans, householdTaxStatusOn } from './household';
import {
  incomePit,
  incomeYearInTable,
  pitReduction,
  yearRevenueTo,
} from './householdIncomePit';
import { correctionOf, ownerAnswers } from './householdOwnerAnswers';
import type { OwnerAnswerRow } from './householdOwnerAnswers';
import { remarksOf } from './ledgerAccounts';
import { moneyToString } from './money';
import { foldText } from './textSearch';

/** The cost and revenue accounts an owner's money can be mistaken into. */
const COSTS = ['632', '635', '642', '811'];
const REVENUE = ['511', '515', '711'];
/** Profit not paid out yet, and the money it is paid out from. */
const PROFIT = ['421'];
const CASH = ['111', '112'];
/**
 * Compulsory insurance owed (BHXH, BHYT, BHTN), which Art. 6(2)(c) leaves a
 * cost. Not 338 as a whole: 3388 is other payables (what the business owes
 * its owner, too), 3386 deposits taken, 3382 union dues.
 */
const INSURED = ['3383', '3384', '3385'];
/** S2c-HKD's revenue: the only one its PIT counts. */
const SALES = ['511'];
const isOf = (code: string | null, list: string[]) =>
  !!code && list.some((x) => code.startsWith(x));

/* ------------------------------------------------------------------ */
/* The words                                                           */
/* ------------------------------------------------------------------ */

/**
 * A text's words, in order. `|` is kept: a phrase never runs across one.
 */
const wordsOf = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\|/g, ' | ')
    .split(/[^\p{L}\p{N}|]+/u)
    .filter(Boolean);
/**
 * Accents count where the text has them ("Gia Định", a place, is not "gia
 * đình"); a word typed without any, as banks print them, matches either.
 */
const sameWord = (word: string, phrase: string) =>
  word === phrase || (word === foldText(word) && word === foldText(phrase));
const findWords = (text: string[], phrase: string[], from = 0): number => {
  for (let i = from; i + phrase.length <= text.length; i++)
    if (phrase.every((p, k) => sameWord(text[i + k], p))) return i;
  return -1;
};
const hasWords = (text: string[], phrase: string[]) =>
  findWords(text, phrase) >= 0;
/** `text` with each `phrase` in it made a `|`. */
function without(text: string[], phrase: string[]): string[] {
  const out = [...text];
  if (!phrase.length) return out;
  // On from the bar just put in: a party named "|" would match it again.
  for (
    let i = findWords(out, phrase);
    i >= 0;
    i = findWords(out, phrase, i + 1)
  )
    out.splice(i, phrase.length, '|');
  return out;
}
const PHRASES = OWNER_MONEY_PHRASES.map((p) => ({
  ...p,
  words: wordsOf(p.text),
  not: p.unless ? wordsOf(p.unless) : null,
}));
const INSURANCE = OWNER_INSURANCE_PHRASES.map(wordsOf);
const PAY = OWNER_PAY_PHRASES.map(wordsOf);

/**
 * The phrases in `text` that may mean the owner's own money, as shown.
 * `strongOnly`: those naming the owner (money in, a party's name);
 * `skipStrong`: the others (an entry already on the owner's account).
 * Compulsory insurance isn't asked about, unless the text names pay too.
 */
export function ownerWordsIn(
  text: string | null | undefined,
  opts: { strongOnly?: boolean; skipStrong?: boolean } = {}
): string[] {
  if (!text?.trim()) return [];
  const t = wordsOf(text);
  if (INSURANCE.some((p) => hasWords(t, p)) && !PAY.some((p) => hasWords(t, p)))
    return [];
  return PHRASES.filter(
    (p) =>
      (!opts.strongOnly || p.strong) &&
      (!opts.skipStrong || !p.strong) &&
      hasWords(p.not ? without(t, p.not) : t, p.words)
  ).map((p) => p.text);
}

const unique = (list: string[]) => [...new Set(list)];

/* ------------------------------------------------------------------ */
/* S2e-HKD: the row says whose money it is                             */
/* ------------------------------------------------------------------ */

/**
 * What a cash row of the owner's money says, whoever wrote the remark
 * (S2e-HKD's description): the kind's words, or for an entry made straight
 * on the owner's account, put in or taken out by its direction. Null for
 * any other entry. `contra` are the accounts on the voucher's other side.
 */
export async function ownerRowWords(
  fyo: Fyo,
  journalEntries: string[]
): Promise<(name: string, contra: string[], inflow: boolean) => string | null> {
  const { capital, draws } = await householdOwnerAccounts(fyo);
  const kinds = await kindsOf(fyo, journalEntries);
  const owner = new Set([capital, draws].filter(Boolean) as string[]);
  return (name, contra, inflow) => {
    const kind = kinds.get(name);
    if (kind) return OWNER_MONEY_REMARK[kind].vi;
    const on = contra.filter((a) => owner.has(a)).length;
    if (!on) return null;
    const words = OWNER_MONEY_REMARK[inflow ? 'putIn' : 'takenOut'].vi;
    return on === contra.length ? words : `Có tiền của chủ hộ`;
  };
}

async function kindsOf(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, OwnerMoneyKind>> {
  const out = new Map<string, OwnerMoneyKind>();
  if (
    !names.length ||
    !fyo.getField(ModelNameEnum.JournalEntry, OWNER_MONEY_FIELD)
  )
    return out;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', OWNER_MONEY_FIELD],
    filters: { name: ['in', names] },
  })) as Record<string, unknown>[]) {
    const k = r[OWNER_MONEY_FIELD];
    if (isOwnerMoneyKind(k)) out.set(String(r.name), k);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Beside S2c-HKD                                                      */
/* ------------------------------------------------------------------ */

export interface OwnerMoneyDocument {
  referenceType: string;
  referenceName: string;
  date: string;
  description: string | null;
  amount: string;
}
export interface OwnerMoneyOut extends OwnerMoneyDocument {
  /** Null: entered straight on the owner's account, the kind not recorded. */
  kind: OwnerMoneyKind | null;
  rule: 'a' | 'c' | 'g' | null;
  words: HouseholdWords;
}
export interface OwnerMoneyToCheck extends OwnerMoneyDocument {
  /** The words that raised the question, as Pacioli lists them. */
  matched: string[];
  /** What the owner or a named approver answered; null: not yet. */
  answer: OwnerAnswerRow | null;
  /** The request to cancel it, waiting for a decision or approved. */
  correction: { approval: string; status: 'pending' | 'approved' } | null;
}
/**
 * PIT on taxable income for the book's dates, as booked and if every entry
 * of the group were the owner's (after Decree 398/2026's 30 %): for all of
 * them together, not tax owed. Null when there is none, or (`effectWords`
 * says so) it isn't worked out.
 */
export interface OwnerMoneyEffect {
  pitAsBooked: string;
  pitIfAllOwners: string;
  difference: string;
}
export interface OwnerMoneyAsked {
  words: HouseholdWords;
  total: string;
  documents: OwnerMoneyToCheck[];
  effect: OwnerMoneyEffect | null;
  effectWords: HouseholdWords | null;
}

export interface HouseholdOwnerBeside {
  title: HouseholdWords;
  accounts: { capital: string | null; draws: string | null };
  putIn: {
    words: HouseholdWords;
    total: string;
    documents: OwnerMoneyDocument[];
  };
  takenOut: {
    words: HouseholdWords;
    total: string;
    byKind: Record<OwnerMoneyKind | 'unstated', string>;
    documents: OwnerMoneyOut[];
  };
  /** A question to the owner, never a finding; no figure counts it. */
  toCheck: {
    /** Not answered "the business's": still counted as booked. */
    count: number;
    /** Of those, the ones nobody has answered yet. */
    unanswered: number;
    total: string;
    costs: OwnerMoneyAsked;
    revenue: OwnerMoneyAsked;
    /** Answered "the business's": left out of everything above. */
    answered: (OwnerMoneyToCheck & { side: 'costs' | 'revenue' })[];
    limit: HouseholdWords;
  };
  source: typeof HOUSEHOLD_OWNER_SOURCE;
  preview: HouseholdWords;
}

/** A book's voucher rows by day, type and name (closing entries left out). */
export type VoucherRows = Map<string, LedgerEntry[]>;

export async function ownerMoneyBeside(
  fyo: Fyo,
  args: { fromDate: string; toDate: string },
  read: {
    vouchers: VoucherRows;
    code: (account: string) => string | null;
    /** S2c-HKD's own totals for the dates. */
    revenue: Money;
    costs: Money;
  }
): Promise<HouseholdOwnerBeside> {
  const zero = () => fyo.pesa(0);
  const accounts = await householdOwnerAccounts(fyo);
  const owner = new Set(
    [accounts.capital, accounts.draws].filter(Boolean) as string[]
  );
  const netOf = (e: LedgerEntry) =>
    zero()
      .add(e.debit ?? 0)
      .sub(e.credit ?? 0);
  const sum = (
    rows: LedgerEntry[],
    take: (e: LedgerEntry, code: string | null) => boolean
  ) =>
    rows
      .filter((e) => take(e, read.code(e.account)))
      .reduce((a, e) => a.add(netOf(e)), zero());

  // The entry that starts the books is their opening, not money put in.
  const start = await booksStartDate(fyo);
  const openings = new Set(
    start
      ? (await bookStartOpeningRowsOn(fyo, start)).map((r) => r.referenceName)
      : []
  );
  const heads = [...read.vouchers.values()].map((rows) => rows[0]);
  const journals = heads
    .filter((e) => e.referenceType === 'JournalEntry')
    .map((e) => e.referenceName);
  const kinds = await kindsOf(fyo, journals);
  const remarks = await remarksOf(
    fyo,
    heads as unknown as Record<string, unknown>[],
    { bookWords: true }
  );
  const bank = await bankTexts(fyo, heads);
  const answers = await ownerAnswers(fyo);
  const asksCosts = await costsMoveTheTax(fyo, args);

  const putIn: OwnerMoneyDocument[] = [];
  const takenOut: OwnerMoneyOut[] = [];
  const costs: OwnerMoneyToCheck[] = [];
  const revenue: OwnerMoneyToCheck[] = [];
  const answered: HouseholdOwnerBeside['toCheck']['answered'] = [];
  const t = {
    putIn: zero(),
    takenOut: zero(),
    costs: zero(),
    revenue: zero(),
    sales: zero(),
  };
  const byKind: Record<OwnerMoneyKind | 'unstated', Money> = {
    putIn: zero(),
    takenOut: zero(),
    personalSpending: zero(),
    ownerPay: zero(),
    unstated: zero(),
  };
  for (const key of [...read.vouchers.keys()].sort()) {
    const rows = read.vouchers.get(key)!;
    const head = rows[0];
    if (
      head.referenceType === 'JournalEntry' &&
      openings.has(head.referenceName)
    )
      continue;
    const ref = `${head.referenceType}:${head.referenceName}`;
    const remark = remarks.get(ref) ?? null;
    const doc = (amount: Money): OwnerMoneyDocument => ({
      referenceType: head.referenceType,
      referenceName: head.referenceName,
      date: head.date!.toISOString().slice(0, 10),
      description: remark ?? (head.party || null),
      amount: moneyToString(amount),
    });
    const kind = kinds.get(head.referenceName) ?? null;

    // The owner's accounts together (a move between them is neither in nor
    // out); profit moved into capital isn't money put in.
    const onOwner = rows.some((e) => owner.has(e.account));
    if (onOwner) {
      const net = sum(rows, (e) => owner.has(e.account));
      const profit = sum(rows, (_e, c) => isOf(c, PROFIT));
      const money = net.add(profit);
      if (money.isNegative()) {
        putIn.push(doc(money.neg()));
        t.putIn = t.putIn.add(money.neg());
      } else if (!money.isZero()) {
        const k = kind === 'putIn' ? null : kind;
        const rule = k ? OWNER_MONEY_RULE[k] : null;
        takenOut.push({
          ...doc(money),
          kind: k,
          rule,
          words: rule
            ? OWNER_MONEY_RULE_WORDS[rule]
            : HOUSEHOLD_OWNER_WORDS.unstated,
        });
        t.takenOut = t.takenOut.add(money);
        byKind[k ?? 'unstated'] = byKind[k ?? 'unstated'].add(money);
      }
    } else if (
      rows.every((e) => isOf(read.code(e.account), [...PROFIT, ...CASH]))
    ) {
      // Profit paid straight out of cash or the bank (Dr 4212): the
      // owner's, though their own account isn't on the entry.
      const paid = sum(rows, (_e, c) => isOf(c, PROFIT));
      if (!paid.isZero() && !paid.isNegative()) {
        takenOut.push({
          ...doc(paid),
          kind: null,
          rule: null,
          words: HOUSEHOLD_OWNER_WORDS.fromProfit,
        });
        t.takenOut = t.takenOut.add(paid);
        byKind.unstated = byKind.unstated.add(paid);
      }
    }

    // May be the owner's, but booked as a cost or as revenue. A cost the
    // owner paid from their own money names them and is still a cost.
    const texts = [withoutParty(remark, head.party), ...(bank.get(ref) ?? [])];
    const match = (opts: Parameters<typeof ownerWordsIn>[1]) =>
      unique([
        ...texts.flatMap((x) => ownerWordsIn(x, opts)),
        ...(opts?.skipStrong
          ? []
          : ownerWordsIn(head.party, { strongOnly: true })),
      ]);
    const cost = sum(rows, (_e, c) => isOf(c, COSTS));
    if (!cost.isZero() && !cost.isNegative()) {
      // Insurance owed is a cost whoever it is for.
      const insured = sum(rows, (_e, c) => isOf(c, INSURED)).neg();
      const asked = insured.isNegative() ? cost : cost.sub(insured);
      const matched = match(onOwner ? { skipStrong: true } : {});
      if (matched.length && !asked.isNegative() && !asked.isZero()) {
        const q = await question(fyo, doc(asked), matched, answers);
        if (q.answer?.answer === 'business')
          answered.push({ ...q, side: 'costs' });
        else if (asksCosts) {
          costs.push(q);
          t.costs = t.costs.add(asked);
        }
      }
    }
    const income = sum(rows, (_e, c) => isOf(c, REVENUE)).neg();
    if (!income.isZero() && !income.isNegative()) {
      const matched = match({ strongOnly: true });
      if (matched.length) {
        const q = await question(fyo, doc(income), matched, answers);
        if (q.answer?.answer === 'business')
          answered.push({ ...q, side: 'revenue' });
        else {
          revenue.push(q);
          t.revenue = t.revenue.add(income);
          t.sales = t.sales.sub(sum(rows, (_e, c) => isOf(c, SALES)));
        }
      }
    }
  }

  // Costs and sales apart: they move the tax opposite ways.
  const group = async (
    words: HouseholdWords,
    total: Money,
    documents: OwnerMoneyToCheck[],
    asked: { costs: Money; sales: Money }
  ): Promise<OwnerMoneyAsked> => {
    const effect = documents.length
      ? await pitEffect(fyo, args, read, asked)
      : null;
    return {
      words,
      total: moneyToString(total),
      documents,
      effect,
      effectWords: documents.length
        ? effectWordsOf(fyo, effect, documents.length)
        : null,
    };
  };
  return {
    title: HOUSEHOLD_OWNER_WORDS.title,
    accounts,
    putIn: {
      words: HOUSEHOLD_OWNER_WORDS.putIn,
      total: moneyToString(t.putIn),
      documents: putIn,
    },
    takenOut: {
      words: HOUSEHOLD_OWNER_WORDS.takenOut,
      total: moneyToString(t.takenOut),
      byKind: Object.fromEntries(
        Object.entries(byKind)
          .filter(([k]) => k !== 'putIn')
          .map(([k, v]) => [k, moneyToString(v)])
      ) as HouseholdOwnerBeside['takenOut']['byKind'],
      documents: takenOut,
    },
    toCheck: {
      count: costs.length + revenue.length,
      unanswered: [...costs, ...revenue].filter((d) => !d.answer).length,
      total: moneyToString(t.costs.add(t.revenue)),
      costs: await group(HOUSEHOLD_OWNER_WORDS.toCheckCosts, t.costs, costs, {
        costs: t.costs,
        sales: zero(),
      }),
      revenue: await group(
        HOUSEHOLD_OWNER_WORDS.toCheckRevenue,
        t.revenue,
        revenue,
        { costs: zero(), sales: t.sales }
      ),
      answered,
      limit: HOUSEHOLD_OWNER_WORDS.limit,
    },
    source: HOUSEHOLD_OWNER_SOURCE,
    preview: HOUSEHOLD_OWNER_WORDS.preview,
  };
}

/**
 * Whether costs can move the household's tax in these dates: on taxable
 * income for some of them, or no status recorded yet. On % of revenue, or
 * under the threshold, they can't, so nothing is asked about them.
 */
async function costsMoveTheTax(
  fyo: Fyo,
  args: { fromDate: string; toDate: string }
) {
  const { history } = await householdTaxStatusOn(fyo, args.toDate);
  return householdStatusSpans(history, args.fromDate, args.toDate).some(
    (s) => s.status === null || s.status === 'taxableIncome'
  );
}

/** An entry asked about, with its answer and the request to cancel it. */
async function question(
  fyo: Fyo,
  doc: OwnerMoneyDocument,
  matched: string[],
  answers: Map<string, OwnerAnswerRow>
): Promise<OwnerMoneyToCheck> {
  const { referenceType, referenceName } = doc;
  return {
    ...doc,
    matched,
    answer: answers.get(`${referenceType}:${referenceName}`) ?? null,
    correction: await correctionOf(fyo, referenceType, referenceName),
  };
}

function effectWordsOf(
  fyo: Fyo,
  effect: OwnerMoneyEffect | null,
  count: number
): HouseholdWords {
  if (!effect) return HOUSEHOLD_OWNER_WORDS.effectNotWorked;
  const none = fyo.pesa(effect.difference).isZero();
  const one = count === 1;
  return fillReturnWords(
    none
      ? one
        ? HOUSEHOLD_OWNER_WORDS.noEffectOne
        : HOUSEHOLD_OWNER_WORDS.noEffect
      : one
      ? HOUSEHOLD_OWNER_WORDS.effectOne
      : HOUSEHOLD_OWNER_WORDS.effect,
    {
      count: String(count),
      now: householdAmountWords(effect.pitAsBooked),
      then: householdAmountWords(effect.pitIfAllOwners),
    }
  );
}

/** The remark with its own party's name taken out (a shop's "Gia Đình"). */
export function withoutParty(
  remark: string | null,
  party: string | null | undefined
) {
  if (!remark || !party) return remark;
  return without(wordsOf(remark), wordsOf(party)).join(' ');
}

/** The bank's own words for entries a statement line points to. */
async function bankTexts(fyo: Fyo, heads: LedgerEntry[]) {
  const out = new Map<string, string[]>();
  for (const [type, field] of [
    ['JournalEntry', 'journalEntry'],
    ['Payment', 'payment'],
  ] as const) {
    const names = heads
      .filter((e) => e.referenceType === type)
      .map((e) => e.referenceName);
    if (!names.length) continue;
    for (const l of (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
      fields: [field, 'description', 'counterparty'],
      filters: { [field]: ['in', names] },
    })) as Record<string, unknown>[]) {
      const k = `${type}:${String(l[field])}`;
      out.set(k, [
        ...(out.get(k) ?? []),
        String(l.description ?? ''),
        // Who the other party is: only a name that says the owner.
        ...ownerWordsIn(String(l.counterparty ?? ''), { strongOnly: true }),
      ]);
    }
  }
  return out;
}

/** PIT on the dates' income as booked, and with all of `asked` taken out. */
async function pitEffect(
  fyo: Fyo,
  args: { fromDate: string; toDate: string },
  read: { revenue: Money; costs: Money },
  asked: { costs: Money; sales: Money }
): Promise<OwnerMoneyEffect | null> {
  if (
    !incomeYearInTable(args.toDate) ||
    args.fromDate.slice(0, 4) !== args.toDate.slice(0, 4) ||
    (await householdTaxStatusOn(fyo, args.toDate)).inForce?.status !==
      'taxableIncome'
  )
    return null;
  const decimals = decimalsOf(fyo);
  const year = Number(args.toDate.slice(0, 4));
  const yearRevenue = await yearRevenueTo(fyo, args.toDate);
  const pitOf = (income: Money, ofYear: Money) => {
    const { pit } = incomePit(income, ofYear, decimals);
    return pitReduction(pit, ofYear, year, decimals)?.net ?? pit;
  };
  const now = pitOf(read.revenue.sub(read.costs), yearRevenue);
  const then = pitOf(
    read.revenue.sub(asked.sales).sub(read.costs.sub(asked.costs)),
    yearRevenue.sub(asked.sales)
  );
  return {
    pitAsBooked: moneyToString(now),
    pitIfAllOwners: moneyToString(then),
    difference: moneyToString(then.sub(now)),
  };
}

/* ------------------------------------------------------------------ */
/* At the start: a question while it is drafted                        */
/* ------------------------------------------------------------------ */

const TOOL = 'create_draft_household_owner_money';

/**
 * Warnings for a journal entry just drafted: in a household, one whose
 * words say the owner and whose lines are a cost or revenue. Never a
 * refusal; nothing for any other company.
 */
export async function ownerMoneyDraftWarnings(
  fyo: Fyo,
  doc: Doc,
  more: (string | null | undefined)[] = []
): Promise<string[]> {
  const day = calendarDateString(doc.date);
  if (!day || (await organizationTypeOn(fyo, day)) !== 'household') return [];
  const codes = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber'],
      })) as Record<string, unknown>[]
    ).map((a) => [String(a.name), String(a.accountNumber ?? '')])
  );
  const rows = (doc.accounts as Doc[] | undefined) ?? [];
  const has = (list: string[], side: 'debit' | 'credit') =>
    rows.some(
      (r) =>
        isOf(codes.get(String(r.account)) ?? null, list) &&
        !((r[side] as Money | undefined)?.isZero() ?? true)
    );
  const { capital, draws } = await householdOwnerAccounts(fyo);
  const onOwner = rows.some((r) =>
    [capital, draws].includes(String(r.account))
  );
  const insured = has(INSURED, 'credit');
  const texts = [doc.userRemark as string | undefined, ...more];
  const match = (opts: Parameters<typeof ownerWordsIn>[1]) =>
    unique(texts.flatMap((x) => ownerWordsIn(x, opts)));
  const cost =
    has(COSTS, 'debit') && !insured
      ? match(onOwner ? { skipStrong: true } : {})
      : [];
  const income = has(REVENUE, 'credit') ? match({ strongOnly: true }) : [];
  if (!cost.length && !income.length) return [];
  return [
    `The description says ${unique([...cost, ...income])
      .map((w) => `"${w}"`)
      .join(', ')}, and this draft is booked as ${
      cost.length ? 'a cost' : 'revenue or income'
    }. Ask the owner: is this the owner's own money, or the business's? If it's the owner's, discard this draft and use ${TOOL}. If it's the business's, carry on.`,
  ];
}

/** create_draft_vn_payroll_entry's note in a household; else nothing. */
export async function householdPayrollWarnings(
  fyo: Fyo,
  day: string
): Promise<string[]> {
  if ((await organizationTypeOn(fyo, day)) !== 'household') return [];
  return [
    `Is the owner or a household member in this run? Their pay can't be deducted, but their compulsory insurance can (Decree 68/2026 Art. 6(2)(c)). Leave them out of the run, record their pay with ${TOOL} (kind ownerPay), and book their insurance through 338x (JOURNAL_RECIPES.md §11).`,
  ];
}

/** suggest_matches: the question for a line whose words say the owner. */
export async function ownerMoneyQuestion(
  fyo: Fyo,
  line: {
    name: string;
    date: string;
    description: string | null;
    counterparty: string | null;
    moneyIn: boolean;
  }
) {
  if ((await organizationTypeOn(fyo, line.date)) !== 'household') return null;
  const matched = unique([
    ...ownerWordsIn(line.description, { strongOnly: line.moneyIn }),
    ...ownerWordsIn(line.counterparty, { strongOnly: true }),
  ]);
  if (!matched.length) return null;
  return {
    tool: TOOL,
    bankLine: line.name,
    kinds: line.moneyIn
      ? ['putIn']
      : ['takenOut', 'personalSpending', 'ownerPay'],
    matched,
    question: line.moneyIn
      ? "Is this the owner's own money going into the business, or the business's revenue? Ask the owner; don't decide it."
      : "Is this the owner's own money (cash taken out, personal or family spending, pay to the owner or a household member), or a cost of the business? Ask the owner; don't decide it.",
  };
}
