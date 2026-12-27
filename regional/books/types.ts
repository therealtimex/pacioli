/**
 * Pacioli (#108 part 3, lead core2-task r122): accounting books (sổ kế toán)
 * as data, evaluated by one engine (agent-tools/books/engine.ts) as views
 * over the live ledger, or over the fixed asset register.
 *
 * A book is a definition in a regional pack: which rows it reads (every
 * ledger row, entry by entry; the rows of some accounts, in sections per
 * account or per party; or the fixed assets, per asset account), and its
 * columns in the circular's own order, letters and words. The engine fills
 * each column from a fixed vocabulary (BookColumn), so a new circular's
 * book is a new definition, not new code, as long as its columns are in
 * the vocabulary. Accounts are named by code (a code takes its
 * sub-accounts), so a company on a chart with those codes, a hidden one
 * included, reads the same books.
 */
import type { FormDefinition, Label } from '../forms/types';

/**
 * What a column holds. Each is filled the same way in every book:
 * - `postingDate`: the row's date (ngày ghi sổ); `voucherDate`: the
 *   document's date (the same in Pacioli: a document posts on its date);
 * - `voucherNo`: the document's number; `receiptNo` / `paymentNo`: the
 *   same, in the receipt or the payment column by the row's side;
 * - `description`: the entry's remark, else the kind of document and the
 *   party;
 * - `postedToLedger`: "x" (every live row is in the ledger);
 *   `journalPage`: blank (Pacioli has no pages); `journalLine`: the row's
 *   line in the general journal for the same period;
 * - `account`: the row's own account code; `contraAccount`: the accounts on
 *   the other side of the entry (one per line when the row is its side's
 *   only one: the row is split by contra account);
 * - `discountTerm`: blank (Pacioli keeps no early-payment discount term);
 * - `debit` / `credit`: the amounts; `inflow` / `outflow`: the same, as
 *   money in and out; `balance`: the running balance (debit − credit),
 *   after each row or (`balanceEach: 'day'`) at each day's end;
 *   `balanceDebit` / `balanceCredit`: the running balance on its side;
 *   `creditBalance` (#116, S4c/S4d-DNSN): the running balance as credit −
 *   debit; `receivable…` / `payable…` (S4a-DNSN): the debit, credit and
 *   balance of a receivable (131) or a payable (331) section, each only
 *   in its own sections (BookColumnSpec.from);
 * - `note`: blank, for the accountant; with `foreignNote`, a row's amount in
 *   its foreign currency;
 * - a VAT book's (#116, Circular 58's S3b-DNSN): `vatInput`, the input VAT
 *   (a debit on 133 less a credit there, but a refund); `vatOutput`, the
 *   output VAT (a credit on 33311 less a debit there, but a payment);
 * - the fixed asset register's: `seq`, `assetName`, `madeIn` (blank: not
 *   kept), `inServiceMonth` (MM/YYYY), `assetCode`, `cost`,
 *   `depreciationRate` (% a year), `annualDepreciation`,
 *   `depreciationToDecrease`, `decreaseVoucherNo`, `decreaseVoucherDate`,
 *   `decreaseReason`; (#116, S4b-DNSN) `periodDepreciation`, the
 *   accumulated depreciation's growth in the period (to the decrease, if
 *   any), and `accumulatedDepreciation`, the accumulated depreciation at
 *   the period's end, or at the decrease;
 * - a revenue book's (#112, Circular 152's S1a-HKD and S2a-HKD): `amount`,
 *   the revenue (credits − debits on the revenue accounts: a return
 *   reduces it), with `postingDate`, `voucherNo`, `voucherDate`,
 *   `description` and `note` as above.
 */
