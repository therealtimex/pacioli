/**
 * Issue 379: a receipt has the same goods at several prices. Some went back, or
 * go back now, that no bill was for, and a debit note is for others, at another
 * price. The books can't tell whether they are the same goods, so the person is
 * asked: on the draft and on the approval's page of the one that comes second.
 * Told by what Month end lists (models/inventory/waitingNotes.ts).
 */
import type { Doc } from 'fyo/model/doc';
import { billedCost, tookSince } from 'models/inventory/tookSince';
import type { Took } from 'models/inventory/tookSince';
import type { OnReceipt } from 'models/inventory/waitingNotes';
import { onReceipt } from 'models/inventory/waitingNotes';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import type { OffBill } from './backBeforeBill';
import { amountIn, joinWords } from './lateBills';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;

/** Of a debit note; `rest`: more went back; `since`: in place of the way out. */
const OF_NOTE = (rest: boolean, since?: HouseholdWords): HouseholdWords => ({
  en: `{units} of {item} went back at {rate} ({back}), and no bill was for them. This debit note is for {noted} at {price}. Look at the price on the supplier’s credit note for this debit note. If there is none, don’t approve this.
If it says {rate}, don’t approve this: have your agent correct the draft.
${
  since?.en ??
  `If {price} is right and it is the same goods, have your agent cancel {back}, post this debit note, and then enter the goods return again: {goes} for this debit note${
    rest ? ', and the rest as it went back' : ''
  }. If the month of {back} is closed, ask your accountant first.`
}
If it is for other goods, you can approve it: it waits until they go back.`,
  vi: `{units} {item} đã trả lại theo giá {rate} ({back}), và chưa có hóa đơn nào cho số hàng đó. Chứng từ này là cho {noted} {item} theo giá {price}. Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp cho chứng từ này. Nếu chưa có, đừng duyệt.
Nếu là {rate}, đừng duyệt: hãy yêu cầu agent sửa bản nháp.
${
  since?.vi ??
  `Nếu {price} là đúng và đó chính là cùng một số hàng, hãy yêu cầu agent hủy {back}, ghi sổ chứng từ này, rồi nhập lại phiếu trả hàng: {goes} cho chứng từ này${
    rest ? ', phần còn lại đúng như đã trả' : ''
  }. Nếu tháng của {back} đã khóa sổ, hãy hỏi kế toán trước.`
}
Nếu là hàng khác, bạn có thể duyệt: chứng từ sẽ chờ đến khi hàng đó được trả lại.`,
  pl: `{item}, {units}: wróciło po {rate} ({back}), a żadna faktura tego nie obejmowała. Ta faktura korygująca dotyczy ilości {noted} po {price}. Sprawdź cenę na korekcie od dostawcy do tej faktury korygującej. Jeśli jej nie ma, nie zatwierdzaj tego.
Jeśli jest tam {rate}, nie zatwierdzaj: poproś agenta o poprawienie szkicu.
${
  since?.pl ??
  `Jeśli {price} jest właściwe i to ten sam towar, poproś agenta o anulowanie {back}, zaksięgowanie tej faktury i ponowne wprowadzenie zwrotu: {goes} do tej faktury${
    rest ? ', a resztę tak, jak wróciła' : ''
  }. Jeśli miesiąc {back} jest zamknięty, najpierw zapytaj księgowego.`
}
Jeśli to inny towar, możesz zatwierdzić: faktura będzie czekać na jego zwrot.`,
});
/**
 * Of a debit note, where the bill's prices leave those goods off it: no bill
 * asked for them, so there is nothing to take off, whatever the price is.
 */
