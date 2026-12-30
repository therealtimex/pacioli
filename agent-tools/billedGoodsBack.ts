/**
 * Issue 452: a receipt has the same goods at several prices. Some went back
 * that a bill was for, and no debit note is for them yet. A debit note at
 * another price then counts as theirs (issue 337), and moves the difference on
 * the goods. The books can't tell whether that is right, so the person is asked
 * on the note's draft and on its approval's page. It refuses nothing.
 *
 * Apart from otherGoodsBack.ts, which asks for goods that no bill was for: for
 * the same goods the way on is another one there.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { noteSwaps } from 'models/inventory/noteSwaps';
import { NOTHING_LEFT } from 'models/inventory/quantities';
import type { OnReceipt } from 'models/inventory/waitingNotes';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn } from './lateBills';
import { receiptOf } from './otherGoodsBack';
import type { NamedBack, ReceiptOf } from './otherGoodsBack';

/** While the books can't take the goods of such a note yet. */
const WAITS: HouseholdWords = {
  en: 'Enter the goods return for this one only after that one is in.',
  vi: 'Chỉ lập phiếu trả hàng cho chứng từ này sau khi đã nhập hóa đơn đó.',
  pl: 'Zwrot towaru do tej faktury wprowadź dopiero po tamtej.',
};
const ASKS: HouseholdWords = {
  en: `{units} of {item} went back at {rate} ({back}). A bill was for them, and no debit note is yet. This debit note is for {noted} at {price}. Look at the price on the supplier’s credit note for this debit note. If there is none, don’t approve this.
If it says {rate}, don’t approve this: have your agent correct the draft.
If {price} is right and it is the same goods, you can approve it: the value of your stock is right then. Month end asks the same, for this month and once more at the end of the year, and the answer stays the same.
If it is for other goods, a credit note for the {units} at {rate} is missing. Has your supplier sent it already? Then don’t approve this one yet: have your agent enter that one first, without another goods return, and then this one.
Hasn’t your supplier sent it yet? Then you can approve this one, and ask them for the other. ${WAITS.en} Until that debit note and this goods return are both in, the value of your stock is {off}. If the year ends before that, show it to your accountant.`,
  vi: `{units} {item} đã trả lại theo giá {rate} ({back}). Số hàng đó đã có hóa đơn nhưng chưa có hóa đơn điều chỉnh giảm. Chứng từ này là cho {noted} {item} theo giá {price}. Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp cho chứng từ này. Nếu chưa có, đừng duyệt.
Nếu là {rate}, đừng duyệt: hãy yêu cầu agent sửa bản nháp.
Nếu {price} là đúng và đó chính là cùng một số hàng, bạn có thể duyệt: khi đó giá trị tồn kho đúng. Khi khóa sổ tháng này và một lần nữa vào cuối năm, Pacioli sẽ hỏi lại câu này và câu trả lời vẫn như vậy.
Nếu là hàng khác, còn thiếu hóa đơn điều chỉnh giảm cho {units} {item} giá {rate}. Nhà cung cấp đã gửi hóa đơn đó chưa? Nếu rồi, đừng vội duyệt chứng từ này: hãy yêu cầu agent nhập hóa đơn đó trước, không lập thêm phiếu trả hàng, rồi mới đến chứng từ này.
Nếu nhà cung cấp chưa gửi, bạn có thể duyệt chứng từ này và hãy yêu cầu họ gửi hóa đơn kia. ${WAITS.vi} Cho đến khi có đủ cả hóa đơn đó lẫn phiếu trả hàng này, giá trị tồn kho {off}. Nếu năm tài chính kết thúc trước đó, hãy cho kế toán xem.`,
  pl: `{item}, {units}: wróciło po {rate} ({back}). Faktura to obejmowała, a faktury korygującej jeszcze nie ma. Ta faktura korygująca dotyczy ilości {noted} po {price}. Sprawdź cenę na korekcie od dostawcy do tej faktury korygującej. Jeśli jej nie ma, nie zatwierdzaj tego.
Jeśli jest tam {rate}, nie zatwierdzaj: poproś agenta o poprawienie szkicu.
Jeśli {price} jest właściwe i to ten sam towar, możesz zatwierdzić: wartość zapasu będzie wtedy prawidłowa. Przy zamknięciu tego miesiąca i jeszcze raz na koniec roku pojawi się to samo pytanie, a odpowiedź pozostaje ta sama.
Jeśli to inny towar, brakuje korekty na {units} po {rate}. Dostawca już ją przysłał? Wtedy jeszcze nie zatwierdzaj tej: poproś agenta, aby najpierw wprowadził tamtą, bez kolejnego zwrotu towaru, a potem tę.
Jeszcze jej nie przysłał? Możesz zatwierdzić tę i poprosić go o tamtą. ${WAITS.pl} Dopóki nie będzie zarówno tamtej korekty, jak i tego zwrotu, wartość zapasu jest {off}. Jeśli rok skończy się wcześniej, pokaż to księgowemu.`,
};
/** Above the decision, with a link to the question: what to look at first. */
const ABOVE: HouseholdWords = {
  en: 'Before you approve {note}, compare the supplier’s credit note with the goods that went back ({backs}).',
  vi: 'Trước khi duyệt {note}, hãy so hóa đơn điều chỉnh giảm của nhà cung cấp với số hàng đã trả lại ({backs}).',
  pl: 'Zanim zatwierdzisz {note}, porównaj korektę od dostawcy ze zwróconym towarem ({backs}).',
};
/** What the note moves on the goods, or no amount where it can't be told. */
const OFF: HouseholdWords = {
  en: '{amount} {high}',
  vi: '{high} thực tế {amount}',
  pl: '{high} o {amount}',
};
const UNSURE: HouseholdWords = {
  en: 'not right',
  vi: 'chưa đúng',
  pl: 'nieprawidłowa',
};
const HIGH: HouseholdWords = { en: 'too high', vi: 'cao hơn', pl: 'za wysoka' };
const LOW: HouseholdWords = { en: 'too low', vi: 'thấp hơn', pl: 'za niska' };

