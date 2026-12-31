/**
 * Issue 364: `goodsBack` beside
 * - a goods return: what it takes from its receipt or shipment, and how much of
 *   each line isn't returned after it;
 * - a bill or invoice made from a receipt or shipment whose goods went back
 *   without a note: which, and whether this bill has them all the same. A
 *   supplier may bill all that came in; until it is corrected, part of the bill
 *   isn't to be paid;
 * - a debit note, or a goods return, when the other one of the two is there for
 *   goods at another price (issue 379, otherGoodsBack.ts);
 * - a goods return entered after others of the goods were sold, and the cancel
 *   of one (issue 380, worthAlone.ts and enteredAgain.ts);
 * - a bill made from an order whose goods went back before it (issue 486,
 *   orderGoodsBack.ts).
 * `returned` on a receipt or shipment says what went back, by line. Read live,
 * for display only: not in contentHash, the snapshot or the signature.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  goodsBackOf,
  goodsKey,
  q,
  rateOf,
  str,
} from 'models/inventory/goodsBack';
import type {
  GoodsBack,
  Raw,
  SourceLine,
  TransferType,
} from 'models/inventory/goodsBack';
import { atPricesOf, linesOf } from 'models/inventory/noteFirst';
import type { Units } from 'models/inventory/noteFirst';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { quantityText } from 'models/inventory/quantities';
import { amountIn, joinWords } from './lateBills';
import { dateToISO, moneyToString } from './money';
import { enteredAgainNotes } from './enteredAgain';
import {
  billWords,
  noteWords,
  onBillBefore,
  orderBillWords,
  restWords,
} from './backBeforeBill';
import type { OnBill } from './backBeforeBill';
import { goodsBackAsks } from './goodsBackAsks';
import { orderBack } from './orderGoodsBack';
import { otherGoodsBack } from './otherGoodsBack';
import type { NamedBack } from './otherGoodsBack';
import { UNSURE, worthAloneNote } from './worthAlone';
import { dateWords } from './packs/lines';
import { noDeductionOn } from './vatNotDeducted';
import type { GoodsBackView, ReturnedView } from './viewTypes';

const TRANSFER: Record<string, TransferType> = {
  SalesInvoice: 'Shipment',
  PurchaseInvoice: 'PurchaseReceipt',
};

const WENT: Record<TransferType, HouseholdWords> = {
  PurchaseReceipt: {
    en: 'Went back from {source}: {units} ({returns}).',
    vi: 'Đã trả lại từ {source}: {units} ({returns}).',
    pl: 'Zwrócono z {source}: {units} ({returns}).',
  },
  Shipment: {
    en: 'The customer brought back from {source}: {units} ({returns}).',
    vi: 'Khách đã trả lại từ {source}: {units} ({returns}).',
    pl: 'Klient zwrócił z {source}: {units} ({returns}).',
  },
};
const KEPT: Record<TransferType, HouseholdWords> = {
  PurchaseReceipt: {
    en: "This bill doesn't include them.",
    vi: 'Hóa đơn này không tính số hàng đó.',
    pl: 'Ta faktura ich nie obejmuje.',
  },
  Shipment: {
    en: "This invoice doesn't include them.",
    vi: 'Hóa đơn này không tính số hàng đó.',
    pl: 'Ta faktura ich nie obejmuje.',
  },
};
const HAS: Record<TransferType, HouseholdWords> = {
  PurchaseReceipt: {
    en: 'This bill still includes {units} that went back.',
    vi: 'Hóa đơn này vẫn tính {units} đã trả lại.',
    pl: 'Ta faktura nadal obejmuje zwrócony towar: {units}.',
  },
  Shipment: {
    en: 'This invoice still includes {units} that came back.',
    vi: 'Hóa đơn này vẫn tính {units} khách đã trả lại.',
    pl: 'Ta faktura nadal obejmuje zwrócony towar: {units}.',
  },
};
const DRAFT: Record<TransferType, HouseholdWords> = {
  PurchaseReceipt: {
    en: "If the supplier's bill is for them too, ask the supplier to correct it. A credit is entered as a debit note. If they send a new bill for the goods you kept, cancel this one and enter the new one. If Pacioli can't cancel it because goods were sold since, enter a debit note for the goods that went back instead, and ask your accountant which bill to keep. If the supplier's bill is only for the goods you kept, correct the quantity here first.",
    vi: 'Nếu hóa đơn của nhà cung cấp có cả số hàng này, hãy yêu cầu họ xử lý hóa đơn. Nếu họ điều chỉnh giảm, nhập chứng từ trả lại hàng mua. Nếu họ gửi hóa đơn thay thế cho số hàng bạn giữ lại, hủy hóa đơn này và nhập hóa đơn mới. Nếu Pacioli không hủy được vì hàng đã được bán sau đó, hãy nhập chứng từ trả lại hàng mua cho số hàng đã trả lại, và hỏi kế toán cần lưu hóa đơn nào. Nếu hóa đơn của nhà cung cấp chỉ tính số hàng bạn giữ lại, hãy sửa số lượng ở đây trước.',
    pl: 'Jeśli faktura dostawcy też je obejmuje, poproś dostawcę o korektę. Fakturę korygującą wprowadza się jako korektę zakupu. Jeśli dostawca przyśle nową fakturę tylko za zatrzymany towar, anuluj tę i wprowadź nową. Jeśli Pacioli nie może jej anulować, bo towar został już sprzedany, wprowadź zamiast tego korektę zakupu na zwrócony towar i zapytaj księgowego, którą fakturę zachować. Jeśli faktura dostawcy obejmuje tylko zatrzymany towar, najpierw popraw tutaj ilość.',
  },
  Shipment: {
    en: 'If the invoice was sent for them too, enter it as it was sent, then a credit note. If not, correct the quantity here first.',
    vi: 'Nếu hóa đơn đã gửi có cả số hàng này, hãy nhập đúng như đã gửi, rồi nhập chứng từ hàng bán trả lại. Nếu chưa, hãy sửa số lượng ở đây trước.',
    pl: 'Jeśli wysłana faktura też je obejmuje, wprowadź ją tak, jak została wysłana, a potem korektę. Jeśli nie, najpierw popraw tutaj ilość.',
  },
};
const POSTED: Record<TransferType, HouseholdWords> = {
  PurchaseReceipt: {
    en: 'The supplier still has to correct the bill.',
    vi: 'Nhà cung cấp còn phải xử lý hóa đơn này.',
    pl: 'Dostawca musi jeszcze skorygować tę fakturę.',
  },
  Shipment: {
    en: 'The credit note for them is still missing.',
    vi: 'Còn thiếu chứng từ hàng bán trả lại cho số hàng này.',
    pl: 'Brakuje jeszcze korekty na ten towar.',
  },
};
const NOT_OWED: Record<TransferType, HouseholdWords> = {
  PurchaseReceipt: {
    en: "Until then, {amount} of it isn't yours to pay.",
    vi: 'Cho đến lúc đó, {amount} trong hóa đơn này không phải khoản bạn phải trả.',
    pl: 'Do tego czasu {amount} z niej nie jest do zapłaty.',
  },
  Shipment: {
    en: "Until then, {amount} of it isn't the customer's to pay.",
    vi: 'Cho đến lúc đó, {amount} trong hóa đơn này không phải khoản khách phải trả.',
    pl: 'Do tego czasu klient nie musi zapłacić {amount} z niej.',
  },
};
const IF_NOT_OWED: HouseholdWords = {
  en: "If the supplier's invoice has them and no new ones come for them, {amount} of it isn't yours to pay: the credit note takes that off.",
  vi: 'Nếu hóa đơn của nhà cung cấp có số hàng đó và không có hàng mới thay thế, bạn không phải trả {amount} trong hóa đơn: hóa đơn điều chỉnh giảm sẽ trừ khoản này.',
  pl: 'Jeśli faktura dostawcy je obejmuje, a nowy towar za nie nie przychodzi, {amount} z niej nie jest do zapłaty: odejmie to faktura korygująca.',
};
const IF_ASK_VAT: HouseholdWords = {
  en: 'Then ask your accountant before you deduct the VAT of those goods.',
  vi: 'Khi đó, hãy hỏi kế toán trước khi khấu trừ thuế GTGT của số hàng này.',
  pl: 'Zapytaj wtedy księgowego, zanim odliczysz VAT od tego towaru.',
};
const ASK_VAT: HouseholdWords = {
  en: 'Ask your accountant before you deduct the VAT of those goods.',
  vi: 'Hãy hỏi kế toán trước khi khấu trừ thuế GTGT của số hàng này.',
  pl: 'Zapytaj księgowego, zanim odliczysz VAT od tego towaru.',
};

const day = (iso: string): HouseholdWords => ({
  en: dateWords(iso, 'en'),
  vi: dateWords(iso, 'vi'),
  pl: iso.split('-').reverse().join('.'),
});
const list = (xs: HouseholdWords[], between = ', '): HouseholdWords => ({
  en: xs.map((x) => x.en).join(between),
  vi: xs.map((x) => x.vi).join(between),
  pl: xs.map((x) => x.pl).join(between),
});
const unitWords = (its: { item: string; quantity: number }[]) =>
  its.map((x) => `${x.quantity} × ${x.item}`).join(', ');

const headOf = async (fyo: Fyo, schemaName: TransferType, name: string) => {
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'order', 'returnAgainst', 'backReference'],
    filters: { name, submitted: true, cancelled: false },
  })) as Record<string, string | null>[];
  return row && !row.returnAgainst
    ? { name, date: '', order: row.order ?? '', invoice: row.backReference }
    : null;
};

/** By item, over the lines or batches that have it. */
const byItem = (its: { item: string; units: number }[]) => {
  const out = new Map<string, number>();
  for (const x of its) out.set(x.item, q((out.get(x.item) ?? 0) + x.units));
  return [...out]
    .filter(([, n]) => n > 0)
    .map(([item, quantity]) => ({ item, quantity }));
};

