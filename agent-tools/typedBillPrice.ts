/**
 * Pacioli (issue 434): a supplier's bill that was typed in by itself, when as
 * many units of an item or more came in and have no bill, and fewer of them
 * than the bill has came at its price. It asks whether the bill is for those
 * goods, as nobody can tell from the books, and refuses nothing. A company that
 * can't deduct VAT is asked by vatInCost.ts already.
 *
 * Read live, for display only, as all of otherPriceNote.ts.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  BilledLine,
  CameLine,
  comparePrices,
  isRounding,
  isToTens,
  PriceDifference,
} from 'models/inventory/billedPrices';
import { quantityText } from 'models/inventory/quantities';
import { receiptLineAmounts } from 'models/inventory/receiptDiscount';
import { billedLine } from 'models/inventory/receivedNotBilled';
import { decimalsOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, joinWords } from './lateBills';
import { cameWithoutBill } from './maybeReceived';
import { moneyToString } from './money';
import { inParts } from './salesAcrossPeriods';
import type { OtherPriceView } from './viewTypes';

const text = (v: unknown) => String(v ?? '');
const LEAST = 1e-6;
/** Goods receipts named for an item. */
const NAMED = 5;

/** finance-architect's words; MANY, UNKNOWN and the Polish are ours. */
const FACT: HouseholdWords = {
  en: '{item}: Pacioli found no matching bill for {units} units on {receipt} at {came} per unit. This draft shows {billed} per unit.',
  vi: '{item}: Pacioli chưa tìm thấy hóa đơn khớp với {units} đơn vị trên phiếu nhập kho {receipt}, đơn giá {came}. Đơn giá trên bản nháp này là {billed}.',
  pl: '{item}: Pacioli nie znalazło pasującej faktury dla {units} szt. z {receipt} po {came} za sztukę. Ten szkic ma {billed} za sztukę.',
};
/** A goods receipt with several prices, and nothing says which one is open. */
const UNKNOWN: HouseholdWords = {
  en: '{item}: Pacioli found no matching bill for {units} units on {receipt}, which has more than one price for them. This draft shows {billed} per unit.',
  vi: '{item}: Pacioli chưa tìm thấy hóa đơn khớp với {units} đơn vị trên phiếu nhập kho {receipt}, phiếu này có nhiều đơn giá cho mặt hàng đó. Đơn giá trên bản nháp này là {billed}.',
  pl: '{item}: Pacioli nie znalazło pasującej faktury dla {units} szt. z {receipt}, gdzie ten towar ma kilka cen. Ten szkic ma {billed} za sztukę.',
};
const MANY: HouseholdWords = {
  en: 'More goods receipts have {item} without a matching bill: {count}.',
  vi: 'Số phiếu nhập kho khác cũng có {item} chưa có hóa đơn khớp: {count}.',
  pl: 'Inne przyjęcia z {item} bez pasującej faktury: {count}.',
};
const LESS: HouseholdWords = {
  en: 'The unit price used here for the bill includes the discount.',
  vi: 'Đơn giá của hóa đơn dùng để so sánh ở đây đã trừ chiết khấu.',
  pl: 'Cena jednostkowa z faktury jest tu podana po rabacie.',
};
const IS_IT: HouseholdWords = {
  en: 'Is this bill for the goods on {receipts}? Check the supplier’s invoice, quantities, prices and exchange rate.',
  vi: 'Hóa đơn này có phải cho số hàng trên {receipts} không? Hãy kiểm tra hóa đơn của nhà cung cấp, số lượng, giá và tỷ giá.',
  pl: 'Czy ta faktura dotyczy towarów z {receipts}? Sprawdź fakturę dostawcy, ilości, ceny i kurs.',
};
/** Only where it can't be another amount, whichever of the goods it is for. */
const COULD: HouseholdWords = {
  en: 'For the units shown, the price difference could leave {amount} on account “{account}”.',
  vi: 'Với số hàng nêu trên, chênh lệch giá có thể khiến tài khoản “{account}” còn dư {amount}.',
  pl: 'Dla podanych sztuk różnica w cenie mogłaby zostawić {amount} na koncie „{account}”.',
};
const SAME: HouseholdWords = {
  en: 'If this invoice covers only goods on {receipts}, don’t approve this draft. Have your agent check that the bill can be made from that receipt, replace this draft with the linked draft and compare it with the supplier’s invoice. Check any remaining price difference before approving. Don’t receive the goods again.',
  vi: 'Nếu hóa đơn này chỉ gồm hàng trên phiếu nhập kho {receipts}, đừng duyệt bản nháp này. Hãy yêu cầu trợ lý kiểm tra xem có thể lập hóa đơn từ phiếu đó không, thay bản nháp này bằng bản nháp lập từ phiếu và đối chiếu với hóa đơn của nhà cung cấp. Hãy kiểm tra phần chênh lệch giá còn lại trước khi duyệt. Đừng nhập kho số hàng này lần nữa.',
  pl: 'Jeśli ta faktura obejmuje tylko towary z {receipts}, nie zatwierdzaj tego szkicu. Niech agent sprawdzi, czy fakturę można utworzyć z tego przyjęcia, zastąpi ten szkic szkicem z przyjęcia i porówna go z fakturą dostawcy. Przed zatwierdzeniem sprawdź pozostałą różnicę w cenie. Nie przyjmuj tych towarów ponownie.',
};
/** Where no goods receipt, or more than one, can have all that the bill has. */
const FIRST: HouseholdWords = {
  en: 'If any of these goods are on this bill, or you’re unsure, don’t approve yet. Ask your accountant to compare the supplier’s invoice with each receipt first.',
  vi: 'Nếu hóa đơn này có bất kỳ phần hàng nào trong số này hoặc bạn chưa chắc, đừng duyệt vội. Trước hết, hãy nhờ kế toán đối chiếu hóa đơn của nhà cung cấp với từng phiếu nhập kho.',
  pl: 'Jeśli którekolwiek z tych towarów są na tej fakturze albo nie masz pewności, jeszcze nie zatwierdzaj. Najpierw poproś księgowego o porównanie faktury dostawcy z każdym przyjęciem.',
};
const RATE: HouseholdWords = {
  en: 'Check the applicable rate and any advance. Don’t cancel a receipt just because the rate changed.',
  vi: 'Hãy kiểm tra tỷ giá áp dụng và khoản trả trước, nếu có. Đừng hủy phiếu nhập kho chỉ vì tỷ giá thay đổi.',
  pl: 'Sprawdź właściwy kurs i ewentualną zaliczkę. Nie anuluj przyjęcia tylko dlatego, że zmienił się kurs.',
};
const SEPARATE: HouseholdWords = {
  en: 'If it’s a separate purchase, this warning alone is no reason to reject it.',
  vi: 'Nếu đây là một lần mua khác, riêng cảnh báo này không phải là lý do để từ chối.',
  pl: 'Jeśli to osobny zakup, samo to ostrzeżenie nie jest powodem do odrzucenia.',
};

