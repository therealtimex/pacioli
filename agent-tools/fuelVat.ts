/**
 * Pacioli (issue 462): fuel on a sale in Vietnam from 1 January 2027. No VAT
 * was declared on it up to 31/12/2026 (VAT-KKKNT-OUT); since then it has 10 %
 * again. What normally counts is the day the goods pass to the buyer, usually
 * the day of delivery, also for an invoice made later (Decree 254/2026 Art.
 * 9(1)). An invoice issued before that is for their accountant.
 * Pacioli can't tell which goods are fuel, and other goods are rightly on
 * VAT-KKKNT-OUT, so it asks (`vatNotDeclaredNote`), on the draft's answer, the
 * approval, the batch and the draft's page, about a line of a sale dated after
 * the last day:
 *
 * - on "no VAT declared", unless a posted shipment shows that all of it left
 *   by the last day. After `toldThrough` only when the item has VAT by now;
 * - without a tax, or not subject to VAT, copied from an order or a quote,
 *   when the item has VAT by now;
 * - with VAT, though the goods left by the last day, when the books show the
 *   item with no VAT declared before.
 *
 * A sale dated by the last day is right as it is, unless a posted shipment
 * shows that goods of it left later (`isEarly`): asked in the same way, and
 * once more in the answer that posts it (`leftLaterField`), as it can have been
 * approved before the goods left. If the sale was posted before they left, the
 * answer that posts their shipment says it (`invoicedBeforeField`): the shipment
 * is right, the sale may not be. Never refused.
 *
 * Display only: not hashed, not signed, and approving is still possible.
 * Refused (`assertNotDeclaredStated`) is only an invoice made from an order, a
 * quote or a shipment that copies VAT-KKKNT-OUT while the item has VAT by now,
 * and nobody named the line's tax.
 *
 * Sales only: a bill is kept as the supplier issued it, and a credit note
 * keeps its invoice's tax. Nothing is said to a company that pays VAT as a
 * share of its revenue, nor outside Vietnam. The last day is in one place,
 * `VN_FUEL_VAT_RELIEF`.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { itemTaxOf } from 'models/baseModels/Tax/counterpartTax';
import { outputVatTaxes } from 'models/regionalModels/vn/deliveryDay';
import { deliveredOnOf, vatInvoiceDate } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { VN_FUEL_VAT_RELIEF } from 'regional/vnFuelVat';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError, FieldIssue, validationError } from './errors';
import {
  billsMoreThanLeft,
  CHECK_FIRST,
  InvoicedBefore,
  saleLineLeft,
  salesShipped,
  WHEN_PASSED,
} from './invoicedBefore';
import { taxOnRevenueOn } from './taxOnRevenue';
import { CONFIRM_METHOD } from './vatCutMethod';
import { itemTaxOn, statedDay } from './vatCutLeft';
import { templateOf } from './vatNotDeducted';

export const VAT_NOT_DECLARED = 'VAT_NOT_DECLARED';
const NOT_DECLARED = 'VAT-KKKNT-OUT';
const NOT_SUBJECT = 'VAT-KCT-OUT';
/** What a line without VAT can have as its tax. */
export const WITHOUT_VAT = ['', NOT_DECLARED, NOT_SUBJECT];

const dmy = (iso: string) => iso.split('-').reverse().join('/');

export interface NotDeclaredLine {
  line: number;
  item: string;
  /** The line's tax; null for none. */
  tax: string | null;
  /** The item's tax now, when it has VAT. */
  itemTax: string | null;
  /** What the line's tax was copied from; null when from nothing. */
  from: { kind: 'order' | 'quote' | 'recurring'; name: string } | null;
  /** How much of it was delivered by the last day. */
  delivered: 'all' | 'part' | 'none';
  /** The day of delivery (the first when in part), or the invoice's. */
  day: string;
  of: 'shipment' | 'stated' | 'invoice';
  words: Words;
}

