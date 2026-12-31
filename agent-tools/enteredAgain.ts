/**
 * Issue 380: a goods return entered after others of the goods were sold. Those
 * sales keep a cost that counted on something else, so an amount can stay on
 * goods received, not yet invoiced, and the stock can be off until the rest is
 * sold. Its draft and approval say so, and the page of a cancel says before it
 * what entering the return again needs. Read live, for display only.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  leftAfterReturns,
  withEntries,
} from 'models/inventory/openAfterReturns';
import type { LeftOpen } from 'models/inventory/openAfterReturns';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import { billedCost, tookSince } from 'models/inventory/tookSince';
import type { Took } from 'models/inventory/tookSince';
import { creditFirst } from 'models/inventory/creditFirst';
import { firstDayAgain } from 'models/inventory/stockReturn';
import type { ValuedEntry } from 'models/inventory/valuation';
import {
  dayToEnterAgain,
  pendingStockEntriesOf,
  valuedEntries,
} from 'models/inventory/valuation';
import { waitingNotes } from 'models/inventory/waitingNotes';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { storedCalendarDate } from 'utils/dates';
import { quantityText } from 'models/inventory/quantities';
import { cancelWords } from './backBeforeBill';
import { amountIn, dayWords, joinWords } from './lateBills';
import { dateToISO, moneyToString } from './money';
import type { StaysView } from './viewTypes';

const EVERY_DAY = '9999-12-31';
const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;

/** `isHigh`: a credit is left on the account, so the cost is too high. */
const LEFT = (isHigh: boolean, isAlone: boolean): HouseholdWords => ({
  en: `After this return, {amount} is left on account {account}${
    isAlone
      ? ''
      : `, and the cost is too ${isHigh ? 'high' : 'low'} by the same amount`
  }. Have your accountant book it on {date}: debit {debit}, credit {credit}. Put the number of the goods receipt, {receipt}, in the entry's description: Month end then knows it is done, and names the amount until then.`,
  vi: `Sau phiếu trả hàng này, tài khoản {account} còn {amount}${
    isAlone ? '' : `, và chi phí ${isHigh ? 'cao hơn' : 'thấp hơn'} đúng số đó`
  }. Hãy nhờ kế toán ghi vào ngày {date}: Nợ {debit}, Có {credit}. Hãy ghi số phiếu nhập kho {receipt} vào diễn giải của bút toán, để trang Khóa sổ cuối kỳ biết là đã xử lý; trang đó sẽ nhắc cho đến khi đã ghi.`,
  pl: `Po tym zwrocie na koncie {account} zostaje {amount}${
    isAlone
      ? ''
      : `, a koszt jest o tyle samo za ${isHigh ? 'wysoki' : 'niski'}`
  }. Poproś księgowego o zaksięgowanie z datą {date}: Wn {debit}, Ma {credit}. Wpisz w opisie księgowania numer przyjęcia towaru {receipt}: strona „Zamknięcie miesiąca” pozna po nim, że to załatwione, a do tego czasu przypomina o tej kwocie.`,
});
/** With a value on goods that aren't there too (worthAlone.ts). */
const BOTH: HouseholdWords = {
  en: 'Do both on the same day and on the same cost account, this entry and the receipt and issue: one alone leaves the cost wrong.',
  vi: 'Hãy làm cả hai trong cùng một ngày và với cùng một tài khoản chi phí, bút toán này và việc nhập kho rồi xuất kho: chỉ làm một thì chi phí sẽ sai.',
  pl: 'Zrób jedno i drugie tego samego dnia i na tym samym koncie kosztów, to księgowanie oraz przyjęcie i wydanie: samo jedno zostawia błędny koszt.',
};
/** Goods that were used too have their cost on the account of that use. */
const COST: HouseholdWords = {
  en: 'the account that has the cost of the goods',
  vi: 'tài khoản đã ghi giá vốn của số hàng đó',
  pl: 'konto, na którym jest koszt tego towaru',
};
const ABOVE_LEFT: HouseholdWords = {
  en: '{amount} is left on account {account} after this return. Read what your accountant has to book.',
  vi: 'Sau phiếu trả hàng này, tài khoản {account} còn {amount}. Hãy đọc bút toán kế toán cần ghi.',
  pl: 'Po tym zwrocie na koncie {account} zostaje {amount}. Przeczytaj, co ma zaksięgować księgowy.',
};
const UNTIL_SOLD: HouseholdWords = {
  en: 'Until the rest of {item} is sold, its value in stock can be too high or too low by up to {amount}, and the cost of goods sold the other way round. If your fiscal year ends before that, show this to your accountant.',
  vi: 'Cho đến khi bán hết số {item} còn lại, giá trị tồn kho có thể cao hơn hoặc thấp hơn tối đa {amount}, và giá vốn lệch ngược lại. Nếu năm tài chính kết thúc trước đó, hãy cho kế toán của bạn xem.',
  pl: 'Dopóki reszta towaru {item} nie zostanie sprzedana, jego wartość w magazynie może być za wysoka lub za niska o najwyżej {amount}, a koszt sprzedanych towarów odwrotnie. Jeśli rok obrotowy skończy się wcześniej, pokaż to księgowemu.',
};