/** Goods that went back without a note, and how many this bill has. */
interface BackOnBill {
  key: string;
  item: string;
  batch: string;
  back: number;
  included: number;
  /** By the receipt's or shipment's prices, where the bill tells them. */
  parts: { included: number; rates: number[] }[];
}

/**
 * What this bill has of goods that went back without a note. Goods at several
 * prices count by price: a bill for just as many as were kept can still be for
 * the ones that went back.
 */
async function onBill(doc: Invoice, now: GoodsBack): Promise<BackOnBill[]> {
  const { fyo, schemaName } = doc;
  const rate = Number(doc.exchangeRate) || 1;
  const linesAs = (rows: Raw[], sign: number): Units[] =>
    rows
      .filter((r) => r.item && r.quantity)
      .map((r) => ({
        item: str(r.item),
        batch: str(r.batch),
        rate: rateOf(r) * rate,
        units: sign * Math.abs(Number(r.quantity)),
      }));
  const own = linesAs((doc.items ?? []) as unknown as Raw[], 1);
  const keys = new Set(own.map(goodsKey));
  if (doc.submitted) {
    const notes = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { returnAgainst: doc.name!, submitted: true, cancelled: false },
    })) as { name: string }[];
    if (notes.length)
      own.push(
        ...linesAs(
          (await fyo.db.getAllRaw(`${schemaName}Item`, {
            fields: ['item', 'batch', 'quantity', 'rate'],
            filters: { parent: ['in', notes.map((n) => n.name)] },
          })) as Raw[],
          -1
        )
      );
  }
  const all = [
    ...(await linesOf(fyo, now.billLines, schemaName)),
    ...(await linesOf(fyo, now.noteLines, schemaName)).map((l) => ({
      ...l,
      units: -l.units,
    })),
  ];
  const goods: BackOnBill[] = [];
  for (const key of keys) {
    const g = now.goods.get(key);
    if (!g) continue;
    const returned = now.returns
      .filter((r) => r.isPosted && !r.note)
      .flatMap((r) => r.lines)
      .filter((l) => goodsKey(l) === key);
    const back = total(returned);
    if (!back) continue;
    const isKey = (l: Units) => goodsKey(l) === key;
    const sums = [now.lines, returned, own, all].map((x) => x.filter(isKey));
    const at = sums.map((x) => atPricesOf(fyo, now, key, x));
    const isTold = at.every((x) => x);
    const included = (n: number[]) => {
      const [came, wentBack, mine, onBills] = n;
      const others = q(onBills - (doc.submitted ? mine : 0));
      const over = q(Math.max(0, others) + mine - (came - wentBack));
      return Math.max(0, Math.min(mine, wentBack, over));
    };
    const parts = isTold
      ? [...at[0]!.keys()].map((price) => ({
          included: included(at.map((x) => x!.get(price) ?? 0)),
          rates: [price],
        }))
      : [{ included: included(sums.map(total)), rates: returned.map(rateOf) }];
    goods.push({
      key,
      item: g.item,
      batch: g.batch,
      back,
      included: total(parts.map((p) => ({ units: p.included }))),
      parts,
    });
  }
  return goods;
}