export interface VatNotDeclaredNote {
  through: string;
  basis: string;
  /** Nobody has said yet how the company pays VAT. */
  vatUnknown: boolean;
  /** The question and the rule, once above the lines. */
  about: Words;
  lines: NotDeclaredLine[];
  /** For the agent: every sentence, in English. */
  message: string;
}

type Reading = Omit<NotDeclaredLine, 'words'>;

async function orderOf(fyo: Fyo, orderItem: unknown): Promise<Reading['from']> {
  if (typeof orderItem !== 'string' || !orderItem) return null;
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrderItem, {
    fields: ['parent'],
    filters: { name: orderItem },
  })) as { parent?: string }[];
  return row?.parent ? { kind: 'order', name: String(row.parent) } : null;
}

async function sourceOfAll(doc: Doc): Promise<Reading['from']> {
  if (doc.quote) return { kind: 'quote', name: String(doc.quote) };
  const name = doc.name ? await templateOf(doc) : null;
  return name ? { kind: 'recurring', name } : null;
}

/** Whether the books show the item with no VAT declared, once. */
async function hadNone(fyo: Fyo, item: string, day: string): Promise<boolean> {
  if ((await itemTaxOn(fyo, item, day, Date.now(), NOT_DECLARED)).at8)
    return true;
  for (const schemaName of [
    ModelNameEnum.SalesInvoiceItem,
    ModelNameEnum.SalesOrderItem,
    ModelNameEnum.SalesQuoteItem,
  ]) {
    const [row] = await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { item, tax: NOT_DECLARED },
      limit: 1,
    });
    if (row) return true;
  }
  return false;
}

interface ReadingOfAll {
  lines: Reading[];
  /** Nobody has said yet how the company pays VAT. */
  vatUnknown: boolean;
  /** The sale's own day, when it is before the goods left; else null. */
  before: string | null;
}

/** Whether any goods left after this day. */
async function hasLeftAfter(fyo: Fyo, day: string): Promise<boolean> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['date'],
    filters: { submitted: true, cancelled: false, date: ['>', day] },
  })) as { date?: string }[];
  return rows.some((r) => (storedCalendarDate(r.date) ?? '') > day);
}

