/**
 * Pacioli (issue 321, task dm1): `get_sales_vat_check`, the posted sales with
 * VAT in a company that pays VAT as a percentage of revenue on their day
 * (salesVatCheck.ts finds them). Read only; the sales side of
 * get_purchase_vat_check. The steps are for the accountant:
 * finance-architect's, each run.
 */
import { AgentToolError } from '../errors';
import { salesVatCheck } from '../salesVatCheck';
import type { OnRevenueSince } from 'models/regionalModels/vn/deliveryDay';
import type { SalesVatRow } from '../salesVatCheck';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';
import { itemStep, SaleVatAsk } from '../vatOnDirectSale';
import { csvLine } from './vnReports';

const ASK_FIRST =
  'Ask the owner first, for each sale: does the customer have an invoice with VAT for it? Was the VAT return of its month or quarter filed? Is the month closed? With one yes the accountant decides, and nothing is cancelled.';
const AGAIN =
  "If all three are no: cancel the sale (its payments and credit notes first), and record it again without a tax, at the full price the customer paid, then its payment. Not a till sale: an agent can't cancel one.";
const ENTRY =
  "For a till session, a filed return or a closed month, the accountant's entry can be: debit 33311, credit the 511 account of the sale, for `amount`, in an open month of the same financial year, with the sale in its `links`, which takes it off this list. For a till session one entry is enough: link `sales.link`, and it counts for the whole session.";
const ISSUED =
  'A row with `issued`: the customer has that VAT invoice. Draft no entry. That invoice has to be put right first, and the VAT shown on it may have to be paid: the accountant decides.';
const EARLIER_YEAR =
  "A row with `earlierYear`: its financial year has ended, so the accountant decides how that year's return is corrected. Draft no entry before that.";
const ASK: Record<SaleVatAsk, string> = {
  askMethod:
    "A row with `ask: askMethod`: delivered or completed on its `date`, when the company paid VAT as a percentage of revenue, but invoiced after it began to deduct VAT. Change nothing and draft no entry: the owner asks the accountant whether that sale's VAT is a percentage of revenue or the rate on the invoice.",
  askTaxpayer:
    'A row with `ask: askTaxpayer`: delivered or completed on its `date`, and invoiced after a change to or from a household business or a landlord. Change nothing and draft no entry: the owner asks the accountant who gives the invoice for that sale, and with which VAT.',
};
const before = ({ day, taxpayer }: OnRevenueSince) =>
  taxpayer
    ? `The books don't know when the goods of a row with \`since\` ${day} were delivered. Ask the owner. Before that day the business was of another type: change nothing, and the accountant says who gives the invoice for that sale, and with which VAT.`
    : `The books don't know when the goods of a row with \`since\` ${day} were delivered, or its service completed. Ask the owner. If it was before that day, when the company still deducted VAT, its VAT is right: leave the sale as it is, and draft no entry. It stays on this list. The owner asks the accountant whether its VAT belongs on the return for the period of delivery.`;
const OWN_VAT =
  "The VAT the company does owe, its percentage of the full price, is a second entry: debit 511, credit 33311. This list doesn't work it out.";
const ITEMS =
  "These items still put VAT on the next sale. Ask the owner before you change them: it changes the till's price and every new sale's. The price given is exact, so that the customer pays the same; the owner may want a round one.";

const input = s.object({
  format: s.optional(
    s.enum(['json', 'csv'], 'Default json. csv: the list as one file.')
  ),
});

const dmy = (iso: string) => iso.split('-').reverse().join('/');
const csvNote = ({ ask, since }: SalesVatRow) =>
  ask === 'askMethod'
    ? 'Giao hàng khi còn nộp thuế theo tỷ lệ % trên doanh thu, lập hóa đơn sau khi chuyển sang khấu trừ. Hỏi kế toán trước khi thay đổi.'
    : ask === 'askTaxpayer'
    ? 'Giao hàng trước, lập hóa đơn sau khi chuyển giữa công ty và hộ kinh doanh hoặc cá nhân cho thuê. Hỏi kế toán ai lập hóa đơn.'
    : since
    ? since.taxpayer
      ? `Nếu đã giao hàng trước ngày ${dmy(
          since.day
        )}: hỏi kế toán ai lập hóa đơn.`
      : `Nếu đã giao hàng trước ngày ${dmy(
          since.day
        )} thì thuế này đúng. Hỏi kế toán xem thuế có thuộc tờ khai của kỳ giao hàng không.`
    : '';

