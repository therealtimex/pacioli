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
 * - `note`: blank, for the accountant;
 * - a VAT book's (#116, Circular 58's S3b-DNSN): `vatInput`, the input VAT
 *   (a debit on 133 less a credit there, but a refund); `vatOutput`, the
 *   output VAT (a credit on 33311 less a debit there, but a payment);
 * - the fixed asset register's: `seq`, `assetName`, `madeIn` (blank: not
 *   kept), `inServiceMonth` (MM/YYYY), `assetCode`, `cost`,
 *   `depreciationRate` (% a year), `annualDepreciation`,
 *   `depreciationToDecrease`, `decreaseVoucherNo`, `decreaseVoucherDate`,
 *   `decreaseReason`;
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
  | 'amount';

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
  'decreaseVoucherNo',
  'decreaseVoucherDate',
  'decreaseReason',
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
  /** `day`: the balance column only on a day's last row (S04a-DNN). */
  balanceEach?: 'row' | 'day';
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
    rows: { opening: Label; totalIn: Label; totalOut: Label; closing: Label };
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
   * The section heading's words ("Tài khoản", "Đối tượng", "Loại quỹ"; a
   * revenue book's "Địa điểm kinh doanh" and "Ngành nghề").
   */
  headings: {
    account?: Label;
    party?: Label;
    location?: Label;
    businessLine?: Label;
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
    /** The payable rows; not with `taxDue`, whose rows are the ledger's. */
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
    taxes: {
      account: string;
      opening?: Label;
      payable: Label;
      paid?: Label;
      closing?: Label;
    }[];
  };
  appliesTo: FormDefinition['appliesTo'];
}