/** The lines to ask about; null when there are none. */
async function readingOf(
  doc: Doc,
  deliveredOn?: string,
  /** For the answer that posted it. */
  isPosted = false
): Promise<ReadingOfAll | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  if (!isVietnamCompany(fyo) || (doc as Invoice).isReturn) return null;
  if (Boolean(doc.submitted) !== isPosted || doc.cancelled) return null;
  const { through, toldThrough } = VN_FUEL_VAT_RELIEF;
  const date = vatInvoiceDate(doc);
  const isEarly = date <= through;
  const isLate = date > toldThrough;
  const rows = (doc.items ?? []) as Doc[];
  const isNone = rows.map((row) => WITHOUT_VAT.includes(String(row.tax ?? '')));
  if ((isLate || isEarly) && !isNone.some(Boolean)) return null;
  if (isEarly && !(await hasLeftAfter(fyo, through))) return null;
  const { vat } = await taxOnRevenueOn(fyo, date);
  if (vat === true) return null;
  const withVat = await outputVatTaxes(
    fyo,
    rows.map((row) => row.tax)
  );
  const said =
    deliveredOn ??
    (doc.name ? await statedDay(fyo, String(doc.name), Date.now()) : null);
  const ofAll = await sourceOfAll(doc);
  const lines: Reading[] = [];
  for (const [i, row] of rows.entries()) {
    const tax = String(row.tax ?? '');
    const item = String(row.item ?? '');
    if (!isNone[i] && !withVat.has(tax)) continue;
    // A day after the invoice's own can't have been a delivery.
    const word = [deliveredOnOf(row.description), said].find(
      (d) => d && d <= date
    );
    const shipped = await saleLineLeft(fyo, doc, row, word);
    const inTime = shipped.leftBy(through);
    // Dated by the last day: only what a shipment shows leaving later.
    if (isEarly && !(isNone[i] && shipped.leftBy('9999-12-31') > inTime))
      continue;
    // Corrected by a credit note since: what it still bills left in time.
    if (
      isEarly &&
      isPosted &&
      !(await billsMoreThanLeft(doc, row, inTime, through))
    )
      continue;
    const first = shipped.first ?? word ?? date;
    const last = shipped.last ?? word ?? date;
    const delivered = isEarly
      ? inTime > 0
        ? 'part'
        : 'none'
      : last <= through
      ? 'all'
      : first <= through
      ? 'part'
      : 'none';
    // Its goods' day by a shipment; the drafter's word is said to be checked.
    const isShown = Boolean(shipped.last);
    const from = (await orderOf(fyo, row.orderItem)) ?? ofAll;
    const now = await itemTaxOf(fyo, item);
    const itemTax = (await outputVatTaxes(fyo, [now])).has(now) ? now : null;
    const asks = !isNone[i]
      ? !isLate && delivered !== 'none' && (await hadNone(fyo, item, first))
      : delivered === 'all' && isShown
      ? false
      : tax === NOT_DECLARED
      ? Boolean(itemTax) || !isLate
      : Boolean(itemTax && from) && delivered !== 'all';
    if (!asks) continue;
    lines.push({
      line: i + 1,
      item,
      tax: tax || null,
      itemTax,
      from,
      delivered,
      day: delivered === 'none' && !isEarly ? last : first,
      of: (delivered === 'none' && !isEarly ? shipped.last : shipped.first)
        ? 'shipment'
        : word
        ? 'stated'
        : 'invoice',
    });
  }
  return lines.length
    ? { lines, vatUnknown: vat === null, before: isEarly ? date : null }
    : null;
}

const KIND: Record<NonNullable<Reading['from']>['kind'], Words> = {
  order: { en: 'order', vi: 'đơn hàng', pl: 'zamówienie' },
  quote: { en: 'quote', vi: 'báo giá', pl: 'oferta' },
  recurring: {
    en: 'the recurring document',
    vi: 'chứng từ định kỳ',
    pl: 'dokument cykliczny',
  },
};

/** What the books show of the delivery, a sentence of its own. */
function dayWords(l: Reading, before: string | null): Words {
  const day = dmy(l.day);
  const last = dmy(VN_FUEL_VAT_RELIEF.through);
  if (before) {
    const own = dmy(before);
    const part = l.delivered === 'part';
    return {
      en: `${
        part
          ? `Part of these goods left on ${day} (posted shipment), some left after ${last}`
          : `These goods left from ${day} on (posted shipment)`
      }, but this sale is dated ${own}.`,
      vi: `${
        part
          ? `Một phần số hàng này đã xuất ngày ${day} (theo phiếu giao hàng đã ghi sổ), một phần xuất sau ngày ${last}`
          : `Số hàng này xuất từ ngày ${day} (theo phiếu giao hàng đã ghi sổ)`
      }, nhưng hóa đơn bán này ghi ngày ${own}.`,
      pl: `${
        part
          ? `Część tego towaru wydano ${day} (zaksięgowane wydanie), część wydano po ${last}`
          : `Ten towar wydano od ${day} (zaksięgowane wydanie)`
      }, ale ta sprzedaż ma datę ${own}.`,
    };
  }
  if (l.of === 'invoice')
    return {
      en: `This sale is dated ${day}, and no shipment in the books shows when the goods were delivered.`,
      vi: `Hóa đơn bán này ghi ngày ${day}, và không có phiếu giao hàng nào trên sổ cho biết hàng được giao ngày nào.`,
      pl: `Ta sprzedaż ma datę ${day}, a żadne wydanie w księgach nie pokazuje, kiedy towar dostarczono.`,
    };
  if (l.of === 'stated')
    return {
      en: `Whoever drafted this says that it was delivered on ${day}. No shipment in the books shows it: check that date.`,
      vi: `Người lập hóa đơn khai rằng đã giao ngày ${day}. Không có phiếu giao hàng nào trên sổ thể hiện việc này: hãy kiểm tra ngày đó.`,
      pl: `Osoba, która to przygotowała, podaje, że dostarczono to ${day}. Żadne wydanie w księgach tego nie pokazuje: sprawdź tę datę.`,
    };
  return l.delivered === 'part'
    ? {
        en: `Part of these goods left on ${day} (posted shipment), some left after ${last}.`,
        vi: `Một phần số hàng này đã xuất ngày ${day} (theo phiếu giao hàng đã ghi sổ), một phần xuất sau ngày ${last}.`,
        pl: `Część tego towaru wydano ${day} (zaksięgowane wydanie), część wydano po ${last}.`,
      }
    : {
        en: `The goods left on ${day} (posted shipment).`,
        vi: `Hàng đã xuất ngày ${day} (theo phiếu giao hàng đã ghi sổ).`,
        pl: `Towar wydano ${day} (zaksięgowane wydanie).`,
      };
}