export type BookColumn =
  | 'postingDate'
  | 'voucherNo'
  | 'voucherDate'
  | 'receiptNo'
  | 'paymentNo'
  | 'description'
  | 'postedToLedger'
  | 'journalPage'
  | 'journalLine'
  | 'account'
  | 'contraAccount'
  | 'discountTerm'
  | 'debit'
  | 'credit'
  | 'inflow'
  | 'outflow'
  | 'balance'
  | 'balanceDebit'
  | 'balanceCredit'
  | 'vatInput'
  | 'vatOutput'
  | 'note'
  | 'seq'
  | 'assetName'
  | 'madeIn'
  | 'inServiceMonth'
  | 'assetCode'
  | 'cost'
  | 'depreciationRate'
  | 'annualDepreciation'
  | 'depreciationToDecrease'
  | 'decreaseVoucherNo'
  | 'decreaseVoucherDate'
  | 'decreaseReason'
  | 'amount'
  // #116 (116-3), S2c-DNSN: a stock book's unit, price, and quantity and
  // value in, out and on hand.
  | 'unit'
  | 'unitPrice'
  | 'inQuantity'
  | 'inValue'
  | 'outQuantity'
  | 'outValue'
  | 'balanceQuantity'
  | 'balanceValue'
  // #116 (116-4), S4a-DNSN: the receivables (arising, collected, still
  // due) and the payables (arising, paid, still owed), each column filled
  // only in the sections of its accounts (BookColumnSpec.from).
  | 'receivableIn'
  | 'receivableOut'
  | 'receivableBalance'
  | 'payableIn'
  | 'payableOut'
  | 'payableBalance'
  // #116 (116-4), S4c/S4d-DNSN: the running balance as credit − debit
  // (a tax owed, an owner's equity), negative when it is on the debit side.
  | 'creditBalance'
  // #116 (116-4), S4b-DNSN: the depreciation of the period, and the
  // accumulated depreciation to the period's end or to the decrease.
  | 'periodDepreciation'
  | 'accumulatedDepreciation'
  // Issue 204: the books of debts in a foreign currency (S13-DNN, S14-DNN;
  // Circular 99's S32-DN, S33-DN): the rate, and each movement and balance
  // in the section's currency beside its đồng (debit, credit, balanceDebit,
  // balanceCredit).
  | 'exchangeRate'
  | 'foreignDebit'
  | 'foreignCredit'
  | 'foreignBalanceDebit'
  | 'foreignBalanceCredit';

/**
 * Issue 204: the columns in the section's foreign currency (BookSection
 * `currency`), not the company's.
 */
export const BOOK_FOREIGN_COLUMNS: readonly BookColumn[] = [
  'foreignDebit',
  'foreignCredit',
  'foreignBalanceDebit',
  'foreignBalanceCredit',
];

/** Issue 204: the columns a book of foreign-currency debts fills. */
export const FOREIGN_DEBT_BOOK_COLUMNS: readonly BookColumn[] = [
  'postingDate',
  'voucherNo',
  'voucherDate',
  'description',
  'contraAccount',
  'exchangeRate',
  'discountTerm',
  'foreignDebit',
  'debit',
  'foreignCredit',
  'credit',
  'foreignBalanceDebit',
  'balanceDebit',
  'foreignBalanceCredit',
  'balanceCredit',
];

/** The columns that hold money (right-aligned; formatted in the PDF). */
export const BOOK_AMOUNT_COLUMNS: readonly BookColumn[] = [
  'debit',
  'credit',
  'inflow',
  'outflow',
  'balance',
  'balanceDebit',
  'balanceCredit',
  'vatInput',
  'vatOutput',
  'cost',
  'annualDepreciation',
  'depreciationToDecrease',
  'amount',
  'unitPrice',
  'inValue',
  'outValue',
  'balanceValue',
  'receivableIn',
  'receivableOut',
  'receivableBalance',
  'payableIn',
  'payableOut',
  'payableBalance',
  'creditBalance',
  'periodDepreciation',
  'accumulatedDepreciation',
  // Issue 204: in the section's currency (BOOK_FOREIGN_COLUMNS).
  'foreignDebit',
  'foreignCredit',
  'foreignBalanceDebit',
  'foreignBalanceCredit',
];