const OF_NOTE_OFF: HouseholdWords = {
  en: `{units} of {item} went back at {rate} ({back}), and no bill was for them. This debit note is for {noted} at {price}. Look at the supplier’s credit note for this debit note. If there is none, don’t approve this.
If it is for the same goods, don’t approve this: by its prices {bill} doesn’t have them. Ask the supplier which bill the credit note belongs to, and show your accountant both.
If it is for other goods, you can approve it: it waits until they go back.`,
  vi: `{units} {item} đã trả lại theo giá {rate} ({back}), và chưa có hóa đơn nào cho số hàng đó. Chứng từ này là cho {noted} {item} theo giá {price}. Hãy xem hóa đơn điều chỉnh giảm của nhà cung cấp cho chứng từ này. Nếu chưa có, đừng duyệt.
Nếu đó chính là cùng một số hàng, đừng duyệt: theo đơn giá thì {bill} không có số hàng đó. Hãy hỏi nhà cung cấp hóa đơn điều chỉnh giảm này thuộc hóa đơn nào, rồi cho kế toán xem cả hai.
Nếu là hàng khác, bạn có thể duyệt: chứng từ sẽ chờ đến khi hàng đó được trả lại.`,
  pl: `{item}, {units}: wróciło po {rate} ({back}), a żadna faktura tego nie obejmowała. Ta faktura korygująca dotyczy ilości {noted} po {price}. Sprawdź korektę od dostawcy do tej faktury korygującej. Jeśli jej nie ma, nie zatwierdzaj tego.
Jeśli dotyczy tego samego towaru, nie zatwierdzaj: według cen nie ma go na {bill}. Zapytaj dostawcę, do której faktury należy ta korekta, i pokaż księgowemu obie.
Jeśli to inny towar, możesz zatwierdzić: faktura będzie czekać na jego zwrot.`,
};
/**
 * In place of the way out when goods left the stock after that goods return:
 * their cost counted on it (issue 380). `more`: than the documents named.
 */