export interface BilledGoodsBack {
  receipt: string;
  /** The goods returns that the words name. */
  names: string[];
  /** Posted goods that the words are about. */
  named: NamedBack[];
  words: HouseholdWords;
  above: HouseholdWords;
}

interface Found {
  key: string;
  name: string;
  item: string;
  /** Went back at `at`, and how many of them this note would take. */
  units: number;
  takes: number;
  at: number;
  /** This note's units of that item at its own `price`. */
  noted: number;
  price: number;
}

const near = (n: number) => Math.round(n * 1e6) / 1e6;
const goodsIn = (key: string) => key.slice(0, key.lastIndexOf('\u0000'));
const priceIn = (key: string) =>
  Number(key.slice(key.lastIndexOf('\u0000') + 1));

/** What a debit note's draft asks about, or null. */
export async function billedGoodsBack(
  doc: Doc,
  of?: ReceiptOf | null
): Promise<BilledGoodsBack | null> {
  if (doc.schemaName !== ModelNameEnum.PurchaseInvoice) return null;
  const read = of === undefined ? await receiptOf(doc) : of;
  if (!read?.on.backs.length) return null;
  const { fyo } = doc;
  const { receipt, on } = read;
  const its = linesBy(doc, on);
  const found = [...its.values()].flatMap((l) => takenBy(on, l));
  if (!found.length) return null;
  const moved = await movedBy(doc as Invoice);
  if (!moved) return null;
  const words: HouseholdWords[] = [];
  const names = new Set<string>();
  const named: NamedBack[] = [];
  for (const l of its.values()) {
    const mine = found.filter((f) => f.key === l.key);
    const all = l.rows.reduce((a, i) => a + (moved.get(i) ?? 0), 0);
    // By what the prices differ: a note can take goods of several returns.
    const by = mine.reduce((a, f) => a + f.takes * (f.at - f.price), 0);
    if (!all) continue;
    // Goods at several other prices had gone back: whose it moved can't be told.
    const isMixed =
      new Set(mine.map((f) => f.at)).size > 1 || on.mixed.has(goodsIn(l.key));
    if (!isMixed && !by) continue;
    for (const f of mine) {
      const amount = (all * f.takes * (f.at - f.price)) / by;
      names.add(f.name);
      named.push({ name: f.name, goods: goodsIn(f.key), units: f.units });
      words.push(
        fillReturnWords(ASKS, {
          item: f.item,
          back: f.name,
          units: String(f.units),
          noted: String(f.noted),
          rate: money(f.at),
          price: money(f.price),
          off: isMixed
            ? UNSURE
            : fillReturnWords(OFF, {
                amount: money(Math.abs(amount)),
                high: amount > 0 ? HIGH : LOW,
              }),
        })
      );
    }
  }
  if (!words.length) return null;
  const inLines = (lang: 'en' | 'vi' | 'pl') =>
    words.map((w) => w[lang]).join('\n');
  return {
    receipt,
    names: [...names],
    named,
    words: { en: inLines('en'), vi: inLines('vi'), pl: inLines('pl') },
    above: fillReturnWords(ABOVE, {
      note: String(doc.name),
      backs: [...names].join(', '),
    }),
  };

  function money(n: number) {
    return amountIn(fyo, fyo.pesa(n.toFixed(6)));
  }
}