/** `batch`: the documents that it posts before this one. */
export async function typedBillPrice(
  doc: Doc,
  batch: string[] = []
): Promise<OtherPriceView | null> {
  const { fyo } = doc;
  const account = text(
    fyo.singles.InventorySettings?.stockReceivedButNotBilled
  );
  if (
    !account ||
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    [doc.submitted, doc.cancelled, doc.returnAgainst].some(Boolean) ||
    doc.backReference ||
    doc.order
  )
    return null;
  const rate = Number(doc.exchangeRate ?? 1) || 1;
  const posted = await afterDiscount(doc as Invoice);
  const billed = ((doc.items ?? []) as Doc[])
    .map((l, i): BilledLine => {
      const line = billedLine(
        fyo,
        {
          parent: doc.name,
          item: l.item,
          rate: (l.rate as Money).store,
          quantity: l.quantity,
        },
        rate
      );
      const net = posted?.get(i);
      return net ? { ...line, ...net } : line;
    })
    // Free goods are asked about by themselves.
    .filter((l) => l.quantity > LEAST && !l.rate.isZero());
  const waiting = await cameWithoutBill(doc, batch);
  const unitsOf = (its: Waits[], item: string) =>
    its.filter((x) => x.item === item).reduce((n, x) => n + x.units, 0);
  const onBill = (item: string) =>
    billed
      .filter((l) => l.item === item)
      .reduce((n, l) => n + Number(l.quantity), 0);
  const items = [...new Set(billed.map((l) => l.item))].filter((item) => {
    const units = unitsOf(waiting, item);
    return units > LEAST && units + LEAST >= onBill(item);
  });
  if (!items.length) return null;
  const decimals = decimalsOf(fyo);
  const isForeign =
    !!doc.currency && doc.currency !== fyo.singles.SystemSettings?.currency;
  const came = await cameLines(
    doc,
    waiting.filter((x) => items.includes(x.item)),
    billed,
    batch
  );
  const goods: Good[] = [];
  const more: HouseholdWords[] = [];
  for (const item of items) {
    const its = came.filter((l) => l.item === item);
    const mine = billed.filter((l) => l.item === item);
    // At the bill's price first, then the oldest.
    const differences = comparePrices(
      its.map((l) => ({ ...l })),
      mine.map((l) => ({ ...l })),
      true
    ).differences.filter(
      (x) => !isRounding(x, decimals) && !(isForeign && isToTens(x, decimals))
    );
    if (!differences.length) continue;
    const isAll = Math.abs(unitsOf(waiting, item) - onBill(item)) <= LEAST;
    const isOnePrice = its.every((l) => l.rate.eq(its[0].rate));
    // The same amount, whichever of these goods the bill is for.
    if (its.every((l) => l.isKnown) && (isAll || isOnePrice)) {
      goods.push(...byReceipt(differences, its));
      continue;
    }
    // Any of them can be the bill's: each as it is, those compared first.
    const isUsed = (l: PricedCame) =>
      differences.some((d) => d.receiptRate.eq(l.rate));
    const names = [...its.filter(isUsed), ...its.filter((l) => !isUsed(l))].map(
      (l) => l.place
    );
    const all = [...new Set(names)];
    const rates = [...new Set(mine.map((l) => amountIn(fyo, l.rate)))];
    for (const receipt of all.slice(0, NAMED)) {
      const own = its.filter((l) => l.place === receipt);
      const at = own.every((l) => l.isKnown)
        ? own
        : [{ ...own[0], rate: null }];
      for (const l of at)
        goods.push({
          ...{ item, receipt, billed: rates.join(', ') },
          units: l.rate
            ? l.quantity
            : own.reduce((n, x) => n + Number(x.quantity), 0),
          receiptRate: l.rate,
          invoiceRate: mine.length === 1 ? mine[0].rate : null,
          difference: null,
        });
    }
    if (all.length > NAMED)
      more.push(
        fillReturnWords(MANY, { item, count: String(all.length - NAMED) })
      );
  }
  if (!goods.length) return null;
  const receipts = [...new Set(goods.map((x) => x.receipt))];
  const isSure = goods.every((x) => x.difference);
  // All stock on the bill came, also goods that are free on it: these can't be
  // told from goods that never came.
  const isComplete = (await trackedOf(doc)).every(
    (l) =>
      !(l.rate as Money).isZero() &&
      unitsOf(waiting, text(l.item)) + LEAST >= onBill(text(l.item))
  );
  const places = new Set(waiting.map((x) => x.name));
  // Not one that the batch posts first: no bill can be made from it yet.
  const one =
    isSure && isComplete && places.size === 1 && !batch.includes(receipts[0]);
  const total = goods.reduce(
    (a, x) => (x.difference ? a.sub(x.difference) : a),
    fyo.pesa(0)
  );
  const hasAmount = isSure && isComplete && !total.isZero();
  const fill = {
    receipts: receipts.join(', '),
    amount: amountIn(fyo, total.isNegative() ? total.neg() : total),
    account,
  };
  const paragraphs = [
    joinWords([
      ...goods.map((x) =>
        fillReturnWords(x.receiptRate ? FACT : UNKNOWN, {
          item: x.item,
          units: quantityText(x.units),
          came: x.receiptRate ? amountIn(fyo, x.receiptRate) : '',
          receipt: x.receipt,
          billed: x.billed ?? amountIn(fyo, x.invoiceRate!),
        })
      ),
      ...more,
      ...(posted ? [LESS] : []),
    ]),
    joinWords([
      fillReturnWords(IS_IT, fill),
      ...(hasAmount ? [fillReturnWords(COULD, fill)] : []),
      fillReturnWords(one ? SAME : FIRST, fill),
      ...(isForeign ? [RATE] : []),
    ]),
    SEPARATE,
  ];
  const given = (m: Money | null) => m && moneyToString(m);
  return {
    account,
    amount: hasAmount ? moneyToString(total) : null,
    isTyped: true,
    goods: goods.map((x) => ({
      item: x.item,
      receipts: [x.receipt],
      units: x.units,
      receiptRate: given(x.receiptRate),
      billRate: given(x.invoiceRate),
      amount: given(x.difference && x.difference.neg()),
    })),
    words: {
      en: paragraphs.map((w) => w.en).join('\n'),
      vi: paragraphs.map((w) => w.vi).join('\n'),
      pl: paragraphs.map((w) => w.pl).join('\n'),
    },
    next: nextOf(fill.receipts, one, isForeign),
  };
}