const SINCE = (more: boolean): HouseholdWords => ({
  en: `If {price} is right and it is the same goods, don’t approve this yet. {back} has to be cancelled and entered again, and goods of {item} left the stock after it (${
    listOf(more).en
  }).
Look at those before anything is cancelled. If there are many, or one has an invoice, or a month is closed, cancel nothing yet: ask your accountant whether the difference matters. It is {most} at most, in the stock and the cost of goods sold. Otherwise, follow the repair steps.`,
  vi: `Nếu {price} là đúng và đó chính là cùng một số hàng, đừng vội duyệt chứng từ này. Cần hủy {back} và nhập lại, nhưng sau phiếu đó {item} còn được xuất kho (${
    listOf(more).vi
  }).
Hãy xem các chứng từ này trước khi hủy bất kỳ chứng từ nào. Nếu có nhiều, hoặc có chứng từ đã lập hóa đơn, hoặc có tháng đã khóa sổ, thì chưa hủy gì cả: hãy hỏi kế toán xem khoản chênh lệch có đáng kể không. Khoản đó nhiều nhất là {most}, ở giá trị tồn kho và giá vốn. Nếu không thuộc các trường hợp này, hãy làm theo các bước sửa.`,
  pl: `Jeśli {price} jest właściwe i to ten sam towar, jeszcze nie zatwierdzaj. Trzeba anulować {back} i wprowadzić go ponownie, a towar {item} wychodził potem jeszcze z magazynu (${
    listOf(more).pl
  }).
Sprawdź te dokumenty, zanim cokolwiek anulujesz. Jeśli jest ich dużo, do któregoś wystawiono fakturę albo któryś miesiąc jest zamknięty, nie anuluj jeszcze niczego: zapytaj księgowego, czy różnica ma znaczenie. To najwyżej {most} w wartości zapasu i w koszcie własnym sprzedaży. W pozostałych przypadkach wykonaj kroki naprawy.`,
});
const listOf = (more: boolean): HouseholdWords => ({
  en: `{names}${more ? ' and {more} more' : ''}`,
  vi: `{names}${more ? ' và {more} chứng từ khác' : ''}`,
  pl: `{names}${more ? ' i jeszcze {more}' : ''}`,
});
/** One after the other; `rest`: more went back than the debit note is for. */
const STEPS = (more: boolean, rest: boolean): HouseholdWords[] => [
  {
    en: `Have your agent cancel ${
      listOf(more).en
    }, the last one entered first.`,
    vi: `Yêu cầu agent hủy ${
      listOf(more).vi
    }, chứng từ nhập sau cùng thì hủy trước.`,
    pl: `Poproś agenta o anulowanie: ${
      listOf(more).pl
    }, zaczynając od wprowadzonego jako ostatni.`,
  },
  {
    en: 'Have it cancel {back}.',
    vi: 'Yêu cầu agent hủy {back}.',
    pl: 'Poproś o anulowanie {back}.',
  },
  {
    en: 'Approve this debit note, and have it posted.',
    vi: 'Duyệt chứng từ này và yêu cầu ghi sổ.',
    pl: 'Zatwierdź tę fakturę korygującą i poproś o jej zaksięgowanie.',
  },
  {
    en: `Have the goods return entered again, on the day that {back} had: {goes} for this debit note${
      rest ? ', and the rest as it went back' : ''
    }.`,
    vi: `Yêu cầu nhập lại phiếu trả hàng, đúng ngày của {back}: {goes} cho chứng từ này${
      rest ? ', phần còn lại đúng như đã trả' : ''
    }.`,
    pl: `Poproś o ponowne wprowadzenie zwrotu towaru z datą {back}: {goes} do tej faktury${
      rest ? ', a resztę tak, jak wróciła' : ''
    }.`,
  },
  {
    en: 'Have the documents from step 1 entered again, in the old order, each on its old date.',
    vi: 'Yêu cầu nhập lại các chứng từ ở bước 1, theo thứ tự cũ, đúng ngày cũ của từng chứng từ.',
    pl: 'Poproś o ponowne wprowadzenie dokumentów z kroku 1 w dawnej kolejności, każdy z jego dawną datą.',
  },
];
/** Named in the words; the others are counted. */
const NAMED = 3;
/** Of a goods return; `rest`: it has more than the debit note is for. */
const OF_BACK = (rest: boolean): HouseholdWords => ({
  en: `No bill was for {units} of {item} at {rate}. Debit note {note}, for {noted} at {price}, still waits for its goods.
Are they the same goods? Then don’t approve this return: have your agent enter the goods return of {note} instead.${
    rest
      ? ' {rest} more went back? Then a goods return of their own for these.'
      : ''
  }
If they are other goods, you can approve this return.`,
  vi: `Chưa có hóa đơn nào cho {units} {item} theo giá {rate}. Chứng từ trả lại hàng mua {note}, cho {noted} {item} theo giá {price}, vẫn đang chờ hàng được trả lại.
Nếu đó chính là cùng một số hàng, đừng duyệt phiếu này: hãy yêu cầu agent nhập phiếu trả lại hàng của {note}.${
    rest
      ? ' Nếu còn {rest} khác đã trả lại, nhập một phiếu trả hàng riêng cho số đó.'
      : ''
  }
Nếu là hàng khác, bạn có thể duyệt phiếu này.`,
  pl: `{item}, {units} po {rate}: żadna faktura tego nie obejmowała. Faktura korygująca {note}, na ilość {noted} po {price}, nadal czeka na zwrot swojego towaru.
Czy to ten sam towar? Wtedy nie zatwierdzaj tego zwrotu: poproś agenta o wprowadzenie zwrotu do {note}.${
    rest ? ' Wróciło jeszcze {rest}? Wtedy osobny zwrot na tę resztę.' : ''
  }
Jeśli to inny towar, możesz zatwierdzić ten zwrot.`,
});
/** At the end of the way out, while the other one is a draft. */
const REST_AGAIN: HouseholdWords = {
  en: '\nIf more went back than the debit note is for, have the rest entered again as it went back.',
  vi: '\nNếu số hàng đã trả lại nhiều hơn số trên chứng từ trả lại hàng mua, hãy yêu cầu nhập lại phần còn lại đúng như đã trả.',
  pl: '\nJeśli wróciło więcej, niż obejmuje faktura korygująca, poproś o ponowne wprowadzenie reszty tak, jak wróciła.',
};
const NO_REST: HouseholdWords = { en: '', vi: '', pl: '' };
/** Of a debit note, while such a goods return is a draft: one of them is wrong. */
const OF_NOTE_DRAFT = (rest: HouseholdWords): HouseholdWords => ({
  en: `A goods return of {units} of {item} at {rate} is drafted and not posted yet ({back}), and no bill was for them. This debit note is for {noted} at {price}. Are they the same goods? Then only one of the two is right. Look at the price on the supplier’s credit note.
If it says {rate}, don’t approve this debit note: have your agent correct it. You can approve {back}.
If it says {price}, reject {back} and have your agent discard it. Approve this debit note. After it is posted, have its goods return entered, on the day the goods went back.${rest.en}
Did you approve {back} already? Then your agent asks you about it once more, so that you can reject it.
If they are other goods, you can approve both: this debit note waits until its own goods go back.`,
  vi: `Có một phiếu trả hàng nháp, chưa ghi sổ, cho {units} {item} theo giá {rate} ({back}), và chưa có hóa đơn nào cho số hàng đó. Chứng từ này là cho {noted} {item} theo giá {price}. Đó có phải là cùng một số hàng không? Nếu phải, chỉ một trong hai chứng từ là đúng. Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp.
Nếu là {rate}, đừng duyệt chứng từ này: hãy yêu cầu agent sửa nó. Bạn có thể duyệt {back}.
Nếu là {price}, hãy từ chối {back} và yêu cầu agent bỏ bản nháp đó. Duyệt chứng từ này. Sau khi đã ghi sổ, yêu cầu nhập phiếu trả hàng của chứng từ này, đúng ngày hàng được trả lại.${rest.vi}
Bạn đã duyệt {back} rồi? Khi đó agent sẽ hỏi lại bạn một lần nữa về chứng từ này để bạn từ chối.
Nếu là hàng khác, bạn có thể duyệt cả hai: chứng từ này sẽ chờ đến khi hàng của nó được trả lại.`,
  pl: `Jest szkic zwrotu towaru {item}, {units} po {rate} ({back}), jeszcze niezaksięgowany, a żadna faktura tego nie obejmowała. Ta faktura korygująca dotyczy ilości {noted} po {price}. Czy to ten sam towar? Wtedy właściwy jest tylko jeden z tych dokumentów. Sprawdź cenę na korekcie od dostawcy.
Jeśli jest tam {rate}, nie zatwierdzaj tej faktury korygującej: poproś agenta o jej poprawienie. {back} można zatwierdzić.
Jeśli jest tam {price}, odrzuć {back} i poproś agenta o usunięcie tego szkicu. Zatwierdź tę fakturę korygującą. Po jej zaksięgowaniu poproś o wprowadzenie zwrotu do niej, z dniem, w którym towar wrócił.${rest.pl}
{back} jest już zatwierdzone? Wtedy agent zapyta o nie jeszcze raz, aby można było je odrzucić.
Jeśli to inny towar, możesz zatwierdzić oba: ta faktura będzie czekać na zwrot swojego towaru.`,
});
/** Of a goods return, while such a debit note is a draft. */
const OF_BACK_DRAFT = (rest: HouseholdWords): HouseholdWords => ({
  en: `No bill was for {units} of {item} at {rate}. Debit note {note}, for {noted} at {price}, is drafted and not posted yet. Are they the same goods? Then only one of the two is right. Look at the price on the supplier’s credit note.
If it says {price}, don’t approve this return: have your agent discard it. Approve {note}, if you haven’t yet. After it is posted, have its goods return entered, on the day the goods went back.${rest.en}
If it says {rate}, don’t approve {note}: have your agent correct it. You can approve this return.
Did you approve {note} already? Then your agent asks you about it once more, so that you can reject it.
If they are other goods, you can approve both.`,
  vi: `Chưa có hóa đơn nào cho {units} {item} theo giá {rate}. Chứng từ trả lại hàng mua {note}, cho {noted} {item} theo giá {price}, đang là bản nháp, chưa ghi sổ. Đó có phải là cùng một số hàng không? Nếu phải, chỉ một trong hai chứng từ là đúng. Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp.
Nếu là {price}, đừng duyệt phiếu này: hãy yêu cầu agent bỏ bản nháp. Duyệt {note}, nếu bạn chưa duyệt. Sau khi đã ghi sổ, yêu cầu nhập phiếu trả hàng của {note}, đúng ngày hàng được trả lại.${rest.vi}
Nếu là {rate}, đừng duyệt {note}: hãy yêu cầu agent sửa chứng từ đó. Bạn có thể duyệt phiếu này.
Bạn đã duyệt {note} rồi? Khi đó agent sẽ hỏi lại bạn một lần nữa về chứng từ này để bạn từ chối.
Nếu là hàng khác, bạn có thể duyệt cả hai.`,
  pl: `{item}, {units} po {rate}: żadna faktura tego nie obejmowała. Faktura korygująca {note}, na ilość {noted} po {price}, jest szkicem i nie jest jeszcze zaksięgowana. Czy to ten sam towar? Wtedy właściwy jest tylko jeden z tych dokumentów. Sprawdź cenę na korekcie od dostawcy.
Jeśli jest tam {price}, nie zatwierdzaj tego zwrotu: poproś agenta o usunięcie szkicu. Zatwierdź {note}, jeśli jeszcze nie jest zatwierdzona. Po jej zaksięgowaniu poproś o wprowadzenie zwrotu do niej, z dniem, w którym towar wrócił.${rest.pl}
Jeśli jest tam {rate}, nie zatwierdzaj {note}: poproś agenta o jej poprawienie. Ten zwrot można zatwierdzić.
{note} jest już zatwierdzone? Wtedy agent zapyta o nie jeszcze raz, aby można było je odrzucić.
Jeśli to inny towar, możesz zatwierdzić oba.`,
});
/** The same, short: it stands above the decision. */
const ABOVE_NOTE: HouseholdWords = {
  en: 'Goods at another price went back already ({names}). Check the price on the supplier’s credit note before you approve. If it is for the same goods, don’t approve this yet.',
  vi: 'Hàng theo giá khác đã được trả lại ({names}). Hãy xem giá trên hóa đơn điều chỉnh giảm của nhà cung cấp trước khi duyệt. Nếu đó chính là cùng một số hàng, đừng vội duyệt chứng từ này.',
  pl: 'Towar po innej cenie już wrócił ({names}). Przed zatwierdzeniem sprawdź cenę na korekcie od dostawcy. Jeśli to ten sam towar, jeszcze nie zatwierdzaj.',
};
const ABOVE_NOTE_OFF: HouseholdWords = {
  en: 'Goods at another price went back already ({names}). If the supplier’s credit note is for the same goods, don’t approve this.',
  vi: 'Hàng theo giá khác đã được trả lại ({names}). Nếu hóa đơn điều chỉnh giảm của nhà cung cấp là cho chính số hàng đó, đừng duyệt chứng từ này.',
  pl: 'Towar po innej cenie już wrócił ({names}). Jeśli korekta od dostawcy dotyczy tego samego towaru, nie zatwierdzaj.',
};
const ABOVE_BACK: HouseholdWords = {
  en: 'A debit note for goods at another price still waits for its goods ({names}). If they are the same goods, don’t approve this return.',
  vi: 'Một chứng từ trả lại hàng mua theo giá khác vẫn đang chờ hàng được trả lại ({names}). Nếu đó chính là cùng một số hàng, đừng duyệt phiếu này.',
  pl: 'Faktura korygująca na towar po innej cenie nadal czeka na jego zwrot ({names}). Jeśli to ten sam towar, nie zatwierdzaj tego zwrotu.',
};

