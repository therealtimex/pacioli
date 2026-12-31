/**
 * Pacioli (issue 287, part 2b, task wo1): `get_purchase_vat_check`, the posted
 * purchases whose VAT isn't where the company's VAT method puts it on their
 * day (purchaseVatCheck.ts finds them). Read only. The steps are for the
 * accountant: finance-architect's (task wo1), each run by them.
 */
import { companyToday } from 'models/companyTimeZone';
import { AgentToolError } from '../errors';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';
import { purchaseVatCheck } from '../purchaseVatCheck';
import type { PurchaseKind, PurchaseVatList } from '../purchaseVatCheck';
import { vatMethodSettings } from '../vatMethod';
import { csvLine } from './vnReports';

const ASK_FIRST =
  "Ask the owner first: was the VAT return of its month or quarter filed? Is the month closed? Is that year's income tax return filed? Have any goods on this bill been sold or used since it was posted? With one yes, or if it can't be cancelled, the accountant decides, and nothing is cancelled.";
const AGAIN =
  'If all four are no: cancel the bill (its payments and debit notes first, and its receipt stays), and record it again as the supplier printed it, with its own dates. Pacioli then puts the VAT where it belongs.';
const ENTRY =
  "Else the accountant's entry, dated in an open month: each credits 1331, also when the bill isn't paid yet and its VAT is held, and links the bill (`links`), which takes it off this list.";

const STEPS: Record<PurchaseKind, string> = {
  cost: 'Debit the cost account it went to.',
  goods:
    "The part of what is sold: debit 632. For the rest: take the goods out of stock and bring them in again at the price with VAT, both against 1331; never an entry on a stock account. A stock movement can't be linked: it comes off by its item, the oldest bill first.",
  asset:
    'Debit the asset account it went to. Then register the VAT as an asset of its own, with the same first day and life.',
  prepaid: 'Debit 242. Then make a second schedule from that entry.',
  entry:
    'Debit the account its cost went to, and link that entry. For goods (VAT paid at customs), follow the step for goods.',
};
const DEDUCT_AGAIN =
  'The VAT of these bills is in their cost, and the day now counts as deduction. If all four are no: cancel each bill and record it again, and its VAT goes to 133. Else the accountant decides whether it can still be deducted, and makes an entry in an open month: it debits 1331, and links the bill (`links`), which takes it off this list.';
/** By the account the opposite entry has VAT on: `toDeduct`, `toCost`. */
const tooMuch = (side: 'debits' | 'credits') =>
  `For an entry with \`tooMuch\`: it moved this much more than the purchases it links have to move now, for example because one was sent back since. First see whether it also moved the VAT of a purchase it doesn't link. If so, the books may be right: follow no step for that purchase either, and tell the accountant. They cancel the entry and make it again with both links, or, with one yes, make two entries in an open month that cancel out: the opposite one linked to the entry, the other to that purchase. If not, and the first three are no for the entry's own month: cancel the entry, and make it again if something is still to be moved. With one yes, the accountant makes the opposite entry in an open month, for \`amount\` and on the account that entry used: it ${side} 1331, and links that entry (\`links\`), which takes it off this list. If that account is 242 or an asset, its schedule doesn't change by itself: say so.`;
const GOODS_REVALUED =
  "Goods that were taken out of stock and brought in again at the price with VAT aren't listed: if the VAT method or tax group was put right since, they have to go out and in again at the price without VAT, both against 1331.";
const EARLIER_YEAR =
  "A cost of an earlier financial year isn't simply a cost of this year: the accountant may correct that year's return.";

const input = s.object({
  format: s.optional(
    s.enum(['json', 'csv'], 'Default json. csv: the two lists as one file.')
  ),
});

const KIND_VI: Record<PurchaseKind, string> = {
  cost: 'Chi phí, dịch vụ',
  goods: 'Hàng hóa',
  asset: 'Tài sản cố định',
  prepaid: 'Chi phí trả trước',
  entry: 'Bút toán',
};

function csvOf(title: string, list: PurchaseVatList): string[] {
  if (!list.rows.length) return [];
  return [
    csvLine([title]),
    csvLine([
      'Ngày',
      'Chứng từ',
      'Nhà cung cấp',
      'Nội dung',
      'Thuế GTGT',
      'Chứng từ trả lại hàng mua',
      'Kỳ đã khóa sổ',
      'Ghi chú',
    ]),
    ...list.rows.map((r) =>
      csvLine([
        r.date,
        r.name,
        r.party ?? '',
        r.kinds.map((k) => KIND_VI[k]).join(', '),
        r.amount,
        r.notes.join(', '),
        r.closed ? 'Có' : '',
        r.tooMuch ? 'Bút toán đã chuyển thừa số thuế này' : '',
      ])
    ),
    csvLine(['', 'Tổng cộng', '', '', list.total]),
  ];
}