type Waits = { name: string; item: string; units: number };
type PricedCame = CameLine & { rate: Money; isKnown: boolean };

interface Good {
  item: string;
  receipt: string;
  units: number;
  /** Null where nothing says which of its prices is still to be billed. */
  receiptRate: Money | null;
  invoiceRate: Money | null;
  /** The bill's prices, where it has several or can be for other goods too. */
  billed?: string;
  /** Null where the bill can be for other goods than these. */
  difference: Money | null;
}

const nextOf = (receipts: string, one: boolean, isForeign: boolean) =>
  `Ask the Human whether this bill is for the goods on ${receipts}, and compare the supplier's invoice, quantities, prices and exchange rate. ${
    one
      ? `If it covers only goods on ${receipts}: first check that the new bill can have all of this draft: its other lines (freight, fees), quantities, the supplier's prices, discounts, lineTaxes, ${
          isForeign ? 'currency, exchangeRate, ' : ''
        }date, invoiceSeries, invoiceNumber and invoiceDate. Then discard_draft this bill, make it from ${receipts} with draft_invoice_from_receipt and put what differs on it with update_draft_invoice. Don't receive the goods again. If a request holds the draft (DRAFT_IN_APPROVAL): ask the approver to reject it, or to withdraw the approval if it was approved and isn't posted. If the draft can't be discarded, stop and tell the Human: never make a second bill beside it.`
      : "If any of these goods are on it, or it isn't clear: don't request approval yet, and make no other bill. Tell the Human to have the accountant compare the supplier's invoice with each of these goods receipts first."
  }${
    isForeign
      ? " Check which rate applies and any advance; don't cancel a receipt just because the rate changed."
      : ''
  } If it is a separate purchase, go on with this bill.`;

/** The differences, by the goods receipts that they came with. */
function byReceipt(differences: PriceDifference[], came: PricedCame[]): Good[] {
  const its = came.map((l) => ({ ...l }));
  return differences.flatMap((d) => {
    let units = d.quantity;
    return its.flatMap((l) => {
      const quantity = l.rate.eq(d.receiptRate)
        ? Math.min(units, l.quantity)
        : 0;
      if (quantity <= LEAST) return [];
      units -= quantity;
      l.quantity -= quantity;
      return [
        {
          ...{ item: d.item, receipt: l.place, units: quantity },
          ...{ receiptRate: d.receiptRate, invoiceRate: d.invoiceRate },
          difference: d.invoiceRate.sub(d.receiptRate).mul(quantity),
        },
      ];
    });
  });
}

/** Its lines of goods that are kept in stock. */
async function trackedOf(doc: Doc): Promise<Doc[]> {
  const lines = (doc.items ?? []) as Doc[];
  const tracked = new Set(
    (
      await inParts(
        doc.fyo,
        ModelNameEnum.Item,
        ['name', 'trackItem'],
        'name',
        lines.map((l) => text(l.item))
      )
    )
      .filter((r) => Number(r.trackItem))
      .map((r) => text(r.name))
  );
  return lines.filter((l) => tracked.has(text(l.item)));
}

/**
 * With a discount, what each line posts for a unit: on a bill that no goods
 * receipt is tied to, the discount doesn't reach the goods.
 */
async function afterDiscount(
  doc: Invoice
): Promise<Map<number, { rate: Money; near: number }> | null> {
  const has = (d: Doc, fields: string[]) =>
    fields.some((f) => Math.abs(Number(text(d[f] ?? 0))) > 0);
  if (
    !has(doc, ['discountAmount', 'discountPercent']) &&
    !((doc.items ?? []) as Doc[]).some((l) =>
      has(l, ['itemDiscountAmount', 'itemDiscountPercent'])
    )
  )
    return null;
  const near = 0.5 * 10 ** -decimalsOf(doc.fyo) + LEAST;
  // None outside Vietnam: a discount has an account of its own there.
  const lines = await receiptLineAmounts(doc);
  if (!lines.length) return null;
  return new Map(
    lines.flatMap((l) =>
      l.quantity
        ? [[l.index, { rate: l.posted.abs().div(Math.abs(l.quantity)), near }]]
        : []
    )
  );
}

/**
 * What came and has no bill, by price; `place` is its goods receipt. Of one with
 * several prices for the item, what its own bills have and what went back comes
 * off first. `isKnown`: what is left then is just what has no bill.
 */
async function cameLines(
  doc: Doc,
  waiting: Waits[],
  billed: BilledLine[],
  batch: string[]
): Promise<PricedCame[]> {
  const { fyo } = doc;
  const { PurchaseReceipt, PurchaseReceiptItem } = ModelNameEnum;
  const { PurchaseInvoice, PurchaseInvoiceItem } = ModelNameEnum;
  const LINE = ['parent', 'item', 'rate', 'quantity'];
  const rows = await inParts(
    fyo,
    PurchaseReceiptItem,
    LINE,
    'parent',
    waiting.map((x) => x.name)
  );
  const byKey = new Map<string, { rate: Money; quantity: number }[]>();
  const keyOf = (name: string, item: string) => `${name}\n${item}`;
  for (const r of rows) {
    const rate = fyo.pesa(text(r.rate || 0));
    if (rate.isZero()) continue;
    const key = keyOf(text(r.parent), text(r.item));
    const its = byKey.get(key) ?? [];
    byKey.set(key, its);
    const quantity = Math.abs(Number(r.quantity ?? 0));
    const same = its.find((x) => x.rate.eq(rate));
    if (same) same.quantity += quantity;
    else its.push({ rate, quantity });
  }
  const several = waiting
    .filter((x) => (byKey.get(keyOf(x.name, x.item))?.length ?? 0) > 1)
    .map((x) => x.name);
  /** Prices that are none of their goods receipt's. */
  const strange = new Set<string>();
  const takeOff = async (schemaName: string, link: string, of: string) => {
    const docs = (
      await inParts(
        fyo,
        schemaName,
        [
          'name',
          link,
          'exchangeRate',
          'submitted',
          'cancelled',
          'returnAgainst',
        ].filter(
          (f, i, all) =>
            all.indexOf(f) === i &&
            (f !== 'exchangeRate' || schemaName === PurchaseInvoice)
        ),
        link,
        several
      )
    ).filter(
      (r) =>
        r.name !== doc.name &&
        !Number(r.cancelled) &&
        (Number(r.submitted) || batch.includes(text(r.name))) &&
        (link === 'returnAgainst' || !r.returnAgainst)
    );
    const heads = new Map(docs.map((r) => [text(r.name), r]));
    for (const l of await inParts(fyo, of, LINE, 'parent', heads.keys())) {
      const head = heads.get(text(l.parent))!;
      const key = keyOf(text(head[link]), text(l.item));
      const at = billedLine(
        fyo,
        {
          parent: text(l.parent),
          item: l.item,
          rate: l.rate,
          quantity: Math.abs(Number(l.quantity ?? 0)),
        },
        Number(head.exchangeRate ?? 1) || 1
      );
      const its = byKey
        .get(key)
        ?.find(
          (x) =>
            Math.abs(x.rate.sub(at.rate).float) <= (at.near ?? 0) + LEAST &&
            x.quantity + LEAST >= at.quantity
        );
      if (its) its.quantity -= at.quantity;
      else strange.add(key);
    }
  };
  if (several.length) {
    await takeOff(PurchaseInvoice, 'backReference', PurchaseInvoiceItem);
    await takeOff(PurchaseReceipt, 'returnAgainst', PurchaseReceiptItem);
  }
  const isAt = (item: string, rate: Money) =>
    billed.some(
      (b) =>
        b.item === item &&
        Math.abs(b.rate.sub(rate).float) <= (b.near ?? 0) + LEAST
    );
  return waiting.flatMap(({ name, item, units }) => {
    const key = keyOf(name, item);
    const all = byKey.get(key) ?? [];
    const its = all.filter((l) => l.quantity > LEAST);
    const isKnown =
      all.length === 1 ||
      (!strange.has(key) &&
        Math.abs(its.reduce((n, l) => n + l.quantity, 0) - units) <= LEAST);
    // Where it can't be told, those at this price count as the ones without.
    const first = its.filter((l) => isAt(item, l.rate));
    let left = units;
    return [...first, ...its.filter((l) => !first.includes(l))].flatMap((l) => {
      const quantity = Math.min(left, l.quantity);
      left -= quantity;
      return quantity > LEAST
        ? [{ item, place: name, rate: l.rate, quantity, isKnown }]
        : [];
    });
  });
}