/** When it isn't fuel. A line and its item that disagree can't both be right. */
const otherWords = (l: Reading): Words =>
  l.itemTax
    ? {
        en: 'If it isn’t fuel, ask which is right, the line or the item, before you approve.',
        vi: 'Nếu không phải xăng dầu, hãy hỏi xem thuế của dòng này hay của mặt hàng mới đúng, rồi hãy duyệt.',
        pl: 'Jeśli to nie paliwo, ustal przed zatwierdzeniem, co jest poprawne: podatek w wierszu czy w pozycji.',
      }
    : {
        en: 'If it isn’t fuel, leave it as it is.',
        vi: 'Nếu không phải xăng dầu, hãy giữ nguyên.',
        pl: 'Jeśli to nie paliwo, zostaw bez zmian.',
      };

/** What the owner does when it is fuel, then when it isn't. */
function doWords(l: Reading, isIssued: boolean, before: string | null): Words {
  const last = dmy(VN_FUEL_VAT_RELIEF.through);
  if (isIssued)
    return {
      en: `If the tax is wrong for that day, the invoice already issued to the customer must be corrected itself: ask your accountant. If it isn’t fuel, there is nothing to change.`,
      vi: `Nếu thuế không đúng với ngày đó, phải điều chỉnh hoặc thay thế chính hóa đơn đã lập cho khách: hãy hỏi kế toán. Nếu không phải xăng dầu thì không cần đổi gì.`,
      pl: `Jeśli podatek nie pasuje do tego dnia, trzeba skorygować samą fakturę wystawioną już klientowi: zapytaj księgowego. Jeśli to nie paliwo, nic nie trzeba zmieniać.`,
    };
  const other = otherWords(l);
  // The shipment is no proof of the day that counts, so no rate is given.
  if (before)
    return {
      en: `${other.en} Is it fuel? ${WHEN_PASSED.en}`,
      vi: `${other.vi} Nếu là xăng dầu: ${WHEN_PASSED.vi}`,
      pl: `${other.pl} To paliwo? ${WHEN_PASSED.pl}`,
    };
  if (l.delivered === 'part')
    return {
      en: `If it is fuel, don’t approve it. Ask your accountant first. If they agree, have your agent make one invoice from each shipment, first for what left by ${last} (VAT-KKKNT-OUT), and only after that is posted for the rest at 10%. ${other.en}`,
      vi: `Nếu là xăng dầu, đừng duyệt. Hãy hỏi kế toán trước. Nếu kế toán đồng ý, hãy bảo agent của bạn lập một hóa đơn từ mỗi phiếu giao hàng, trước hết cho phần đã xuất đến hết ngày ${last} (VAT-KKKNT-OUT), sau khi hóa đơn đó đã ghi sổ mới lập cho phần còn lại với thuế 10%. ${other.vi}`,
      pl: `Jeśli to paliwo, nie zatwierdzaj. Najpierw zapytaj księgowego. Jeśli się zgodzi, poproś agenta o jedną fakturę z każdego wydania, najpierw na to, co wydano najpóźniej ${last} (VAT-KKKNT-OUT), a dopiero po jej zaksięgowaniu na resztę z 10%. ${other.pl}`,
    };
  const hasVat =
    l.tax !== null && l.tax !== NOT_DECLARED && l.tax !== NOT_SUBJECT;
  if (hasVat)
    return {
      en: `If it is fuel, don’t approve it yet: the customer may pay VAT that isn’t due. Ask your accountant first. If they agree, have your agent give this line VAT-KKKNT-OUT. If it isn’t fuel, leave it as it is. An invoice made after the delivery can be fined as late.`,
      vi: `Nếu là xăng dầu, đừng duyệt vội: khách có thể phải trả khoản thuế GTGT không phải nộp. Hãy hỏi kế toán trước. Nếu kế toán đồng ý, hãy bảo agent của bạn đặt VAT-KKKNT-OUT cho dòng này. Nếu không phải xăng dầu, hãy giữ nguyên. Hóa đơn lập sau khi giao hàng có thể bị phạt vì lập muộn.`,
      pl: `Jeśli to paliwo, jeszcze nie zatwierdzaj: klient może zapłacić nienależny VAT. Najpierw zapytaj księgowego. Jeśli się zgodzi, poproś agenta, żeby dał temu wierszowi VAT-KKKNT-OUT. Jeśli to nie paliwo, zostaw bez zmian. Za fakturę wystawioną po dostawie może grozić kara.`,
    };
  if (l.of === 'shipment')
    return {
      en: `If it is fuel, don’t approve it: ask your agent to give this line 10%. The customer then pays the VAT on top. ${other.en}`,
      vi: `Nếu là xăng dầu, đừng duyệt: hãy bảo agent của bạn đặt thuế 10% cho dòng này. Khi đó khách trả thêm phần thuế GTGT. ${other.vi}`,
      pl: `Jeśli to paliwo, nie zatwierdzaj: poproś agenta, żeby dał temu wierszowi 10%. Klient zapłaci wtedy VAT dodatkowo. ${other.pl}`,
    };
  return {
    en: `If it is fuel delivered after ${last}, don’t approve it: ask your agent to give this line 10%. The customer then pays the VAT on top. If it was delivered by then, or isn’t fuel, it can be right that this line has no VAT.`,
    vi: `Nếu là xăng dầu giao sau ngày ${last}, đừng duyệt: hãy bảo agent của bạn đặt thuế 10% cho dòng này. Khi đó khách trả thêm phần thuế GTGT. Nếu đã giao chậm nhất ngày đó, hoặc không phải xăng dầu, thì không có thuế GTGT có thể là đúng.`,
    pl: `Jeśli to paliwo dostarczone po ${last}, nie zatwierdzaj: poproś agenta, żeby dał temu wierszowi 10%. Klient zapłaci wtedy VAT dodatkowo. Jeśli dostarczono je najpóźniej tego dnia albo to nie paliwo, brak VAT może być poprawny.`,
  };
}

