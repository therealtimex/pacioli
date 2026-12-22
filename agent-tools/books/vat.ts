/**
 * #116 round 116-2 (lead core2-task r126): the VAT book, kind `vat`
 * (Circular 58's S3b-DNSN, Sổ theo dõi nghĩa vụ thuế GTGT), from the live
 * ledger of a TT133 chart.
 *
 * The position is the input accounts (133) against the output account
 * (33311), debit − credit: above zero it is carried forward (deductible or
 * refundable), below zero it is payable. Each live row on those accounts
 * in the period is read per entry, by amount (verifier-2 r126 S2 1):
 * - the deduction: the entry's output debits against its input credits,
 *   up to the smaller. It does not change the position and is in no
 *   column;
 * - VAT that only moved between two of the company's own accounts on one
 *   side (issue 279: held until payment, then due, or back for a refund):
 *   neither paid nor refunded (correctedTax.ts);
 * - a payment: the rest of the output debits, up to the entry's money
 *   credits (111, 112), unless it debits revenue (511: a sales return).
 *   A fine paid with it (811) is not tax;
 * - a refund: the rest of the input credits, up to the entry's money
 *   debits, unless it credits anything else but income (a purchase
 *   return; interest received with the refund, 515, or a gain, 711, does
 *   not make it one);
 * - else input (on 133, debit − credit: a purchase return lowers it) or
 *   output (on 33311, credit − debit: a sales return lowers it), a row per
 *   document.
 * So closing = opening + input − output + paid − refunded, and the check
 * is that the opening and the closing equal get_trial_balance's (the
 * book-start opening as B01's, core2 r125).
 */
import { Money } from 'pesa';
import type { AccountingBookDefinition } from 'regional/books/types';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
  moveBookStartOpening,
} from 'reports/statements/ledger';
import { LedgerEntry } from 'reports/types';
import { correctedTax, vatMoved, vatSide } from './correctedTax';
import type { ShownBefore } from './correctedTax';
import { remarksOf } from '../ledgerAccounts';
import { moneyToString } from '../money';
import { ledgerRows } from '../tools/statements';
import { getTrialBalance } from '../tools/trialBalance';
import type { ToolContext } from '../types';
import type { Label } from 'regional/forms/types';
import {
  BookArgs,
  BookCheck,
  BookRow,
  BookRowKind,
  BookSection,
  chartOf,
  DOCUMENT_WORDS,
  EvaluatedBook,
  takes,
} from './engine';

const day = (e: LedgerEntry) => e.date!.toISOString().slice(0, 10);

