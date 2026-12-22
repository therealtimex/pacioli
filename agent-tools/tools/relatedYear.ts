/**
 * Pacioli (issue 111, task vn11, a preview): a year's transactions with
 * related parties, as far as the books can fill sections I and III of
 * Appendix I of Decree 255/2026/NĐ-CP (Official Gazette No. 410, 18 July
 * 2026, pp. 37–42; instructions pp. 51–55), and the two sums of Art.
 * 20(2)(a) for section II. The lead's answers: LEAD-ANSWER-related-2.
 *
 * Column 3 is what was sold to a party, column 7 what was bought from it,
 * both before VAT at the books' value. Read from the posted documents dated
 * in the year and within the party's related days:
 * - **an invoice's line** (a return with its own sign, a discount taken
 *   off): 1.1 on a fixed asset account (211, 212, 213, 241), 2.4.2 on an
 *   interest account, otherwise by its item's type: a product 1.2, a service
 *   2. A sale posted to 711 isn't placed: it may be a fixed asset sold;
 * - **any other document naming that party alone:** 2.4.2 for its lines on
 *   the interest accounts, without the exchange differences Pacioli posted;
 *   anything else it bought or sold isn't placed;
 * - **an entry naming several parties** isn't placed: each related one's
 *   own lines count when, with every other party's, they fit in what the
 *   entry has (`placeSeveral`). All the rest (interest, a cost or income, a
 *   loan or capital line that names nobody) is in `severalParties`, not
 *   counted: the books can't say whose it is.
 * Revenue received ahead (3387) is income and a cost paid ahead (242) is a
 * cost, named or not: counted when it is booked, so the month that moves it
 * to 511 or 642 comes to nothing.
 * Interest accounts: the ones the owner ticked on the CIT return; with none
 * ticked for a side, all of 635 or 515.
 *
 * Nothing is left out without a word: `notPlaced` is in the total, `loans`
 * and `capital` are listed as not on the form, `severalParties` gives what an
 * entry with several parties doesn't put on a line of its own, and
 * `interestNoParty` the interest on entries that name nobody. A payment or an offset only settles.
 * Goods received or delivered without an invoice count with their invoice.
 *
 * Read-only. It never says who is excused: the tick is the accountant's.
 */