const total = (its: { units: number }[]) =>
  q(its.reduce((a, l) => a + l.units, 0));

/** What `included` units of the bill come to, VAT included; null if untold. */
async function worthOf(
  doc: Invoice,
  its: { key: string; parts: BackOnBill['parts'] }[]
) {
  const { fyo } = doc;
  if (doc.isMultiCurrency) return null;
  let sum = fyo.pesa(0);
  let hasVat = false;
  const goods = its.flatMap(({ key, parts }) =>
    parts.map((p) => ({ key, ...p }))
  );
  for (const g of goods) {
    let open = g.included;
    const rows = (doc.items ?? [])
      .filter((r) => goodsKey(r) === g.key && r.quantity)
      .sort(
        (a, b) =>
          Number(g.rates.includes(rateOf(b))) -
          Number(g.rates.includes(rateOf(a)))
      );
    for (const r of rows) {
      const n = Math.min(open, Number(r.quantity));
      if (!(n > 0)) break;
      if (r.setItemDiscountAmount || r.itemDiscountPercent) return null;
      const tax = r.tax
        ? ((await fyo.doc.getDoc('Tax', r.tax)).details as Doc[])
        : [];
      const rate = tax.reduce((a, d) => a + Number(d.rate ?? 0), 0);
      if (rate) hasVat = true;
      sum = sum.add(
        r.amount!.mul(quantityText(n / Number(r.quantity))).mul(1 + rate / 100)
      );
      open = q(open - n);
    }
  }
  if (doc.discountPercent || !(doc.discountAmount?.isZero() ?? true))
    return { amount: null, hasVat };
  return { amount: sum, hasVat };
}

