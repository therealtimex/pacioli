/**
 * Pacioli (issue 472): a draft shipment or goods receipt with units that a
 * credit or debit note took off (models/inventory/creditedUnits.ts). It asks,
 * and says what each answer means for the draft: the note may be for goods
 * that don't move any more, or for the price only. It refuses nothing. On an
 * approval it is read anew, display only: neither hashed nor signed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { creditedLines } from 'models/inventory/creditedLines';
import type { CreditedLines } from 'models/inventory/creditedLines';
import { creditedUnits } from 'models/inventory/creditedUnits';
import type { CreditedUnits } from 'models/inventory/creditedUnits';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { numberIn } from './leavesOut';
import type { CreditedBeforeSentView } from './viewTypes';

interface Words {
  fact: HouseholdWords;
  /** If the note was for goods: some of the draft is left, or nothing. */
  fewer: HouseholdWords;
  none: HouseholdWords;
  same: HouseholdWords;
  /** Where some moved already. */
  back: HouseholdWords;
  /** The same, and some of those came back already. */
  isBack: Record<'fact' | 'fewer' | 'none', HouseholdWords>;
  /** `same` then: neither the note nor what went back says what moves now. */
  sameThen: HouseholdWords;
}
const SALE: Words = {
  sameThen: {
    en: 'If the credit note only reduced the price or you’re sending replacements, check how many units you’re sending now. Include only those units on this shipment.',
    vi: 'Nếu chứng từ chỉ điều chỉnh giảm giá hoặc bạn giao hàng bù, hãy kiểm tra số lượng hàng thực giao lần này. Chỉ ghi số lượng đó trên phiếu xuất kho này.',
    pl: 'Jeśli korekta tylko obniżyła cenę lub wysyłasz towar na wymianę, sprawdź, ile towaru wysyłasz teraz. Na tym wydaniu uwzględnij tylko tę ilość.',
  },
  fact: {
    en: '{credited} {item} were credited ({notes}).',
    vi: 'Hóa đơn điều chỉnh giảm {notes}: đã trừ {credited} {item}.',
    pl: 'Faktura korygująca {notes}: odjęto {credited} {item}.',
  },
  fewer: {
    en: 'If the customer gets that many fewer, {rest} belong on this shipment, not {units}: reject this and have it changed.',
    vi: 'Nếu khách nhận ít đi đúng số đó, phiếu xuất kho này chỉ xuất {rest}, không phải {units}: hãy từ chối và cho sửa lại.',
    pl: 'Jeśli klient dostaje o tyle mniej, na tym wydaniu powinno być {rest}, a nie {units}: odrzuć i zleć zmianę.',
  },
  none: {
    en: 'If the customer gets that many fewer, none belong on this shipment: reject this and have it changed or discarded.',
    vi: 'Nếu khách nhận ít đi đúng số đó, phiếu xuất kho này không còn gì để xuất của mặt hàng này: hãy từ chối và cho sửa hoặc hủy bản nháp.',
    pl: 'Jeśli klient dostaje o tyle mniej, na tym wydaniu nie powinno być tego towaru: odrzuć i zleć zmianę albo usunięcie szkicu.',
  },
  same: {
    en: 'If the credit only lowered the price, or the goods are to be sent all the same, {units} is right.',
    vi: 'Nếu chỉ giảm giá, hoặc vẫn giao số hàng đó, thì {units} là đúng.',
    pl: 'Jeśli korekta tylko obniżyła cenę albo towar ma być mimo to wysłany, {units} jest poprawne.',
  },
  back: {
    en: 'Or were the credited ones sent earlier, and do they come back? Then {units} is right too.',
    vi: 'Hoặc số hàng bị trừ đã giao trước đó và sẽ được trả lại? Khi đó {units} cũng đúng.',
    pl: 'A może odjęty towar wysłano już wcześniej i wróci? Wtedy {units} też jest poprawne.',
  },
  isBack: {
    fact: {
      en: 'The customer already returned {back} ({returns}).',
      vi: 'Khách đã trả lại {back} ({returns}).',
      pl: 'Ilość zwrócona przez klienta wynosi {back} ({returns}).',
    },
    fewer: {
      en: 'If the credit note covers all of them and you won’t send replacements, reject this draft and have the quantity changed from {units} to {left}.',
      vi: 'Nếu toàn bộ số này đã được ghi giảm trên chứng từ trả lại hàng bán và bạn sẽ không giao bù, hãy từ chối bản nháp này và yêu cầu sửa số lượng từ {units} thành {left}.',
      pl: 'Jeśli korekta obejmuje cały ten zwrot i nie wyślesz towaru na wymianę, odrzuć szkic i zleć zmianę ilości z {units} na {left}.',
    },
    none: {
      en: 'If the credit note covers all of them and you won’t send replacements, none belong on this shipment: reject this and have it changed or discarded.',
      vi: 'Nếu toàn bộ số này đã được ghi giảm trên chứng từ trả lại hàng bán và bạn sẽ không giao bù, phiếu xuất kho này không còn gì để xuất của mặt hàng này: hãy từ chối và cho sửa hoặc hủy bản nháp.',
      pl: 'Jeśli korekta obejmuje cały ten zwrot i nie wyślesz towaru na wymianę, na tym wydaniu nie powinno być tego towaru: odrzuć i zleć zmianę albo usunięcie szkicu.',
    },
  },
};
const PURCHASE: Words = {
  sameThen: {
    en: 'If the debit note only reduced the price, check how many units have arrived and haven’t yet been recorded. Include only those units on this receipt.',
    vi: 'Nếu chứng từ chỉ điều chỉnh giảm giá, hãy kiểm tra số lượng hàng đã về nhưng chưa ghi nhận. Chỉ ghi số lượng đó trên phiếu nhập kho này.',
    pl: 'Jeśli korekta tylko obniżyła cenę, sprawdź, ile towaru już dostarczono, ale jeszcze nie przyjęto do ewidencji. Na tym przyjęciu uwzględnij tylko tę ilość.',
  },
  fact: {
    en: '{credited} {item} were debited ({notes}).',
    vi: SALE.fact.vi,
    pl: SALE.fact.pl,
  },
  fewer: {
    en: 'If that many fewer came, {rest} belong on this goods receipt, not {units}: reject this and have it changed.',
    vi: 'Nếu hàng về ít đi đúng số đó, phiếu nhập kho này chỉ nhập {rest}, không phải {units}: hãy từ chối và cho sửa lại.',
    pl: 'Jeśli przyszło o tyle mniej, na tym przyjęciu powinno być {rest}, a nie {units}: odrzuć i zleć zmianę.',
  },
  none: {
    en: 'If that many fewer came, none belong on this goods receipt: reject this and have it changed or discarded.',
    vi: 'Nếu hàng về ít đi đúng số đó, phiếu nhập kho này không còn gì để nhập của mặt hàng này: hãy từ chối và cho sửa hoặc hủy bản nháp.',
    pl: 'Jeśli przyszło o tyle mniej, na tym przyjęciu nie powinno być tego towaru: odrzuć i zleć zmianę albo usunięcie szkicu.',
  },
  same: {
    en: 'If the debit note only lowered the price, or all {units} came, {units} is right.',
    vi: 'Nếu chỉ giảm giá, hoặc cả {units} đã về, thì {units} là đúng.',
    pl: 'Jeśli korekta tylko obniżyła cenę albo przyszło wszystkie {units}, {units} jest poprawne.',
  },
  back: {
    en: 'Or did the debited ones come earlier, and do they go back? Then {units} is right too.',
    vi: 'Hoặc số hàng bị trừ đã về trước đó và sẽ được trả lại? Khi đó {units} cũng đúng.',
    pl: 'A może odjęty towar przyszedł już wcześniej i wraca do dostawcy? Wtedy {units} też jest poprawne.',
  },
  isBack: {
    fact: {
      en: 'You already returned {back} to the supplier ({returns}).',
      vi: 'Bạn đã trả lại nhà cung cấp {back} ({returns}).',
      pl: 'Ilość zwrócona dostawcy wynosi {back} ({returns}).',
    },
    fewer: {
      en: 'If the debit note covers all of them and the supplier won’t replace them, reject this draft and have the quantity changed from {units} to {left}.',
      vi: 'Nếu toàn bộ số này đã được ghi giảm trên chứng từ trả lại hàng mua và nhà cung cấp sẽ không giao bù, hãy từ chối bản nháp này và yêu cầu sửa số lượng từ {units} thành {left}.',
      pl: 'Jeśli korekta obejmuje cały ten zwrot i dostawca nie wymieni towaru, odrzuć szkic i zleć zmianę ilości z {units} na {left}.',
    },
    none: {
      en: 'If the debit note covers all of them and the supplier won’t replace them, none belong on this goods receipt: reject this and have it changed or discarded.',
      vi: 'Nếu toàn bộ số này đã được ghi giảm trên chứng từ trả lại hàng mua và nhà cung cấp sẽ không giao bù, phiếu nhập kho này không còn gì để nhập của mặt hàng này: hãy từ chối và cho sửa hoặc hủy bản nháp.',
      pl: 'Jeśli korekta obejmuje cały ten zwrot i dostawca nie wymieni towaru, na tym przyjęciu nie powinno być tego towaru: odrzuć i zleć zmianę albo usunięcie szkicu.',
    },
  },
};
/** Changing the draft alone leaves the order as it is. */
const ORDER: HouseholdWords = {
  en: 'The order still has them: have it amended too, or closed if nothing more is to come. Otherwise they are drafted again next time.',
  vi: 'Đơn hàng vẫn còn số hàng đó: hãy cho sửa cả đơn hàng, hoặc đóng đơn hàng nếu không còn gì để giao nhận. Nếu không, lần sau chúng lại được đưa vào bản nháp.',
  pl: 'Zamówienie nadal je zawiera: zleć też jego zmianę albo zamknięcie, jeśli nic więcej nie ma być dostarczone. Inaczej następnym razem znów trafią do szkicu.',
};
/**
 * Lowered before the note, so it can have been for the same units, or for some:
 * no number can be named, and the order may need no change.
 */