export async function vatBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks'>> {
  const { fyo } = ctx;
  const reads = def.reads as Extract<
    AccountingBookDefinition['reads'],
    { kind: 'vat' }
  >;
  const words = def.vatRows!;
  const zero = () => fyo.pesa(0);
  const money = (v: Money) => moneyToString(v);
  const chart = await chartOf(fyo);
  const isIn = (a: string) => takes(chart.code(a), reads.input, undefined);
  const isOut = (a: string) => takes(chart.code(a), reads.output, undefined);
  const isMoney = (a: string) => takes(chart.code(a), reads.money, undefined);
  const isVat = (a: string) => isIn(a) || isOut(a);
  const isReturn = (a: string) =>
    !!reads.returns?.length && takes(chart.code(a), reads.returns, undefined);
  const least = (a: Money, b: Money) => (a.lt(b) ? a : b);
  const carried = (v: Money) => (v.isNegative() ? zero() : v);
  const netOf = (e: LedgerEntry) =>
    zero()
      .add(e.debit ?? 0)
      .sub(e.credit ?? 0);

  // The book-start opening (#85) is the opening of a range from its day.
  const all = await ledgerRows(fyo, {}, undefined, args.toDate);
  const booksStart = await booksStartDate(fyo);
  const starters = booksStart
    ? new Set(
        (await bookStartOpeningRowsOn(fyo, booksStart)).map(
          (r) => r.referenceName
        )
      )
    : new Set<string>();
  const isBefore = (e: LedgerEntry) =>
    day(e) < args.fromDate ||
    (args.fromDate === booksStart &&
      day(e) === args.fromDate &&
      e.referenceType === 'JournalEntry' &&
      starters.has(e.referenceName));

  let opening = zero();
  const vouchers = new Map<string, LedgerEntry[]>();
  for (const e of all) {
    if (isBefore(e)) {
      if (isVat(e.account)) opening = opening.add(netOf(e));
      continue;
    }
    const k = `${day(e)}\u0000${e.referenceType}\u0000${e.referenceName}`;
    vouchers.set(k, [...(vouchers.get(k) ?? []), e]);
  }

  // Issue 279: VAT held until payment, wherever a tax holds it.
  const onOut = await vatSide(fyo, isOut, (a) => isIn(a) || isMoney(a));
  const onIn = await vatSide(fyo, isIn, (a) => isOut(a) || isMoney(a));
  const shownBefore: ShownBefore[] = [];
  const deductions: { referenceType: string; referenceName: string }[] = [];
  interface Doc {
    e: LedgerEntry;
    input: Money;
    output: Money;
    paid: Money;
    refunded: Money;
  }
  const docs: Doc[] = [];
  for (const rows of vouchers.values()) {
    const vat = rows.filter((r) => isVat(r.account) && !netOf(r).isZero());
    if (!vat.length) continue;
    const doc: Doc = {
      e: vat[0],
      input: zero(),
      output: zero(),
      paid: zero(),
      refunded: zero(),
    };
    // verifier-2 r126 S2 1: by amounts, not by the voucher's only
    // content. An output debit is first the deduction (against the input
    // credits), then, unless the voucher debits revenue (a sales return),
    // paid up to its money credits (a fine beside it is not tax); only the
    // rest lowers output. An input credit is first the deduction, then,
    // unless the voucher credits anything else (a purchase return),
    // refunded up to its money debits; only the rest lowers input.
    const debits = (on: (a: string) => boolean) =>
      rows.reduce(
        (a, r) =>
          on(r.account) && !netOf(r).isNegative() ? a.add(netOf(r)) : a,
        zero()
      );
    const credits = (on: (a: string) => boolean) =>
      rows.reduce(
        (a, r) =>
          on(r.account) && netOf(r).isNegative() ? a.sub(netOf(r)) : a,
        zero()
      );
    const outDebit = debits(isOut);
    const inCredit = credits(isIn);
    const deducted = least(outDebit, inCredit);
    const outRest = outDebit.sub(deducted);
    const salesReturn = rows.some(
      (r) => isReturn(r.account) && !netOf(r).isNegative() && !netOf(r).isZero()
    );
    const outMoved = vatMoved(rows, {
      side: 'output',
      inBook: isOut,
      onSide: onOut,
      ownDocument: isReturn,
      zero: zero(),
    });
    // `rest`: the output debits that could be a payment.
    const paidOf = (rest: Money) =>
      salesReturn ? zero() : least(rest, credits(isMoney));
    doc.paid = paidOf(carried(outRest.sub(outMoved)));
    const tooPaid = paidOf(outRest).sub(doc.paid);
    if (!tooPaid.isZero())
      shownBefore.push({ kind: 'paid', entry: vat[0], amount: tooPaid });
    doc.output = credits(isOut).sub(outRest.sub(doc.paid));
    const inRest = inCredit.sub(deducted);
    // core2 r127 (verifier-2 r126b S3 1): income credited beside a refund
    // (interest on it, 515; a rounding gain, 711) does not make it a
    // purchase return: only a credit on another account (the goods, an
    // asset, an expense) does.
    const isIncome = (a: string) => /^[57]/.test(chart.code(a) ?? '');
    const purchaseReturn = rows.some(
      (r) =>
        !isVat(r.account) &&
        !isMoney(r.account) &&
        !isIncome(r.account) &&
        netOf(r).isNegative()
    );
    const inMoved = vatMoved(rows, {
      side: 'input',
      inBook: isIn,
      onSide: onIn,
      ownDocument: (a) => /^(15|2|6)/.test(chart.code(a) ?? ''),
      zero: zero(),
    });
    const refundedOf = (rest: Money) =>
      purchaseReturn ? zero() : least(rest, debits(isMoney));
    doc.refunded = refundedOf(carried(inRest.sub(inMoved)));
    const tooRefunded = refundedOf(inRest).sub(doc.refunded);
    if (!tooRefunded.isZero())
      shownBefore.push({
        kind: 'refunded',
        entry: vat[0],
        amount: tooRefunded,
      });
    doc.input = debits(isIn).sub(inRest.sub(doc.refunded));
    if (
      doc.input.isZero() &&
      doc.output.isZero() &&
      doc.paid.isZero() &&
      doc.refunded.isZero()
    )
      deductions.push({
        referenceType: doc.e.referenceType,
        referenceName: doc.e.referenceName,
      });
    else docs.push(doc);
  }

  const remarks = await remarksOf(
    fyo,
    docs.map(({ e }) => ({
      referenceType: e.referenceType,
      referenceName: e.referenceName,
    })),
    { bookWords: true }
  );
  const describe = (e: LedgerEntry) =>
    remarks.get(`${e.referenceType}:${e.referenceName}`) ??
    [DOCUMENT_WORDS[e.referenceType] ?? e.referenceType, e.party || '']
      .filter(Boolean)
      .join(' – ');

  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  const rows: BookRow[] = [];
  const fixed = (
    kind: BookRowKind,
    label: { local: string },
    input?: Money,
    output?: Money
  ) => {
    const c = blank();
    c.description = label.local;
    if (input) c.vatInput = money(input);
    if (output) c.vatOutput = money(output);
    rows.push({ kind, cells: c });
  };
  const entry = (e: LedgerEntry, input?: Money, output?: Money) => {
    const c = blank();
    c.voucherNo = e.referenceName;
    c.voucherDate = day(e);
    c.description = describe(e);
    if (input) c.vatInput = money(input);
    if (output) c.vatOutput = money(output);
    rows.push({
      kind: 'entry',
      cells: c,
      reference: {
        referenceType: e.referenceType,
        referenceName: e.referenceName,
      },
    });
  };
  const sum = (f: (d: Doc) => Money) =>
    docs.reduce((a, d) => a.add(f(d)), zero());
  const input = sum((d) => d.input);
  const output = sum((d) => d.output);
  const paid = sum((d) => d.paid);
  const refunded = sum((d) => d.refunded);
  const closing = opening.add(input).sub(output).add(paid).sub(refunded);
  const payable = (v: Money) => (v.isNegative() ? v.neg() : zero());

  fixed('opening', words.opening);
  fixed('openingCarried', words.openingCarried, carried(opening));
  fixed('openingPayable', words.openingPayable, undefined, payable(opening));
  fixed('movements', words.movements);
  for (const d of docs) {
    if (d.input.isZero() && d.output.isZero()) continue;
    entry(
      d.e,
      d.input.isZero() ? undefined : d.input,
      d.output.isZero() ? undefined : d.output
    );
  }
  fixed('total', words.total, input, output);
  const due = output.sub(input);
  if (due.isNegative()) fixed('payable', words.payable, due.neg());
  else fixed('payable', words.payable, undefined, due);
  fixed('paid', words.paid, undefined, paid);
  for (const d of docs) if (!d.paid.isZero()) entry(d.e, undefined, d.paid);
  fixed('refunded', words.refunded, refunded);
  for (const d of docs)
    if (!d.refunded.isZero()) entry(d.e, d.refunded, undefined);
  fixed('closing', words.closing);
  fixed('closingCarried', words.closingCarried, carried(closing));
  fixed('closingPayable', words.closingPayable, undefined, payable(closing));

  // The check: the opening and the closing = the trial balance's.
  const tb = (await getTrialBalance.run(ctx, {
    bookStartOpening: false,
    fromDate: args.fromDate,
    toDate: args.toDate,
  })) as {
    accounts: {
      account: string;
      openingDebit: string;
      openingCredit: string;
      closingDebit: string;
      closingCredit: string;
    }[];
  };
  await moveBookStartOpening(fyo, args.fromDate, tb.accounts, false);
  let tbOpening = zero();
  let tbClosing = zero();
  for (const r of tb.accounts) {
    if (!isVat(r.account)) continue;
    tbOpening = tbOpening.add(r.openingDebit).sub(r.openingCredit);
    tbClosing = tbClosing.add(r.closingDebit).sub(r.closingCredit);
  }
  const differences: string[] = [];
  if (!tbOpening.eq(opening))
    differences.push(
      `opening: book ${money(opening)}, trial balance ${money(tbOpening)}`
    );
  if (!tbClosing.eq(closing))
    differences.push(
      `closing: book ${money(closing)}, trial balance ${money(tbClosing)}`
    );
  const debit = input.add(paid);
  const credit = output.add(refunded);
  return {
    sections: [
      {
        key: 'vat',
        account: null,
        party: null,
        heading: '',
        rows,
        ...(deductions.length ? { alsoReads: deductions } : {}),
        ...(await correctedTax(fyo, shownBefore)),
        opening: money(opening),
        debit: money(debit),
        credit: money(credit),
        closing: money(closing),
      },
    ],
    totals: { debit: money(debit), credit: money(credit) },
    checks: [
      {
        id: 'vat-position-equals-trial-balance',
        label: {
          local:
            'Số dư đầu kỳ và cuối kỳ (133 − 33311) = Bảng cân đối tài khoản',
          en: 'The opening and closing position (133 − 33311) = the trial balance’s',
        },
        ties: !differences.length,
        differences,
      },
    ],
  };
}

