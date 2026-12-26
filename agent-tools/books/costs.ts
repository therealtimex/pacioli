/**
 * Pacioli (#116 round 116-3, core2): the `costs` kind of accounting book,
 * S2b-DNSN (Sổ chi tiết doanh thu, chi phí, TT58 Art. 6(2), b), built so
 * #112's S2c-HKD (five kinds) reads it too.
 *
 * - **Revenue and income:** the `revenue` accounts' credits − debits, a
 *   line per document.
 * - **Costs:** the `expense` accounts' debits − credits, per document, in
 *   the book's kinds. TT133 posts costs by function (632, 642, 635, 811);
 *   the form asks for them by nature, so the posting's other side decides
 *   (regional/vnMicro.ts's microCostKindOf, a preview map, Q-116-6). A
 *   voucher's cost is shared over its other side's rows by their amounts
 *   (a credit for a cost, a debit for a cost lowered), each share taking
 *   that row's kind, the last share the rest; with no other side, the
 *   map's fallback. A cost whose kind is not one of the book's (S2c-HKD
 *   has no "other") is in a section of its own, not lost.
 * - **A supplier's bill for goods already sold or issued** (issues 221, 287)
 *   puts its VAT or discount for them on a cost account against what is owed
 *   to the supplier. That part is the goods' cost: it takes the kind of a
 *   posting against the stock account (models/inventory/goneGoods.ts).
 * - **Left out**, as the trial balance it ties to leaves them: closing
 *   entries, and an opening entry that starts the books on the period's
 *   first day (core2 r127's one book-start rule).
 * - **Payments closed for less** (issue 272) are said under the costs' total,
 *   not taken out of it (writeOffCosts.ts).
 * - **The CIT rows** are the revenue books' tax due (vat.ts's taxDue).
 */
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { Money } from 'pesa';
import type { AccountingBookDefinition } from 'regional/books/types';
import type { Label } from 'regional/forms/types';
import { microCostKindOf } from 'regional/vnMicro';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
} from 'reports/statements/ledger';
import { LedgerEntry } from 'reports/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedAverageRests } from 'models/inventory/averageRest';
import { goneGoodsCosts } from 'models/inventory/goneGoods';
import { decimalsOf } from 'models/inventory/valuation';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import {
  incomePit,
  incomeYearInTable,
  pitReduction,
  yearRevenueTo,
} from '../householdIncomePit';
import { ownerMoneyBeside } from '../householdOwnerMoney';
import { remarksOf } from '../ledgerAccounts';
import { moneyToString } from '../money';
import { ledgerRows } from '../tools/statements';
import type { ToolContext } from '../types';
import {
  BookArgs,
  BookCheck,
  BookRow,
  BookRowKind,
  BookSection,
  chartOf,
  DOCUMENT_WORDS,
  EvaluatedBook,
  pick,
  takes,
  trialBalanceRows,
} from './engine';
import { taxDue } from './vat';
import { writeOffCosts } from './writeOffCosts';

const day = (e: LedgerEntry) => e.date!.toISOString().slice(0, 10);

interface Line {
  date: string;
  referenceType: string;
  referenceName: string;
  party: string;
  net: Money;
}