/** The columns only a ledger book fills (rows of accounts). */
export const LEDGER_BOOK_COLUMNS: readonly BookColumn[] = [
  'postingDate',
  'voucherNo',
  'voucherDate',
  'receiptNo',
  'paymentNo',
  'description',
  'postedToLedger',
  'journalPage',
  'journalLine',
  'account',
  'contraAccount',
  'discountTerm',
  'debit',
  'credit',
  'inflow',
  'outflow',
  'balance',
  'balanceDebit',
  'balanceCredit',
  'creditBalance',
  'receivableIn',
  'receivableOut',
  'receivableBalance',
  'payableIn',
  'payableOut',
  'payableBalance',
  'note',
];

/** The columns a VAT book fills (#116, S3b-DNSN). */
export const VAT_BOOK_COLUMNS: readonly BookColumn[] = [
  'voucherNo',
  'voucherDate',
  'description',
  'vatInput',
  'vatOutput',
  'note',
];

/** The columns the fixed asset register fills. */
export const ASSET_BOOK_COLUMNS: readonly BookColumn[] = [
  'seq',
  'voucherNo',
  'voucherDate',
  'assetName',
  'madeIn',
  'inServiceMonth',
  'assetCode',
  'cost',
  'depreciationRate',
  'annualDepreciation',
  'depreciationToDecrease',
  'periodDepreciation',
  'accumulatedDepreciation',
  'decreaseVoucherNo',
  'decreaseVoucherDate',
  'decreaseReason',
];

/** The columns a stock book fills (#116, S2c-DNSN; #112's S2d-HKD). */
export const STOCK_BOOK_COLUMNS: readonly BookColumn[] = [
  'voucherNo',
  'voucherDate',
  'description',
  'unit',
  'unitPrice',
  'inQuantity',
  'inValue',
  'outQuantity',
  'outValue',
  'balanceQuantity',
  'balanceValue',
  'note',
];

/** The columns a revenue book fills (#112). */
export const REVENUE_BOOK_COLUMNS: readonly BookColumn[] = [
  'postingDate',
  'voucherNo',
  'voucherDate',
  'description',
  'amount',
  'note',
];

export interface BookColumnSpec {
  key: BookColumn;
  /** The column's letter or number on the form (A, B, 1, 2, …). */
  code: string;
  label: Label;
  /** The header over it, when the form groups columns ("Chứng từ"). */
  group?: Label;
  /**
   * #116 (116-4), S4a-DNSN: a column with `key`'s figure (debit, credit,
   * balance, creditBalance) only in the sections of these accounts (codes,
   * each taking its sub-accounts), blank in the others: the receivables'
   * columns for 131, the payables' for 331. Books that read `accounts` only.
   */
  from?: { key: BookColumn; accounts: string[] };
}