const QUESTION: HouseholdWords = {
  en: "Did the goods go back, and are the goods and the price on this return right? Then don't cancel it.",
  vi: 'Hàng đã được trả lại, và hàng hóa cùng đơn giá trên phiếu này đều đúng? Vậy thì đừng hủy phiếu này.',
  pl: 'Czy towar wrócił do dostawcy, a towar i cena na tym zwrocie są właściwe? Wtedy go nie anuluj.',
};
/** Issue 485: billed goods can be sent back again only for a debit note. */
const CREDIT: HouseholdWords = {
  en: "Check which units on this return the supplier billed. To enter the return again, you'll need a debit note for the billed units. If the supplier hasn't credited all those units or you're unsure, don't cancel the return. Ask your accountant first.",
  vi: 'Hãy kiểm tra xem nhà cung cấp đã lập hóa đơn cho phần hàng nào trên phiếu trả hàng này. Để lập lại phiếu, bạn cần chứng từ trả lại hàng mua cho phần hàng đã có hóa đơn. Nếu nhà cung cấp chưa điều chỉnh giảm cho toàn bộ phần hàng đó hoặc bạn chưa chắc chắn, đừng hủy phiếu. Hãy hỏi kế toán trước.',
  pl: 'Sprawdź, które sztuki z tego zwrotu dostawca ujął na fakturze. Do ponownego wprowadzenia zwrotu potrzebna będzie faktura korygująca za te sztuki. Jeśli dostawca nie objął korektą wszystkich tych sztuk lub masz wątpliwości, nie anuluj zwrotu. Najpierw zapytaj księgowego.',
};
const WAITS: HouseholdWords = {
  en: 'Debit note {note} waits for goods at another price. If they are the goods of this return, this is the one to cancel: Month end has the steps.',
  vi: 'Chứng từ trả lại hàng mua {note} đang chờ hàng theo giá khác. Nếu đó chính là số hàng trên phiếu này, đây đúng là phiếu cần hủy: trang Khóa sổ cuối kỳ có các bước.',
  pl: 'Faktura korygująca {note} czeka na towar po innej cenie. Jeśli to towar z tego zwrotu, właśnie ten zwrot trzeba anulować: kroki są na stronie „Zamknięcie miesiąca”.',
};
const SINCE = (isMany: boolean): HouseholdWords => ({
  en: `The same goods left the stock after it: {names}${
    isMany ? ' and more' : ''
  } ({count} in all). If you cancel this return and enter it again, up to {most} can end in the wrong place.`,
  vi: `Sau phiếu này, cùng loại hàng đã xuất kho: {names}${
    isMany ? ' và các chứng từ khác' : ''
  } (tổng cộng {count}). Nếu bạn hủy phiếu này rồi nhập lại, tối đa {most} có thể nằm sai chỗ.`,
  pl: `Po nim ten sam towar wychodził z magazynu: {names}${
    isMany ? ' i inne' : ''
  } (razem {count}). Jeśli anulujesz ten zwrot i wprowadzisz go ponownie, w złym miejscu może zostać najwyżej {most}.`,
});
const AGAIN: HouseholdWords = {
  en: 'As the books are now, it can be entered again with the date {day}. Do that before more of these goods leave the stock. The approval of the new return says what stays.',
  vi: 'Theo sổ hiện nay, có thể nhập lại phiếu này với ngày {day}. Hãy nhập lại trước khi xuất thêm loại hàng này. Trang duyệt của phiếu mới sẽ cho biết số còn lại.',
  pl: 'Według obecnych ksiąg można go wprowadzić ponownie z datą {day}. Zrób to, zanim wyjdzie więcej tego towaru. Strona zatwierdzenia nowego zwrotu powie, co zostaje.',
};
const NO_DAY: HouseholdWords = {
  en: "Cancel nothing yet. As the books are now, Pacioli found no day on which it can be entered again without a value left on goods that aren't there, unless those documents are cancelled first and entered again after it. If they can't be, ask your accountant.",
  vi: 'Khoan hủy bất cứ chứng từ nào. Theo sổ hiện nay, Pacioli không tìm được ngày nào để nhập lại phiếu này mà không để lại giá trị của hàng không còn trong kho, trừ khi hủy các chứng từ đó trước rồi nhập lại sau phiếu này. Nếu không hủy được, hãy hỏi kế toán của bạn.',
  pl: 'Na razie niczego nie anuluj. Według obecnych ksiąg Pacioli nie znalazło daty, z którą można go wprowadzić ponownie bez pozostawienia wartości towaru, którego nie ma, chyba że tamte dokumenty zostaną najpierw anulowane, a potem wprowadzone po nim. Jeśli to niemożliwe, zapytaj księgowego.',
};
/** After `WAITS`: this one's goods are entered at the note's price instead. */
const NOTES_OWN: HouseholdWords = {
  en: "Don't enter this return again afterwards, but the one for the debit note, before more of these goods leave the stock.",
  vi: 'Sau đó đừng nhập lại phiếu này mà hãy nhập phiếu trả hàng của chứng từ trả lại hàng mua đó, trước khi xuất thêm loại hàng này.',
  pl: 'Potem nie wprowadzaj ponownie tego zwrotu, tylko zwrot do faktury korygującej, zanim wyjdzie więcej tego towaru.',
};
const ABOVE_CANCEL: HouseholdWords = {
  en: 'If these goods did go back and the return is right, don’t cancel it: entering it again can leave up to {most} in the wrong place.',
  vi: 'Nếu số hàng này đã được trả lại và phiếu đúng, đừng hủy: nhập lại có thể để tối đa {most} nằm sai chỗ.',
  pl: 'Jeśli ten towar wrócił do dostawcy i zwrot jest właściwy, nie anuluj go: po ponownym wprowadzeniu najwyżej {most} może zostać w złym miejscu.',
};