export async function goodsBackNote(doc: Doc): Promise<GoodsBackView | null> {
  if (doc.cancelled) return null;
  if (doc.schemaName === 'Shipment' || doc.schemaName === 'PurchaseReceipt')
    return doc.returnAgainst ? returnNote(doc) : restNote(doc);
  const schemaName = TRANSFER[doc.schemaName];
  if (schemaName && doc.returnAgainst) {
    const { other, billed, both, named } = await goodsBackAsks(doc);
    const asks = [both, other, billed].flatMap((x) => (x ? [x] : []));
    const before = await beforeNote(doc, named);
    if (!asks.length) return before;
    const { drafts = [], since = [], steps = [] } = other ?? {};
    const all = [...(before ? [before] : []), ...asks];
    const names = [...new Set(asks.flatMap((x) => x.names))];
    const filters = { name: ['in', names] };
    const rows = await doc.fyo.db.getAll(schemaName, {
      fields: ['name', 'date'],
      filters,
    });
    return {
      kind: 'note',
      source: { schemaName, name: asks[0].receipt },
      goods: [],
      returns: rows.map((r) => ({
        name: String(r.name),
        date: dateToISO(r.date) ?? '',
      })),
      ...(drafts.length ? { drafts } : {}),
      ...(since.length ? { since, steps } : {}),
      ...(before ? { bill: before.bill } : {}),
      ...(billed ? { billed: billed.names } : {}),
      words: linesOfWords(all.flatMap((x) => x.words ?? [])),
      above: joinWords(all.flatMap((x) => x.above ?? [])),
    };
  }
  if (!schemaName) return null;
  const { fyo } = doc;
  const invoice = doc as Invoice;
  if (!doc.backReference) return orderNote(invoice);
  const head = await headOf(fyo, schemaName, String(doc.backReference));
  if (!head || head.invoice) return null;
  const now = await goodsBackOf(fyo, schemaName, head);
  const all = await onBill(invoice, now);
  if (!all.length) return null;
  // Issue 425: those that went back before a supplier's bill, by its prices.
  const before = await stillAsked(invoice, now, await onBillBefore(invoice));
  const goods = all.map((g) => withoutBefore(g, before, !!doc.submitted));
  const its = new Set(goods.map((g) => g.key));
  const returns = now.returns
    .filter(
      (r) => r.isPosted && !r.note && r.lines.some((l) => its.has(goodsKey(l)))
    )
    .map(({ name, date }) => ({ name, date }));
  const included = goods.filter((g) => g.included > 0);
  const what = unitWords(
    byItem(goods.map((g) => ({ item: g.item, units: g.back })))
  );
  const words = [wentBack(schemaName, head.name, what, returns)];
  let notOwed: string | null = null;
  let above: HouseholdWords | null = null;
  const said = billWords(invoice, before);
  if (said.words.length) {
    const [went] = words.splice(0);
    words.push(...said.words, went);
    if (said.above.length) above = linesOfWords(said.above);
    if (doc.submitted) words.push(...(await ifOnBill(invoice, all, before)));
  }
  if (!included.length) {
    if (!said.words.length) words.push(KEPT[schemaName]);
  } else {
    above = fillReturnWords(HAS[schemaName], {
      units: unitWords(
        byItem(included.map((g) => ({ item: g.item, units: g.included })))
      ),
    });
    words.push(above);
    if (!doc.submitted) words.push(DRAFT[schemaName]);
    else {
      words.push(POSTED[schemaName]);
      const worth = await worthOf(invoice, included);
      if (worth?.amount) {
        const amount = fyo.pesa(worth.amount.round());
        notOwed = moneyToString(amount);
        words.push(
          fillReturnWords(NOT_OWED[schemaName], {
            amount: amountIn(fyo, amount),
          })
        );
      }
      if (
        worth?.hasVat &&
        schemaName === 'PurchaseReceipt' &&
        isVietnamCompany(fyo) &&
        !(await noDeductionOn(fyo, dateToISO(doc.date) ?? ''))
      )
        words.push(ASK_VAT);
    }
  }
  return {
    kind: 'bill',
    source: { schemaName, name: head.name },
    goods: goods.map((g) => ({
      item: g.item,
      ...(g.batch ? { batch: g.batch } : {}),
      back: g.back,
      included: g.included,
    })),
    returns,
    ...(notOwed ? { notOwed } : {}),
    words: said.words.length ? linesOfWords(words) : joinWords(words),
    ...(above ? { above } : {}),
  };
}