/**
 * What a book reads:
 * - `journal`: every live ledger row of the period, entry by entry (debit
 *   rows first), one section (S03a-DNN);
 * - `accounts`: the rows of the accounts named (codes, each taking its
 *   sub-accounts; none: every account; `exclude` leaves some out), in sections: one per level-1
 *   account (`level1`, S03b-DNN), per leaf account (`account`: each cash
 *   fund, each bank account), or per account and party (`party`, S12-DNN);
 *   with an opening balance, the period's rows and the closing balance;
 * - `vat` (#116, S3b-DNSN): the VAT position, the input accounts (133)
 *   against the output account (33311), in one section: the opening and
 *   closing (carried, or payable), the period's documents (input, output),
 *   and the payments (a debit on the output account against money only)
 *   and refunds (a credit on the input accounts against money only); an
 *   entry between input and output alone (the deduction) is neither;
 * - `fixedAssets`: the fixed asset register, one section per asset account
 *   (S09-DNN);
 * - `foreignDebts` (issue 204, S13-DNN, S14-DNN): the debts in a foreign
 *   currency on the accounts named, one section per account, party and
 *   currency, each row in the currency and in đồng with its rate
 *   (agent-tools/books/foreignDebts.ts says where each figure comes from);
 * - `costs` (#116, S2b-DNSN; #112's S2c-HKD): revenue and income (the
 *   `revenue` accounts' credits − debits, a line per document), then the
 *   costs (the `expense` accounts' debits − credits) in the book's kinds
 *   (`costKinds`), each posting's kind from its other side by `costMap`
 *   (regional/vnMicro.ts's microCostKindOf); a cost outside the book's
 *   kinds is on a section of its own, not lost;
 * - `stock` (#116, S2c-DNSN; #112's S2d-HKD): the stock ledger, one
 *   section per item and location: the opening (the ledger's value), each
 *   document in and out, out at the period's weighted average ((opening
 *   value + value in) / (opening quantity + quantity in)), the total, the
 *   difference between that and the ledger's own cost of what went out
 *   (its own row) and the closing;
 * - `revenue` (#112): the revenue accounts' movements (credits − debits),
 *   a line per document, or (`lines: 'tillDay'`) one per day for the till's
 *   sales (the invoices of till sessions) and one per other document; in
 *   one section per business location (one today: the company), or
 *   (`groupBy: 'businessLine'`) one per business line of the items sold,
 *   an invoice's revenue shared by its lines' amounts; revenue with no item
 *   (a journal entry) or an item with no line is "(chưa phân ngành nghề)".
 */
export type BookReads =
  | { kind: 'journal' }
  | {
      kind: 'accounts';
      accounts: string[];
      exclude?: string[];
      sectionBy: 'level1' | 'account' | 'party';
    }
  | {
      kind: 'vat';
      input: string[];
      output: string[];
      money: string[];
      /** Revenue: a voucher debiting it with output is a sales return. */
      returns?: string[];
    }
  | { kind: 'fixedAssets' }
  | {
      kind: 'foreignDebts';
      /** Codes, each taking its sub-accounts. */
      accounts: string[];
    }
  | {
      kind: 'costs';
      revenue: string[];
      expense: string[];
      /** The cost-kind map: by the posting's other side. */
      costMap: 'vnMicro';
    }
  | { kind: 'stock' }
  | {
      kind: 'revenue';
      accounts: string[];
      lines: 'document' | 'tillDay';
      groupBy?: 'businessLine';
    };