const csvRow = (r: SalesVatRow) =>
  csvLine([
    r.date,
    r.sales ? `Ca bán hàng ${r.name} (${r.sales.count} hóa đơn)` : r.name,
    r.party ?? '',
    r.amount,
    r.notes.join(', '),
    r.issued ?? '',
    r.closed ? 'Có' : '',
    csvNote(r),
  ]);

export const getSalesVatCheckTool: ReadTool = {
  name: 'get_sales_vat_check',
  kind: 'read',
  description:
    "Vietnam (issue 321): the posted sales with VAT on 3331, from a day the company pays VAT as a percentage of revenue: on the direct method, a micro-enterprise in tax groups 1 and 2, a household business or a landlord. VAT isn't added to their prices, so that VAT isn't owed that way. The sales side of get_purchase_vat_check, which lists purchases. Read-only: Pacioli corrects nothing by itself. Each `rows` entry: schemaName, name, date (the day the goods left, else the sale's date), party, `amount` of VAT left on 3331, `notes` (its credit notes, counted in the amount), `closed` (its month is closed), `earlierYear`, `issued` (the number of the VAT invoice the customer has, or null), `ask` (askMethod, askTaxpayer or null: delivered before the company's VAT changed and invoiced after it, so only the accountant can say which VAT it has), and `since` (the day the company began to pay VAT on revenue, for a year after it, or null: a sale delivered before it keeps its VAT, and the books don't know when this one was). A till session is one row (schemaName TillSession), with `sales`: how many of its sales, and `link`, the one an entry can link. What was already put right is taken off: by a credit note, and by a journal entry that debits 3331 with the sale in its `links`. `items`: the items sold there whose own tax still puts VAT on the next sale. `steps` says what to do, starting with what to ask the owner. The owner's accountant decides, so tell the owner and draft nothing before they say so. format csv: the list as one file. A draft says the same before it is posted, as `vatOnDirectSale`.",
  input,
  async run(ctx, args: InferShape<typeof input.shape>) {
    const check = await salesVatCheck(ctx.fyo);
    if (!check)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        'This list is for a Vietnamese company: the VAT on 3331 is its output VAT.',
        { reason: 'SALES_VAT_NOT_VIETNAM' }
      );
    const { rows, total, items } = check;
    // What the accountant has to say first has no other step.
    const ours = rows.filter((r) => !r.ask);
    const since = new Map(
      ours.flatMap((r) =>
        r.since && !r.issued ? [[r.since.day, before(r.since)] as const] : []
      )
    );
    const asks = (['askMethod', 'askTaxpayer'] as const).filter((a) =>
      rows.some((r) => r.ask === a)
    );
    if (args.format === 'csv')
      return {
        rowCount: rows.length,
        csv: rows.length
          ? `${[
              csvLine([
                'Hóa đơn bán ra ghi thuế GTGT dù công ty nộp thuế theo tỷ lệ % trên doanh thu',
              ]),
              csvLine([
                'Ngày',
                'Chứng từ',
                'Khách hàng',
                'Thuế GTGT',
                'Chứng từ hàng bán bị trả lại',
                'Số hóa đơn GTGT đã lập',
                'Kỳ đã khóa sổ',
                'Ghi chú',
              ]),
              ...rows.map(csvRow),
              csvLine(['', 'Tổng cộng', '', total]),
            ].join('\n')}\n`
          : '',
      };
    return {
      ...check,
      ...(rows.length
        ? {
            steps: {
              ...(asks.length ? { ask: asks.map((a) => ASK[a]) } : {}),
              ...(since.size ? { deliveredBefore: [...since.values()] } : {}),
              ...(ours.length ? { first: ASK_FIRST } : {}),
              ...(ours.some(
                (r) => !r.issued && !r.sales && !r.closed && !r.earlierYear
              )
                ? { again: AGAIN }
                : {}),
              ...(ours.some((r) => !r.issued && !r.earlierYear)
                ? { entry: ENTRY, ownVat: OWN_VAT }
                : {}),
              ...(ours.some((r) => r.issued) ? { issued: ISSUED } : {}),
              ...(ours.some((r) => r.earlierYear)
                ? { earlierYear: EARLIER_YEAR }
                : {}),
              ...(items.length
                ? { items: [ITEMS, ...items.map(itemStep)] }
                : {}),
            },
          }
        : {}),
    };
  },
};