const ABOVE_NOTE_DRAFT: HouseholdWords = {
  en: 'A goods return at another price is drafted ({names}). If it is for the same goods, only one of the two is right. Read what to do before you approve.',
  vi: 'Có một phiếu trả hàng nháp theo giá khác ({names}). Nếu đó chính là cùng một số hàng, chỉ một trong hai chứng từ là đúng. Hãy đọc cách xử lý trước khi duyệt.',
  pl: 'Jest szkic zwrotu towaru po innej cenie ({names}). Jeśli to ten sam towar, właściwy jest tylko jeden z tych dokumentów. Przed zatwierdzeniem przeczytaj, co zrobić.',
};
const ABOVE_BACK_DRAFT: HouseholdWords = {
  en: 'A debit note for goods at another price is drafted ({names}). If it is for the same goods, only one of the two is right. Read what to do before you approve.',
  vi: 'Có một chứng từ trả lại hàng mua nháp theo giá khác ({names}). Nếu đó chính là cùng một số hàng, chỉ một trong hai chứng từ là đúng. Hãy đọc cách xử lý trước khi duyệt.',
  pl: 'Jest szkic faktury korygującej na towar po innej cenie ({names}). Jeśli to ten sam towar, właściwy jest tylko jeden z tych dokumentów. Przed zatwierdzeniem przeczytaj, co zrobić.',
};