import { fromBooks } from 'models/baseModels/Invoice/bookRate';
import type { Doc } from 'fyo/model/doc';
import { rateString } from 'models/baseModels/Invoice/foreignInvoice';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { storedOrganizationType } from 'models/organizationType';
import { savedCitReturnChoices } from 'models/regionalModels/vn/citReturnChoices';
import {
  letterOf,
  relatedAlsoOf,
  relatedInPeriod,
  RelatedPartyLetter,
} from 'models/regionalModels/vn/relatedParties';
import {
  booksCurrency,
  booksInVnd,
  DocRef,
  invoiceVnd,
  MissingVnd,
  refKey,
  toVnd,
  vndFiguresFor,
} from 'models/regionalModels/vn/vndFigures';
import { ModelNameEnum } from 'models/types';
import { findForm } from 'regional/forms';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import { storedCalendarDate } from 'utils/dates';
import { citVndIncomeStatement, prepareCitVnd } from '../cit/vndFigures';
import { parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { CIT_RETURN_FROM_YEAR, fiscalYearStartsJanuary } from './citReturn';
import { assertFormForCompany, readStatutoryForm } from './forms';
import { requireVietnam } from './payroll';
import { TAX_RETURN_PREVIEW_NOTE } from './pitReturn';
import { taxMoney as money } from './taxLedger';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const day = (v: unknown) =>
  storedCalendarDate(v as Date | string | null | undefined) || null;
const under = (number: string, prefixes: readonly string[]) =>
  prefixes.some((p) => number.startsWith(p));

/** Art. 20(2)(a): below both, the year's revenue and related transactions. */
export const RELATED_REVENUE_LIMIT = '50000000000';
export const RELATED_TOTAL_LIMIT = '30000000000';

/** The rows of section III the books can place something on. */
export const RELATED_ROWS = ['1.1', '1.2', '2', '2.4.2'] as const;
export type RelatedRowId = typeof RELATED_ROWS[number];
/** The kinds of service the books don't tell apart. */
export const ACCOUNTANT_ROWS = ['2.1', '2.2', '2.3', '2.4.1', '2.5'] as const;

/** Why an amount has no row. */
export type NotPlacedWhy =
  | 'otherIncome'
  | 'discount'
  | 'invoiceRest'
  | 'entry'
  | 'financial'
  | 'severalParties';

const FIXED_ASSET = ['211', '212', '213', '241'];
const CASH = ['111', '112', '113'];
const LOANS = ['128', '341', '343'];
/** Principal owed to them: a loan or bonds. */
const BORROWED = ['341', '343'];
const CAPITAL = ['411', '419', '421', '121', '221', '222', '228'];
const FINANCIAL = ['515', '635'];
/** What is owed either way, and taxes: a line here settles. */
const OWED = ['131', '133', '136', '138', '141', '244', '33', '344'];
/** Revenue received ahead: income when it is booked, whoever it names. */
const DEFERRED = '3387';
const VAT = ['133', '3331'];
/** Costs accrued: the entry that books them counts, if it names the party. */
const ACCRUED = '335';

interface Line {
  account: string;
  number: string;
  type: string;
  root: string;
  party: string;
  /** Debit less credit, in VND. */
  net: Units;
}
type LoanKind = 'borrowed' | 'repaid' | 'lent' | 'collected';
/** An entry with several parties: what no line of its own shows. */
interface SeveralRest extends DocRef {
  date: string;
  /** The related ones it names. */
  parties: string[];
  interestPaid: Units;
  interestEarned: Units;
  bought: Units;
  sold: Units;
  loans: { kind: LoanKind; amount: Units }[];
  capital: { account: string; debit: Units; credit: Units }[];
}
interface Placed extends DocRef {
  date: string;
  row: RelatedRowId | null;
  why?: NotPlacedWhy;
  party: string;
  sold: Units;
  bought: Units;
  item?: string;
  /** An invoice's line on 335: its cost may already be in the accrual. */
  accrued?: true;
}

export const getRelatedPartyTransactionsTool: ReadTool = {
  name: 'get_related_party_transactions',
  description:
    'Vietnam (#111, preview): a `year`’s transactions with related parties (from 2026), read-only, for Appendix I of Decree 255/2026/NĐ-CP. `parties` (section I): name, country, taxId, `letters` (every relationship of Art. 5(2) that applies, the main one first), the related days, `missing` (country, taxId) and `hasTransactions`. `rows` (section III, columns 3 `sold` and 7 `bought`, before VAT at the books’ value, in VND): II the total, 1 goods (1.1 forming fixed assets, 1.2 other), 2 services in total, of which 2.4.2 interest; each with `parties` and their `documents`. `accountantRows` (2.1, 2.2, 2.3, 2.4.1, 2.5): the kinds of service, which the books don’t tell apart. `notPlaced`: amounts with no row, with their document and `why` (otherIncome: a sale on 711, maybe a fixed asset; discount; invoiceRest; entry: a journal entry or payment’s other lines; financial: a 635 or 515 account not ticked as interest; severalParties); they are in row II’s total. `servicesToSort`: the services, with their documents, for the kinds above. `toPlace`: both together, what is left to place by hand on the form. `notOnForm`: `loans` (principal borrowed, repaid, lent, collected) and `capital` (capital, profit shares, investments, by party and account), each with its documents. `likelyServices`: items on row 1.2 with no stock movement in the year (an item is a product unless someone changed it), with their documents; they are on a row, so not in `toPlace`. `severalParties`: entries naming several parties, with what no line of a party’s own shows (interestPaid, interestEarned, sold, bought, below zero when given back; loans and capital lines naming nobody), not counted: the books don’t say whose it is. When the parties’ lines together ask for more than the entry has on a side, that whole side is there. `interestNoParty`: interest on entries that name no party, so not counted; an entry naming only a party that isn’t related is in neither. `onAccruals`: invoice lines posted to 335; if the accrual named that party too, the amount is in the total twice. `sectionII`: the year’s revenue and the related transactions against Art. 20(2)(a)’s 50 and 30 billion đồng; the law has other conditions and Pacioli never says the company is excused. Interest is read from the accounts ticked on the CIT return, or all of 635 and 515 (`interestAccounts`). On books in another currency each document is at its recorded VND rate; missing ones are refused together (VND_RATE_MISSING). A year before 2026: RELATED_YEAR_FORM_NOT_VERIFIED; a fiscal year not starting 1 January: RELATED_YEAR_CALENDAR_YEAR_ONLY. `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files.',
  kind: 'read',
  input: s.object({
    year: s.int({ min: 2000, max: 2999, description: 'The tax year, YYYY.' }),
  }),
  async run(ctx: ToolContext, args: { year: number }) {
    return await readRelatedYear(ctx, args.year);
  },
};

export async function readRelatedYear(ctx: ToolContext, year: number) {
  const { fyo } = ctx;
  await requireVietnam(fyo, 'The list of related-party transactions', true);
  // A type that files no 03/TNDN (a household) has no Appendix I either.
  const b02 = findForm(
    (await storedOrganizationType(fyo)) === 'tt99' ? 'VN-B02-DN' : 'VN-B02-DNN'
  );
  if (b02)
    await assertFormForCompany(
      fyo,
      b02,
      'get_related_party_transactions (the year’s revenue is read from it)',
      `${year}-12-31`
    );
  if (year < CIT_RETURN_FROM_YEAR)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Decree 255/2026 applies from the ${CIT_RETURN_FROM_YEAR} tax year. Pacioli gives no list for ${year}.`,
      {
        field: 'year',
        reason: 'RELATED_YEAR_FORM_NOT_VERIFIED',
        preview: TAX_RETURN_PREVIEW_NOTE,
      }
    );
  if (!(await fiscalYearStartsJanuary(ctx)))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'The company’s fiscal year doesn’t start on 1 January: this list reads calendar years only, as the CIT return does.',
      {
        field: 'year',
        reason: 'RELATED_YEAR_CALENDAR_YEAR_ONLY',
        preview: TAX_RETURN_PREVIEW_NOTE,
      }
    );
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const inVnd = booksInVnd(fyo);

  /* ---- section I ---- */
  const marked = (
    (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: [
        'name',
        'taxId',
        'address',
        'relatedParty',
        'relatedAlso',
        'relatedSince',
        'relatedUntil',
      ],
      filters: { relatedParty: ['not in', ['']] },
    })) as Record<string, unknown>[]
  )
    .filter((p) => p.relatedParty)
    .map((p) => ({
      party: String(p.name),
      taxId: (p.taxId as string) || null,
      address: (p.address as string) || null,
      letters: [
        p.relatedParty as RelatedPartyLetter,
        ...relatedAlsoOf(p.relatedAlso),
      ],
      since: day(p.relatedSince),
      until: day(p.relatedUntil),
    }))
    .filter((p) => relatedInPeriod(p, from, to))
    .sort((a, b) => a.party.localeCompare(b.party));
  const related = new Map(marked.map((p) => [p.party, p]));
  const onRelatedDay = (party: string, date: string) => {
    const p = related.get(party);
    return (
      !!p &&
      date >= from &&
      date <= to &&
      !(p.since && date < p.since) &&
      !(p.until && date > p.until)
    );
  };
  const countries = new Map<string, string>();
  for (const p of marked)
    if (p.address) {
      const [a] = (await fyo.db.getAllRaw(ModelNameEnum.Address, {
        fields: ['country'],
        filters: { name: p.address },
      })) as { country?: string }[];
      if (a?.country) countries.set(p.party, a.country);
    }

  /* ---- the documents ---- */
  const accounts = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber', 'accountType', 'rootType'],
      })) as Record<string, unknown>[]
    ).map((a) => [
      String(a.name),
      {
        number: String(a.accountNumber ?? ''),
        type: String(a.accountType ?? ''),
        root: String(a.rootType ?? ''),
      },
    ])
  );
  const account = (name: string) =>
    accounts.get(name) ?? { number: '', type: '', root: '' };
  const ticked = await savedCitReturnChoices(fyo, year);
  const interestCodes = {
    paid: ticked.interestAccounts?.value ?? ['635'],
    earned: ticked.interestIncomeAccounts?.value ?? ['515'],
  };
  const isInterest = (number: string) =>
    under(number, interestCodes.paid) || under(number, interestCodes.earned);

  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'entryType', 'revaluationBasis'],
        filters: { submitted: true, cancelled: false },
      })) as Record<string, unknown>[]
    ).map((j) => [String(j.name), j])
  );
  const skipped = (ref: DocRef) => {
    if (ref.referenceType !== ModelNameEnum.JournalEntry)
      return ![
        ModelNameEnum.SalesInvoice,
        ModelNameEnum.PurchaseInvoice,
        ModelNameEnum.Payment,
      ].includes(ref.referenceType as ModelNameEnum);
    const j = entries.get(ref.referenceName);
    // Balances carried in, the year-end closing, and a revaluation.
    return (
      !j ||
      j.entryType === OPENING_ENTRY_TYPE ||
      j.entryType === CLOSING_ENTRY_TYPE ||
      !!j.revaluationBasis
    );
  };
  type Ale = Record<string, unknown>;
  const docs = new Map<string, DocRef & { date: string; rows: Ale[] }>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'date',
      'party',
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false },
  })) as Ale[]) {
    const date = day(r.date) ?? '';
    if (date < from || date > to) continue;
    const ref = {
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
    };
    const d = docs.get(refKey(ref)) ?? { ...ref, date, rows: [] };
    d.rows.push(r);
    docs.set(refKey(ref), d);
  }
  const kept = [...docs.values()]
    .filter((d) => !skipped(d))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.referenceName.localeCompare(b.referenceName)
    );
  const ours = kept.filter((d) =>
    d.rows.some((r) => onRelatedDay(String(r.party ?? ''), d.date))
  );
  // Interest on an entry that names nobody: said, never counted.
  const nameless = kept.filter(
    (d) =>
      d.referenceType === ModelNameEnum.JournalEntry &&
      !d.rows.some((r) => r.party) &&
      d.rows.some((r) => isInterest(account(String(r.account)).number))
  );

  /* ---- VND: each document at its own rate, every missing one at once ---- */
  const revenue = await revenueOf(ctx, year, from, to);
  const vnd = inVnd ? null : await vndFiguresFor(fyo, [...ours, ...nameless]);
  const missing = [
    ...new Map(
      [...revenue.missing, ...(vnd?.missing ?? [])].map((m) => [refKey(m), m])
    ).values(),
  ];
  if (missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `These documents have no VND rate: ${missing
        .slice(0, 10)
        .map((d) => d.referenceName)
        .join(', ')}${
        missing.length > 10 ? ` and ${missing.length - 10} more` : ''
      }. Record each rate and its source, then read the year again.`,
      {
        reason: 'VND_RATE_MISSING',
        documents: missing,
        count: missing.length,
      }
    );
  const rateOf = (ref: DocRef) => vnd?.documents.get(refKey(ref))?.rate ?? '1';

  const itemTypes = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Item, {
        fields: ['name', 'itemType'],
      })) as Record<string, unknown>[]
    ).map((i) => [String(i.name), String(i.itemType ?? '')])
  );

  /** A journal entry's or payment's lines in VND, generated ones left out. */
  const linesOf = async (
    d: DocRef & { rows: Ale[] }
  ): Promise<{ lines: Line[]; parties: string[] }> => {
    const rate = rateOf(d);
    const line = (name: string, party: unknown, net: Units): Line => ({
      account: name,
      ...account(name),
      party: String(party ?? ''),
      net,
    });
    const atRate = (v: unknown) => u(String(toVnd(fyo, String(v ?? 0), rate)));
    let lines: Line[];
    if (d.referenceType === ModelNameEnum.JournalEntry)
      lines = (
        (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
          fields: [
            'account',
            'party',
            'debit',
            'credit',
            'currency',
            'foreignDebit',
            'foreignCredit',
            'fxAdjustment',
            'isExchangeDifference',
          ],
          filters: { parent: d.referenceName },
          orderBy: 'idx',
          order: 'asc',
        })) as Ale[]
      )
        .filter((l) => !l.isExchangeDifference && !l.fxAdjustment)
        .map((l) =>
          line(
            String(l.account),
            l.party,
            inVnd
              ? u(l.debit) - u(l.credit)
              : l.currency === 'VND'
              ? u(l.foreignDebit) - u(l.foreignCredit)
              : atRate(l.debit) - atRate(l.credit)
          )
        );
    else
      lines = d.rows.map((r) =>
        line(String(r.account), r.party, atRate(r.debit) - atRate(r.credit))
      );
    return {
      lines,
      parties: [...new Set(lines.map((l) => l.party).filter(Boolean))],
    };
  };

  const placed: Placed[] = [];
  const loans: (DocRef & {
    party: string;
    date: string;
    kind: LoanKind;
    amount: Units;
  })[] = [];
  const severalRest: SeveralRest[] = [];
  const capital: (DocRef & {
    party: string;
    date: string;
    account: string;
    debit: Units;
    credit: Units;
  })[] = [];

  for (const d of ours) {
    const ref = {
      referenceType: d.referenceType,
      referenceName: d.referenceName,
    };
    const put = (
      party: string,
      row: RelatedRowId | null,
      side: 'sold' | 'bought',
      amount: Units,
      more: { why?: NotPlacedWhy; item?: string; accrued?: true } = {}
    ) => {
      if (amount === ZERO) return;
      placed.push({
        ...ref,
        date: d.date,
        party,
        row,
        sold: side === 'sold' ? amount : ZERO,
        bought: side === 'bought' ? amount : ZERO,
        ...more,
      });
    };
    if (d.referenceType !== ModelNameEnum.JournalEntry) {
      const party = String(d.rows.find((r) => r.party)?.party ?? '');
      if (d.referenceType !== ModelNameEnum.Payment) {
        await placeInvoice(d, party, put);
        continue;
      }
    }
    const { lines, parties } = await linesOf(d);
    const sides = classify(lines, isInterest);
    const here = parties.filter((p) => onRelatedDay(p, d.date));
    for (const party of here) {
      const alone = parties.length === 1;
      const own = (l: Line) => l.party === party || (alone && !l.party);
      for (const l of lines.filter(own)) {
        if (isLoan(l))
          loans.push({ ...ref, party, date: d.date, ...loanOf(l) });
        if (isCapital(l))
          capital.push({ ...ref, party, date: d.date, ...capitalOf(l) });
      }
      if (alone) {
        put(party, '2.4.2', 'bought', sides.interestPaid);
        put(party, '2.4.2', 'sold', sides.interestEarned);
        put(party, null, 'bought', sides.financialPaid, { why: 'financial' });
        put(party, null, 'sold', sides.financialEarned, { why: 'financial' });
        put(party, null, 'sold', sides.sold, { why: 'entry' });
        put(party, null, 'bought', sides.bought, { why: 'entry' });
      }
    }
    if (parties.length > 1) {
      const { own, rest } = placeSeveral(lines, sides, parties, here);
      for (const o of own)
        put(o.party, null, o.side, o.amount, { why: 'severalParties' });
      if (rest) severalRest.push({ ...ref, date: d.date, ...rest });
    }
  }

  async function placeInvoice(
    d: DocRef & { rows: Ale[] },
    party: string,
    put: (
      party: string,
      row: RelatedRowId | null,
      side: 'sold' | 'bought',
      amount: Units,
      more?: { why?: NotPlacedWhy; item?: string; accrued?: true }
    ) => void
  ) {
    const doc: Doc = await fyo.doc.getDoc(d.referenceType, d.referenceName);
    const sale = d.referenceType === ModelNameEnum.SalesInvoice;
    const side = sale ? 'sold' : 'bought';
    const foreign = String(doc.get('currency') ?? '') !== booksCurrency(fyo);
    const v = await invoiceVnd(
      doc,
      inVnd && foreign ? rateString(doc.get('exchangeRate')) : rateOf(d)
    );
    let seen = ZERO;
    for (const [i, item] of (
      (doc.get('items') as Doc[] | undefined) ?? []
    ).entries()) {
      const amount = u(String(v.lines[i]));
      seen += amount;
      const { number } = account(String(item.get('account') ?? ''));
      const name = String(item.get('item') ?? '');
      const at: { row: RelatedRowId | null; why?: NotPlacedWhy } = under(
        number,
        FIXED_ASSET
      )
        ? { row: '1.1' }
        : isInterest(number)
        ? { row: '2.4.2' }
        : under(number, FINANCIAL)
        ? { row: null, why: 'financial' }
        : sale && number.startsWith('711')
        ? { row: null, why: 'otherIncome' }
        : { row: itemTypes.get(name) === 'Service' ? '2' : '1.2' };
      put(party, at.row, side, amount, {
        item: name,
        ...(at.why ? { why: at.why } : {}),
        ...(number.startsWith(ACCRUED) ? { accrued: true } : {}),
      });
    }
    const discount = u(String(v.discount));
    put(party, null, side, -discount, { why: 'discount' });
    if (!inVnd) {
      // The same on books in another currency: the rows the document doesn't
      // give, at its rate for one unit of the books' currency (vndFigures).
      const given = new Set(
        [
          doc.get('account'),
          doc.get('discountAccount') ||
            fyo.singles.AccountingSettings?.discountAccount,
          ...((doc.get('items') as Doc[]) ?? []).map((i) => i.get('account')),
          ...((doc.get('taxes') as Doc[]) ?? []).map((x) => x.get('account')),
        ].map((x) => String(x ?? ''))
      );
      const perUnit = String(
        fromBooks(fyo.pesa(rateOf(d)), foreign ? doc.get('exchangeRate') : 1)
          .float
      );
      const inDong = (v: unknown) =>
        u(String(toVnd(fyo, String(v ?? 0), perUnit)));
      const beyond = d.rows
        .filter((r) => !given.has(String(r.account)))
        .reduce((a, r) => a + inDong(r.debit) - inDong(r.credit), ZERO);
      put(party, null, side, sale ? -beyond : beyond, { why: 'invoiceRest' });
      return;
    }
    // What the ledger has before VAT beyond the lines (points redeemed, a
    // round-off), so that a party's figures tie to its ledger rows.
    let before = ZERO;
    for (const r of d.rows) {
      const { type } = account(String(r.account));
      const net = u(r.debit) - u(r.credit);
      if (type === 'Receivable' || type === 'Payable' || type === 'Tax')
        before += sale ? net : -net;
    }
    put(party, null, side, before - (seen - discount), { why: 'invoiceRest' });
  }

  /* ---- section III ---- */
  const total = (list: Placed[]) => ({
    sold: money(list.reduce((a, p) => a + p.sold, ZERO)),
    bought: money(list.reduce((a, p) => a + p.bought, ZERO)),
  });
  const documents = (list: Placed[]) => {
    const byDoc = new Map<string, Placed[]>();
    for (const p of list)
      byDoc.set(refKey(p), [...(byDoc.get(refKey(p)) ?? []), p]);
    return [...byDoc.values()].map((l) => ({
      schemaName: l[0].referenceType,
      name: l[0].referenceName,
      date: l[0].date,
      ...total(l),
    }));
  };
  const byParty = (list: Placed[]) =>
    marked
      .map((p) => ({
        party: p.party,
        own: list.filter((x) => x.party === p.party),
      }))
      .filter((p) => p.own.length)
      .map(({ party, own }) => ({
        party,
        ...total(own),
        documents: documents(own),
      }));
  const on = (...ids: RelatedRowId[]) =>
    placed.filter((p) => p.row !== null && ids.includes(p.row));
  const unplaced = placed.filter((p) => p.row === null);

  const interest = { paid: ZERO, earned: ZERO, documents: [] as unknown[] };
  for (const d of nameless) {
    const sides = classify((await linesOf(d)).lines, isInterest);
    if (sides.interestPaid === ZERO && sides.interestEarned === ZERO) continue;
    interest.paid += sides.interestPaid;
    interest.earned += sides.interestEarned;
    interest.documents.push({
      schemaName: d.referenceType,
      name: d.referenceName,
      date: d.date,
      paid: money(sides.interestPaid),
      earned: money(sides.interestEarned),
    });
  }

  // Items on 1.2 that never moved in stock in the year: likely services.
  const goods = [...new Set(on('1.2').map((p) => p.item ?? ''))].filter(
    Boolean
  );
  const moved = new Set(
    goods.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
            fields: ['item', 'date'],
            filters: { item: ['in', goods] },
          })) as Record<string, unknown>[]
        )
          .filter((r) => {
            const date = day(r.date) ?? '';
            return date >= from && date <= to;
          })
          .map((r) => String(r.item))
      : []
  );

  const sumLoans = (party: string, kind: typeof loans[number]['kind']) =>
    money(
      loans
        .filter((l) => l.party === party && l.kind === kind)
        .reduce((a, l) => a + l.amount, ZERO)
    );
  const all = placed.reduce((a, p) => a + p.sold + p.bought, ZERO);
  const doc = (d: DocRef & { date: string }) => ({
    schemaName: d.referenceType,
    name: d.referenceName,
    date: d.date,
  });
  const line = (p: Placed) => ({
    party: p.party,
    ...doc(p),
    item: p.item ?? null,
    sold: money(p.sold),
    bought: money(p.bought),
  });
  return {
    year,
    from,
    to,
    currency: 'VND',
    preview: TAX_RETURN_PREVIEW_NOTE,
    parties: marked.map((p) => ({
      party: p.party,
      country: countries.get(p.party) ?? null,
      taxId: p.taxId,
      relationships: p.letters,
      letters: p.letters.map(letterOf),
      since: p.since,
      until: p.until,
      missing: [
        ...(countries.has(p.party) ? [] : ['country']),
        ...(p.taxId ? [] : ['taxId']),
      ],
      // Anything below names it: counted, not counted, or not on the form.
      hasTransactions:
        [...placed, ...loans, ...capital].some((x) => x.party === p.party) ||
        severalRest.some((x) => x.parties.includes(p.party)),
    })),
    rows: [
      { id: 'II', ...total(placed), parties: [] },
      { id: '1', ...total(on('1.1', '1.2')), parties: [] },
      { id: '1.1', ...total(on('1.1')), parties: byParty(on('1.1')) },
      { id: '1.2', ...total(on('1.2')), parties: byParty(on('1.2')) },
      // 2 = the services whose kind the books don't tell, and the interest.
      { id: '2', ...total(on('2', '2.4.2')), parties: byParty(on('2')) },
      { id: '2.4.2', ...total(on('2.4.2')), parties: byParty(on('2.4.2')) },
    ],
    /**
     * What is left to place by hand on the form (Product/UX ask 12, S2): the
     * services, whose kind the books don't tell, and what has no row.
     */
    toPlace: total([...on('2'), ...unplaced]),
    /** Row 2 less 2.4.2: for 2.1, 2.2, 2.3, 2.4.1 and 2.5 together. */
    servicesToSort: { ...total(on('2')), lines: on('2').map(line) },
    accountantRows: ACCOUNTANT_ROWS,
    notPlaced: {
      ...total(unplaced),
      lines: unplaced.map((p) => ({ ...line(p), why: p.why })),
    },
    notOnForm: {
      loans: marked
        .filter((p) => loans.some((l) => l.party === p.party))
        .map(({ party }) => ({
          party,
          borrowed: sumLoans(party, 'borrowed'),
          repaid: sumLoans(party, 'repaid'),
          lent: sumLoans(party, 'lent'),
          collected: sumLoans(party, 'collected'),
          documents: loans
            .filter((l) => l.party === party)
            .map((l) => ({ ...doc(l), kind: l.kind, amount: money(l.amount) })),
        })),
      // By party and account, with the documents (lead, 12-17).
      capital: [
        ...new Map(
          capital.map((c) => [JSON.stringify([c.party, c.account]), c])
        ).values(),
      ].map(({ party, account }) => {
        const own = capital.filter(
          (c) => c.party === party && c.account === account
        );
        return {
          party,
          account,
          debit: money(own.reduce((a, c) => a + c.debit, ZERO)),
          credit: money(own.reduce((a, c) => a + c.credit, ZERO)),
          documents: own.map((c) => ({
            ...doc(c),
            debit: money(c.debit),
            credit: money(c.credit),
          })),
        };
      }),
    },
    /** Invoice lines on 335: once in the total if the accrual named them. */
    onAccruals: placed.filter((p) => p.accrued).map(line),
    likelyServices: goods
      .filter((i) => !moved.has(i))
      .sort((a, b) => a.localeCompare(b))
      .map((item) => ({
        item,
        ...total(on('1.2').filter((p) => p.item === item)),
        lines: on('1.2')
          .filter((p) => p.item === item)
          .map(line),
      })),
    interestAccounts: {
      ...interestCodes,
      ticked: {
        paid: !!ticked.interestAccounts,
        earned: !!ticked.interestIncomeAccounts,
      },
    },
    // Entries with several parties: what no line of theirs shows, not counted.
    severalParties: severalRest.map((x) => ({
      ...doc(x),
      parties: x.parties,
      interestPaid: money(x.interestPaid),
      interestEarned: money(x.interestEarned),
      sold: money(x.sold),
      bought: money(x.bought),
      loans: x.loans.map((l) => ({ ...l, amount: money(l.amount) })),
      capital: x.capital.map((c) => ({
        ...c,
        debit: money(c.debit),
        credit: money(c.credit),
      })),
    })),
    interestNoParty: {
      paid: money(interest.paid),
      earned: money(interest.earned),
      documents: interest.documents,
    },
    sectionII: {
      revenue: revenue.figures,
      revenueLimit: money(u(RELATED_REVENUE_LIMIT)),
      related: money(all),
      relatedLimit: money(u(RELATED_TOTAL_LIMIT)),
      source: 'Decree 255/2026/NĐ-CP, Art. 20(2)(a)',
    },
    ...(vnd
      ? {
          vndFrom: {
            documents: ours.map((d) => {
              const v = vnd.documents.get(refKey(d));
              return {
                referenceType: d.referenceType,
                referenceName: d.referenceName,
                date: d.date,
                currency: v?.currency ?? null,
                basis: v?.basis ?? null,
                rate: v?.rate ?? null,
                source: v?.source ?? null,
                history: v?.history ?? [],
              };
            }),
          },
        }
      : {}),
  };
}

const isLoan = (l: Line) => under(l.number, LOANS) && l.net !== ZERO;
const isCapital = (l: Line) => under(l.number, CAPITAL) && l.net !== ZERO;
const loanOf = (l: Line): { kind: LoanKind; amount: Units } => ({
  kind: under(l.number, BORROWED)
    ? l.net < ZERO
      ? 'borrowed'
      : 'repaid'
    : l.net > ZERO
    ? 'lent'
    : 'collected',
  amount: l.net < ZERO ? -l.net : l.net,
});
const capitalOf = (l: Line) => ({
  account: l.account,
  debit: l.net > ZERO ? l.net : ZERO,
  credit: l.net < ZERO ? -l.net : ZERO,
});
/** Cash, what is owed and taxes: a line here settles. */
const settles = (l: Line) =>
  !l.number.startsWith(DEFERRED) &&
  (under(l.number, CASH) ||
    under(l.number, OWED) ||
    ['Bank', 'Cash', 'Receivable', 'Payable', 'Tax'].includes(l.type));

type Sides = ReturnType<typeof classify>;
/** What one entry's lines do, once settling, loans and capital are apart. */
function classify(lines: Line[], isInterest: (number: string) => boolean) {
  let interestPaid = ZERO;
  let interestEarned = ZERO;
  let financialPaid = ZERO;
  let financialEarned = ZERO;
  let sold = ZERO;
  // Costs and assets together: a sale's own cost of goods cancels out.
  let rest = ZERO;
  for (const l of lines) {
    const n = l.number;
    if (under(n, FINANCIAL)) {
      const paid = n.startsWith('635');
      if (isInterest(n)) {
        if (paid) interestPaid += l.net;
        else interestEarned -= l.net;
      } else if (paid) financialPaid += l.net;
      else financialEarned -= l.net;
    } else if (under(n, LOANS) || under(n, CAPITAL)) continue;
    else if (l.root === 'Income' || n.startsWith(DEFERRED)) sold -= l.net;
    else if (!settles(l)) rest += l.net;
  }
  if (rest < ZERO) sold -= rest;
  return {
    interestPaid,
    interestEarned,
    financialPaid,
    financialEarned,
    sold,
    bought: rest > ZERO ? rest : ZERO,
  };
}

const plus = (v: Units) => (v > ZERO ? v : ZERO);
const least = (a: Units, b: Units) => (a < b ? a : b);
const sum = (list: Units[]) => list.reduce((a, v) => a + v, ZERO);
/** One đồng: what rounding a line to VND can add to what a party claims. */
const DONG = parseUnits('1') ?? ZERO;

/**
 * An entry naming several parties (verdicts v16 to v18). It can have a cost,
 * an income or both, and a party's own lines on what is owed either way
 * claim them: an amount owed to it, what was bought from it or a sale given
 * back to it; an amount it owes, what was sold to it or a purchase it gives
 * back. What was given back keeps its side, below zero.
 *
 * The claims count, with any VAT, only when they fit in what the entry has
 * that way. When together they ask for more, some only settle and the books
 * don't say which, so none counts. What no counted amount shows is the
 * `rest`, listed with the entry: nothing is left out because the code thinks
 * it knows. The one exception needs no guess: every line is the cost or
 * income itself, its VAT, or a party's own claim on it, all one way. The
 * claims then are the whole of it, and what isn't a related party's is
 * another party's by name.
 */
function placeSeveral(
  lines: Line[],
  sides: Sides,
  parties: string[],
  here: string[]
) {
  const isVat = (l: Line) => under(l.number, VAT);
  const vat = sum(lines.filter(isVat).map((l) => l.net));
  // Interest first, then the rest of that side.
  const paid = [sides.interestPaid, sides.financialPaid + sides.bought];
  const earned = [sides.interestEarned, sides.financialEarned + sides.sold];
  const back = (list: Units[]) => list.map((v) => -v);
  const own: { party: string; side: 'sold' | 'bought'; amount: Units }[] = [];
  const rest = {
    interestPaid: ZERO,
    interestEarned: ZERO,
    bought: ZERO,
    sold: ZERO,
  };
  /**
   * One way: `sign` −1, what is owed to a party, or 1, what it owes. `first`
   * is that way's own side, `other` the other side's amounts given back.
   */
  const way = (
    sign: 1n | -1n,
    first: { side: 'sold' | 'bought'; list: Units[] },
    other: { side: 'sold' | 'bought'; list: Units[] }
  ) => {
    const parts = [
      { ...first, of: 1n, list: first.list.map(plus) },
      { ...other, of: -1n, list: back(other.list).map(plus) },
    ].filter((x) => sum(x.list) > ZERO);
    if (!parts.length) return;
    const all = sum(parts.map((x) => sum(x.list))) + plus(-sign * vat);
    const claims = parties
      .map((party) => ({
        party,
        amount: sum(
          lines
            // A party is never on a tax line (JournalPartyError).
            .filter((l) => l.party === party && settles(l))
            .map((l) => plus(sign * l.net))
        ),
      }))
      .filter((c) => c.amount > ZERO);
    const claimed = sum(claims.map((c) => c.amount));
    const slack = DONG * BigInt(lines.length);
    const fits =
      parts.length === 1 && (claims.length === 1 || claimed <= all + slack);
    let left = all;
    let shown = ZERO;
    if (fits)
      for (const c of claims) {
        const amount = least(c.amount, left);
        left -= amount;
        if (amount === ZERO || !here.includes(c.party)) continue;
        shown += amount;
        own.push({
          party: c.party,
          side: parts[0].side,
          amount: parts[0].of * amount,
        });
      }
    const whole =
      fits &&
      claimed >= all - slack &&
      lines.every(
        (l) =>
          l.net === ZERO ||
          isVat(l) ||
          (l.party
            ? settles(l) && sign * l.net > ZERO
            : !settles(l) && !isLoan(l) && !isCapital(l))
      );
    if (whole) return;
    for (const x of parts) {
      const amount = least(all - shown, sum(x.list));
      const interest = least(amount, x.list[0]);
      rest[x.side === 'bought' ? 'interestPaid' : 'interestEarned'] +=
        x.of * interest;
      rest[x.side] += x.of * (amount - interest);
    }
  };
  way(-1n, { side: 'bought', list: paid }, { side: 'sold', list: earned });
  way(1n, { side: 'sold', list: earned }, { side: 'bought', list: paid });

  const nameless = lines.filter((l) => !l.party);
  const loans = nameless.filter(isLoan).map(loanOf);
  const capital = nameless.filter(isCapital).map(capitalOf);
  const any =
    Object.values(rest).some((v) => v !== ZERO) ||
    loans.length > 0 ||
    capital.length > 0;
  return {
    own,
    rest:
      any && here.length ? { parties: here, ...rest, loans, capital } : null,
  };
}

/**
 * The year's revenue as the form adds it up (instructions Đ.2): goods and
 * services, financial revenue and other income, from the company's own B02.
 */
async function revenueOf(
  ctx: ToolContext,
  year: number,
  from: string,
  to: string
): Promise<{
  figures: Record<string, string> | null;
  missing: MissingVnd[];
}> {
  const tt99 = (await storedOrganizationType(ctx.fyo)) === 'tt99';
  let b02: unknown;
  if (booksInVnd(ctx.fyo))
    b02 = await readStatutoryForm(ctx, {
      form: tt99 ? 'VN-B02-DN' : 'VN-B02-DNN',
      fromDate: from,
      toDate: to,
    });
  else
    try {
      const figures = await prepareCitVnd(ctx, year, { annual: true });
      b02 = await citVndIncomeStatement(ctx, from, to, figures);
    } catch (err) {
      const d = err instanceof AgentToolError ? err.details : undefined;
      if (d?.reason !== 'VND_RATE_MISSING') throw err;
      return { figures: null, missing: d.documents as MissingVnd[] };
    }
  const lines = (
    b02 as {
      out: { lines: { code: string; amounts?: { current?: unknown } }[] };
    }
  ).out.lines;
  const line = (code: string) =>
    u(lines.find((l) => l.code === code)?.amounts?.current);
  const net = line('10');
  const financial = line(tt99 ? '22' : '21');
  const other = line('31');
  return {
    figures: {
      net: money(net),
      financial: money(financial),
      other: money(other),
      total: money(net + financial + other),
      form: tt99 ? 'B02-DN' : 'B02-DNN',
    },
    missing: [],
  };
}