export async function costsBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs
): Promise<Pick<EvaluatedBook, 'sections' | 'totals' | 'checks' | 'beside'>> {
  const { fyo } = ctx;
  const reads = def.reads as Extract<
    AccountingBookDefinition['reads'],
    { kind: 'costs' }
  >;
  const words = def.costRows!;
  const kinds = def.costKinds!;
  const zero = () => fyo.pesa(0);
  const money = (v: Money) => moneyToString(v);
  const decimals = decimalsOf(fyo);
  const chart = await chartOf(fyo);
  const isRevenue = (a: string) =>
    takes(chart.code(a), reads.revenue, undefined);
  const isExpense = (a: string) =>
    takes(chart.code(a), reads.expense, undefined);
  const kindOf = (expense: string, counter: string) =>
    microCostKindOf(chart.code(expense) ?? '', chart.code(counter) ?? '') ??
    'e';
  const netOf = (e: LedgerEntry) =>
    zero()
      .add(e.debit ?? 0)
      .sub(e.credit ?? 0);

  // The period's rows, closing entries and a book-start opening left out.
  const closes = await closingEntryNamesForStatements(fyo);
  const booksStart = await booksStartDate(fyo);
  const starters =
    booksStart === args.fromDate
      ? new Set(
          (await bookStartOpeningRowsOn(fyo, booksStart)).map(
            (r) => r.referenceName
          )
        )
      : new Set<string>();
  const byVoucher = new Map<string, LedgerEntry[]>();
  for (const e of await ledgerRows(fyo, {}, args.fromDate, args.toDate)) {
    const d = day(e);
    if (d < args.fromDate || d > args.toDate) continue;
    if (closes.has(e.referenceName)) continue;
    if (
      d === booksStart &&
      e.referenceType === 'JournalEntry' &&
      starters.has(e.referenceName)
    )
      continue;
    const k = `${d}\u0000${e.referenceType}\u0000${e.referenceName}`;
    byVoucher.set(k, [...(byVoucher.get(k) ?? []), e]);
  }

  const revenue: Line[] = [];
  const costs = new Map<string, Map<string, Line>>();
  const addCost = (kind: string, head: LedgerEntry, net: Money) => {
    const lines = costs.get(kind) ?? new Map<string, Line>();
    const k = `${day(head)}\u0000${head.referenceType}\u0000${
      head.referenceName
    }`;
    const line = lines.get(k) ?? {
      date: day(head),
      referenceType: head.referenceType,
      referenceName: head.referenceName,
      party: head.party ?? '',
      net: zero(),
    };
    line.net = line.net.add(net);
    lines.set(k, line);
    costs.set(kind, lines);
  };
  // Issues 221, 287: what a document put on the cost of goods already gone.
  const settings = fyo.singles.InventorySettings;
  const stockAccount = String(settings?.stockInHand ?? '');
  const notBilled = settings?.stockReceivedButNotBilled;
  const corrections = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { discountCorrectionOf: ['!=', ''] },
      })) as { name: string }[]
    )
      .concat(
        // Issue 301: and those that move such a part to a later year.
        (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['name'],
          filters: { yearMoveOf: ['!=', ''] },
        })) as { name: string }[]
      )
      .map((r) => r.name)
  );
  const goodsIn = async (head: LedgerEntry, rows: LedgerEntry[]) => {
    if (head.referenceType === ModelNameEnum.JournalEntry)
      return corrections.has(head.referenceName) ? 'all' : null;
    // Issue 404: goods sent back at average cost.
    if (head.referenceType === ModelNameEnum.PurchaseReceipt) {
      const costs = new Map<string, Money>();
      const { referenceType, referenceName } = head;
      for (const r of await storedAverageRests({
        fyo,
        schemaName: referenceType,
        name: referenceName,
      }))
        costs.set(r.account, r.amount.add(costs.get(r.account) ?? zero()));
      return costs;
    }
    if (
      head.referenceType !== ModelNameEnum.PurchaseInvoice ||
      !rows.some((r) => r.account === notBilled)
    )
      return null;
    return goneGoodsCosts(
      (await fyo.doc.getDoc(
        ModelNameEnum.PurchaseInvoice,
        head.referenceName
      )) as Invoice
    );
  };
  for (const k of [...byVoucher.keys()].sort()) {
    const rows = byVoucher.get(k)!;
    const head = rows[0];
    const rev = rows
      .filter((r) => isRevenue(r.account))
      .reduce((a, r) => a.sub(netOf(r)), zero());
    if (!rev.isZero())
      revenue.push({
        date: day(head),
        referenceType: head.referenceType,
        referenceName: head.referenceName,
        party: head.party ?? '',
        net: rev,
      });
    // Each expense account's net in the voucher.
    const byAccount = new Map<string, Money>();
    for (const r of rows)
      if (isExpense(r.account))
        byAccount.set(
          r.account,
          (byAccount.get(r.account) ?? zero()).add(netOf(r))
        );
    const goods = byAccount.size ? await goodsIn(head, rows) : null;
    for (const [account, posted] of byAccount) {
      const ofGoods = goods === 'all' ? posted : goods?.get(account) ?? zero();
      if (!ofGoods.isZero())
        addCost(kindOf(account, stockAccount), head, ofGoods);
      const net = posted.sub(ofGoods);
      if (net.isZero()) continue;
      // The other side: credits for a cost, debits for a cost lowered.
      const others = rows
        .filter((r) => !isExpense(r.account) && !isRevenue(r.account))
        .map((r) => ({ account: r.account, amount: netOf(r).neg() }))
        .filter((r) =>
          net.isNegative()
            ? r.amount.isNegative()
            : !r.amount.isNegative() && !r.amount.isZero()
        )
        .map((r) => ({ account: r.account, amount: r.amount.abs() }));
      const whole = others.reduce((a, r) => a.add(r.amount), zero());
      if (whole.isZero()) {
        addCost(kindOf(account, ''), head, net);
        continue;
      }
      let left = net;
      others.forEach((r, i) => {
        const share =
          i === others.length - 1
            ? left
            : roundHalfAwayFromZero(
                net.mul(r.amount.float).div(whole.float),
                decimals
              );
        left = left.sub(share);
        if (!share.isZero()) addCost(kindOf(account, r.account), head, share);
      });
    }
  }

  const remarks = await remarksOf(
    fyo,
    [
      ...revenue,
      ...[...costs.values()].flatMap((m) => [...m.values()]),
    ] as unknown as Record<string, unknown>[],
    { bookWords: true }
  );
  const describe = (l: Line) =>
    remarks.get(`${l.referenceType}:${l.referenceName}`) ??
    [DOCUMENT_WORDS[l.referenceType] ?? l.referenceType, l.party]
      .filter(Boolean)
      .join(' – ');
  const blank = (): Record<string, string> =>
    Object.fromEntries(def.columns.map((c) => [c.key, '']));
  const fixed = (kind: BookRowKind, label: Label, v: Money): BookRow => {
    const c = blank();
    c.description = label.local;
    c.amount = money(v);
    return { kind, cells: pick(def, c) };
  };
  const entries = (lines: Line[]) => {
    const rows: BookRow[] = [];
    let total = zero();
    for (const l of lines) {
      if (l.net.isZero()) continue;
      total = total.add(l.net);
      const c = blank();
      c.postingDate = l.date;
      c.voucherDate = l.date;
      c.voucherNo = l.referenceName;
      c.description = describe(l);
      c.amount = money(l.net);
      rows.push({
        kind: 'entry',
        cells: pick(def, c),
        reference: {
          referenceType: l.referenceType,
          referenceName: l.referenceName,
        },
      });
    }
    return { rows, total };
  };
  const section = (key: string, heading: string, rows: BookRow[]) => ({
    key,
    account: null,
    party: null,
    heading,
    rows,
    opening: money(zero()),
    debit: money(zero()),
    credit: money(zero()),
    closing: money(zero()),
  });

  const sections: BookSection[] = [];
  const rev = entries(revenue);
  sections.push(
    section('revenue', words.revenue.local, [
      ...rev.rows,
      fixed('groupTotal', words.total, rev.total),
    ])
  );
  const sorted = (kind: string) =>
    [...(costs.get(kind)?.values() ?? [])].sort((a, b) =>
      `${a.date}\u0000${a.referenceType}\u0000${a.referenceName}`.localeCompare(
        `${b.date}\u0000${b.referenceType}\u0000${b.referenceName}`
      )
    );
  let costTotal = zero();
  const kindSections: BookSection[] = [];
  for (const k of kinds) {
    const { rows, total } = entries(sorted(k.key));
    costTotal = costTotal.add(total);
    kindSections.push(
      section(`cost|${k.key}`, k.label.local, [
        ...rows,
        fixed('groupTotal', words.total, total),
      ])
    );
  }
  // Costs whose kind is not one of the book's: shown, not lost.
  const outsideLines = [...costs.keys()]
    .filter((k) => !kinds.some((x) => x.key === k))
    .flatMap(sorted);
  const outside = entries(outsideLines);
  const closedForLess = await writeOffCosts(
    fyo,
    [...byVoucher.values()].flat(),
    isExpense,
    words.letOff
  );
  sections.push(
    {
      ...section('costs', words.costs.local, [
        fixed('groupTotal', words.costsTotal, costTotal),
      ]),
      ...(closedForLess.length ? { writeOffCosts: closedForLess } : {}),
    },
    ...kindSections
  );
  if (outside.rows.length)
    sections.push(
      section('cost|outside', words.outside.local, [
        ...outside.rows,
        fixed('groupTotal', words.total, outside.total),
      ])
    );

  // r131 (#112, S2c-HKD): the difference (3) = (1) − (2), and the PIT
  // (4) = (3) × the rate. #136 (task hh4): the rate is read (Law 109/2025
  // Art. 7(2), the band of the year's revenue to the book's last day, no
  // 1 billion allowance: the lead's L-1), so a year in the household tax
  // table has a figure, with Decree 398/2026's 30 % on a row under it; any
  // other year still says the rate isn't confirmed.
  const bookCostsShown = costTotal.add(outside.total);
  const difference = rev.total.sub(bookCostsShown);
  if (words.difference)
    sections.push(
      section('difference', words.difference.local, [
        fixed('groupTotal', words.difference, difference),
      ])
    );
  if (words.tax && words.taxNotConfirmed && incomeYearInTable(args.toDate)) {
    const yearRevenue = await yearRevenueTo(fyo, args.toDate);
    const { pit } = incomePit(difference, yearRevenue, decimals);
    sections.push({
      ...section('tax', words.tax.local, [fixed('payablePit', words.tax, pit)]),
      credit: money(pit),
    });
    const cut = pitReduction(
      pit,
      yearRevenue,
      Number(args.toDate.slice(0, 4)),
      decimals
    );
    if (words.taxReduction && cut?.applies && !cut.amount.isZero())
      sections.push({
        ...section('taxReduction', words.taxReduction.local, [
          fixed('pitReduction', words.taxReduction, cut.amount),
        ]),
        debit: money(cut.amount),
      });
  } else if (words.tax && words.taxNotConfirmed) {
    const c = blank();
    c.description = words.tax.local;
    c.amount = words.taxNotConfirmed.local;
    sections.push({
      ...section('tax', words.tax.local, [
        { kind: 'payablePit', cells: pick(def, c) },
      ]),
      credit: words.taxNotConfirmed.local,
    });
  }

  // The ties: revenue and costs = the trial balance's, closing entries
  // and a book-start opening left out as above.
  const tb = await trialBalanceRows(ctx, args, false, true);
  const ledgerRevenue = tb
    .filter((r) => isRevenue(r.account))
    .reduce((a, r) => a.add(r.credit).sub(r.debit), zero());
  const ledgerCosts = tb
    .filter((r) => isExpense(r.account))
    .reduce((a, r) => a.add(r.debit).sub(r.credit), zero());
  const bookCosts = bookCostsShown;
  const checks: BookCheck[] = [
    {
      id: 'revenue-equals-ledger',
      label: {
        local:
          'Doanh thu và thu nhập = số phát sinh các tài khoản doanh thu, thu nhập (Bảng cân đối tài khoản)',
        en: 'The book’s revenue and income = those accounts’ movements (trial balance)',
      },
      ties: ledgerRevenue.eq(rev.total),
      differences: ledgerRevenue.eq(rev.total)
        ? []
        : [`book ${money(rev.total)}, trial balance ${money(ledgerRevenue)}`],
    },
    {
      id: 'costs-equal-ledger',
      label: {
        local:
          'Chi phí = số phát sinh các tài khoản chi phí (Bảng cân đối tài khoản)',
        en: 'The book’s costs = the cost accounts’ movements (trial balance)',
      },
      ties: ledgerCosts.eq(bookCosts),
      differences: ledgerCosts.eq(bookCosts)
        ? []
        : [`book ${money(bookCosts)}, trial balance ${money(ledgerCosts)}`],
    },
  ];
  if (def.taxDue) {
    const due = await taxDue(ctx, def, args);
    sections.unshift(...due.before);
    sections.push(...due.after);
    checks.push(due.check);
  }
  return {
    sections,
    totals: { debit: money(bookCosts), credit: money(rev.total) },
    checks,
    // Issue 138 (task vn9): the owner's own money, beside the form.
    ...(def.ownerMoney
      ? {
          beside: await ownerMoneyBeside(fyo, args, {
            vouchers: byVoucher,
            code: chart.code,
            revenue: rev.total,
            costs: bookCosts,
          }),
        }
      : {}),
  };
}