/* ------------------------------------------------------------------ */
/* #116, TT58's revenue books: the tax due (S1, S2a, S3a)              */
/* ------------------------------------------------------------------ */

/**
 * The tax due on each of `def.taxDue`'s accounts (33311 VAT, 3334 CIT),
 * from the ledger, credit − debit: the balance before the period is its
 * opening (1); in it, a debit whose entry has, besides, only money is
 * paid (3), the rest the tax payable (2); VAT that only moved between the
 * company's own VAT accounts is neither (issue 279); (4) = (1) + (2) − (3), which the
 * check ties to the trial balance's closing. The book-start opening (#85)
 * is the opening of a range from its day, as in the other books.
 */
export async function taxDue(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs,
  /**
   * The groups' tax added up (`amount` null where no group has a figure);
   * null where there is neither a figure nor anything beside it.
   */
  workedOut?: Record<
    'vat' | 'cit',
    { amount: Money | null; complete: boolean; beside: Money | null } | null
  >
): Promise<{ before: BookSection[]; after: BookSection[]; check: BookCheck }> {
  const { fyo } = ctx;
  const spec = def.taxDue!;
  const zero = () => fyo.pesa(0);
  const money = (v: Money) => moneyToString(v);
  const chart = await chartOf(fyo);
  const on = (a: string, code: string) =>
    takes(chart.code(a), [code], undefined);
  const isMoney = (a: string) => takes(chart.code(a), spec.money, undefined);
  const netOf = (e: LedgerEntry) =>
    zero()
      .add(e.debit ?? 0)
      .sub(e.credit ?? 0);
  const all = await ledgerRows(fyo, {}, undefined, args.toDate);
  const booksStart = await booksStartDate(fyo);
  const starters = booksStart
    ? new Set(
        (await bookStartOpeningRowsOn(fyo, booksStart)).map(
          (r) => r.referenceName
        )
      )
    : new Set<string>();
  const isBefore = (e: LedgerEntry) =>
    day(e) < args.fromDate ||
    (args.fromDate === booksStart &&
      day(e) === args.fromDate &&
      e.referenceType === 'JournalEntry' &&
      starters.has(e.referenceName));
  const byVoucher = new Map<string, LedgerEntry[]>();
  const vkey = (e: LedgerEntry) =>
    `${day(e)}\u0000${e.referenceType}\u0000${e.referenceName}`;
  for (const e of all)
    if (!isBefore(e))
      byVoucher.set(vkey(e), [...(byVoucher.get(vkey(e)) ?? []), e]);

  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  const row = (
    kind: BookRowKind,
    label: Label,
    v: Money,
    tax?: 'vat' | 'cit'
  ): BookRow => {
    const c = blank();
    c.description = label.local;
    c.amount = money(v);
    return { kind, cells: c, ...(tax ? { tax } : {}) };
  };
  const section = (
    key: string,
    rows: BookRow[],
    alsoReads: { referenceType: string; referenceName: string }[]
  ): BookSection => ({
    key,
    account: null,
    party: null,
    heading: '',
    rows,
    ...(alsoReads.length ? { alsoReads } : {}),
    opening: money(zero()),
    debit: money(zero()),
    credit: money(zero()),
    closing: money(zero()),
  });

  const before: BookRow[] = [];
  const after: BookRow[] = [];
  const read = new Map<
    string,
    { referenceType: string; referenceName: string }
  >();
  const amounts: { account: string; opening: Money; closing: Money }[] = [];
  // verifier-2 r126 S2 1: a debit on the tax is paid up to the voucher's
  // money credits not yet taken by another tax (a fine beside it is not
  // tax), unless the voucher debits revenue (a sales return lowers (2)).
  const moneyLeft = new Map<string, Money>();
  // Issue 279: the same as read before it, to say what was shown.
  const leftBefore = new Map<string, Money>();
  const shownBefore: ShownBefore[] = [];
  const isReturn = (a: string) =>
    !!spec.returns?.length && takes(chart.code(a), spec.returns, undefined);
  for (const t of spec.taxes) {
    let opening = zero();
    let payable = zero();
    let paid = zero();
    // VAT held until payment, wherever a tax holds it; CIT isn't held.
    const isVat = t.account.startsWith('3331');
    const inBook = (a: string) => on(a, t.account);
    const onSide = isVat
      ? await vatSide(fyo, inBook, (a) => isMoney(a) || on(a, '133'))
      : inBook;
    const movedLeft = new Map<string, Money>();
    for (const e of all) {
      if (!on(e.account, t.account)) continue;
      const net = netOf(e);
      if (isBefore(e)) {
        opening = opening.sub(net);
        continue;
      }
      const rows = byVoucher.get(vkey(e)) ?? [];
      const salesReturn = rows.some(
        (r) =>
          isReturn(r.account) && !netOf(r).isNegative() && !netOf(r).isZero()
      );
      if (net.isNegative() || net.isZero() || salesReturn)
        payable = payable.sub(net);
      else {
        const k = vkey(e);
        const moved =
          movedLeft.get(k) ??
          (isVat
            ? vatMoved(rows, {
                side: 'output',
                inBook,
                onSide,
                ownDocument: isReturn,
                zero: zero(),
              })
            : zero());
        const only = net.lt(moved) ? net : moved;
        movedLeft.set(k, moved.sub(only));
        const paidFrom = (leftOf: Map<string, Money>, due: Money) => {
          const left =
            leftOf.get(k) ??
            rows.reduce(
              (a, r) =>
                isMoney(r.account) && netOf(r).isNegative()
                  ? a.sub(netOf(r))
                  : a,
              zero()
            );
          const now = due.lt(left) ? due : left;
          leftOf.set(k, left.sub(now));
          return now;
        };
        const p = paidFrom(moneyLeft, net.sub(only));
        const tooPaid = paidFrom(leftBefore, net).sub(p);
        if (!tooPaid.isZero())
          shownBefore.push({
            kind: t.paid ? 'paid' : 'payable',
            entry: e,
            amount: tooPaid,
          });
        paid = paid.add(p);
        payable = payable.sub(net.sub(p));
      }
      if (!net.isZero())
        read.set(vkey(e), {
          referenceType: e.referenceType,
          referenceName: e.referenceName,
        });
    }
    const closing = opening.add(payable).sub(paid);
    amounts.push({ account: t.account, opening, closing });
    if (t.opening) before.push(row('openingPayable', t.opening, opening));
    const worked = t.workedOut && workedOut?.[t.workedOut.tax];
    if (worked) {
      const { label, partLabel, tax } = t.workedOut!;
      if (worked.amount)
        after.push(
          worked.complete
            ? row('taxWorkedOut', label, worked.amount, tax)
            : row('taxWorkedOutPart', partLabel, worked.amount, tax)
        );
      // 515 even with no figure for any kind (interest only, or nothing
      // chosen yet): it is taxed too.
      if (worked.beside)
        after.push(row('taxNotCounted', spec.financialIncome!, worked.beside));
      if (worked.amount && !worked.amount.eq(payable)) {
        const c = blank();
        c.description = t.workedOut!.notBooked.local;
        after.push({ kind: 'taxNotBooked', cells: c });
      }
    }
    after.push(row('payable', t.payable, payable, t.workedOut?.tax));
    if (t.paid) after.push(row('paid', t.paid, paid));
    if (t.closing) after.push(row('closingPayable', t.closing, closing));
  }
  if (spec.movements) {
    const c = blank();
    c.description = spec.movements.local;
    before.push({ kind: 'movements', cells: c });
  }

  // The check: each tax's opening and closing = the trial balance's.
  const tb = (await getTrialBalance.run(ctx, {
    bookStartOpening: false,
    fromDate: args.fromDate,
    toDate: args.toDate,
  })) as {
    accounts: {
      account: string;
      openingDebit: string;
      openingCredit: string;
      closingDebit: string;
      closingCredit: string;
    }[];
  };
  await moveBookStartOpening(fyo, args.fromDate, tb.accounts, false);
  const differences: string[] = [];
  for (const a of amounts) {
    let o = zero();
    let c = zero();
    for (const r of tb.accounts) {
      if (!on(r.account, a.account)) continue;
      o = o.add(r.openingCredit).sub(r.openingDebit);
      c = c.add(r.closingCredit).sub(r.closingDebit);
    }
    if (!o.eq(a.opening) || !c.eq(a.closing))
      differences.push(
        `${a.account}: book ${money(a.opening)} | ${money(
          a.closing
        )}, trial balance ${money(o)} | ${money(c)}`
      );
  }
  return {
    before: before.length ? [section('taxOpening', before, [])] : [],
    after: [
      {
        ...section('taxDue', after, [...read.values()]),
        ...(await correctedTax(fyo, shownBefore)),
      },
    ],
    check: {
      id: 'tax-due-equals-trial-balance',
      label: {
        local:
          'Số thuế còn phải nộp đầu kỳ và cuối kỳ = Bảng cân đối tài khoản',
        en: 'The tax due at the start and at the end = the trial balance’s',
      },
      ties: !differences.length,
      differences,
    },
  };
}
