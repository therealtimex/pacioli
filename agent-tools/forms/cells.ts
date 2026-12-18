/**
 * #108: how a lines form's figures print (CSV, PDF): a line's cell in a
 * column (blank for a line with no source, or outside its onlyColumns), and
 * the columns' dates (once, when they share them: a movement table's).
 */
import type { FormColumn, FormDefinition } from 'regional/forms/types';
import type { EntryRef } from './assetPayments';
import type { UnplacedReason } from './cashLines';
import type { EvaluatedForm } from './engine';

/** v121 (#121): an indeterminate figure's printed cell. */
export const INDETERMINATE_CELL = '—';

/**
 * A line's printed figure in a column: blank when it isn't filled there.
 * core2 r127: a line someone else fills says who in its first column
 * (`first`), as words, not a figure.
 */
export function printedCell(
  l: EvaluatedForm['lines'][number],
  column: string,
  first = false
): string {
  // #111 P1 (core2 r176b): a memo line Pacioli fills ("of which:
  // translation difference") prints its figures.
  // v121 (#121): a figure that can't be told prints as a dash, with the
  // reason in the form's words (CSV and PDF notes).
  if (l.memo) return l.amounts[column] ?? INDETERMINATE_CELL;
  if (l.source.kind === 'none') return first && l.fill ? l.fill.local : '';
  if (l.onlyColumns && !l.onlyColumns.includes(column as never)) return '';
  return l.amounts[column] ?? INDETERMINATE_CELL;
}

/** The columns' dates: once when they share them (a movement table's). */
export function formWhen(out: EvaluatedForm): string {
  const range = (c: EvaluatedForm['columns'][number]) =>
    'date' in c ? String(c.date) : `${String(c.fromDate)}..${String(c.toDate)}`;
  const ranges = new Set(out.columns.map(range));
  if (ranges.size === 1 && out.columns.length > 1) return [...ranges][0];
  return out.columns
    .map((c) => `${c.label?.local ?? c.key}: ${range(c)}`)
    .join('; ');
}

/** Issue 198: what the CSV and the PDF say of the account for loans made. */
export function loansMadeWords(
  out: Pick<EvaluatedForm, 'loansMade'>
): string[] {
  return (out.loansMade ?? []).map(({ account, counted, line, receivables }) =>
    counted
      ? `${account}: được tính là khoản cho vay, ở phải thu khác (${line}); phần dài hạn do kế toán tách / counted as loans made, under other receivables (${line}); the long-term part is for your accountant`
      : `${account}: vẫn ở đầu tư nắm giữ đến ngày đáo hạn (${line}), vì tên không nói là khoản cho vay; nếu đúng là cho vay, kế toán chuyển sang phải thu khác (${receivables}) / stays with held-to-maturity investments (${line}), because its name doesn't say it is loans; if it is, your accountant moves it to other receivables (${receivables})`
  );
}

/** Issue 205: the accounts whose figures are the interest lines'. */
export function interestWords(out: Pick<EvaluatedForm, 'interest'>): string[] {
  return out.interest
    ? [
        `Tài khoản tính là lãi vay / Accounts counted as loan interest: ${out.interest.accounts
          .map((a) =>
            a.account.startsWith(a.code)
              ? a.account
              : `${a.code} - ${a.account}`
          )
          .join('; ')}`,
      ]
    : [];
}

