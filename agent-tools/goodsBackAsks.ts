/**
 * What a debit note's draft asks about goods at another price that went back:
 * those that no bill was for (issue 379, otherGoodsBack.ts), and those that a
 * bill was for (issue 452, billedGoodsBack.ts). The way on is another one for
 * each of them, so where one goods return has both, neither is given: the
 * accountant is asked. For the page (goodsBackNote.ts) and for the tool.
 */
import type { Doc } from 'fyo/model/doc';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { billedGoodsBack } from './billedGoodsBack';
import type { BilledGoodsBack } from './billedGoodsBack';
import { otherGoodsBack, receiptOf } from './otherGoodsBack';
import type { NamedBack, OtherGoodsBack, ReceiptOf } from './otherGoodsBack';

const BOTH: HouseholdWords = {
  en: '{back} has goods that a bill was for and goods that no bill was for, and this debit note has another price. Don’t approve this yet: show your accountant the supplier’s credit note and {back}.',
  vi: '{back} vừa có hàng đã có hóa đơn, vừa có hàng chưa có hóa đơn, và chứng từ này có giá khác. Đừng vội duyệt: hãy cho kế toán xem hóa đơn điều chỉnh giảm của nhà cung cấp và {back}.',
  pl: '{back} obejmuje towar, na który była faktura, i towar bez faktury, a ta faktura korygująca ma inną cenę. Jeszcze tego nie zatwierdzaj: pokaż księgowemu korektę od dostawcy i {back}.',
};
const ABOVE_BOTH: HouseholdWords = {
  en: 'Goods at another price went back already ({names}). Don’t approve this yet: ask your accountant.',
  vi: 'Hàng theo giá khác đã được trả lại ({names}). Đừng vội duyệt: hãy hỏi kế toán.',
  pl: 'Towar po innej cenie już wrócił ({names}). Jeszcze tego nie zatwierdzaj: zapytaj księgowego.',
};

export interface BothBack {
  receipt: string;
  names: string[];
  words: HouseholdWords;
  above: HouseholdWords;
}

export interface GoodsBackAsks {
  other: OtherGoodsBack | null;
  billed: BilledGoodsBack | null;
  /** In place of the two above. */
  both: BothBack | null;
  /** What they are about: nothing else asks about those goods again. */
  named: NamedBack[];
}

export async function goodsBackAsks(
  note: Doc,
  its?: ReceiptOf | null
): Promise<GoodsBackAsks> {
  const of = its === undefined ? await receiptOf(note) : its;
  const other = await otherGoodsBack(note, of);
  const billed = await billedGoodsBack(note, of);
  const named = [...(other?.named ?? []), ...(billed?.named ?? [])];
  const twice = (billed?.names ?? []).filter((name) =>
    other?.named.some((x) => x.name === name)
  );
  if (!twice.length || !billed) return { other, billed, both: null, named };
  const said = twice.map((back) => fillReturnWords(BOTH, { back }));
  const lines = (lang: 'en' | 'vi' | 'pl') =>
    said.map((w) => w[lang]).join('\n');
  const both = {
    receipt: billed.receipt,
    names: twice,
    words: { en: lines('en'), vi: lines('vi'), pl: lines('pl') },
    above: fillReturnWords(ABOVE_BOTH, { names: twice.join(', ') }),
  };
  return { other: null, billed: null, both, named };
}
