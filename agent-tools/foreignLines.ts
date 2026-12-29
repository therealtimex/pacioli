/**
 * Pacioli (issue 318): the lines of a journal entry on an account in another
 * currency, as an approval signed them: the amount in that currency, the
 * rate, and what they give in the books' currency. The rows an approval says
 * it posts are in the books' currency alone, so nobody could compare the
 * entry with the bank from them.
 *
 * - Read from the signed snapshot, never from the draft. Display only: not
 *   in the snapshot, the content hash, the posting or the signature.
 * - Worked out as the core posts a line (foreignMovement, toBooks). What is
 *   taken off a balance posts at the rate that balance has in the books, so
 *   `posted` can differ from `worked`; so can a draft saved before issue 276,
 *   which keeps its figure. Neither is a mistake.
 * - An entry has one exchange line for all its foreign lines: gain or loss
 *   comes from that line alone, never from one line's difference. Issue 453:
 *   what it takes back of period-end rates has lines of its own (`takenBack`).
 */
import { Fyo } from 'fyo';
import {
  printedRate,
  rateString,
  toBooks,
} from 'models/baseModels/Invoice/bookRate';
import {
  companyCurrency,
  currencyDecimals,
  foreignMovement,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { ModelNameEnum } from 'models/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { documentContentOf } from './approvals';
import { moneyToString } from './money';
import type { ForeignLinesView, ForeignLineView } from './viewTypes';
import { dongOnForeignBooks } from './vndRate';

type Row = Record<string, unknown>;

const text = (v: unknown) => (v ? String(v) : null);

/** One unit of a currency in another, in the direction the bank prints. */
export function rateView(
  fyo: Fyo,
  currency: string,
  rate: number
): ForeignLineView['rate'] {
  if (!(rate > 0)) return null;
  const books = companyCurrency(fyo);
  const printed = dongOnForeignBooks(fyo, currency) ? printedRate(rate) : null;
  return printed
    ? { perOne: printed, in: currency, of: books }
    : { perOne: rateString(rate), in: books, of: currency };
}

/** The foreign lines of a signed journal entry; null when it has none. */
export function foreignLinesOf(
  fyo: Fyo,
  schemaName: string,
  snapshot: Row | null | undefined
): ForeignLinesView | null {
  if (schemaName !== ModelNameEnum.JournalEntry) return null;
  const signed = documentContentOf(snapshot ?? {}) ?? {};
  const rows = Array.isArray(signed.accounts) ? (signed.accounts as Row[]) : [];
  const decimals = currencyDecimals(companyCurrency(fyo));
  const money = (v: unknown) => fyo.pesa(String(v ?? 0));
  const lines: ForeignLineView[] = [];
  // What the lines post apart from what they give, as a gain.
  let apart = money(0);
  for (const row of rows) {
    const currency = text(row.currency);
    if (!currency || row.fxAdjustment || row.isExchangeDifference) continue;
    const move = foreignMovement(fyo, {
      currency,
      foreignDebit: Number(row.foreignDebit ?? 0),
      foreignCredit: Number(row.foreignCredit ?? 0),
    });
    if (!move) continue;
    const { side, amount } = move;
    const rate = Number(row.exchangeRate ?? 0);
    const posted = money(row[side]);
    // Without a rate the entry gives the books' amount itself, signed apart
    // (`transactionAmount`) only when another amount posts.
    const base =
      rate > 0
        ? toBooks(amount, rate, decimals)
        : row.transactionAmount
        ? roundHalfAwayFromZero(money(row.transactionAmount), decimals)
        : posted;
    const less = base.sub(posted);
    apart = apart.add(side === 'credit' ? less : less.neg());
    lines.push({
      account: String(row.account ?? ''),
      currency,
      amount: moneyToString(side === 'credit' ? amount.neg() : amount),
      rate: rateView(fyo, currency, rate),
      ...(rate > 0
        ? { worked: moneyToString(base) }
        : { entered: moneyToString(base) }),
      ...(posted.eq(base) ? {} : { posted: moneyToString(posted) }),
    });
  }
  if (!lines.length) return null;

  const net = (of: Row[]) =>
    of.reduce((n, r) => n.add(money(r.credit)).sub(money(r.debit)), money(0));
  const generated = rows.filter((r) => r.isExchangeDifference);
  const exchange = net(generated.filter((r) => !r.fxAdjustment));
  // Issue 453: a debit takes a gain of the rates back, a credit a loss.
  const back = generated.filter((r) => r.fxAdjustment);
  apart = apart.sub(net(back));
  return {
    lines,
    exchange: exchange.isZero()
      ? null
      : {
          // The lines post what they give, or their differences cancel out:
          // the line only takes a rounding of the entry's other lines (#230).
          kind: apart.isZero()
            ? 'rounding'
            : exchange.isPositive()
            ? 'gain'
            : 'loss',
          amount: moneyToString(exchange.abs()),
        },
    ...(back.length
      ? {
          takenBack: back.map((r) => ({
            kind: net([r]).isNegative() ? ('gain' as const) : ('loss' as const),
            amount: moneyToString(net([r]).abs()),
            account: String(r.account ?? ''),
          })),
        }
      : {}),
  };
}

/**
 * `{ foreignLines }` for an answer; nothing for any other document. Issue 378:
 * with the exchange gain or loss the entry books, by name.
 */
export function withForeignLines(
  fyo: Fyo,
  approval: { schemaName: string; snapshot?: Row | null }
): {
  foreignLines?: ForeignLinesView;
  exchangeGain?: string;
  exchangeLoss?: string;
} {
  const foreignLines = foreignLinesOf(
    fyo,
    approval.schemaName,
    approval.snapshot
  );
  if (!foreignLines) return {};
  const { kind, amount } = foreignLines.exchange ?? {};
  return {
    foreignLines,
    ...(kind === 'gain' ? { exchangeGain: amount } : {}),
    ...(kind === 'loss' ? { exchangeLoss: amount } : {}),
  };
}