/** B03's notices on paper: short, the page and the agent have them in full. */
const NOTICE_WORDS: Record<UnplacedReason, { local: string; en: string }> = {
  materials: {
    local: 'vật tư xuất kho dùng cho tài sản, ở mã số 21 như thể đã trả tiền',
    en: 'materials from stock used on an asset, on line 21 as if paid for',
  },
  assetOtherAccount: {
    local:
      'tài sản cố định ghi đối ứng với tài khoản không phải của nhà cung cấp, ở mã số 21 như thể đã trả tiền',
    en: "fixed assets recorded against an account that isn't a supplier's, on line 21 as if paid for",
  },
  incomeTax: {
    local:
      'khoản đầu tư hoặc tài chính bù trừ với thuế TNDN, không phát sinh tiền, vẫn ở mã số của nó',
    en: 'an investing or financing amount set against income tax, with no cash, still on its line',
  },
  foreignInvoice: {
    local:
      'trả hóa đơn ngoại tệ có tài sản cố định, mã số 21 theo tỷ giá của hóa đơn',
    en: "a foreign-currency invoice with fixed assets paid, on line 21 at the invoice's rate",
  },
  partlyCash: {
    local:
      'nợ mua tài sản cố định tất toán không bằng tiền, ở mã số 21 như thể đã trả tiền',
    en: 'a debt for fixed assets settled without cash, on line 21 as if paid',
  },
  refund: {
    local:
      'nhà cung cấp trả lại tiền tài sản cố định, không gắn với hóa đơn trả lại, trừ khỏi mã số 21',
    en: "a supplier's refund for fixed assets, not linked to the credit note, taken off line 21",
  },
  unlinkedPayment: {
    local:
      'trả nhà cung cấp, không gắn với hóa đơn nào, ở mã số 21 như thể trả tiền mua tài sản',
    en: 'a payment to a supplier linked to no invoice, on line 21 as if it paid for assets',
  },
  paidInAdvance: {
    local:
      'tài sản cố định đã ứng trước tiền, khoản ứng trước ở mã số 21 cùng với hóa đơn',
    en: 'fixed assets paid for in advance, the advance on line 21 with the bill',
  },
  openAdvance: {
    local:
      'ứng trước cho nhà cung cấp, chưa có hóa đơn, ở các khoản phải trả; nếu là nhà thầu xây dựng thì thuộc mã số 21',
    en: 'an advance to a supplier with no bill yet, in payables; if it was for building work it belongs on line 21',
  },
  advanceFreed: {
    local:
      'khoản trả trước đó nay là ứng trước, ở các khoản phải trả; nếu là nhà thầu xây dựng thì thuộc mã số 21',
    en: 'an earlier payment is now an advance, in payables; if it was for building work it belongs on line 21',
  },
  correctedHere: {
    local:
      'mã số 21 được điều chỉnh trong kỳ này cho một khoản thanh toán kỳ trước',
    en: 'line 21 put right in this period for an earlier payment',
  },
  advanceBilledLater: {
    local:
      'ứng trước cho nhà thầu xây dựng, ở mã số 21 theo hóa đơn ghi ngày sau kỳ này',
    en: 'an advance to a building contractor, on line 21 by a bill dated after this period',
  },
  assetByJournal: {
    local:
      'trả nhà cung cấp còn nợ cả tài sản cố định và khoản khác, ở mã số 21 tối đa bằng giá trị tài sản',
    en: 'a supplier owed for fixed assets and other things paid, on line 21 up to the assets',
  },
  bondPaid: {
    local:
      'chi tiền ghi vào trái phiếu phát hành (343) trong kỳ có phát hành, ở mã số 34; nếu là chi phí phát hành thì trừ vào mã số 33',
    en: 'cash paid on bonds issued (343) in a period with an issue, on 34; if it was the cost of issuing them, it comes off 33',
  },
  stakeFromLoan: {
    local:
      'khoản đầu tư vào đơn vị khác được trả thẳng từ tiền vay, không qua tiền của doanh nghiệp, không ở mã số nào; cần hỏi kế toán',
    en: 'a stake in another company paid for straight from a loan, on no line; ask the accountant',
  },
  stakePaid: {
    local:
      'tiền trả cho hoặc nhận lại từ bên bán khoản đầu tư vào đơn vị khác, sổ không nói rõ trả cho gì, ở mã số 25 (B03-DN) hoặc 23 (B03-DNN)',
    en: 'cash paid to or back from the seller of a stake, not clear what for, on 25 (B03-DN) or 23 (B03-DNN)',
  },
  interestUnclear: {
    local:
      'có thể có trả lãi vay, sổ không nói rõ (tài khoản được trả, ví dụ 335, còn khoản nợ khác, hoặc lãi trả trước qua 242), ở mã số của tài khoản đó',
    en: "loan interest may have been paid, and the books don't say (the account paid from, such as 335, holds other debts too, or it was paid in advance through 242), on that account's line",
  },
  soldApart: {
    local:
      'khoản đầu tư hoặc BĐSĐT được ghi giảm trong bút toán chưa có đủ tiền (giá vốn ghi riêng, hoặc bán chịu cho nhiều người mua trong một bút toán); phần thu riêng đang ở hoạt động kinh doanh, thuộc mã số 22 (BĐSĐT), 26 (B03-DN) hoặc 24 (B03-DNN)',
    en: 'a stake or investment property taken off the books in an entry without all the cash (its cost written off on its own, or sold on credit to several buyers in one entry); what is received for it is in operating and belongs on 22 (property), 26 (B03-DN) or 24 (B03-DNN)',
  },
  saleReceivedApart: {
    local:
      'phần người mua còn nợ cho khoản đầu tư hoặc BĐSĐT bán chịu được thanh toán không bằng tiền trong bút toán này (đã nhận trước khi bán, hoặc bù trừ với tài khoản khác), không ở mã số đầu tư nào; nếu đã nhận bằng tiền thì thuộc mã số 22 (BĐSĐT), 26 (B03-DN) hoặc 24 (B03-DNN) trong kỳ nhận',
    en: 'part of what a buyer owed for a stake or investment property sold on credit settled without cash here (received before the sale, or set off against another account), on no investing line; if it came as cash, it belongs on 22 (property), 26 (B03-DN) or 24 (B03-DNN) in the period received',
  },
  saleReceivedUnclear: {
    local:
      'tiền thu của người mua còn nợ cả khoản đầu tư hoặc BĐSĐT bán chịu và khoản khác, không gắn với bút toán bán, ở hoạt động kinh doanh; nếu là tiền bán thì thuộc mã số 22 (BĐSĐT), 26 (B03-DN) hoặc 24 (B03-DNN), tối đa bằng số còn nợ cho khoản bán',
    en: 'cash from a buyer who owes for a stake or investment property sold on credit and for other things, not linked to the sale, in operating; if it was for the sale, it belongs on 22 (property), 26 (B03-DN) or 24 (B03-DNN), up to what is still owed for the sale',
  },
  bondRepo: {
    local:
      'mua bán lại trái phiếu Chính phủ (171), ở mã số 16 và 17; bên bán thuộc 33 và 34, bên mua thuộc 23 và 24',
    en: 'government bonds sold with a promise to buy them back (171), on 16 and 17; the seller has them on 33 and 34, the buyer on 23 and 24',
  },
  preferredShares: {
    local:
      'cổ phiếu ưu đãi (41112), ở mã số 31 và 32; nếu doanh nghiệp phải mua lại thì thuộc 33 và 34',
    en: 'preferred shares (41112), on 31 and 32; if the company must buy them back, they belong on 33 and 34',
  },
};