/** Units of a posted goods return, by item and batch, that are asked about. */
export interface NamedBack {
  name: string;
  goods: string;
  units: number;
}

export interface OtherGoodsBack {
  receipt: string;
  /** Goods returns, or debit notes, that the words name. */
  names: string[];
  /** Of a debit note: posted goods that the words are about. */
  named: NamedBack[];
  /** Those of them that aren't posted yet. */
  drafts: string[];
  /** Those of them that the debit note's bill leaves off by its prices. */
  offBill: string[];
  words: HouseholdWords;
  /** To stand above the decision. */
  above: HouseholdWords;
  /** Of a debit note: what took the same goods after such a return. */
  since: Took['documents'];
  /** With `since`: how to put it right, one after the other. */
  steps: HouseholdWords[];
}

const near = (n: number) => Math.round(n * 1e6) / 1e6;
type Its = { key: string; units: number };
/** `units`, less what waits at one of those keys. */
const less = (units: number, list: Its[], such: (key: string) => boolean) => {
  let left = units;
  for (const x of list) {
    const n = such(x.key) ? Math.min(left, x.units) : 0;
    x.units = near(x.units - n);
    left = near(left - n);
  }
  return left;
};

/** The goods receipt of a debit note's bill, or of a goods return. */
export interface ReceiptOf {
  receipt: string;
  on: OnReceipt;
}

