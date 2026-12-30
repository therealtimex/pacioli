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
}
const SALE: Words = {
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
};
const PURCHASE: Words = {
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
};
/** Changing the draft alone leaves the order as it is. */
const ORDER: HouseholdWords = {
  en: 'The order still has them: have it amended too, or closed if nothing more is to come. Otherwise they are drafted again next time.',
  vi: 'Đơn hàng vẫn còn số hàng đó: hãy cho sửa cả đơn hàng, hoặc đóng đơn hàng nếu không còn gì để giao nhận. Nếu không, lần sau chúng lại được đưa vào bản nháp.',
  pl: 'Zamówienie nadal je zawiera: zleć też jego zmianę albo zamknięcie, jeśli nic więcej nie ma być dostarczone. Inaczej następnym razem znów trafią do szkicu.',
};
const LANGS = ['en', 'vi', 'pl'] as const;

const joined = (...parts: HouseholdWords[]): HouseholdWords => {
  const of = (l: typeof LANGS[number]) => parts.map((p) => p[l]).join(' ');
  return { en: of('en'), vi: of('vi'), pl: of('pl') };
};
const isOfOrder = (doc: Doc, item: string) =>
  ((doc.items ?? []) as Doc[]).some((l) => l.item === item && l.orderItem);

function wordsOf(doc: Doc, u: CreditedUnits) {
  const words = doc.schemaName === ModelNameEnum.Shipment ? SALE : PURCHASE;
  const rest = Number((u.units - u.asked).toFixed(6));
  const fill = (w: HouseholdWords) =>
    fillReturnWords(w, {
      item: u.item,
      notes: u.notes.join(', '),
      credited: numberIn(u.credited),
      units: numberIn(u.units),
      rest: numberIn(rest),
    });
  const fact = fill(words.fact);
  return {
    rest,
    fact,
    words: joined(
      fact,
      fill(rest > 0 ? words.fewer : words.none),
      ...(isOfOrder(doc, u.item) ? [ORDER] : []),
      fill(words.same),
      ...(u.isMoved ? [fill(words.back)] : [])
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
  const isMoved = open.some((u) => u.isMoved);
  return {
    creditedUnits: {
      goods: its.goods.map(({ item, units, credited, rest, notes }) => ({
        ...{ item, units, credited, notes },
        unitsIfForGoods: rest,
        ...apart.get(item),
      })),
      ask: `Ask the Human before this is approved, unless they answered it for this draft already: ${its.goods
        .map((g) => g.fact.en)
        .join(' ')} Was that for goods that ${
        isSale ? 'the customer no longer gets' : 'never came'
      }? Then set this draft to unitsIfForGoods with update_draft_stock_document, or discard it when that is 0${
        isApart
          ? '. Take them off the lines with `credited` in `lines`; where none has it, ask the Human which line'
          : ''
      }${
        its.goods.some((g) => isOfOrder(doc, g.item))
          ? ', and have the order amended or closed: it still offers them'
          : ''
      }. Did it only lower the price, or ${
        isSale ? 'are they to be sent all the same' : 'did all of them come'
      }${
        isMoved
          ? isSale
            ? ', or were the credited ones sent earlier and come back'
            : ', or did the debited ones come earlier and go back'
          : ''
      }? Then the draft is right. The books don't say which`,
    },
  };
}