const linesOf = (doc: Doc) =>
  ((doc.items ?? []) as Doc[]).map((l) => ({
    item: String(l.item),
    location: String(l.location ?? ''),
    units: Math.abs(Number(l.quantity ?? 0)),
  }));
const day = (doc: Doc) => storedCalendarDate(doc.date as Date | string) ?? '';

/** What a goods return's draft leaves on goods received, not yet invoiced. */
async function leftOnAccount(doc: Doc, aloneFrom?: string) {
  const { fyo } = doc;
  const account = receivedNotBilledAccount(fyo);
  if (!account) return null;
  let all: LeftOpen[];
  try {
    all = await leftAfterReturns(fyo, EVERY_DAY, { draft: doc });
  } catch (error) {
    // Posting refuses it, and says why: nothing stays after it.
    if (!(error instanceof ValidationError)) throw error;
    return null;
  }
  const its = all.filter((x) => x.receipt === doc.returnAgainst);
  const [open] = await withEntries(fyo, EVERY_DAY, its);
  if (!open) return null;
  const amount = amountIn(fyo, open.amount.abs());
  const isHigh = open.amount.isNegative();
  const cost = await costOf(doc);
  const label = { en: account, vi: account, pl: account };
  const words = {
    amount,
    account,
    receipt: open.receipt,
    // Both on one day, and from that day on the other one helps.
    date: dayWords(aloneFrom ?? day(doc)),
    debit: isHigh ? label : cost,
    credit: isHigh ? cost : label,
  };
  return {
    stays: {
      kind: 'account' as const,
      amount: moneyToString(open.amount),
      words: aloneFrom
        ? joinWords([fillReturnWords(LEFT(isHigh, true), words), BOTH])
        : fillReturnWords(LEFT(isHigh, false), words),
    },
    above: fillReturnWords(ABOVE_LEFT, words),
  };
}

