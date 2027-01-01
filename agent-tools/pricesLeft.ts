/**
 * Pacioli (issues 460, 434): Month end's lists of what bills left on goods
 * received not yet invoiced by their prices, each goods receipt on one of them:
 *
 * - `otherPrices`: billed at another price (otherPriceNote.ts);
 * - `typedBillsLeft`: bills typed by themselves that may belong to goods without
 *   a bill (models/inventory/typedPairs.ts), at another price, or without their
 *   VAT or discount. A question, as nothing links the two;
 * - `smallPricesLeft`: what a unit price rounded to tens left, in one row that
 *   opens, until it is put right (finance-architect).
 */
import type { Fyo } from 'fyo';
import { isToTens } from 'models/inventory/billedPrices';
import {
  leftAtOtherPrice,
  LeftAtOtherPrice,
  leftBy,
  leftByTyped,
} from 'models/inventory/otherPrice';
import type { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { quantityText } from 'models/inventory/quantities';
import { decimalsOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { companyCurrency } from './helpers';
import { amountIn, joinWords } from './lateBills';
import { moneyToString } from './money';
import {
  abs,
  after,
  CLOSE,
  LEFT,
  leftList,
  namedBy,
  NONE,
  otherPricesLeft,
  unnamedWords,
  unsureWords,
} from './otherPriceNote';
import type { LeftListOptions } from './orderVatNote';
import { inParts } from './salesAcrossPeriods';
import type { OtherPricesLeft, SmallPricesLeft } from './viewTypes';

const text = (v: unknown) => String(v ?? '');

const COUNT: Record<'one' | 'more', HouseholdWords> = {
  one: {
    en: '1 separately entered bill may match goods receipts.',
    vi: '1 hóa đơn nhập riêng có thể khớp với phiếu nhập kho.',
    pl: 'Liczba faktur wprowadzonych osobno, które mogą odpowiadać przyjęciom towaru: 1.',
  },
  more: {
    en: '{count} separately entered bills may match goods receipts.',
    vi: '{count} hóa đơn nhập riêng có thể khớp với phiếu nhập kho.',
    pl: 'Liczba faktur wprowadzonych osobno, które mogą odpowiadać przyjęciom towaru: {count}.',
  },
};
const TODO: HouseholdWords = {
  en: 'Check each suggested match against the supplier’s invoice{close}. Pacioli hasn’t linked the documents. If they concern different purchases, make no entry for this suggestion. If they match or you’re unsure, show your accountant the documents and any earlier corrections before making an entry, entering another bill or cancelling anything. The “Goods received, not yet invoiced” report still shows the documents separately. If a correction is needed, include the receipt or bill number in the entry’s description to help Month end identify it.',
  vi: 'Hãy đối chiếu từng trường hợp được gợi ý với hóa đơn của nhà cung cấp{close}. Pacioli chưa liên kết các chứng từ này. Nếu chúng thuộc các lần mua khác nhau, đừng lập bút toán theo gợi ý này. Nếu chúng khớp hoặc bạn chưa chắc, hãy cho kế toán xem các chứng từ và mọi điều chỉnh trước đó trước khi lập bút toán, nhập thêm hóa đơn hoặc hủy chứng từ. Báo cáo “Hàng đã nhận, chưa có hóa đơn” vẫn hiển thị riêng các chứng từ. Nếu cần điều chỉnh, hãy ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải để giúp Pacioli nhận diện bút toán khi khóa sổ cuối tháng.',
  pl: 'Sprawdź każde proponowane dopasowanie z fakturą dostawcy{close}. Pacioli nie powiązało tych dokumentów. Jeśli dotyczą różnych zakupów, nie księguj niczego na podstawie tej sugestii. Jeśli do siebie pasują lub masz wątpliwości, pokaż dokumenty i wcześniejsze korekty księgowej lub księgowemu przed dokonaniem zapisu, wprowadzeniem kolejnej faktury lub anulowaniem dokumentu. Raport „Towary otrzymane, a niezafakturowane” nadal pokazuje dokumenty osobno. Jeśli potrzebna jest korekta, podaj w opisie zapisu numer przyjęcia lub faktury, aby ułatwić rozpoznanie zapisu przy zamknięciu miesiąca.',
};
const MAYBE: HouseholdWords = {
  en: 'may relate to the same purchase as {bills}.',
  vi: 'có thể thuộc cùng lần mua với {bills}.',
  pl: 'może dotyczyć tego samego zakupu co {bills}.',
};
const PRICE: HouseholdWords = {
  en: '{item}: {units} came in at {came}, and {bill} has {billed}.',
  vi: '{item}: {units} nhập với giá {came}, trên {bill} là {billed}.',
  pl: '{item}: {units} przyjęto po {came}, a na {bill} jest {billed}.',
};
const VAT: HouseholdWords = {
  en: 'If they match, the unit prices agree, but the cost of the goods may exclude non-deductible VAT.',
  vi: 'Nếu các chứng từ khớp nhau, đơn giá giống nhau nhưng giá trị hàng mua có thể chưa bao gồm thuế GTGT không được khấu trừ.',
  pl: 'Jeśli dokumenty do siebie pasują, ceny jednostkowe są zgodne, ale koszt towarów może nie uwzględniać VAT niepodlegającego odliczeniu.',
};
const DISCOUNT: HouseholdWords = {
  en: 'If they match, the unit prices agree, but the discount may not have reduced the cost of the goods.',
  vi: 'Nếu các chứng từ khớp nhau, đơn giá giống nhau nhưng chiết khấu có thể chưa được trừ khỏi giá trị hàng mua.',
  pl: 'Jeśli dokumenty do siebie pasują, ceny jednostkowe są zgodne, ale rabat mógł nie obniżyć kosztu towarów.',
};
/** `amount` with its side. */
const IF_SO: Record<'open' | 'after' | 'even' | 'linked', HouseholdWords> = {
  open: {
    en: 'If they match, the difference for these documents on “{account}” is {amount}.',
    vi: 'Nếu các chứng từ khớp nhau, chênh lệch của các chứng từ này trên tài khoản “{account}” là {amount}.',
    pl: 'Jeśli dokumenty do siebie pasują, różnica dla tych dokumentów na koncie „{account}” wynosi {amount}.',
  },
  after: {
    en: 'If they match, the difference for these documents on “{account}” is {amount} after taking {entries} into account.',
    vi: 'Nếu các chứng từ khớp nhau, chênh lệch của các chứng từ này trên tài khoản “{account}” là {amount} sau khi tính cả {entries}.',
    pl: 'Jeśli dokumenty do siebie pasują, różnica dla tych dokumentów na koncie „{account}” wynosi {amount} po uwzględnieniu {entries}.',
  },
  even: {
    en: 'If they match, the differences cancel out on “{account}” for these documents. Check stock values and costs by item. They may still be wrong.',
    vi: 'Nếu các chứng từ khớp nhau, các khoản chênh lệch của chúng trên tài khoản “{account}” bù trừ hết cho nhau. Hãy kiểm tra giá trị tồn kho và chi phí của từng mặt hàng vì các số liệu này vẫn có thể sai.',
    pl: 'Jeśli dokumenty do siebie pasują, różnice dla tych dokumentów na koncie „{account}” wzajemnie się równoważą. Sprawdź wartość zapasów i koszty poszczególnych towarów. Nadal mogą być błędne.',
  },
  /** Where the bill was made from its goods receipt. */
  linked: {
    en: 'The difference for these documents on “{account}” is {amount}.',
    vi: 'Chênh lệch của các chứng từ này trên tài khoản “{account}” là {amount}.',
    pl: 'Różnica dla tych dokumentów na koncie „{account}” wynosi {amount}.',
  },
};
const WITH_VAT: HouseholdWords = {
  en: 'Check the non-deductible VAT too.',
  vi: 'Hãy kiểm tra cả thuế GTGT không được khấu trừ.',
  pl: 'Sprawdź też VAT niepodlegający odliczeniu.',
};
const RATE: HouseholdWords = {
  en: 'The bill is in {currency}: the exchange rate may explain the price difference, or a part of it.',
  vi: 'Hóa đơn bằng {currency}: chênh lệch giá, hoặc một phần chênh lệch, có thể do tỷ giá.',
  pl: 'Faktura jest w {currency}: kurs może wyjaśniać różnicę w cenie albo jej część.',
};
const SMALL: Record<'one' | 'more', HouseholdWords> = {
  one: {
    en: 'Small differences on “{account}” · 1 receipt · {amounts}.',
    vi: 'Chênh lệch nhỏ trên tài khoản “{account}” · 1 phiếu nhập kho · {amounts}.',
    pl: 'Małe różnice na koncie „{account}” · 1 przyjęcie · {amounts}.',
  },
  more: {
    en: 'Small differences on “{account}” · {count} receipts · {amounts}.',
    vi: 'Chênh lệch nhỏ trên tài khoản “{account}” · {count} phiếu nhập kho · {amounts}.',
    pl: 'Małe różnice na koncie „{account}” · przyjęcia: {count} · {amounts}.',
  },
};
const SIDES: Record<'debit' | 'credit' | 'both', HouseholdWords> = {
  debit: { en: '{debit} debit', vi: 'Nợ {debit}', pl: 'Wn {debit}' },
  credit: { en: '{credit} credit', vi: 'Có {credit}', pl: 'Ma {credit}' },
  both: {
    en: '{debit} debit, {credit} credit, net {net}',
    vi: 'Nợ {debit}, Có {credit}, chênh lệch ròng {net}',
    pl: 'Wn {debit}, Ma {credit}, netto {net}',
  },
};
const SMALL_TODO: HouseholdWords = {
  en: 'Check the receipts, bills and any earlier corrections before making an entry. Confirm that the documents belong together. Rounding unit prices to the nearest ten may explain the differences. Don’t correct the same difference twice.',
  vi: 'Trước khi lập bút toán, hãy kiểm tra các phiếu nhập kho, hóa đơn và mọi điều chỉnh trước đó. Hãy xác nhận các chứng từ thuộc cùng lần mua. Chênh lệch có thể do làm tròn đơn giá đến hàng chục. Đừng điều chỉnh cùng một khoản chênh lệch hai lần.',
  pl: 'Przed dokonaniem zapisu sprawdź przyjęcia, faktury i wcześniejsze korekty. Upewnij się, że dokumenty dotyczą tego samego zakupu. Różnice mogą wynikać z zaokrąglenia cen jednostkowych do pełnych dziesiątek. Nie koryguj tej samej różnicy dwa razy.',
};

export interface PriceLists {
  otherPrices: OtherPricesLeft | null;
  typedBillsLeft: OtherPricesLeft | null;
  smallPricesLeft: SmallPricesLeft | null;
}
type Found = Awaited<ReturnType<typeof leftAtOtherPrice>>;
type Bills = Map<string, Record<string, unknown>>;

/** `readPaired`: the same account, with typed bills where they may belong. */
export async function priceLists(
  fyo: Fyo,
  toDate: string,
  options: LeftListOptions & {
    read: typeof receivedNotBilled;
    readPaired: typeof receivedNotBilled;
  }
): Promise<PriceLists> {
  const notSaid = (found: Found): Found => {
    const receipts = (found?.receipts ?? []).filter(
      (x) =>
        !x.receipt.receipts.some((r) =>
          options.isSaid(r, !x.isUnsure && !x.moves.length)
        )
    );
    return found && receipts.length ? { ...found, receipts } : null;
  };
  const found = notSaid(await leftAtOtherPrice(fyo, toDate, options.read));
  // Only with a bill and a goods receipt that nothing has put together.
  const plain = await options.read(fyo, toDate);
  const canPair =
    plain.receipts.some((x) => !x.invoices.length) &&
    plain.unattributed.some(
      (u) => u.referenceType === (ModelNameEnum.PurchaseInvoice as string)
    );
  const typed = canPair
    ? notSaid(await leftByTyped(fyo, toDate, options.readPaired))
    : null;
  const all = [...(found?.receipts ?? []), ...(typed?.receipts ?? [])];
  const none = { typedBillsLeft: null, smallPricesLeft: null };
  if (!all.length) return { otherPrices: null, ...none };
  const bills: Bills = new Map(
    (
      await inParts(
        fyo,
        ModelNameEnum.PurchaseInvoice,
        ['name', 'currency', 'vatPostedTo'],
        'name',
        all.flatMap((x) => x.receipt.invoices)
      )
    ).map((r) => [text(r.name), r])
  );
  const small = all.filter((x) => isSmall(fyo, x, bills));
  const without = (of: Found): Found => {
    const receipts = of?.receipts.filter((x) => !small.includes(x)) ?? [];
    return of && receipts.length ? { ...of, receipts } : null;
  };
  const others = without(found);
  const pairs = without(typed);
  return {
    otherPrices: others
      ? await otherPricesLeft(fyo, toDate, { ...options, found: others })
      : null,
    typedBillsLeft: pairs ? typedList(fyo, pairs, bills, options) : null,
    smallPricesLeft: small.length
      ? smallList(fyo, (found ?? typed)!.account, small, options)
      : null,
  };
}

/** Nothing but unit prices rounded to tens, with VAT that is deducted. */
function isSmall(fyo: Fyo, x: LeftAtOtherPrice, bills: Bills): boolean {
  const its = x.receipt.byPrice?.differences;
  if (!its || x.isUnsure || after(x).length) return false;
  // A small discount on many units would pass for rounding.
  if (x.receipt.byPrice?.isDiscounted) return false;
  const decimals = decimalsOf(fyo);
  const own = companyCurrency(fyo);
  const sum = its.reduce((a, d) => a + d.difference.float, 0);
  // What another line's price left would be in it as well.
  const units = its.reduce((n, d) => n + d.quantity, 0);
  const most = (units / 2 + its.length + 1) * 10 ** -decimals;
  return (
    its.every((d) => isToTens(d, decimals)) &&
    x.receipt.invoices.every((name) => {
      const bill = bills.get(name);
      return (
        !!bill?.currency && bill.currency !== own && bill.vatPostedTo !== 'Cost'
      );
    }) &&
    Math.abs(x.amount.float + sum) <= most
  );
}

const isInCost = (x: LeftAtOtherPrice, bills: Bills) =>
  x.receipt.invoices.some((name) => bills.get(name)?.vatPostedTo === 'Cost');

const priceWords = (fyo: Fyo, x: LeftAtOtherPrice, words: HouseholdWords) =>
  (x.receipt.byPrice?.differences ?? []).map((d) =>
    fillReturnWords(words, {
      item: d.item,
      units: quantityText(d.quantity),
      came: amountIn(fyo, d.receiptRate),
      billed: amountIn(fyo, d.invoiceRate),
      bill: d.invoice,
    })
  );
const maybe = (x: LeftAtOtherPrice) =>
  fillReturnWords(MAYBE, { bills: x.receipt.invoices.join(', ') });

/** With its side, unless it is 0. */
const sided = (fyo: Fyo, m: Money): HouseholdWords => {
  const amount = amountIn(fyo, abs(m));
  return m.isZero()
    ? amount
    : fillReturnWords(SIDES[m.isPositive() ? 'credit' : 'debit'], {
        ...{ debit: amount, credit: amount },
      });
};

function typedList(
  fyo: Fyo,
  found: NonNullable<Found>,
  bills: Bills,
  options: LeftListOptions
): OtherPricesLeft {
  const { receipts: its, account, unnamed } = found;
  const own = companyCurrency(fyo);
  const ifSo = (x: LeftAtOtherPrice) => {
    if (x.isUnsure)
      return fillReturnWords(unsureWords(x), { account, entries: namedBy(x) });
    const way = after(x).length ? 'after' : x.amount.isZero() ? 'even' : 'open';
    return fillReturnWords(IF_SO[way], {
      ...{ account, entries: namedBy(x) },
      amount: sided(fyo, x.amount),
    });
  };
  const count = new Set(its.flatMap((x) => x.receipt.invoices)).size;
  return leftList(fyo, {
    ...{ its, account, isYearEnd: options.isYearEnd },
    listed: its.slice(0, options.limit),
    // No sum: of both sides, it would be no balance.
    summary: () =>
      fillReturnWords(COUNT[count === 1 ? 'one' : 'more'], {
        count: String(count),
      }),
    todo: joinWords([
      fillReturnWords(TODO, { close: options.isYearEnd ? CLOSE : NONE }),
      ...unnamedWords(fyo, unnamed),
    ]),
    words: (x) => {
      const { kind } = leftBy(x.receipt)!;
      const currencies = new Set(
        x.receipt.invoices.map((name) => text(bills.get(name)?.currency))
      );
      return [
        maybe(x),
        ...(kind === 'price'
          ? priceWords(fyo, x, PRICE)
          : [kind === 'vat' ? VAT : DISCOUNT]),
        ifSo(x),
        ...(kind !== 'vat' && isInCost(x, bills) && !x.isUnsure
          ? [WITH_VAT]
          : []),
        ...(kind === 'price'
          ? [...currencies]
              .filter((c) => c && c !== own)
              .map((currency) => fillReturnWords(RATE, { currency }))
          : []),
      ];
    },
  });
}

function smallList(
  fyo: Fyo,
  account: string,
  its: LeftAtOtherPrice[],
  options: LeftListOptions
): SmallPricesLeft {
  const zero = fyo.pesa(0);
  const sum = (all: LeftAtOtherPrice[]) =>
    all.reduce((a: Money, x) => a.add(abs(x.amount)), zero);
  const debit = sum(its.filter((x) => x.amount.isNegative()));
  const credit = sum(its.filter((x) => x.amount.isPositive()));
  const net = credit.sub(debit);
  const side = debit.isZero() ? 'credit' : credit.isZero() ? 'debit' : 'both';
  const amounts = fillReturnWords(SIDES[side], {
    debit: amountIn(fyo, debit),
    credit: amountIn(fyo, credit),
    net: sided(fyo, net),
  });
  const count = its.flatMap((x) => x.receipt.receipts).length;
  const list = leftList(fyo, {
    // One row that opens, in the year's last month too.
    ...{ its, account, isYearEnd: false },
    listed: its.slice(0, options.limit),
    summary: () =>
      fillReturnWords(SMALL[count === 1 ? 'one' : 'more'], {
        ...{ account, amounts, count: String(count) },
      }),
    todo: SMALL_TODO,
    words: (x) => [
      ...(x.receipt.isTyped
        ? [maybe(x), ...priceWords(fyo, x, PRICE)]
        : priceWords(fyo, x, LEFT)),
      fillReturnWords(IF_SO[x.receipt.isTyped ? 'open' : 'linked'], {
        ...{ account, amount: sided(fyo, x.amount) },
      }),
    ],
  });
  return {
    ...list,
    debit: moneyToString(debit),
    credit: moneyToString(credit),
    net: moneyToString(net),
  };
}
