/**
 * Issue 384: what whoever approves a return should know of its amount.
 * Display only: not in the content, nor in what is signed.
 *
 * - `sums`: it takes all that is left, and the returns together don't come to
 *   what was charged. Someone may have given back less on purpose.
 * - `charged`: a line of its invoice isn't what was charged, and nobody can
 *   put it back (the owner's page can't): the right amount, to compare.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  allGivenBack,
  chargedFor,
  entriesLinked,
  rightTotal,
} from 'models/baseModels/Invoice/returnOfMoved';
import type { NotCounted } from 'models/baseModels/Invoice/linkedEntries';
import { getPostingGate } from 'models/posting/gate';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';

export interface ReturnNote {
  kind: 'sums' | 'charged';
  /** The invoice it returns: a sale or a bill. */
  schemaName: string;
  invoice: string;
  words: { en: string; vi: string; pl: string };
}

type Lang = keyof ReturnNote['words'];
const MARKS: Record<Lang, { group: string; decimal: string; from: number }> = {
  en: { group: ',', decimal: '.', from: 4 },
  vi: { group: '.', decimal: ',', from: 4 },
  // Polish writes 1234, but 12 345.
  pl: { group: '\u00a0', decimal: ',', from: 5 },
};

/** An amount as the page around it writes it (ui/src/lib/money.ts). */
function moneyIn(amount: Money, currency: string, lang: Lang): string {
  const { group, decimal, from } = MARKS[lang];
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const [int, rest] = amount.round(decimals).split('.');
  const its = (rest ?? '').padEnd(decimals, '0').slice(0, decimals);
  const grouped =
    int.replace('-', '').length < from
      ? int
      : int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${grouped}${its ? `${decimal}${its}` : ''}`;
}

const NOT_COUNTED: Record<
  Lang,
  (entry: string, notes: string, why: string) => string
> = {
  en: (entry, notes, why) =>
    `Journal entry ${entry} is linked to ${notes} but isn't counted: ${why}.`,
  vi: (entry, notes, why) =>
    `Bút toán ${entry} được liên kết với ${notes} nhưng không được tính: ${why}.`,
  pl: (entry, notes, why) =>
    `Zapis ${entry} jest powiązany z ${notes}, ale nie jest uwzględniony: ${why}.`,
};
const WHY_NOT: Record<NotCounted, ReturnNote['words']> = {
  otherInvoice: {
    en: 'it is linked to another invoice or its return too',
    vi: 'bút toán còn liên kết với hóa đơn khác hoặc phiếu trả của hóa đơn khác',
    pl: 'jest powiązany także z inną fakturą lub jej zwrotem',
  },
  later: {
    en: 'its date is after the date of this return',
    vi: 'ngày của bút toán sau ngày của phiếu trả này',
    pl: 'ma datę późniejszą niż ten zwrot',
  },
  otherAccount: {
    en: "it is on an account other than the invoice's lines and its VAT",
    vi: 'bút toán có tài khoản khác với tài khoản các dòng và thuế GTGT của hóa đơn',
    pl: 'jest na koncie innym niż konta pozycji faktury i jej VAT',
  },
  otherAmount: {
    en: "its VAT isn't what was given back too much, or a part of that",
    vi: 'thuế GTGT của bút toán không phải là số đã hoàn thừa hoặc một phần số đó',
    pl: 'jego VAT nie jest kwotą zwróconą w nadmiarze ani jej częścią',
  },
};