/** Whether it is fuel at all: always asked first. */
export const FUEL_QUESTION: Words = {
  en: 'Pacioli can’t tell: is any of this petrol, diesel, kerosene, fuel oil or aviation fuel?',
  vi: 'Pacioli không biết được: ở đây có xăng, dầu diesel, dầu hỏa, dầu mazut hoặc nhiên liệu bay không?',
  pl: 'Pacioli tego nie wie: czy jest tu benzyna, olej napędowy, nafta, olej opałowy lub paliwo lotnicze?',
};

/** Which day counts, and the usual treatment on both sides of the last one. */
export function fuelRule(): Words {
  const { through, basis } = VN_FUEL_VAT_RELIEF;
  const last = dmy(through);
  return {
    en: `Check when the buyer took ownership or got the right to use it, usually at handover; at a fuel station, the end of each sale. Through ${last} the usual treatment is “not declared” (${basis}). After that day it is normally 10%, unless a new resolution says otherwise. If transfer and invoicing fall on opposite sides of that day, ask your accountant first.`,
    vi: `Hãy kiểm tra khi nào bên mua nhận quyền sở hữu hoặc quyền sử dụng, thường là lúc giao hàng; ở cửa hàng bán lẻ xăng dầu là khi kết thúc từng lần bán. Đến hết ngày ${last}, thông thường là “không phải kê khai, tính nộp” (${basis}). Sau ngày đó thông thường là 10%, trừ khi có nghị quyết mới. Nếu ngày chuyển giao và ngày lập hóa đơn nằm ở hai phía của ngày này, hãy hỏi kế toán trước.`,
    pl: `Sprawdź, kiedy nabywca uzyskał własność lub prawo do korzystania z niego, zwykle przy wydaniu; na stacji paliw liczy się koniec każdej sprzedaży. Do ${last} zwykle nie deklaruje się VAT (${basis}). Po tym dniu stawka to zwykle 10%, chyba że nowa uchwała stanowi inaczej. Jeśli przekazanie i faktura wypadają po dwóch stronach tego dnia, najpierw zapytaj księgowego.`,
  };
}

