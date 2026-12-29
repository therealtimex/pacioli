/**
 * Issue 378, B: a foreign document's rate beside the books' rate, on its
 * request and in a batch, before somebody approves it. More than 5 percent
 * apart is said, with the direction: `below` counts at the books' rate where
 * a rule covers the document, `above` costs or brings in more than at the
 * books' rate. Display only: nothing here is signed, stored or refused.
 *
 * - **Compared with** the highest books' rate of the rules that cover the
 *   document up to an amount (booksRate.ts), as they count at it. In a company
 *   without rules, or where none covers it: the highest on any document that
 *   a person approved, over the same days. If a person approved none, the
 *   highest that is posted, and that nobody did is said (`approved: false`).
 * - **A journal entry** has a rate per line: each currency's is the one that
 *   is farthest from the books' rate.
 * - **A rate of 1** is said by itself (`isOne`), whatever the books have:
 *   once such a document is posted, 1 is the books' rate. It is right only for
 *   two currencies of the same value.
 * - Only while it can still post, and not for a cancel, which changes no rate.
 * - A fault gives `rateCheckUnavailable`: the page opens and says so.
 */
import type { Fyo } from 'fyo';
import {
  companyCurrency,
  currencyDecimals,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { documentContentOf } from './approvals';
import type { RateRule } from './booksRate';
import { lineRate, RATE_TOLERANCE_PERCENT, storedText } from './booksRate';
import type { Units } from './decimal';
import { parseUnits, ZERO } from './decimal';
import { AgentToolError } from './errors';
import { rateView } from './foreignLines';
import { covers, movesMoney, wayOf } from './ruleCounted';
import { BooksRates, foreignOnly } from './ruleForeign';
import type { RulesInForce } from './ruleJudgement';
import { rulesInForce } from './ruleJudgement';
import { paymentWay } from './ruleMoney';
import type { BooksRate, RateCheckView } from './viewTypes';

type Raw = Record<string, unknown>;

/** A request, or one document of a batch. */
export interface RateChecked {
  schemaName: string;
  name: string;
  action: 'submit' | 'cancel' | 'confirm';
  snapshot?: Raw | null;
  /** Whether it can still post, or be confirmed. */
  open: boolean;
}

interface RateCheckFound {
  rateCheck?: RateCheckView[];
  /** It couldn't be worked out. */
  rateCheckUnavailable?: true;
}

const ONE = parseUnits('1')!;
/** Any document that a person approved. */
const ANYBODY: RateRule = { approvers: null };
/** Any posted document: "the books have none" is said only when it is so. */
const ANY_POSTED: RateRule = { approvers: null, anyPosted: true };

/** A rate, and as it is stored: a đồng one has more decimals. */
interface OwnRate {
  rate: Units;
  stored: string;
}

/** Each currency's own rates in a document. */
function ratesIn(fyo: Fyo, content: Raw): Map<string, OwnRate[]> {
  const own = companyCurrency(fyo);
  const out = new Map<string, OwnRate[]>();
  const add = (currency: unknown, given: unknown, rate: Units | null) => {
    if (!currency || currency === own || rate === null || rate <= ZERO) return;
    const key = String(currency);
    const one = { rate, stored: storedText(given, rate) };
    out.set(key, [...(out.get(key) ?? []), one]);
  };
  if (Array.isArray(content.accounts))
    for (const row of content.accounts as Raw[])
      add(row.currency, row.exchangeRate, lineRate(row, currencyDecimals(own)));
  else
    add(
      content.currency,
      content.exchangeRate,
      parseUnits(String(content.exchangeRate ?? ''))
    );
  return out;
}

/** Between the two, in the direction `own` lies; null: within 5 percent. */
function directionOf(own: Units, books: Units): 'below' | 'above' | null {
  if (own * 100n < books * (100n - RATE_TOLERANCE_PERCENT)) return 'below';
  return own * 100n > books * (100n + RATE_TOLERANCE_PERCENT) ? 'above' : null;
}

/** How far apart, for the farthest of several lines. */
const apart = (own: Units, books: Units) =>
  own > books ? (own * 10_000n) / books : (books * 10_000n) / own;

/**
 * For the documents of one answer, with the rules and the rates read once.
 * `all`: those asked for together, none of which lends a rate to another.
 */
export function rateChecker(
  fyo: Fyo,
  all: readonly { schemaName: string; name: string }[]
): (d: RateChecked) => Promise<RateCheckFound> {
  const rates = new BooksRates(fyo, all);
  let inForce: Promise<RulesInForce | null> | null = null;
  // Rules that can't be trusted are said beside it, and hold everything.
  const rulesNow = () =>
    (inForce ??= rulesInForce(fyo).catch((error) => {
      if (error instanceof AgentToolError) return null;
      throw error;
    }));

  const compared = async (d: RateChecked): Promise<RateCheckFound> => {
    const content = documentContentOf(d.snapshot ?? {}) ?? {};
    if (!d.open || d.action === 'cancel') return {};
    if (!foreignOnly(fyo, d.schemaName, content)) return {};
    const way = wayOf(content);
    const covering = ((await rulesNow())?.rules.rules ?? []).filter(
      (r) =>
        r.above !== null &&
        r.kinds.some(
          (k) => covers(k, d, way) || (movesMoney(d) && paymentWay(k) !== null)
        )
    );
    const date = String(content.date ?? '');
    const booksOf = async (
      currency: string
    ): Promise<(BooksRate & { counts?: false; approved?: false }) | null> => {
      let best: BooksRate | null = null;
      for (const rule of covering.length ? covering : [ANYBODY]) {
        const one = await rates.for({ rule, date }).read(currency);
        if (one && (!best || parseUnits(one.rate)! > parseUnits(best.rate)!))
          best = one;
      }
      if (best) return best;
      const notForRules = covering.length ? { counts: false as const } : {};
      // The approval that decides the rate for those rules: with what the
      // books have, though it counts for none of them.
      const other = covering.length
        ? await rates.for({ rule: ANYBODY, date }).read(currency)
        : null;
      if (other) return { ...other, ...notForRules };
      const posted = await rates.for({ rule: ANY_POSTED, date }).read(currency);
      return posted && { ...posted, ...notForRules, approved: false as const };
    };
    const rateCheck: RateCheckView[] = [];
    for (const [currency, own] of ratesIn(fyo, content)) {
      const view = (rate: string) => rateView(fyo, currency, Number(rate))!;
      const books = await booksOf(currency);
      const isOne = own.some((x) => x.rate === ONE)
        ? { isOne: true as const }
        : {};
      if (!books) {
        rateCheck.push({
          ...{ currency, own: view(own[0].stored), books: null },
          ...isOne,
        });
        continue;
      }
      const at = parseUnits(books.rate)!;
      const far = own.reduce((a, b) =>
        apart(b.rate, at) > apart(a.rate, at) ? b : a
      );
      const direction = directionOf(far.rate, at);
      rateCheck.push({
        currency,
        own: view(far.stored),
        books: {
          ...view(books.rate),
          document: books.document,
          ...(books.counts === false ? { counts: false } : {}),
          ...(books.approved === false ? { approved: false } : {}),
          ...(at === ONE ? { isOne: true } : {}),
        },
        ...isOne,
        ...(direction ? { warning: 'RATE_FAR_FROM_BOOKS', direction } : {}),
      });
    }
    return rateCheck.length ? { rateCheck } : {};
  };
  // It is there to be read beside the document: a fault in it is said, and
  // never keeps the request from being shown, decided or answered.
  return (d) =>
    compared(d).catch(() => ({ rateCheckUnavailable: true as const }));
}

/** `{ rateCheck }` for one request; nothing for one in the company's currency. */
export const withRateCheck = (
  fyo: Fyo,
  a: Pick<RateChecked, 'schemaName' | 'name' | 'action'> & {
    snapshot?: Raw | null;
    status: string;
    consumedAt?: string | null;
  }
) =>
  rateChecker(fyo, [a])({
    ...a,
    open: ['pending', 'approved'].includes(a.status) && !a.consumedAt,
  });