const LOWERED: HouseholdWords = {
  en: 'Before the note was issued, the order quantity had already been reduced by {lowered}. Check which units that reduction covered. Don’t subtract those units again from the order or the draft.',
  vi: 'Trước khi lập chứng từ điều chỉnh, số lượng trên đơn hàng đã giảm {lowered}. Hãy kiểm tra xem lần giảm đó áp dụng cho những đơn vị hàng nào. Đừng trừ những đơn vị đó lần nữa trên đơn hàng hoặc bản nháp.',
  pl: 'Przed wystawieniem korekty zmniejszono już ilość na zamówieniu o {lowered}. Sprawdź, których sztuk dotyczyło to zmniejszenie. Nie odejmuj ich ponownie ani w zamówieniu, ani w wersji roboczej.',
};
const COUNT: HouseholdWords = {
  en: 'Count how many units are still due before you approve or change this draft.',
  vi: 'Trước khi duyệt hoặc sửa bản nháp này, hãy đếm xem còn bao nhiêu hàng phải giao hoặc nhận.',
  pl: 'Zanim zatwierdzisz lub zmienisz ten szkic, policz, ile towaru pozostało do dostarczenia lub odbioru.',
};
/** Where not as many came back as are asked about: no number can be named. */
const CHECK: HouseholdWords = {
  en: 'Check which returns the notes cover and how many units are still due before approving.',
  vi: 'Trước khi duyệt, hãy kiểm tra các chứng từ ghi giảm áp dụng cho những lần trả hàng nào và còn bao nhiêu hàng phải giao hoặc nhận.',
  pl: 'Przed zatwierdzeniem sprawdź, których zwrotów dotyczą korekty i ile towaru pozostało do dostarczenia lub odbioru.',
};
const LANGS = ['en', 'vi', 'pl'] as const;