/** The account of the goods' cost, when they were only sold. */
export async function costOf(
  doc: Doc,
  /** "account 632" instead of its name alone. */
  isNamed = false
): Promise<HouseholdWords> {
  const { fyo } = doc;
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  const items = [...new Set(linesOf(doc).map((l) => l.item))];
  const all = await valuedEntries(fyo, EVERY_DAY, items);
  // Moved to another warehouse, they aren't used.
  const isMoved = (e: ValuedEntry) =>
    all.some(
      (x) =>
        x.quantity > 0 &&
        x.item === e.item &&
        x.referenceType === e.referenceType &&
        x.referenceName === e.referenceName
    );
  const wentOut = all.filter(
    (e) => e.quantity < 0 && e.referenceType !== PurchaseReceipt && !isMoved(e)
  );
  const isSold = wentOut.every((e) => e.referenceType === 'Shipment');
  if (!cost || !isSold) return COST;
  return isNamed
    ? { en: `account ${cost}`, vi: `tài khoản ${cost}`, pl: `konto ${cost}` }
    : { en: cost, vi: cost, pl: cost };
}

type Row = Record<string, string | number | null>;
const DISCOUNT = ['discountAmount', 'discountPercent'];
const LINE_DISCOUNT = ['itemDiscountAmount', 'itemDiscountPercent'];

/**
 * What a unit of an item cost, each time it came in: with the VAT that can't be
 * deducted and without the discount as far as its receipt is billed, else at
 * the receipt's price.
 */