const wentBack = (
  schemaName: TransferType,
  source: string,
  units: string,
  returns: { name: string; date: string }[]
) =>
  fillReturnWords(WENT[schemaName], {
    source,
    units,
    returns: list(
      returns.map((r) =>
        fillReturnWords(
          {
            en: `${r.name}, {day}`,
            vi: `${r.name}, {day}`,
            pl: `${r.name}, {day}`,
          },
          { day: day(r.date) }
        )
      ),
      '; '
    ),
  });

/** Issue 486: on a supplier's bill made from the order. */
async function orderNote(bill: Invoice): Promise<GoodsBackView | null> {
  const its = await orderBack(bill);
  if (!its) return null;
  const { asked, receipts, returns } = its;
  const { words, above } = orderBillWords(bill, asked);
  const goods = asked.map((x) => ({
    ...{ key: x.key, item: x.item, batch: x.batch, back: x.back },
    included: x.untold,
    parts: [{ included: x.untold, rates: [] }],
  }));
  // Its amount is known only where all of the item is in one batch.
  const isOne = goods.every((g) =>
    (bill.items ?? []).every((l) => l.item !== g.item || goodsKey(l) === g.key)
  );
  const what = unitWords(
    byItem(goods.map((g) => ({ item: g.item, units: g.back })))
  );
  words.push(wentBack('PurchaseReceipt', receipts.join(', '), what, returns));
  if (bill.submitted && isOne)
    words.push(...(await ifOnBill(bill, goods, asked)));
  return {
    kind: 'bill',
    source: { schemaName: 'PurchaseReceipt', name: receipts[0] },
    goods: goods.map((g) => ({
      item: g.item,
      ...(g.batch ? { batch: g.batch } : {}),
      back: g.back,
      included: 0,
    })),
    returns,
    words: linesOfWords(words),
    above: linesOfWords(above),
  };
}