export async function returnNote(doc: Doc): Promise<ReturnNote | null> {
  if (!doc.isReturn || !doc.returnAgainst || !('getReturnTakes' in doc))
    return null;
  const ret = doc as Invoice;
  const books = String(doc.fyo.singles.SystemSettings?.currency ?? '');
  const currency = ret.currency || books;
  const money = (amount: Money): ReturnNote['words'] => {
    const named = (lang: Lang) =>
      `${moneyIn(amount, currency, lang)}${
        currency === books ? '' : ` ${currency}`
      }`;
    return { en: named('en'), vi: named('vi'), pl: named('pl') };
  };
  const invoice = ret.returnAgainst!;
  const { schemaName } = doc;
  const sums = await allGivenBack(ret);
  // All of it, and exactly what was charged: nothing to compare.
  if (sums?.given.eq(sums.total)) {
    const linked = await entriesLinked(ret);
    if (!linked || !(linked.counted.length || linked.not.length)) return null;
    const its = linked.counted.map(({ name }) => name).join(', ');
    const of = [...new Set(linked.counted.flatMap((e) => e.notes))].join(', ');
    const say = (lang: Lang, counts: string) =>
      [
        ...(its ? [counts] : []),
        ...linked.not.map((e) =>
          NOT_COUNTED[lang](e.name, e.notes.join(', '), WHY_NOT[e.why][lang])
        ),
      ].join(' ');
    return {
      kind: 'sums',
      schemaName,
      invoice,
      words: {
        en: say(
          'en',
          `This return counts ${its}, the journal entry that corrects the VAT of ${of}. Without it, the amounts would be different. Check that entry before you approve this return, and don't cancel it afterwards.`
        ),
        vi: say(
          'vi',
          `Phiếu trả này có tính đến ${its}, bút toán điều chỉnh thuế GTGT của ${of}. Nếu không có bút toán đó, số tiền sẽ khác. Hãy kiểm tra bút toán trước khi duyệt phiếu này, và đừng hủy bút toán sau đó.`
        ),
        pl: say(
          'pl',
          `Ten zwrot uwzględnia ${its}, czyli zapis korygujący VAT z ${of}. Bez niego kwoty byłyby inne. Sprawdź ten zapis, zanim zatwierdzisz zwrot, i nie anuluj go później.`
        ),
      },
    };
  }
  if (sums) {
    const [given, total] = [money(sums.given), money(sums.total)];
    return {
      kind: 'sums',
      schemaName,
      invoice,
      words: {
        en: `Nothing of ${invoice} is left after this return. With it, ${given.en} of ${total.en} is given back.`,
        vi: `Phiếu này trả lại toàn bộ phần còn lại của ${invoice}. Tính cả phiếu này, số tiền hoàn là ${given.vi} trên tổng ${total.vi}.`,
        pl: `Po tym zwrocie z ${invoice} nic już nie zostaje. Razem z nim oddano ${given.pl} z ${total.pl}.`,
      },
    };
  }
  const charged = await chargedFor(ret);
  if (!charged) return null;
  const amount = money(charged);
  const right = ret.tillSession ? await rightTotal(ret) : null;
  if (right) {
    const paid = (ret.grandTotal ?? doc.fyo.pesa(0)).abs();
    const off = paid.sub(right);
    if (off.isZero()) return null;
    const [was, due, by] = [paid, right, off.abs()].map(money);
    const more = off.isPositive();
    return {
      kind: 'charged',
      schemaName,
      invoice,
      words: {
        en: `The till has already paid this return out: ${was.en}. An earlier version of Pacioli had changed the lines of ${invoice} after it had posted. ${due.en} was charged for these goods, discount and tax included, so the customer was paid ${by.en} too ${more ? 'much' : 'little'}. The session can still post: ask your accountant how to record the difference.`,
        vi: `Quầy đã trả ${was.vi} cho phiếu trả này. Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ. Số tiền đã tính cho các mặt hàng này là ${due.vi}, đã gồm chiết khấu và thuế, nên khách được hoàn ${more ? 'thừa' : 'thiếu'} ${by.vi}. Ca vẫn ghi sổ được: hãy hỏi kế toán cách ghi nhận phần chênh lệch.`,
        pl: `Kasa już wypłaciła ten zwrot: ${was.pl}. Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu. Za te towary naliczono ${due.pl}, z rabatem i podatkiem, więc klient dostał o ${by.pl} za ${more ? 'dużo' : 'mało'}. Zmianę kasy nadal można zaksięgować: zapytaj księgowego, jak zapisać różnicę.`,
      },
    };
  }
  if (ret.tillSession)
    return {
      kind: 'charged',
      schemaName,
      invoice,
      words: {
        en: `The till has already paid this return out. An earlier version of Pacioli had changed the lines of ${invoice} after it had posted. ${amount.en} was charged for these goods, before discount and tax. With the discount and the tax on the receipt, that is what the customer should have been paid. If they were paid something else, the session can still post: ask your accountant about the difference.`,
        vi: `Quầy đã trả tiền cho phiếu trả này. Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ. Số tiền đã tính cho các mặt hàng này là ${amount.vi}, trước chiết khấu và thuế. Tính thêm chiết khấu và thuế trên biên lai, đó là số tiền khách phải được hoàn. Nếu khách đã nhận số khác, ca vẫn ghi sổ được: hãy hỏi kế toán về phần chênh lệch.`,
        pl: `Kasa już wypłaciła ten zwrot. Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu. Za te towary naliczono ${amount.pl}, przed rabatem i podatkiem. Po uwzględnieniu rabatu i podatku z paragonu tyle klient powinien był dostać. Jeśli dostał inną kwotę, zmianę kasy nadal można zaksięgować: o różnicę zapytaj księgowego.`,
      },
    };
  // Its refusal says that the owner puts them back.
  const original = await doc.fyo.doc.getDoc(schemaName, invoice);
  if (await getPostingGate(doc.fyo)?.canPutLinesBack?.(original)) return null;
  return {
    kind: 'charged',
    schemaName,
    invoice,
    words: {
      en: `An earlier version of Pacioli changed the lines of ${invoice} after it had posted, and they can't be put back. The price, the discount or the tax of this return can be wrong. ${amount.en} was charged for these goods, before discount and tax. Take the discount and the tax from the invoice as it was issued, and compare the result with the total of this return. If they differ, don't approve it: return all that is left of ${invoice} in one return, then make a new invoice for what is kept, at the price, discount and tax that were charged. If an e-invoice was issued, ask your accountant first.`,
      vi: `Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ, và không khôi phục được. Đơn giá, chiết khấu hoặc thuế trên phiếu trả này có thể sai. Số tiền đã tính cho các mặt hàng này là ${amount.vi}, trước chiết khấu và thuế. Hãy lấy chiết khấu và thuế theo hóa đơn đã phát hành, rồi so kết quả với tổng tiền của phiếu trả này. Nếu khác nhau, đừng duyệt: hãy trả toàn bộ phần còn lại của ${invoice} trong một phiếu, rồi lập hóa đơn mới cho phần hàng được giữ lại, đúng đơn giá, chiết khấu và thuế đã tính. Nếu đã phát hành hóa đơn điện tử, hãy hỏi kế toán trước.`,
      pl: `Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu i nie da się ich przywrócić. Cena, rabat lub podatek w tym zwrocie mogą być złe. Za te towary naliczono ${amount.pl}, przed rabatem i podatkiem. Weź rabat i podatek z faktury w postaci, w jakiej została wystawiona, i porównaj wynik z sumą tego zwrotu. Jeśli się różnią, nie zatwierdzaj go: zwróć wszystko, co zostało z ${invoice}, jednym zwrotem, a potem wystaw nową fakturę na to, co zostaje zatrzymane, z naliczoną wtedy ceną, rabatem i podatkiem. Jeśli wystawiono e-fakturę, najpierw zapytaj księgowego.`,
    },
  };
}

/** `{ returnNote }` for the draft's own page; else nothing. */
export async function withReturnNote(
  doc: Doc
): Promise<{ returnNote?: ReturnNote }> {
  const note = doc.submitted ? null : await returnNote(doc);
  return note ? { returnNote: note } : {};
}