async function costsEach(
  fyo: Fyo,
  item: string,
  entries: ValuedEntry[]
): Promise<number[]> {
  const { Shipment } = ModelNameEnum;
  const cameIn = entries.filter((e) => e.quantity > 0);
  const out = cameIn
    .filter(
      (e) =>
        ![PurchaseReceipt, Shipment].includes(e.referenceType as ModelNameEnum)
    )
    .map((e) => e.value.float / e.quantity);
  const receipts = [
    ...new Set(
      cameIn
        .filter((e) => e.referenceType === PurchaseReceipt)
        .map((e) => e.referenceName)
    ),
  ];
  if (!receipts.length) return out;
  const rows = async (table: string, fields: string[], filters: object) =>
    (await fyo.db.getAllRaw(table, {
      fields,
      filters: filters as never,
    })) as Row[];
  const live = { submitted: true, cancelled: false };
  const came = await rows(
    'PurchaseReceiptItem',
    ['parent', 'quantity', 'rate'],
    {
      parent: ['in', receipts],
      item,
    }
  );
  const from = await rows(PurchaseReceipt, ['name', 'backReference'], {
    name: ['in', receipts],
  });
  const fields = [
    'name',
    'backReference',
    'returnAgainst',
    'vatPostedTo',
    'exchangeRate',
    ...DISCOUNT,
  ];
  const made = from.flatMap((r) => (r.backReference ? [r.backReference] : []));
  const bills = [
    ...(await rows(PurchaseInvoice, fields, {
      ...live,
      backReference: ['in', receipts],
    })),
    ...(made.length
      ? await rows(PurchaseInvoice, fields, { ...live, name: ['in', made] })
      : []),
  ].filter((b) => !b.returnAgainst);
  const billed = bills.length
    ? await rows(
        ModelNameEnum.PurchaseInvoiceItem,
        ['parent', 'quantity', 'rate', 'tax', ...LINE_DISCOUNT],
        {
          parent: ['in', bills.map((b) => b.name)],
          item,
        }
      )
    : [];
  // Lines with the same price, tax and discount cost the same: one is read.
  const known = new Map<string, number>();
  const costOn = async (b: Row, its: Row[], price: number) => {
    const has = (row: Row, names: string[]) =>
      names.some((n) => Number(row[n]));
    const isOff = has(b, DISCOUNT) || its.some((l) => has(l, LINE_DISCOUNT));
    if (b.vatPostedTo !== 'Cost' && !isOff) return price;
    const taxes = [...new Set(its.map((l) => l.tax))].sort();
    const key = JSON.stringify([price, isOff ? b.name : taxes]);
    const cost =
      known.get(key) ?? (await billedCost(fyo, String(b.name), item, price));
    known.set(key, cost);
    return cost;
  };
  const seen = new Set<string>();
  for (const { parent, rate } of came) {
    const key = `${String(parent)}\u0000${Number(rate)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const price = Number(rate);
    const invoice = from.find((r) => r.name === parent)?.backReference;
    let open = came
      .filter((c) => c.parent === parent && Number(c.rate) === price)
      .reduce((a, c) => a + Number(c.quantity), 0);
    for (const b of bills) {
      if (b.backReference !== parent && b.name !== invoice) continue;
      const fx = Number(b.exchangeRate ?? 1) || 1;
      const its = billed.filter(
        (l) =>
          l.parent === b.name &&
          Math.abs(Number(l.rate) * fx - price) * Math.abs(Number(l.quantity)) <
            1
      );
      const units = its.reduce((a, l) => a + Number(l.quantity), 0);
      if (!(units > 0)) continue;
      open -= units;
      out.push(await costOn(b, its, price));
    }
    if (open > 1e-6) out.push(price);
  }
  return out;
}

/**
 * The most that the value of an item in stock can be off by: no more than the
 * units that go back times how far its costs are apart, and no more than from
 * what is there to all of it at one of those costs.
 */
async function mostOff(doc: Doc, item: string, isDraft: boolean) {
  const { fyo } = doc;
  const lines = linesOf(doc).filter((l) => l.item === item);
  const places = new Set(lines.map((l) => l.location));
  const entries = await valuedEntries(fyo, EVERY_DAY, [item]);
  const each = await costsEach(fyo, item, entries);
  if (!each.length) return { units: 0, most: 0, byUnits: 0 };
  const [low, high] = [Math.min(...each), Math.max(...each)];
  const here = [
    ...entries,
    ...(isDraft ? await pendingStockEntriesOf(doc) : []),
  ].filter((e) => e.item === item && places.has(e.location));
  const units = here.reduce((a, e) => a + e.quantity, 0);
  const value = here.reduce((a, e) => a + e.value.float, 0);
  const goes = lines.reduce((a, l) => a + l.units, 0);
  const most = Math.min(
    goes * (high - low),
    Math.max(Math.abs(value - units * low), Math.abs(units * high - value))
  );
  return { units, most: Math.max(0, most), byUnits: goes * (high - low) };
}

/** Whether its receipt's goods went back before, on a return cancelled since. */
async function isEnteredAgain(doc: Doc): Promise<boolean> {
  const rows = (await doc.fyo.db.getAllRaw(PurchaseReceipt, {
    fields: ['name'],
    filters: {
      returnAgainst: String(doc.returnAgainst),
      submitted: true,
      cancelled: true,
    },
  })) as { name: string }[];
  return rows.length > 0;
}

/** What the page of a goods return's draft says of it. */
export async function enteredAgainNotes(
  doc: Doc,
  /** The day the goods really left, when the return has a later date. */
  leftOn?: string,
  /** A value stays on goods that aren't there too, from that day on. */
  aloneFrom?: string
): Promise<{ stays: StaysView[]; above: HouseholdWords[] }> {
  const stays: StaysView[] = [];
  const above: HouseholdWords[] = [];
  const isIts =
    doc.schemaName === PurchaseReceipt &&
    doc.returnAgainst &&
    !doc.submitted &&
    !doc.cancelled;
  if (!isIts) return { stays, above };
  const { fyo } = doc;
  const left = await leftOnAccount(doc, aloneFrom);
  if (left) {
    stays.push(left.stays);
    above.push(left.above);
  }
  if (!leftOn && !(await isEnteredAgain(doc))) return { stays, above };
  for (const item of new Set(linesOf(doc).map((l) => l.item))) {
    const { units, most } = await mostOff(doc, item, true);
    const amount = fyo.pesa(quantityText(most)).round();
    if (units <= 1e-9 || !(Number(amount) >= 1)) continue;
    const off = fyo.pesa(amount);
    stays.push({
      kind: 'untilSold',
      item,
      amount: moneyToString(off),
      words: fillReturnWords(UNTIL_SOLD, { item, amount: amountIn(fyo, off) }),
    });
  }
  return { stays, above };
}

/** The question first, then what it needs, each on a line of its own. */
const onLines = (xs: HouseholdWords[]): HouseholdWords => ({
  en: xs.map((x) => x.en).join('\n'),
  vi: xs.map((x) => x.vi).join('\n'),
  pl: xs.map((x) => x.pl).join('\n'),
});
/** So many documents are named. */
const NAMED = 5;

/** Of a posted goods return whose cancel is asked for. */
export async function cancelBackNote(doc: Doc) {
  if (
    doc.schemaName !== PurchaseReceipt ||
    !doc.returnAgainst ||
    !doc.submitted ||
    doc.cancelled
  )
    return null;
  const { fyo } = doc;
  const name = String(doc.name);
  const items = [...new Set(linesOf(doc).map((l) => l.item))];
  const waits = (await waitingNotes(fyo, EVERY_DAY)).notes.filter((n) =>
    n.others.some((o) => o.name === name && !o.isSame)
  );
  const words = [
    waits.length
      ? fillReturnWords(WAITS, { note: waits.map((n) => n.name).join(', ') })
      : QUESTION,
  ];
  // Also while a debit note waits: it is for goods at another price, so it
  // can't tell that these units are credited.
  const credit = await creditFirst(fyo, [
    { schemaName: PurchaseReceipt, name },
  ]);
  if (credit) words.push(CREDIT);
  const took = await tookSince(
    fyo,
    items.map((item) => ({ name, item }))
  );
  const all = new Map<string, Took['documents'][number]>();
  let count = 0;
  let sum = 0;
  for (const item of items) {
    const its = took(name, item);
    if (!its) continue;
    count = Math.max(count, its.count);
    for (const d of its.documents) all.set(`${d.schemaName}:${d.name}`, d);
    sum += (await mostOff(doc, item, false)).byUnits;
  }
  const since = [...all.values()];
  const most: Money = fyo.pesa(fyo.pesa(quantityText(sum)).round());
  let above: HouseholdWords | null = null;
  if (since.length && !most.isZero()) {
    count = Math.max(count, since.length);
    const its = { count: String(count), most: amountIn(fyo, most) };
    words.push(
      fillReturnWords(SINCE(count > NAMED), {
        ...its,
        names: since
          .slice(0, NAMED)
          .map((d) => d.name)
          .join(', '),
      })
    );
    const on = waits.length
      ? null
      : await dayToEnterAgain(doc, await firstDayAgain(doc));
    if (waits.length) words.push(NOTES_OWN);
    else if (!on) words.push(NO_DAY);
    // Billed goods can't, as the books are now: only for a debit note.
    else if (!credit) words.push(fillReturnWords(AGAIN, { day: dayWords(on) }));
    if (!waits.length) above = fillReturnWords(ABOVE_CANCEL, its);
  }
  words.push(...(await cancelWords(doc)));
  return {
    kind: 'cancel' as const,
    source: { schemaName: PurchaseReceipt, name: String(doc.returnAgainst) },
    goods: [],
    returns: [{ name, date: dateToISO(doc.date as Date) ?? '' }],
    ...(since.length ? { since } : {}),
    words: onLines(words),
    // Beside the buttons: this one first.
    ...(credit || above
      ? {
          above: joinWords([
            ...(credit ? [CREDIT] : []),
            ...(above ? [above] : []),
          ]),
        }
      : {}),
  };
}