/** The note's units by goods and price, and the rows that they are on. */
function linesBy(doc: Doc, on: OnReceipt) {
  type Its = { key: string; item: string; units: number; rows: number[] };
  const out = new Map<string, Its>();
  const rate = Number(doc.exchangeRate) || 1;
  for (const [i, l] of ((doc.items ?? []) as Doc[]).entries()) {
    const units = Math.abs(Number(l.quantity ?? 0));
    const item = String(l.item);
    const price = ((l.rate as Money | null)?.float ?? 0) * rate;
    const key = on.keyOf(item, String(l.batch ?? ''), price, units);
    if (!key) continue;
    const had = out.get(key) ?? { key, item, units: 0, rows: [] };
    had.units = near(had.units + units);
    had.rows.push(i);
    out.set(key, had);
  }
  return out;
}

/** Of goods at another price: those that this note counts as its own. */
function takenBy(
  on: OnReceipt,
  its: { key: string; item: string; units: number }
): Found[] {
  const { key, item } = its;
  let left = its.units;
  // At its own price first, as the posting does.
  for (const x of [...on.backs, ...on.free])
    if (x.key === key) left = near(left - Math.min(left, x.units));
  if (!(left > NOTHING_LEFT)) return [];
  const others = on.backs.filter(
    (x) => x.key !== key && goodsIn(x.key) === goodsIn(key)
  );
  // At several other prices the posting doesn't say whose the note is, and more
  // than one debit note can be missing: each of them is asked about.
  const isMixed = new Set(others.map((x) => x.key)).size > 1;
  const out: Found[] = [];
  for (const x of others) {
    const takes = Math.min(left, x.units);
    if (!isMixed && !(takes > NOTHING_LEFT)) continue;
    left = near(left - takes);
    out.push({
      ...{ key, item, name: x.name, units: x.units, takes },
      ...{ at: priceIn(x.key), noted: its.units, price: priceIn(key) },
    });
  }
  return out;
}

/**
 * What the note would move, by row; null if it can't be posted as it is. Not its
 * rounding (noteCents.ts): that is no difference between two prices, and nothing
 * to ask about.
 */
async function movedBy(note: Invoice): Promise<Map<number, number> | null> {
  try {
    const out = new Map<number, number>();
    for (const { index, amount, cents } of await noteSwaps(note))
      if (!cents) out.set(index, (out.get(index) ?? 0) + amount.float);
    return out;
  } catch (error) {
    if (error instanceof ValidationError) return null;
    throw error;
  }
}