/**
 * Task vn10 (#108, #110): what the CSV and the PDF say of the entries B03's
 * lines can't place, a line per notice and column, each with every entry.
 * Empty for a form with none.
 */
export function cashNoticeWords(
  out: Pick<EvaluatedForm, 'warnings' | 'columns'>,
  amount: (v: string) => string = (v) => v
): string[] {
  type Entry = EntryRef & { bill?: EntryRef; amount?: string };
  // A form presented in another currency has the books' amounts here.
  const translated = 'translation' in out;
  return out.warnings.flatMap((w) => {
    const reason = /^CASH_LINES_(\w+)$/.exec(String(w.code))?.[1];
    const words = reason && NOTICE_WORDS[reason as UnplacedReason];
    if (!words) return [];
    const column = out.columns.find((c) => c.key === w.column);
    const entries = (w.entries as Entry[]).map((e) =>
      e.bill
        ? `${e.referenceName}, hóa đơn / bill ${e.bill.referenceName}${
            e.amount && !translated ? ` (${amount(e.amount)})` : ''
          }`
        : e.amount && !translated
        ? // Issue 211: what is still owed for a sale on credit, or what of
          // it was settled without cash.
          `${e.referenceName} (${
            reason === 'saleReceivedApart'
              ? 'có thể cho khoản bán / may be for the sale'
              : 'còn nợ cho khoản bán / still owed for the sale'
          }: ${amount(e.amount)})`
        : e.referenceName
    );
    return [
      `Cần kiểm tra / To check, ${column?.label?.local ?? String(w.column)}${
        w.fullForm ? ` (mã số của / lines of ${String(w.fullForm)})` : ''
      }: ${words.local} / ${words.en}: ${entries.join('; ')}`,
    ];
  });
}

/**
 * Task vn10 (#108): the accounts a note leaves out, each once, with its
 * balance in each column that has one: for its CSV and PDF, which don't show
 * the coverage report. Empty for a form that isn't a note.
 */
export function missingFromNote(
  def: FormDefinition,
  out: Pick<EvaluatedForm, 'leftOut'>
): { label: string; balances: Partial<Record<FormColumn, string>> }[] {
  if (!def.coverage.underRead) return [];
  const byAccount = new Map<
    string,
    { label: string; balances: Partial<Record<FormColumn, string>> }
  >();
  for (const { account, label, column, balance } of out.leftOut) {
    const of = byAccount.get(account) ?? { label, balances: {} };
    of.balances[column] = balance;
    byAccount.set(account, of);
  }
  return [...byAccount.values()].sort((a, b) => (a.label < b.label ? -1 : 1));
}