function aboutWords(vatUnknown: boolean): Words {
  const rule = fuelRule();
  const unless = vatUnknown
    ? {
        en: ` ${CONFIRM_METHOD.en}`,
        vi: ` ${CONFIRM_METHOD.vi}`,
        pl: ` ${CONFIRM_METHOD.pl}`,
      }
    : { en: '', vi: '', pl: '' };
  return {
    en: `${FUEL_QUESTION.en} ${rule.en}${unless.en}`,
    vi: `${FUEL_QUESTION.vi} ${rule.vi}${unless.vi}`,
    pl: `${FUEL_QUESTION.pl} ${rule.pl}${unless.pl}`,
  };
}

/** The line and its tax, then what the books show of its delivery. */
function factOf(l: Reading, before: string | null): Words {
  const at = `${l.line}, ${l.item}`;
  const from = (lang: keyof Words, as: string) =>
    l.from ? `, ${as} ${KIND[l.from.kind][lang]} ${l.from.name}` : '';
  const has =
    l.tax === null
      ? { en: 'has no tax', vi: 'không có thuế', pl: 'nie ma podatku' }
      : l.tax === NOT_DECLARED || l.tax === NOT_SUBJECT
      ? {
          en: `has no VAT (${l.tax})`,
          vi: `không có thuế GTGT (${l.tax})`,
          pl: `nie ma VAT (${l.tax})`,
        }
      : {
          en: `has VAT (${l.tax}), and this item had none declared before`,
          vi: `có thuế GTGT (${l.tax}), trong khi trước đây mặt hàng này không phải kê khai thuế GTGT`,
          pl: `ma VAT (${l.tax}), a wcześniej od tej pozycji nie deklarowano VAT`,
        };
  const isCopied = l.tax === null || !has.en.startsWith('has VAT');
  const now =
    isCopied && l.itemTax
      ? {
          en: `, but the item is on ${l.itemTax} now`,
          vi: `, nhưng mặt hàng này hiện đã đặt ${l.itemTax}`,
          pl: `, ale ta pozycja ma teraz ${l.itemTax}`,
        }
      : { en: '', vi: '', pl: '' };
  const day = dayWords(l, before);
  return {
    en: `Line ${at}: this line ${has.en}${isCopied ? from('en', 'as in') : ''}${
      now.en
    }. ${day.en}`,
    vi: `Dòng ${at}: dòng này ${has.vi}${isCopied ? from('vi', 'theo') : ''}${
      now.vi
    }. ${day.vi}`,
    pl: `Wiersz ${at}: ten wiersz ${has.pl}${
      isCopied ? from('pl', 'tak jak') : ''
    }${now.pl}. ${day.pl}`,
  };
}