export const getPurchaseVatCheckTool: ReadTool = {
  name: 'get_purchase_vat_check',
  kind: 'read',
  description:
    "Vietnam (issue 287): the posted purchases whose VAT isn't where the company's VAT method, tax group or type puts it on their day. Read-only: Pacioli corrects nothing by itself. `toCost`: VAT on 133, or held for it until payment, from a day the company couldn't deduct it. `toDeduct`: bills whose VAT is in their cost, from a day that now counts as deduction (the owner saved another method since). On either list, a journal entry that moved more than its purchases have to move now, with `tooMuch`. Each `rows` entry: schemaName, name, date (a bill's own invoice date), party, `kinds` (cost, goods, asset, prepaid, entry), `amount` left to move, `notes` (its debit notes, counted in the amount), `closed` (its month is closed) and `tooMuch` (true: an entry that moved `amount` more than the purchases it links have to move now). What was already moved is taken off: by a journal entry with the bill or entry in its `links` (a credit to 133, or for `toDeduct` a debit), and by goods taken out of stock and brought in again against 133. `balance133` is the balance of 133 now: when it is lower than `toCost.total` less `movedTooMuch` (what entries moved too much from 133 to the cost), some of it was already moved or set off by an entry that isn't linked, so say so. `earlierVatBefore`: 133 also has VAT from before that day, when the company stopped deducting, so its balance doesn't show what was already moved: say so, and look for entries that aren't linked to a purchase. `vatMethod`: the method the owner saved (`method`, `effectiveFrom`, `history`), or `missing`, what to ask them; absent when the type or the tax group decides. `steps` says what to do for each kind that is listed in `toCost` (`tooMuch` for the entries so marked, `earlierYear` only when one is from an earlier financial year), and `stepsToDeduct` for `toDeduct`; both start with what to ask the owner. The owner's accountant decides, so tell the owner and draft nothing before they say so. format csv: both lists as one file. Sales with VAT in such a company: get_sales_vat_check.",
  input,
  async run(ctx, args: InferShape<typeof input.shape>) {
    const check = await purchaseVatCheck(ctx.fyo);
    if (!check)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        'This list is for a Vietnamese company: the VAT on 133 is its input VAT.',
        { reason: 'PURCHASE_VAT_NOT_VIETNAM' }
      );
    const { earlierYear, earlierYearToDeduct, ...found } = check;
    const { toCost, toDeduct, balance133, movedTooMuch } = found;
    if (args.format === 'csv') {
      const lines = [
        ...csvOf(
          'Thuế GTGT mua vào đang ở tài khoản 133 nhưng không được khấu trừ',
          toCost
        ),
        ...csvOf(
          'Thuế GTGT mua vào cần chuyển ra khỏi chi phí hoặc giá gốc',
          toDeduct
        ),
        csvLine(['', 'Số dư tài khoản 133', '', '', balance133]),
      ];
      return {
        rowCount: toCost.rows.length + toDeduct.rows.length,
        csv: `${lines.join('\n')}\n`,
      };
    }
    const bills = (list: PurchaseVatList) =>
      list.rows.filter((r) => !r.tooMuch);
    const wrong = bills(toCost);
    const kinds = new Set(wrong.flatMap((r) => r.kinds));
    // An entry may be for goods: VAT paid at customs.
    if (kinds.has('entry')) kinds.add('goods');
    // The method in force today, or what to ask the owner; none when the type
    // or the tax group decides.
    const { vatMethod } = await vatMethodSettings(
      ctx.fyo,
      await companyToday(ctx.fyo)
    );
    return {
      ...found,
      ...(vatMethod ? { vatMethod } : {}),
      ...(toCost.rows.length
        ? {
            steps: {
              first: wrong.length
                ? `${ASK_FIRST} ${AGAIN} ${ENTRY}`
                : ASK_FIRST,
              byKind: Object.fromEntries([...kinds].map((k) => [k, STEPS[k]])),
              ...(wrong.length < toCost.rows.length
                ? { tooMuch: tooMuch('credits') }
                : {}),
              ...(earlierYear ? { earlierYear: EARLIER_YEAR } : {}),
            },
          }
        : {}),
      ...(toDeduct.rows.length
        ? {
            stepsToDeduct: [
              ASK_FIRST,
              ...(bills(toDeduct).length ? [DEDUCT_AGAIN] : []),
              ...(movedTooMuch ? [tooMuch('debits'), GOODS_REVALUED] : []),
              ...(earlierYearToDeduct ? [EARLIER_YEAR] : []),
            ].join(' '),
          }
        : {}),
    };
  },
};
