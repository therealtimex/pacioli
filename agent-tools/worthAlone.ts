/**
 * Issue 380: a goods return entered after its goods were sold can leave a value
 * on the stock with no goods there, and no way around it (closed months, sales
 * with invoices). The goods did go back, so it posts; its draft and approval
 * say the amount and what puts it right. Read live, for display only.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { WorthAlone } from 'models/inventory/stockWorth';
import { worthAloneOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { costOf } from './enteredAgain';
import { amountIn, dayWords } from './lateBills';
import { moneyToString } from './money';

const WORDS: HouseholdWords = {
  en: "After this return, no {item} is left in {location}, but {amount} of its value stays on account {stock}. Pacioli found no way around it. Show it to your accountant before more {item} comes in and before your fiscal year ends. A journal entry alone doesn't put it right. What does: a material receipt of 1 {item} and then a material issue of it, both on the same day, {day} or later, at the same price, both against {cost}. An earlier day doesn't put it right.",
  vi: 'Sau phiếu trả hàng này, {location} không còn {item}, nhưng tài khoản {stock} vẫn còn giá trị {amount}. Pacioli không tìm được cách nào tránh được việc này. Hãy cho kế toán của bạn xem trước khi nhập thêm {item} và trước khi kết thúc năm tài chính. Chỉ một bút toán thì không sửa được. Cách sửa: nhập kho 1 {item} rồi xuất kho chính đơn vị đó, trong cùng một ngày, từ {day} trở đi, cùng giá, cả hai đối ứng với {cost}. Ghi vào ngày sớm hơn thì không sửa được.',
  pl: 'Po tym zwrocie w magazynie {location} nie ma już towaru {item}, ale na koncie {stock} zostaje jego wartość {amount}. Pacioli nie znalazło sposobu, żeby tego uniknąć. Pokaż to księgowemu, zanim przyjdzie więcej tego towaru i zanim skończy się rok obrotowy. Samo księgowanie w dzienniku tego nie naprawi. Naprawia to przyjęcie 1 sztuki {item}, a potem jej wydanie: oba tego samego dnia, {day} lub później, po tej samej cenie, oba na {cost}. Wcześniejsza data tego nie naprawi.',
};
const ABOVE: HouseholdWords = {
  en: '{amount} stays on the stock account after this return, although no {item} is left in {location}. Read what to do before you approve.',
  vi: 'Sau phiếu trả hàng này, {amount} vẫn còn trên tài khoản hàng tồn kho dù {location} không còn {item}. Hãy đọc cách xử lý trước khi duyệt.',
  pl: 'Po tym zwrocie na koncie towarów zostaje {amount}, choć w magazynie {location} nie ma już towaru {item}. Przed zatwierdzeniem przeczytaj, co zrobić.',
};

/** Issue 426: no paper says which place's goods they were. */
export const UNSURE: HouseholdWords = {
  en: "The goods of {receipt} were in several storage places at different prices, and Pacioli can't tell from the papers which place these came from at which price. The stock is right in total, but the value in each place can be off. If you need it for each place, ask your accountant to compare before the year is closed.",
  vi: 'Hàng của {receipt} đã nằm ở nhiều kho với giá khác nhau, và Pacioli không biết được từ chứng từ là số hàng này lấy từ kho nào với giá nào. Tổng giá trị hàng tồn kho vẫn đúng, nhưng giá trị ở từng kho có thể bị lệch. Nếu bạn cần giá trị của từng kho, hãy nhờ kế toán đối chiếu trước khi khóa sổ năm.',
  pl: 'Towary z {receipt} były w kilku magazynach w różnych cenach, a z dokumentów nie wynika, z którego magazynu i w jakiej cenie pochodzą te towary. Wartość zapasów jest prawidłowa łącznie, ale w poszczególnych magazynach może się różnić od rzeczywistej. Jeśli potrzebujesz wartości dla każdego magazynu, poproś księgowego o porównanie przed zamknięciem roku.',
};