/** Issue 425: on a posted bill, less what its debit notes gave back. */
async function stillAsked(
  bill: Invoice,
  now: GoodsBack,
  before: OnBill[]
): Promise<OnBill[]> {
  if (!bill.submitted || !before.some((x) => x.untold)) return before;
  const notes = (await bill.fyo.db.getAllRaw(bill.schemaName, {
    fields: ['name'],
    filters: { returnAgainst: bill.name!, submitted: true, cancelled: false },
  })) as { name: string }[];
  if (!notes.length) return before;
  const credited = (await bill.fyo.db.getAllRaw(`${bill.schemaName}Item`, {
    fields: ['item', 'batch', 'quantity'],
    filters: { parent: ['in', notes.map((n) => n.name)] },
  })) as Raw[];
  const back = now.returns.filter((r) => r.isPosted).flatMap((r) => r.lines);
  return before.map((x) => {
    const isIts = (l: { item?: unknown; batch?: unknown }) =>
      str(l.item) === x.item && str(l.batch) === x.batch;
    const given = credited
      .filter(isIts)
      .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
    const open = Math.max(0, q(total(back.filter(isIts)) - given));
    const untold = Math.min(x.untold, open);
    return { ...x, untold, missing: Math.min(x.missing, untold) };
  });
}

/** Issue 425: what isn't owed if a posted bill has those that went back. */
async function ifOnBill(
  bill: Invoice,
  all: BackOnBill[],
  before: OnBill[]
): Promise<HouseholdWords[]> {
  const its = all.flatMap((g) => {
    const x = before.find((b) => goodsKey(b) === g.key);
    return x?.untold ? [{ ...g, untold: x.untold }] : [];
  });
  // Some went back after it, or not all of them are asked about.
  if (its.some((g) => g.included !== g.untold)) return [];
  const worth = await worthOf(bill, its);
  const { fyo } = bill;
  const words: HouseholdWords[] = [];
  if (worth?.amount) {
    const amount = amountIn(fyo, fyo.pesa(worth.amount.round()));
    words.push(fillReturnWords(IF_NOT_OWED, { amount }));
  }
  if (
    worth?.hasVat &&
    isVietnamCompany(fyo) &&
    !(await noDeductionOn(fyo, dateToISO(bill.date) ?? ''))
  )
    words.push(IF_ASK_VAT);
  return words;
}

/** Each on a line of its own. */
const linesOfWords = (xs: HouseholdWords[]): HouseholdWords => ({
  en: xs.map((x) => x.en).join('\n'),
  vi: xs.map((x) => x.vi).join('\n'),
  pl: xs.map((x) => x.pl).join('\n'),
});