/** For a draft; read once for all that is asked about it. */
export async function receiptOf(doc: Doc): Promise<ReceiptOf | null> {
  if (doc.submitted || doc.cancelled || !doc.returnAgainst) return null;
  const { fyo, schemaName } = doc;
  const isNote = schemaName === PurchaseInvoice;
  // One for a debit note has the note's own goods.
  if (!isNote && (schemaName !== PurchaseReceipt || doc.backReference))
    return null;
  const receipt = isNote
    ? await fyo.getValue(
        PurchaseInvoice,
        String(doc.returnAgainst),
        'backReference'
      )
    : doc.returnAgainst;
  const on = receipt ? await onReceipt(fyo, String(receipt)) : null;
  return on && { receipt: String(receipt), on };
}

/**
 * `off` is for a debit note only (goodsBackAsks.ts): the goods that its bill
 * leaves off by its prices, by item and batch. If only some of a goods return's
 * units are among them, it has no way out for the others either.
 */
export async function otherGoodsBack(
  doc: Doc,
  its?: ReceiptOf | null,
  off?: OffBill | null
): Promise<OtherGoodsBack | null> {
  const of = its === undefined ? await receiptOf(doc) : its;
  if (!of) return null;
  const { receipt } = of;
  // What is counted off below is counted off here only: `its` is read again.
  const own = <T extends object>(xs: T[]) => xs.map((x) => ({ ...x }));
  const on: OnReceipt = {
    ...of.on,
    notes: own(of.on.notes),
    backs: own(of.on.backs),
    free: own(of.on.free),
  };
  const { fyo } = doc;
  const isNote = doc.schemaName === PurchaseInvoice;
  const rate = isNote ? Number(doc.exchangeRate) || 1 : 1;
  const mine = new Map<string, Its & { item: string }>();
  for (const l of (doc.items ?? []) as Doc[]) {
    const units = Math.abs(Number(l.quantity ?? 0));
    const item = String(l.item);
    const price = ((l.rate as Money | null)?.float ?? 0) * rate;
    const from = isNote ? undefined : String(receipt);
    const key = on.keyOf(item, String(l.batch ?? ''), price, units, from);
    if (!key) continue;
    const had = mine.get(key)?.units ?? 0;
    mine.set(key, { key, item, units: near(had + units) });
  }
  // Digits written out: pesa can't read 2.9e-7, what is left of nothing.
  const money = (n: number) => amountIn(fyo, fyo.pesa(n.toFixed(6)));
  const drafted = isNote
    ? []
    : on.drafts.notes.map((d) => ({ ...d, units: waitsFor(on, d) }));
  const said = [...mine.values()].flatMap((l) =>
    (isNote ? forNote(on, l) : forBack(on, l, drafted)).map((x) => ({
      item: l.item,
      goods: goodsIn(l.key),
      ...x,
    }))
  );
  if (!said.length) return null;
  const namesOf = (its: typeof said) => [...new Set(its.map((x) => x.name))];
  const names = namesOf(said);
  const drafts = namesOf(said.filter((x) => x.isDraft));
  const isOff = (x: typeof said[number]) =>
    !x.isDraft && !!off?.goods.has(x.goods);
  const offBill = namesOf(said.filter(isOff));
  // These have a way out; the others don't.
  const open = said.filter((x) => !isOff(x));
  const posted = namesOf(open.filter((x) => !x.isDraft));
  const unitsOf = (of: Doc | null) =>
    ((of?.items ?? []) as Doc[]).reduce(
      (a, l) => near(a + Math.abs(Number(l.quantity ?? 0))),
      0
    );
  // How many went back, or go back now, in all: to be entered again.
  const all = new Map<string, number>();
  for (const name of names)
    all.set(
      name,
      unitsOf(isNote ? await fyo.doc.getDoc(PurchaseReceipt, name) : doc)
    );
  const waits = said.reduce((a, x) => a + (x.isDraft ? 0 : x.noted), 0);
  const restOf = ({ name, units, noted }: typeof said[number]) =>
    near((all.get(name) ?? 0) - (isNote ? Math.min(units, noted) : waits));
  const {
    lines,
    documents: since,
    steps,
  } = isNote
    ? await sinceThen(doc, open, money, (x) => restOf(x) > 0)
    : { lines: [], documents: [], steps: [] };
  return {
    receipt,
    names,
    named: said
      .filter((x) => isNote && !x.isDraft)
      .map(({ name, goods, units }) => ({ name, goods, units })),
    drafts,
    offBill,
    since,
    steps,
    above: joinWords(
      (
        [
          [offBill, ABOVE_NOTE_OFF],
          [posted, isNote ? ABOVE_NOTE : ABOVE_BACK],
          [drafts, isNote ? ABOVE_NOTE_DRAFT : ABOVE_BACK_DRAFT],
        ] as [string[], HouseholdWords][]
      )
        .filter(([its]) => its.length)
        .map(([its, w]) => fillReturnWords(w, { names: its.join(', ') }))
    ),
    words: byLine(
      said.map(({ item, name, units, at, noted, price, isDraft }, i) => {
        const rest = restOf(said[i]);
        const posted = isNote
          ? OF_NOTE(rest > 0, lines[open.indexOf(said[i])])
          : OF_BACK(rest > 0);
        // This one's own rest: the other one, a draft, isn't in `waits`.
        const isMore = (all.get(name) ?? 0) > Math.min(units, noted);
        const drafted = (isNote ? OF_NOTE_DRAFT : OF_BACK_DRAFT)(
          isMore ? REST_AGAIN : NO_REST
        );
        const words = isDraft ? drafted : isOff(said[i]) ? OF_NOTE_OFF : posted;
        return fillReturnWords(words, {
          item,
          goes: String(Math.min(units, noted)),
          rest: String(rest),
          units: String(units),
          noted: String(noted),
          rate: money(at),
          price: money(price),
          bill: off?.bill ?? '',
          ...(isNote ? { back: name } : { note: name }),
        });
      })
    ),
  };
}