const joined = (...parts: HouseholdWords[]): HouseholdWords => {
  const of = (l: typeof LANGS[number]) => parts.map((p) => p[l]).join(' ');
  return { en: of('en'), vi: of('vi'), pl: of('pl') };
};
const isOfOrder = (doc: Doc, item: string) =>
  ((doc.items ?? []) as Doc[]).some((l) => l.item === item && l.orderItem);

/**
 * The draft without those that came back already. Null where their number isn't
 * the one that is asked about: some of either are others.
 */
const withoutBack = (u: CreditedUnits) =>
  u.back.units === u.asked ? Number((u.units - u.asked).toFixed(6)) : null;

function wordsOf(doc: Doc, u: CreditedUnits) {
  const words = doc.schemaName === ModelNameEnum.Shipment ? SALE : PURCHASE;
  const rest = Number((u.units - u.asked).toFixed(6));
  const left = withoutBack(u);
  const isBack = u.back.units > 0;
  const fill = (w: HouseholdWords) =>
    fillReturnWords(w, {
      item: u.item,
      notes: u.notes.join(', '),
      credited: numberIn(u.credited),
      units: numberIn(u.units),
      rest: numberIn(rest),
      back: numberIn(u.back.units),
      returns: u.back.returns.join(', '),
      left: numberIn(left ?? 0),
      lowered: numberIn(u.loweredBefore),
    });
  const fact = fill(words.fact);
  if (u.loweredBefore > 0)
    return {
      ...{ rest, fact },
      words: joined(
        fact,
        ...(isBack ? [fill(words.isBack.fact)] : []),
        fill(LOWERED),
        COUNT
      ),
    };
  return {
    rest,
    fact,
    words: joined(
      fact,
      ...(isBack
        ? [
            fill(words.isBack.fact),
            left === null ? CHECK : fill(words.isBack[left ? 'fewer' : 'none']),
          ]
        : []),
      fill(rest > 0 ? words.fewer : words.none),
      ...(isOfOrder(doc, u.item) ? [ORDER] : []),
      fill(isBack ? words.sameThen : words.same),
      ...(u.isMoved && !isBack ? [fill(words.back)] : [])
    ),
  };
}