/** What the bill has of goods that went back after it, or that is known. */
function withoutBefore(
  g: BackOnBill,
  before: OnBill[],
  isPosted: boolean
): BackOnBill {
  const x = before.find((b) => goodsKey(b) === g.key);
  if (!x || !(x.leftOff || x.untold)) return g;
  let open = isPosted ? Math.max(0, q(g.included - x.leftOff - x.untold)) : 0;
  const parts = g.parts.map((p) => {
    const included = Math.min(open, p.included);
    open = q(open - included);
    return { ...p, included };
  });
  return {
    ...g,
    parts,
    included: total(parts.map((p) => ({ units: p.included }))),
  };
}

/** Issue 425: on a debit note, goods that had gone back before its bill. */
async function beforeNote(
  doc: Doc,
  named: NamedBack[]
): Promise<GoodsBackView | null> {
  const its = await noteWords(doc, named);
  if (!its) return null;
  const words = linesOfWords(its.words);
  return {
    kind: 'note',
    source: { schemaName: 'PurchaseReceipt', name: its.receipt },
    goods: [],
    returns: [],
    bill: its.bill,
    words,
    above: words,
  };
}

/** Issue 425: on the goods receipt for the rest of a bill. */
async function restNote(doc: Doc): Promise<GoodsBackView | null> {
  const its = await restWords(doc, async (bill, before) => {
    const receipt = String(bill.backReference);
    const head = await headOf(doc.fyo, 'PurchaseReceipt', receipt);
    if (!head) return before;
    const now = await goodsBackOf(doc.fyo, 'PurchaseReceipt', head);
    return stillAsked(bill, now, before);
  });
  if (!its) return null;
  const { bill, words } = its;
  return {
    kind: 'bill',
    source: { schemaName: 'PurchaseReceipt', name: String(bill.backReference) },
    goods: [],
    returns: [],
    bill: bill.name!,
    words: linesOfWords(words),
    above: linesOfWords(words),
  };
}

const lineOut = (fyo: Fyo, l: SourceLine) => ({
  line: l.row,
  item: l.item,
  ...(l.batch ? { batch: l.batch } : {}),
  location: l.location,
  rate: moneyToString(fyo.pesa(String(l.rate ?? 0))),
  came: l.units,
});

/** A goods return: what of each line goes, and what isn't returned after. */
async function returnNote(doc: Doc): Promise<GoodsBackView | null> {
  const { fyo } = doc;
  const schemaName = doc.schemaName as TransferType;
  const head = await headOf(fyo, schemaName, String(doc.returnAgainst));
  if (!head) return null;
  // Another draft may never post: it has taken nothing back yet.
  const isPosted = true;
  // Finding AR (v0.4.59): a posted one says what wasn't returned after it,
  // not after the ones posted since.
  const later = doc.submitted ? await postedAfter(doc, head.name) : [];
  const [now, without] = [
    await goodsBackOf(fyo, schemaName, head, {
      isPosted,
      also: doc.name,
      except: later,
    }),
    await goodsBackOf(fyo, schemaName, head, {
      isPosted,
      except: [doc.name!, ...later],
    }),
  ];
  const before = new Map(without.lines.map((l) => [l.row, l.left]));
  const goods = now.lines
    .map((l) => ({
      ...lineOut(fyo, l),
      goes: q((before.get(l.row) ?? 0) - l.left),
      notReturned: l.left,
    }))
    .filter((l) => l.goes > 0);
  if (!goods.length) return null;
  const left = wentBackOn(doc);
  const other = await otherGoodsBack(doc);
  const { stays, above: staysAbove, unsure } = await staysNote(doc);
  const above = [...(other ? [other.above] : []), ...staysAbove];
  return {
    kind: 'return',
    source: { schemaName, name: head.name },
    goods,
    returns: [],
    ...(doc.submitted ? { isPosted: true } : {}),
    ...(left ? { wentBackOn: left } : {}),
    ...(other ? { waiting: { notes: other.names, words: other.words } } : {}),
    ...(stays.length ? { stays } : {}),
    ...(unsure ? { unsure } : {}),
    ...(above.length ? { above: joinWords(above) } : {}),
  };
}

