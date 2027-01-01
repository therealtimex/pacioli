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
import { AGAIN } from './vatInCost';
import type { OtherPriceView } from './viewTypes';

const text = (v: unknown) => String(v ?? '');
const LEAST = 1e-6;

const FACT: HouseholdWords = {
  en: '{item}: {units} came in at {came} with {receipt}, and Pacioli has no bill for them. This bill has {billed}.',
  vi: '{item}: {units} đã nhập với giá {came} theo {receipt}, và Pacioli chưa có hóa đơn cho số hàng đó. Trên hóa đơn này là {billed}.',
  pl: '{item}: {units} przyjęto po {came} z {receipt}, a Pacioli nie ma na nie faktury. Na tej fakturze jest {billed}.',
};
/** Its price is what it posts for each unit then. */
const LESS: HouseholdWords = {
  en: 'The bill’s price is after its discount.',
  vi: 'Giá trên hóa đơn là giá đã trừ chiết khấu.',
  pl: 'Cena z faktury jest po rabacie.',
};
/** finance-architect's words, from here on. */
const IS_IT: HouseholdWords = {
  en: 'Is this bill for the goods on {receipts}? Check the supplier’s invoice, quantities, prices and exchange rate.',
  vi: 'Hóa đơn này có phải cho số hàng trên {receipts} không? Hãy kiểm tra hóa đơn của nhà cung cấp, số lượng, giá và tỷ giá.',
  pl: 'Czy ta faktura dotyczy towarów z {receipts}? Sprawdź fakturę dostawcy, ilości, ceny i kurs.',
};
const SAME: HouseholdWords = {
  en: 'If these are the same goods, don’t approve this draft. Have your agent make the bill from {receipts} and check it against the supplier’s invoice. Otherwise {amount} would stay on the account “{account}”.',
  vi: 'Nếu là cùng số hàng đó, đừng duyệt bản nháp này. Hãy yêu cầu agent lập hóa đơn từ {receipts} và đối chiếu với hóa đơn của nhà cung cấp. Nếu không, {amount} sẽ bị treo ở tài khoản “{account}”.',
  pl: 'Jeśli to te same towary, nie zatwierdzaj tego szkicu. Poproś agenta o utworzenie faktury z {receipts} i porównanie jej z fakturą dostawcy. Inaczej {amount} zostałoby na koncie „{account}”.',
};
/** Where no goods receipt, or more than one, has all that the bill has. */
const FIRST: HouseholdWords = {
  en: 'If these are the same goods, {amount} would stay on the account “{account}”. Don’t approve yet: first have your accountant compare the bill with each of these goods receipts.',
  vi: 'Nếu là cùng số hàng đó, {amount} sẽ bị treo ở tài khoản “{account}”. Đừng duyệt vội: trước hết hãy nhờ kế toán đối chiếu hóa đơn với từng phiếu nhập kho này.',
  pl: 'Jeśli to te same towary, {amount} zostałoby na koncie „{account}”. Jeszcze nie zatwierdzaj: najpierw niech księgowy porówna fakturę z każdym z tych przyjęć.',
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
  const unitsOf = (its: { item: string }[], item: string) =>
    its
      .filter((x) => x.item === item)
      .reduce(
        (n, x) =>
          n +
          Number((x as { units?: number }).units ?? (x as BilledLine).quantity),
        0
      );
  const items = [...new Set(billed.map((l) => l.item))].filter((item) => {
    const units = unitsOf(waiting, item);
    return units > LEAST && units + LEAST >= unitsOf(billed, item);
  });
  if (!items.length) return null;
  const decimals = decimalsOf(fyo);
  const isForeign =
    !!doc.currency && doc.currency !== fyo.singles.SystemSettings?.currency;
  const came = await cameLines(
    doc,
    waiting.filter((x) => items.includes(x.item)),
    billed
  );
  const goods: (PriceDifference & { receipt: string })[] = [];
  for (const item of items) {
    // At the bill's price first, then the oldest: one line for each receipt.
    const its = came.filter((l) => l.item === item).map((l) => ({ ...l }));
    const mine = billed.filter((l) => l.item === item).map((l) => ({ ...l }));
    const same = comparePrices(its, mine, true).differences;
    if (!same.length) continue;
    for (const d of same) {
      let units = d.quantity;
      for (const l of its.filter((x) => x.rate.eq(d.receiptRate))) {
        const quantity = Math.min(units, l.quantity);
        if (quantity <= LEAST) continue;
        units -= quantity;
        l.quantity -= quantity;
        const difference = d.invoiceRate.sub(d.receiptRate).mul(quantity);
        goods.push({ ...d, quantity, difference, receipt: l.place });
      }
    }
  }
  const named = goods.filter(
    (x) => !isRounding(x, decimals) && !(isForeign && isToTens(x, decimals))
  );
  if (!named.length) return null;
  const total = named.reduce((a, x) => a.sub(x.difference), fyo.pesa(0));
  const receipts = [...new Set(named.map((x) => x.receipt))];
  /** A goods receipt with all the goods that the bill has. */
  const whole = [...new Set(waiting.map((x) => x.name))].filter((name) =>
    [...new Set(waiting.map((x) => x.item))].every(
      (item) =>
        unitsOf(
          waiting.filter((x) => x.name === name),
          item
        ) +
          LEAST >=
        unitsOf(billed, item)
    )
  );
  const one = whole.length === 1 && receipts.every((r) => r === whole[0]);
  const fill = {
    receipts: receipts.join(', '),
    amount: amountIn(fyo, total.isNegative() ? total.neg() : total),
    account,
  };
  const paragraphs = [
    joinWords(
      named
        .map((x) =>
          fillReturnWords(FACT, {
            item: x.item,
            units: quantityText(x.quantity),
            came: amountIn(fyo, x.receiptRate),
            receipt: x.receipt,
            billed: amountIn(fyo, x.invoiceRate),
          })
        )
        .concat(posted ? [LESS] : [])
    ),
    joinWords([
      fillReturnWords(IS_IT, fill),
      fillReturnWords(one ? SAME : FIRST, fill),
    ]),
    SEPARATE,
  ];
  const ask = `Ask the Human whether this bill is for the goods on ${fill.receipts}, and compare the supplier's invoice, quantities, prices and exchange rate.`;
  return {
    account,
    amount: moneyToString(total),
    isTyped: true,
    goods: named.map((x) => ({
      item: x.item,
      receipts: [x.receipt],
      units: x.quantity,
      receiptRate: moneyToString(x.receiptRate),
      billRate: moneyToString(x.invoiceRate),
      amount: moneyToString(x.difference.neg()),
    })),
    words: {
      en: paragraphs.map((w) => w.en).join('\n'),
      vi: paragraphs.map((w) => w.vi).join('\n'),
      pl: paragraphs.map((w) => w.pl).join('\n'),
    },
    next: `${ask} ${
      one
        ? `If it is: discard_draft this bill, make it from ${fill.receipts} with draft_invoice_from_receipt (the same date, invoiceSeries, invoiceNumber, invoiceDate and lineTaxes), and put the supplier's prices, and a discount, on it with update_draft_invoice. Don't receive the goods again.`
        : "If it is: don't request approval yet. Tell the Human to have the accountant compare the bill with each of these goods receipts first."
    } If it is a separate purchase, go on with this bill. ${AGAIN}`,
  };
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

/** What came and has no bill, by price; `place` is its goods receipt. */
async function cameLines(
  doc: Doc,
  waiting: { name: string; item: string; units: number }[],
  billed: BilledLine[]
): Promise<CameLine[]> {
  const { fyo } = doc;
  const names = [...new Set(waiting.map((x) => x.name))];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['parent', 'item', 'rate', 'quantity'],
    filters: { parent: ['in', names] },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const isAt = (item: string, rate: Money) =>
    billed.some(
      (b) =>
        b.item === item &&
        Math.abs(b.rate.sub(rate).float) <= (b.near ?? 0) + LEAST
    );
  return waiting.flatMap(({ name, item, units }) => {
    const its = rows
      .filter((r) => r.parent === name && r.item === item)
      .map((r) => ({
        ...{ item, place: name, rate: fyo.pesa(text(r.rate ?? 0)) },
        quantity: Math.abs(Number(r.quantity ?? 0)),
      }))
      .filter((l) => !l.rate.isZero());
    // Which of its lines have a bill isn't known: those at this price don't.
    const first = its.filter((l) => isAt(item, l.rate));
    let left = units;
    return [...first, ...its.filter((l) => !first.includes(l))].flatMap((l) => {
      const quantity = Math.min(left, l.quantity);
      left -= quantity;
      return quantity > LEAST ? [{ ...l, quantity }] : [];
    });
  });
}