export interface AccountingBookDefinition {
  /** Stable id, e.g. "VN-S03a-DNN". */
  id: string;
  country: string;
  name: Label;
  /** The rule it follows, e.g. "Thông tư 133/2016/TT-BTC, Phụ lục 4". */
  basis: string;
  /**
   * Where the layout was read, and whether that is the signed text
   * (`primary`) or a copy (`secondary`, said in the status note too).
   */
  source: { text: string; url: string; kind: 'primary' | 'secondary' };
  /** `preview` until a local accountant has reviewed the book. */
  status: 'preview' | 'reviewed';
  statusNote: string;
  reads: BookReads;
  columns: BookColumnSpec[];
  /**
   * The form's fixed rows, in its words: the opening balance, the
   * movements' heading, the movements' total and the closing balance. A
   * book prints those it names (a journal: the total only).
   */
  rows: {
    opening?: Label;
    /** When the period starts a fiscal year (S03b-DNN: "Số dư đầu năm"). */
    openingOfYear?: Label;
    movements?: Label;
    total: Label;
    closing?: Label;
  };
  /**
   * S03b-DNN: per month, the month's total, its closing balance and the
   * total from the start of the quarter (`quarterToDate`), in these words.
   */
  monthly?: { total: Label; closing: Label; quarterToDate: Label };
  /**
   * `day`: the balance column only on a day's last row (S04a-DNN);
   * `none` (#116, S4d-DNSN): only on the opening and closing rows.
   */
  balanceEach?: 'row' | 'day' | 'none';
  /**
   * Task vn10 (#108 G3): the note column says the foreign amount of a row
   * on an account kept in a foreign currency, and of its section's opening
   * and closing balances ("1.234,50 USD").
   */
  foreignNote?: boolean;
  /**
   * #116, S2d-DNSN: a book of accounts in parts (cash; non-term deposits),
   * each section in the first part whose accounts take it, with that
   * part's heading and fixed rows: the opening and closing (in the first
   * amount column: the form has no balance column), and the period's
   * money in and money out on rows of their own.
   */
  parts?: {
    accounts: string[];
    heading: Label;
    rows: {
      opening: Label;
      /** #116 (116-4), S4d-DNSN: a heading row before the entries. */
      movements?: Label;
      /** No total rows when neither is given (S4d-DNSN has none). */
      totalIn?: Label;
      totalOut?: Label;
      closing: Label;
    };
  }[];
  /**
   * #116, S3b-DNSN: the VAT book's fixed rows, in the form's words. The
   * opening and closing are two rows each: carried forward (deductible or
   * refundable, column 1) and payable (column 2).
   */
  vatRows?: {
    opening: Label;
    openingCarried: Label;
    openingPayable: Label;
    movements: Label;
    total: Label;
    payable: Label;
    paid: Label;
    refunded: Label;
    closing: Label;
    closingCarried: Label;
    closingPayable: Label;
  };
  /**
   * #116 (116-3), a costs book (S2b-DNSN): its kinds in the form's order,
   * each a key of the cost map and its heading ("a) Chi phí nguyên liệu,
   * …"), and the fixed rows: the revenue's and the costs' headings, each
   * section's total, the costs' total and the heading of costs outside the
   * kinds.
   */
  costKinds?: { key: string; label: Label }[];
  /**
   * Issue 138 (task vn9), a household's S2c-HKD and S2e-HKD: the owner's own
   * money is said, beside the form (S2c) or in a row's description (S2e).
   */
  ownerMoney?: true;
  costRows?: {
    revenue: Label;
    costs: Label;
    total: Label;
    costsTotal: Label;
    outside: Label;
    /** Issue 272: how a cost lowered by a payment closed for less may count. */
    letOff: 'letOff' | 'letOffIncome';
    /**
     * r131 (#112, S2c-HKD): "3. Chênh lệch {(3) = (1) – (2)}", the
     * revenue less the costs, and "4. Tổng số thuế TNCN phải nộp {(4) =
     * (3) x thuế suất}", whose rate (Decree 68/2026) is unread, so its
     * amount is `taxNotConfirmed` instead of a figure.
     */
    difference?: Label;
    tax?: Label;
    taxNotConfirmed?: Label;
    /** #136 (task hh4): Decree 398/2026's 30 % off line 4, a row under it. */
    taxReduction?: Label;
  };
  /**
   * #116 (116-3), a stock book (S2c-DNSN): the row with the difference
   * between the book's weighted-average cost of what went out and the
   * ledger's (shown, not hidden).
   */
  stockRows?: {
    priceDifference: Label;
    /** Issues 287, 221: the note of a bill's row that has no quantity. */
    vatInCost: Label;
    discount: Label;
  };
  /**
   * The section heading's words ("Tài khoản", "Đối tượng", "Loại quỹ"; a
   * revenue book's "Địa điểm kinh doanh" and "Ngành nghề"; a stock book's
   * item and store).
   */
  headings: {
    account?: Label;
    party?: Label;
    location?: Label;
    businessLine?: Label;
    item?: Label;
    store?: Label;
    /** Issue 204: "Loại ngoại tệ", a section's currency. */
    currency?: Label;
  };
  /**
   * A revenue book by business line (S2a-HKD): each group's fixed rows
   * after its entries (its total, its VAT, its PIT), then the payable rows,
   * in a last section. While the rates are unread, `taxNotConfirmed` is
   * written in each tax row's amount instead of a figure.
   */
  revenueGroups?: {
    total: Label;
    /** The group's tax rows; #116: S2a-DNSN has VAT only, S3a-DNSN CIT only. */
    vat?: Label;
    pit?: Label;
    /**
     * The payable rows; not with `taxDue`, whose rows are the ledger's.
     * r131: S2b-HKD has the VAT row only (no PIT row).
     */
    payableHeading?: Label;
    payableVat?: Label;
    payablePit?: Label;
    taxNotConfirmed: Label;
    /**
     * #116 (TT58): the groups lettered "A. …" (S2a, S3a) rather than
     * numbered, and each group's total numbered "Tổng cộng (n)".
     */
    lettered?: boolean;
    numberTotals?: boolean;
    /**
     * Task vn12 (issue 116, piece 4): TT58's books: the groups are the kinds
     * of business the owner chose for the items' lines, each with its rate
     * and figure (agent-tools/microRevenueTax.ts, the Tax page's too); a
     * line with no kind keeps its own group, with `taxNotConfirmed`.
     */
    microTax?: boolean;
    /**
     * #134 (task hh2): a household's tax rows carry the preview's figures
     * (agent-tools/householdTax.ts): S2a-HKD VAT and PIT, S2b-HKD VAT only.
     * The groups are the sector groups the owner chose; a business line
     * with none keeps its own group, with `noGroup` in its tax rows.
     */
    householdTax?: {
      taxes: 'vatAndPit' | 'vatOnly';
      /** The heading of a sector group: "Nhóm ngành nghề". */
      groupHeading: Label;
      noGroup: Label;
      yearNotInTable: Label;
      /** Task vn12 (#188): a row under the VAT payable in the cut's years. */
      vatCut: Label;
      /** The same where the period's VAT is negative: it comes back. */
      vatCutBack: Label;
      /** The VAT before the cut the owner entered, and what it took off. */
      vatFull: Label;
      vatCutOff: Label;
      /** The rest of it stays at the full rate. */
      vatCutRest: Label;
      /** Issue 188: goods sold with the cut that came back later. */
      vatCutReturned: Label;
      /** The VAT before that, in a year without the cut. */
      vatFullRate: Label;
      /** PIT under the taxableIncome status: S2c-HKD's. */
      pitOnIncome: Label;
      /** Added to a payable total when some revenue has no figure. */
      incomplete: Label;
    };
  };
  /**
   * #116, TT58's revenue books: the tax due, from the ledger. Each tax
   * account's balance (credit − debit) before the period is its opening
   * (1); in the period, a debit against money alone (`money`) is paid (3),
   * the rest is the tax payable (2); (4) = (1) + (2) − (3). The opening
   * rows and the movements' heading come before the groups, the rest
   * after. S1-DNSN has the payable rows only.
   */
  taxDue?: {
    money: string[];
    /** Revenue: a voucher debiting it with the tax is a sales return. */
    returns?: string[];
    movements?: Label;
    /** With a CIT `workedOut`: 515, beside the figure and not in it. */
    financialIncome?: Label;
    taxes: {
      account: string;
      opening?: Label;
      payable: Label;
      paid?: Label;
      closing?: Label;
      /**
       * Task vn12 (issue 116, piece 4), with `revenueGroups.microTax`: the
       * groups' tax added up, above the ledger's rows, and the sentence for
       * when the ledger holds another amount (nothing is posted for it).
       */
      workedOut?: {
        tax: 'vat' | 'cit';
        label: Label;
        /** The same while some revenue has no figure. */
        partLabel: Label;
        notBooked: Label;
      };
    }[];
  };
  appliesTo: FormDefinition['appliesTo'];
}