/** Issue 380: what a goods return's draft leaves, if posted now. */
export async function staysNote(doc: Doc) {
  const receipts = new Set<string>();
  const worth = await worthAloneNote(doc, (name) => receipts.add(name));
  const { stays, above } = await enteredAgainNotes(
    doc,
    wentBackOn(doc),
    worth?.date
  );
  return {
    stays: [...(worth ? [worth.stays] : []), ...stays],
    above: [...(worth ? [worth.above] : []), ...above],
    unsure: receipts.size
      ? fillReturnWords(UNSURE, { receipt: [...receipts].join(', ') })
      : null,
  };
}

/** The posted returns of the same receipt or shipment after this one. */
async function postedAfter(doc: Doc, head: string): Promise<string[]> {
  const rows = (await doc.fyo.db.getAllRaw(doc.schemaName, {
    fields: ['name', 'date', 'created'],
    filters: { returnAgainst: head, submitted: true, cancelled: false },
  })) as { name: string; date: unknown; created: unknown }[];
  const key = (r: { date: unknown; created: unknown; name: string }) =>
    `${String(r.date).slice(0, 10)}\u0000${String(r.created ?? '')}\u0000${
      r.name
    }`;
  const mine = rows.find((r) => r.name === doc.name);
  if (!mine) return [];
  return rows.filter((r) => key(r) > key(mine)).map((r) => r.name);
}

/**
 * The day the goods really left, when it is before the return's date:
 * draft_stock_return keeps it at the start of the return's notes
 * (models/inventory/stockReturn.ts, "wentBackOn: note"). Anybody can edit
 * the notes of a draft, so the page says it is what the notes give (518a791c
 * and agent-dev, v0.4.60), and only a real calendar day is taken.
 */
function wentBackOn(doc: Doc): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?::|$)/.exec(String(doc.terms ?? ''));
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (
    real.getUTCFullYear() !== y ||
    real.getUTCMonth() !== mo - 1 ||
    real.getUTCDate() !== d
  )
    return undefined;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  const date = String(doc.date ?? '').slice(0, 10);
  return day < date ? day : undefined;
}

/** What went back of a receipt's or shipment's goods, by line; {} if none. */
export async function returnedField(
  doc: Doc
): Promise<{ returned?: ReturnedView }> {
  const { fyo } = doc;
  const { schemaName } = doc;
  if (
    (schemaName !== 'Shipment' && schemaName !== 'PurchaseReceipt') ||
    doc.returnAgainst ||
    !doc.submitted ||
    doc.cancelled
  )
    return {};
  const head = {
    name: doc.name!,
    date: '',
    order: (doc.order as string) ?? '',
  };
  const now = await goodsBackOf(fyo, schemaName, head, { isPosted: true });
  if (!now.returns.length) return {};
  const open = [];
  for (const { name } of now.bills) {
    const bill = await fyo.doc.getDoc(
      schemaName === 'Shipment' ? 'SalesInvoice' : 'PurchaseInvoice',
      name
    );
    const note = await goodsBackNote(bill);
    if (note?.above) open.push({ name, words: note.words! });
  }
  return {
    returned: {
      lines: now.lines.map((l) => ({
        ...lineOut(fyo, l),
        back: q(l.units - l.left),
        notReturned: l.left,
      })),
      returns: now.returns.map((r) => ({
        schemaName,
        name: r.name,
        date: r.date,
        status: r.isPosted ? ('Posted' as const) : ('Draft' as const),
      })),
      ...(open.length ? { toCorrect: open } : {}),
    },
  };
}

/** `{ goodsBack }` for an answer, only when there is something to say. */
export async function goodsBackField(
  doc: Doc
): Promise<{ goodsBack?: GoodsBackView }> {
  const note = await goodsBackNote(doc);
  return note ? { goodsBack: note } : {};
}