interface Found {
  name: string;
  units: number;
  at: number;
  noted: number;
  price: number;
  /** Not posted yet. */
  isDraft: boolean;
}
type Said = Found & { item: string; goods: string };
/** What took the goods after those goods returns: by line of `said`, and all. */
async function sinceThen(
  { fyo, returnAgainst }: Doc,
  said: Said[],
  money: (n: number) => HouseholdWords,
  hasRest: (x: Said) => boolean
) {
  const took = await tookSince(fyo, said);
  const bill = String(returnAgainst);
  const lines: (HouseholdWords | undefined)[] = [];
  const all = new Map<string, Took['documents'][number]>();
  let count = 0;
  for (const { item, name, units, noted, at, price } of said) {
    const its = took(name, item);
    if (!its) {
      lines.push(undefined);
      continue;
    }
    const cost = await billedCost(fyo, bill, item, price);
    const most = money(Math.min(units, noted) * Math.abs(cost - at));
    const back = { item, back: name, most };
    lines.push(fillReturnWords(SINCE(its.count > NAMED), named(its, back)));
    for (const d of its.documents) all.set(`${d.schemaName}:${d.name}`, d);
    count = Math.max(count, its.count);
  }
  const documents = [...all.values()];
  if (!documents.length) return { lines, documents, steps: [] };
  // Of one item and price, all of its returns together.
  const goes = new Map<string, { units: number; noted: number }>();
  for (const x of said) {
    const key = `${x.item}\u0000${x.price}`;
    const units = near((goes.get(key)?.units ?? 0) + x.units);
    goes.set(key, { units, noted: x.noted });
  }
  const list = { count: Math.max(count, documents.length), documents };
  const steps = STEPS(list.count > NAMED, said.some(hasRest)).map((w) =>
    fillReturnWords(
      w,
      named(list, {
        back: [...new Set(said.map((x) => x.name))].join(', '),
        goes: String(
          [...goes.values()].reduce(
            (a, g) => near(a + Math.min(g.units, g.noted)),
            0
          )
        ),
      })
    )
  );
  return { lines, documents, steps };
}
const named = <T>({ count, documents }: Took, of: T) => ({
  ...of,
  names: documents
    .slice(0, NAMED)
    .map((d) => d.name)
    .join(', '),
  more: String(count - NAMED),
});