function wordsOf(l: Reading, before: string | null, isIssued: boolean): Words {
  const fact = factOf(l, before);
  const what = doWords(l, isIssued, before);
  return {
    en: `${fact.en} ${what.en}`,
    vi: `${fact.vi} ${what.vi}`,
    pl: `${fact.pl} ${what.pl}`,
  };
}

/**
 * The question on an unposted sale; null when there is nothing to ask, or when
 * the books can't be read for it: a note never stops an approval.
 */
export async function vatNotDeclaredNote(
  doc: Doc,
  /** Stated in the call that is being answered, so not on record yet. */
  deliveredOn?: string
): Promise<VatNotDeclaredNote | null> {
  const r = await readingOf(doc, deliveredOn).catch(() => null);
  if (!r) return null;
  const { through, basis } = VN_FUEL_VAT_RELIEF;
  const lines = r.lines.map((l) => ({
    ...l,
    words: wordsOf(l, r.before, Boolean(doc.invoiceNumber)),
  }));
  const about = aboutWords(r.vatUnknown);
  return {
    through,
    basis,
    vatUnknown: r.vatUnknown,
    about,
    lines,
    message: [about.en, ...lines.map((l) => l.words.en)].join(' '),
  };
}

/** `{ vatNotDeclared }` for an answer, only when there is something to ask. */
export async function vatNotDeclaredField(
  doc: Doc,
  deliveredOn?: string
): Promise<{ vatNotDeclared?: VatNotDeclaredNote }> {
  const note = await vatNotDeclaredNote(doc, deliveredOn);
  return note ? { vatNotDeclared: note } : {};
}

/**
 * For the answer that posted a sale dated by the last day, whose goods a
 * shipment shows leaving later: it can have been approved before they left, and
 * then nobody was asked. The agent tells the Human.
 */
export async function leftLaterField(
  doc: Doc
): Promise<{ fuelLeftLater?: { lines: number[]; message: string } }> {
  if (vatInvoiceDate(doc) > VN_FUEL_VAT_RELIEF.through) return {};
  const r = await readingOf(doc, undefined, true).catch(() => null);
  if (!r) return {};
  return {
    fuelLeftLater: {
      lines: r.lines.map((l) => l.line),
      message: `${String(doc.name)} is posted, as approved. ${toldWords(r)}`,
    },
  };
}

const toldWords = (r: ReadingOfAll) =>
  `${aboutWords(r.vatUnknown).en} ${r.lines
    .map((l) => factOf(l, r.before).en)
    .join(
      ' '
    )} Tell the Human, and ask whether any of it is fuel. If it is, 10% may apply to the part transferred after ${dmy(
    VN_FUEL_VAT_RELIEF.through
  )}, unless the relief is extended: ${CHECK_FIRST}`;

/**
 * The sales dated by the last day and posted already, whose lines a posted
 * shipment delivers after it.
 */
export async function fuelInvoicedBefore(
  shipment: Doc
): Promise<{ sale: Doc; day: string; reading: ReadingOfAll }[]> {
  const { fyo } = shipment;
  const day = storedCalendarDate(shipment.date as string | Date) ?? '';
  if (
    shipment.schemaName !== ModelNameEnum.Shipment ||
    !shipment.submitted ||
    shipment.returnAgainst ||
    !isVietnamCompany(fyo) ||
    day <= VN_FUEL_VAT_RELIEF.through
  )
    return [];
  const out: { sale: Doc; day: string; reading: ReadingOfAll }[] = [];
  for (const { sale, isDelivered } of await salesShipped(shipment)) {
    if (vatInvoiceDate(sale) > VN_FUEL_VAT_RELIEF.through) continue;
    const r = await readingOf(sale, undefined, true);
    const rows = (sale.items ?? []) as Doc[];
    const lines = (r?.lines ?? []).filter(({ line }) =>
      isDelivered(rows[line - 1])
    );
    if (r && lines.length) out.push({ sale, day, reading: { ...r, lines } });
  }
  return out;
}