/** For the agent: the lines, where an item has several that differ. */
export function apartOf(of: CreditedLines) {
  // Lines that only their price tells apart needn't be asked about for a sale.
  const { lines, isKnown } = of.isKnown ? of : of.loose ?? of;
  const [first] = lines;
  const isApart = lines.some(
    (l) =>
      l.rate !== first.rate ||
      l.batch !== first.batch ||
      l.costCenter !== first.costCenter ||
      l.project !== first.project
  );
  if (!isApart) return {};
  return {
    lines: lines.map(({ line, units, credited, ...l }, i) => ({
      ...{ line, units, rate: String(of.lines[i].rate) },
      ...(l.batch ? { batch: l.batch } : {}),
      ...(l.costCenter ? { costCenter: l.costCenter } : {}),
      ...(l.project ? { project: l.project } : {}),
      ...(isKnown ? { credited } : {}),
    })),
  };
}

/** Which came back already, where some did. */
export const backOf = (u?: CreditedUnits) =>
  u && u.back.units > 0 ? { back: u.back.units, returns: u.back.returns } : {};

/** On an approval: what may not have to move. Null for nothing to ask. */
export async function creditedBeforeSentNote(
  doc: Doc
): Promise<CreditedBeforeSentView | null> {
  const goods = await creditedUnits(doc);
  if (!goods.length) return null;
  return {
    of: doc.schemaName as CreditedBeforeSentView['of'],
    goods: goods.map((u) => ({
      item: u.item,
      units: u.units,
      credited: u.credited,
      notes: u.notes,
      ...(u.back.units > 0 ? { returns: u.back.returns } : {}),
      ...wordsOf(doc, u),
    })),
  };
}

/** For the answer of request_approval: a draft that is to be posted. */
export async function withCreditedBeforeSent(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
) {
  const { schemaName, name } = approval;
  const isStock =
    schemaName === ModelNameEnum.Shipment ||
    schemaName === ModelNameEnum.PurchaseReceipt;
  if (!isStock) return {};
  if (!(await fyo.db.exists(schemaName, name))) return {};
  const doc = await fyo.doc.getDoc(schemaName, name);
  // Posted, its units would count twice; a cancel is of a posted one.
  return doc.submitted ? {} : creditedField(doc);
}