/** One question after the other, each on lines of its own. */
const byLine = (xs: HouseholdWords[]): HouseholdWords => {
  const its = (lang: 'en' | 'vi' | 'pl') => xs.map((x) => x[lang]).join('\n');
  return { en: its('en'), vi: its('vi'), pl: its('pl') };
};

const goodsIn = (key: string) => key.slice(0, key.lastIndexOf('\u0000'));
const priceIn = (key: string) =>
  Number(key.slice(key.lastIndexOf('\u0000') + 1));
const isOther = (key: string) => (k: string) =>
  k !== key && goodsIn(k) === goodsIn(key);

/** How many of a debit note's units then wait for goods at their own price. */
function waitsFor(on: OnReceipt, { key, units }: Its) {
  const isIts = (k: string) => k === key;
  const left = less(less(units, on.backs, isIts), on.free, isIts);
  // As before: those had a bill, so the note can be for them.
  return less(left, on.backs, isOther(key));
}

/** Went back, or are drafted to, at another price than this debit note's. */
function forNote(on: OnReceipt, its: Its): Found[] {
  const { key } = its;
  const noted = waitsFor(on, its);
  if (!(noted > 0)) return [];
  const open = new Map(on.open);
  const drafted = on.drafts.backs.map((d) => {
    const units = Math.min(d.units, open.get(d.key) ?? 0);
    open.set(d.key, near((open.get(d.key) ?? 0) - units));
    return { ...d, units, isDraft: true };
  });
  return [...on.free.map((f) => ({ ...f, isDraft: false })), ...drafted]
    .filter((f) => f.units > 0 && isOther(key)(f.key))
    .map((f) => ({
      name: f.name,
      units: f.units,
      at: priceIn(f.key),
      noted,
      price: priceIn(key),
      isDraft: f.isDraft,
    }));
}

/** Debit notes that wait, or will, for goods at another price than these. */
function forBack(
  on: OnReceipt,
  { key, units }: Its,
  notes: OnReceipt['drafts']['notes']
): Found[] {
  const left = less(units, on.notes, (k) => k === key);
  const none = Math.min(left, on.open.get(key) ?? 0);
  if (!(none > 0)) return [];
  return [
    ...on.notes.map((n) => ({ ...n, isDraft: false })),
    ...notes.map((n) => ({ ...n, isDraft: true })),
  ]
    .filter((n) => n.units > 0 && isOther(key)(n.key))
    .map((n) => ({
      name: n.name,
      units: none,
      at: priceIn(key),
      noted: n.units,
      price: priceIn(n.key),
      isDraft: n.isDraft,
    }));
}