/**
 * For the answer that posted a shipment. Nobody could be asked when those
 * sales were approved, so the agent tells the Human now.
 */
export async function invoicedBeforeField(
  shipment: Doc
): Promise<{ fuelInvoicedBefore?: InvoicedBefore }> {
  // A note never undoes what has posted.
  const found = await fuelInvoicedBefore(shipment).catch(() => []);
  const invoices = found.map(({ sale, reading }) => ({
    name: String(sale.name),
    lines: reading.lines.map((l) => l.line),
  }));
  const said = found.map(
    ({ sale, reading }) =>
      `${String(sale.name)} was posted before. ${toldWords(reading)}`
  );
  return invoices.length
    ? {
        fuelInvoicedBefore: {
          invoices,
          message: `${String(shipment.name)} is posted. ${said.join(' ')}`,
        },
      }
    : {};
}

/**
 * Refuses a sale just made from an order, a quote or a shipment with a line
 * that copied "no VAT declared", when its item has VAT now and `stated` names
 * no tax for it. Call it on the saved draft, inside the transaction that made
 * it.
 */
export async function assertNotDeclaredStated(
  doc: Doc,
  stated: readonly { line: number }[] = [],
  deliveredOn?: string
): Promise<void> {
  const r = await readingOf(doc, deliveredOn);
  if (!r || r.vatUnknown || r.before) return;
  const old = r.lines.filter(
    (l) =>
      l.delivered !== 'all' &&
      l.tax === NOT_DECLARED &&
      l.itemTax &&
      !stated.some((x) => x.line === l.line)
  );
  if (!old.length) return;
  const { through, basis } = VN_FUEL_VAT_RELIEF;
  const issues: FieldIssue[] = old.map((l, i) => {
    const ten = String(l.itemTax);
    const copied = l.from ? `${l.from.kind} ${l.from.name} has it` : 'it is';
    const day =
      l.delivered === 'part'
        ? `only part of its goods left by ${through}: make one invoice from each shipment instead (draft_invoice_from_shipment), first with "${NOT_DECLARED}" for what left by then, and once that is posted, with "${ten}" for the rest`
        : l.of === 'shipment'
        ? `its goods left on ${l.day}: for fuel give "${ten}"`
        : `no shipment shows when it was delivered (this sale is dated ${l.day}): ask the Human for the day. For fuel delivered after ${through} give "${ten}"; delivered by then, "${NOT_DECLARED}"`;
    return {
      field: 'lineTaxes',
      message: `line ${l.line}, ${
        l.item
      }: ${copied} on ${NOT_DECLARED}, no VAT declared, but the item is on ${ten} now. No VAT is declared on fuel delivered by ${through} (${basis}), and the day of delivery normally counts; if the invoice is on the other side of that day, their accountant comes first. Name the tax in lineTaxes { line: ${
        l.line
      }, tax }: ${day}. For goods that aren't fuel and have no VAT declared, give "${NOT_DECLARED}". With VAT the customer pays it on top of the price agreed: tell the Human.${
        i === old.length - 1 ? ' Nothing was saved.' : ''
      }`,
      code: VAT_NOT_DECLARED,
      params: {
        line: l.line,
        item: l.item,
        tax: NOT_DECLARED,
        itemTax: ten,
        from: l.from?.name ?? null,
        through,
        basis,
        day: l.day,
        of: l.of,
      },
    };
  });
  const err = validationError(issues);
  throw new AgentToolError(err.code, err.message, {
    ...err.details,
    reason: VAT_NOT_DECLARED,
    draftCode: VAT_NOT_DECLARED,
  });
}