/** For the answers to the agent, which asks before the approval. */
export async function creditedField(doc: Doc) {
  const its = await creditedBeforeSentNote(doc);
  if (!its) return {};
  const isSale = its.of === 'Shipment';
  // Of an order's draft too: which lines the units would come off.
  const apart = new Map<string, ReturnType<typeof apartOf>>();
  const open = await creditedUnits(doc);
  for (const u of open) apart.set(u.item, apartOf(await creditedLines(doc, u)));
  const isApart = [...apart.values()].some((a) => a.lines);
  const isMoved = open.some((u) => u.isMoved && !u.back.units);
  const amended = (item: string) =>
    isOfOrder(doc, item)
      ? ', and have the order amended or closed: it still offers them'
      : '';
  const backs = open
    .filter((u) => u.back.units > 0)
    .map((u) => {
      const left = withoutBack(u);
      const fact = `${u.back.units} ${u.item} ${
        isSale ? 'came back' : 'went back'
      } already (${u.back.returns.join(', ')})`;
      const covers = isSale
        ? "the notes cover all of them and they won't be sent again"
        : "the notes cover all of them and the supplier won't replace them";
      if (left === null)
        return `${fact}: ask which returns the notes cover and how many are still ${
          isSale ? 'to be sent' : 'to come'
        }, and set the draft to that${amended(u.item)}`;
      return `${fact}: if ${covers}, ${
        left
          ? `set the draft to ${left}`
          : 'take them off the draft, or discard it when nothing is left'
      }${amended(u.item)}`;
    });
  // Asked first: a yes to it stands against what the other answers say.
  const due = isSale ? 'to be sent' : 'to come';
  const lowered = open
    .filter((u) => u.loweredBefore > 0)
    .map((u) => {
      const is = `The order was already reduced by ${u.loweredBefore} ${
        u.item
      } before the ${u.notes.length > 1 ? 'last note' : 'note'}`;
      const count = `ask how many are still ${due}, set the draft to that, and have the order amended to match`;
      return u.loweredBefore >= u.credited
        ? `${is}. Ask this first: was that for the same units? If for all of them, leave the draft's ${u.item} and the order as they are, whatever the other answers are. If for some, ${count}.`
        : `${is}, which is fewer than were ${
            isSale ? 'credited' : 'debited'
          }. Ask this first: was that for some of the same units? Then neither the draft nor unitsIfForGoods has to be right: ${count}.`;
    });
  return {
    creditedUnits: {
      goods: its.goods.map(({ item, units, credited, rest, notes }) => ({
        ...{ item, units, credited, notes },
        unitsIfForGoods: rest,
        ...backOf(open.find((u) => u.item === item)),
        ...apart.get(item),
      })),
      ask: `Ask the Human before this is approved, unless they answered it for this draft already: ${its.goods
        .map((g) => g.fact.en)
        .join(' ')}${lowered.map((x) => ` ${x}`).join('')}${
        backs.length
          ? ` ${backs.join('. ')}. If the notes are for other units: was that`
          : lowered.length
          ? ' If it was for other units: was the note'
          : ' Was that'
      } for goods that ${
        isSale ? 'the customer no longer gets' : 'never came'
      }? Then set this draft to unitsIfForGoods with update_draft_stock_document, or discard it when that is 0${
        isApart
          ? '. Take them off the lines with `credited` in `lines`; where none has it, ask the Human which line'
          : ''
      }${
        its.goods.some((g) => isOfOrder(doc, g.item))
          ? ', and have the order amended or closed: it still offers them'
          : ''
      }. ${
        backs.length
          ? isSale
            ? 'Did it only lower the price, or are replacements sent? Then ask how many units are sent now, and set the draft to that.'
            : "Did it only lower the price? Then ask how many units have arrived and aren't recorded yet, and set the draft to that."
          : `Did it only lower the price, or ${
              isSale
                ? 'are they to be sent all the same'
                : 'did all of them come'
            }${
              isMoved
                ? isSale
                  ? ', or were the credited ones sent earlier and come back'
                  : ', or did the debited ones come earlier and go back'
                : ''
            }? Then the draft is right.`
      } The books don't say which`,
    },
  };
}