/** What the page of a goods return says of it, or null. */
export async function worthAloneNote(
  doc: Doc,
  onUnsure?: (receipt: string) => void
) {
  const alone = await worthAloneOf(doc, onUnsure);
  if (!alone) return null;
  const { fyo } = doc;
  const { item, location, value, date } = alone;
  const settings = fyo.singles.InventorySettings;
  const its = {
    item,
    location,
    amount: amountIn(fyo, value),
    stock: String(settings?.stockInHand ?? ''),
    cost: await costOf(doc, true),
    day: dayWords(date),
  };
  return {
    stays: {
      kind: 'stock' as const,
      item,
      location,
      amount: moneyToString(value),
      words: fillReturnWords(WORDS, its),
    },
    above: fillReturnWords(ABOVE, its),
    /** From that day on it can be put right. */
    date,
  };
}

/**
 * When a person approved the draft, by the approval that can still post it: its
 * page read the amount until then. 0 without one.
 */
async function approvedAt({ fyo, schemaName, name }: Doc): Promise<number> {
  const of = { referenceType: schemaName, referenceName: String(name) };
  const rows = async (table: string, fields: string[], filters: object) =>
    (await fyo.db.getAllRaw(table, {
      fields,
      filters: filters as never,
    })) as Record<string, string | null>[];
  const isOpen = (r: Record<string, string | null>) => !r.consumedAt;
  const asked = (
    await rows('AgentApproval', ['decidedAt', 'consumedAt', 'action'], {
      ...of,
      status: 'approved',
    })
  ).filter((r) => isOpen(r) && (r.action ?? 'submit') === 'submit');
  const inBatches = (
    await rows('AgentApprovalBatchItem', ['batch', 'consumedAt'], of)
  ).filter(isOpen);
  const batches = inBatches.length
    ? await rows('AgentApprovalBatch', ['decidedAt'], {
        name: ['in', inBatches.map((r) => r.batch)],
        status: 'approved',
      })
    : [];
  return Math.max(
    0,
    ...[...asked, ...batches].map(
      (r) => Date.parse(String(r.decidedAt ?? '')) || 0
    )
  );
}

/**
 * Whether what it leaves can be another amount than the one approved: these
 * goods moved, or its receipt was billed or credited, after that.
 */
async function hasMovedSince(doc: Doc, alone: WorthAlone, at: number) {
  const { fyo } = doc;
  const { item, location, date } = alone;
  const isSince = async (schemaName: string, filters: object) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['created'],
        filters: filters as never,
      })) as { created: string }[]
    ).some((r) => Date.parse(r.created) > at);
  const moved = { item, location, date: ['<=', `${date}T23:59:59.999Z`] };
  if (await isSince('StockLedgerEntry', moved)) return true;
  const type = ModelNameEnum.PurchaseInvoice;
  const names = async (filters: object) =>
    (
      (await fyo.db.getAllRaw(type, {
        fields: ['name'],
        filters: { ...filters, submitted: true } as never,
      })) as { name: string }[]
    ).map((r) => r.name);
  const bills = await names({ backReference: String(doc.returnAgainst) });
  if (!bills.length) return false;
  const notes = await names({ returnAgainst: ['in', bills] });
  return isSince('AccountingLedgerEntry', {
    referenceType: type,
    referenceName: ['in', [...bills, ...notes]],
  });
}

/**
 * Why an approved draft isn't posted, without the last full stop, or null: a
 * person approved it without this amount, or with another one. `updated` is
 * when this file began to say it. Without an approval its page is still to be
 * read, with the amount as it is then.
 */
export async function aloneBefore(
  doc: Doc,
  updated: number
): Promise<string | null> {
  const approved = await approvedAt(doc);
  const alone = approved && (await worthAloneOf(doc));
  if (!alone) return null;
  const isOld = approved < updated;
  if (!isOld && !(await hasMovedSince(doc, alone, approved))) return null;
  const { item, location, value } = alone;
  return `Posting ${doc.schemaName} ${String(
    doc.name
  )} would leave no ${item} in ${location}, but a value of ${doc.fyo.format(
    value,
    'Currency'
  )}. ${
    isOld
      ? 'It was approved before the update, which is when Pacioli began to say so'
      : 'Its goods moved, or were billed, after it was approved, so that amount can be another one now'
  }. Nothing was posted. Once submit_document or submit_batch has refused it, its approval has ended: discard this draft (discard_draft) and draft it again, with the same goods and date, which discard_draft's \`snapshot\` has (draft_stock_return, or draft_stock_return_for_note): its approval says the amount and what to do. If this comes again, ask the Human to approve it right before you post it`;
}
