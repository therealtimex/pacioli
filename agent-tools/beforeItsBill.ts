/**
 * Issue 326: `beforeItsBill` beside a stock draft that takes goods out on a
 * day before a supplier's bill that is in the books already: how much of the
 * bill stays in the wrong place, on which account, and what can be done. The
 * core works it out (models/inventory/lateOutflow.ts, billAgain.ts). Read
 * live, for display only: not in contentHash, the snapshot, the posting or
 * the signature. It refuses nothing.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { whyBillStays } from 'models/inventory/billAgain';
import type { BillStays } from 'models/inventory/billAgain';
import type { KeepsCost } from 'models/inventory/costsTaken';
import { getPeriodLock } from 'models/closing/periodLock';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { lateOutflows } from 'models/inventory/lateOutflow';
import type { LateOutflow } from 'models/inventory/lateOutflow';
import { passedOutflows } from 'models/inventory/passedOutflow';
import type { PassedOutflow } from 'models/inventory/passedOutflow';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import { keyOf, pendingStockEntriesOf } from 'models/inventory/valuation';
import type { PendingStockEntry } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { ValidationError } from 'fyo/utils/errors';
import { companyTodaySync } from 'models/companyTimeZone';
import { amountIn, dayWords, joinWords } from './lateBills';
import { moneyToString } from './money';
import type { BeforeItsBill, BeforeItsBillInBatch } from './viewTypes';

const STOCK: string[] = [
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
];

export type SaidBeforeItsBill = { beforeItsBill?: BeforeItsBill[] };

const DATED: HouseholdWords = {
  en: 'This document is dated {date}, before bill {bill} of {billDate}, which is already in the books.',
  vi: 'Chứng từ này có ngày {date}, trước ngày {billDate} của hóa đơn {bill} đã ghi sổ.',
  pl: 'Ten dokument ma datę {date}, wcześniejszą niż już zaksięgowana faktura {bill} z {billDate}.',
};
const DATED_MANY: HouseholdWords = {
  en: '{count} documents of this batch are dated before bill {bill} of {billDate}, which is already in the books.',
  vi: 'Lô này có {count} chứng từ có ngày trước ngày {billDate} của hóa đơn {bill} đã ghi sổ.',
  pl: 'Dokumenty z tego pakietu z datą wcześniejszą niż już zaksięgowana faktura {bill} z {billDate}: {count}.',
};
/** The bill waits earlier in the same batch: nothing is wrong yet. */
const WAITS: HouseholdWords = {
  en: 'This document is dated {date}, before bill {bill} of {billDate}, which comes earlier in this batch. Have your agent request the batch again, with this document before the bill. Otherwise part of the bill can stay in the wrong place.',
  vi: 'Chứng từ này có ngày {date}, trước ngày {billDate} của hóa đơn {bill}, nhưng hóa đơn lại đứng trước trong lô này. Hãy yêu cầu trợ lý AI gửi lại lô, xếp chứng từ này trước hóa đơn. Nếu không, một phần của hóa đơn có thể nằm sai chỗ.',
  pl: 'Ten dokument ma datę {date}, wcześniejszą niż faktura {bill} z {billDate}, która jest w tym pakiecie przed nim. Poproś agenta AI o ponowne zgłoszenie pakietu z tym dokumentem przed fakturą. W przeciwnym razie część faktury może zostać w niewłaściwym miejscu.',
};
const WAITS_MANY: HouseholdWords = {
  en: '{count} documents of this batch are dated before bill {bill} of {billDate}, which comes earlier in this batch. Have your agent request the batch again, with these documents before the bill. Otherwise part of the bill can stay in the wrong place.',
  vi: 'Lô này có {count} chứng từ có ngày trước ngày {billDate} của hóa đơn {bill}, nhưng hóa đơn lại đứng trước trong lô. Hãy yêu cầu trợ lý AI gửi lại lô, xếp các chứng từ này trước hóa đơn. Nếu không, một phần của hóa đơn có thể nằm sai chỗ.',
  pl: 'Dokumenty z datą wcześniejszą niż faktura {bill} z {billDate}, która jest w tym pakiecie przed nimi: {count}. Poproś agenta AI o ponowne zgłoszenie pakietu z tymi dokumentami przed fakturą. W przeciwnym razie część faktury może zostać w niewłaściwym miejscu.',
};
const IF_POSTED: Record<'one' | 'many', HouseholdWords> = {
  one: {
    en: 'If you post it',
    vi: 'Nếu ghi sổ',
    pl: 'Jeśli go zaksięgujesz',
  },
  many: {
    en: 'If you post them',
    vi: 'Nếu ghi sổ',
    pl: 'Jeśli je zaksięgujesz',
  },
};
/** `high`, `low`: a bill with a discount, whose part is it and VAT together. */
const STAYS: Record<'vat' | 'high', Record<'left' | 'none', HouseholdWords>> & {
  low: Record<'left', HouseholdWords>;
} = {
  vat: {
    left: {
      en: "{ifPosted}, {amount} of the bill's VAT stays on the goods left, and the stock is too high by that amount.",
      vi: '{ifPosted}, {amount} thuế GTGT của hóa đơn vẫn nằm ở hàng còn lại, và giá trị tồn kho cao hơn đúng số đó.',
      pl: '{ifPosted}, {amount} VAT z tej faktury zostanie na pozostałym towarze, a wartość zapasów będzie o tyle za wysoka.',
    },
    none: {
      en: "{ifPosted}, {amount} of the bill's VAT stays in stock with 0 units left.",
      vi: '{ifPosted}, {amount} thuế GTGT của hóa đơn vẫn nằm trong tồn kho khi số lượng còn 0.',
      pl: '{ifPosted}, {amount} VAT z tej faktury zostanie w zapasach przy 0 sztuk.',
    },
  },
  high: {
    left: {
      en: '{ifPosted}, {amount} of the bill stays on the goods left, and the stock is too high by that amount.',
      vi: '{ifPosted}, {amount} của hóa đơn vẫn nằm ở hàng còn lại, và giá trị tồn kho cao hơn đúng số đó.',
      pl: '{ifPosted}, {amount} z tej faktury zostanie na pozostałym towarze, a wartość zapasów będzie o tyle za wysoka.',
    },
    none: {
      en: '{ifPosted}, {amount} of the bill stays in stock with 0 units left.',
      vi: '{ifPosted}, {amount} của hóa đơn vẫn nằm trong tồn kho khi số lượng còn 0.',
      pl: '{ifPosted}, {amount} z tej faktury zostanie w zapasach przy 0 sztuk.',
    },
  },
  low: {
    left: {
      en: '{ifPosted}, {amount} of the bill stays on the goods left, and the stock is too low by that amount.',
      vi: '{ifPosted}, {amount} của hóa đơn vẫn nằm ở hàng còn lại, và giá trị tồn kho thấp hơn đúng số đó.',
      pl: '{ifPosted}, {amount} z tej faktury zostanie na pozostałym towarze, a wartość zapasów będzie o tyle za niska.',
    },
  },
};
const TOO_LOW: HouseholdWords = {
  en: 'Account {account} is too low by {amount}.',
  vi: 'Tài khoản {account} ghi thiếu {amount}.',
  pl: 'Konto {account} jest o {amount} za niskie.',
};
const TOO_HIGH: HouseholdWords = {
  en: 'Account {account} is too high by {amount}.',
  vi: 'Tài khoản {account} ghi thừa {amount}.',
  pl: 'Konto {account} jest o {amount} za wysokie.',
};
/** Goods sent back without a debit note: 3389 keeps their part. */
const LEFT_ON: HouseholdWords = {
  en: '{amount} is left on account {account}.',
  vi: '{amount} còn lại trên tài khoản {account}.',
  pl: 'Na koncie {account} zostaje {amount}.',
};
const CAN_POST: Record<'one' | 'many', HouseholdWords> = {
  one: {
    en: 'You can post this document.',
    vi: 'Bạn vẫn có thể ghi sổ chứng từ này.',
    pl: 'Możesz zaksięgować ten dokument.',
  },
  many: {
    en: 'You can post these documents.',
    vi: 'Bạn vẫn có thể ghi sổ các chứng từ này.',
    pl: 'Możesz zaksięgować te dokumenty.',
  },
};
/** The document itself is such a sale, so the question leaves it out. */
const AGAIN: Record<'one' | 'many', HouseholdWords> = {
  one: {
    en: "Apart from this document, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, then have your agent cancel the bill and enter it again with the same date and VAT, the supplier's bill number and the file. If Pacioli names a later document to cancel first, follow its steps. Do this before you sell more of these goods. The bill gets a new number in Pacioli.",
    vi: 'Ngoài chứng từ này, từ khi ghi sổ hóa đơn, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Nếu chưa, sau đó hãy yêu cầu trợ lý AI hủy hóa đơn và nhập lại với cùng ngày, cùng thuế GTGT, số hóa đơn của nhà cung cấp và tệp hóa đơn. Nếu Pacioli nêu chứng từ sau đó cần hủy trước, hãy làm theo các bước được nêu. Hãy làm việc này trước khi bán thêm hàng này. Hóa đơn sẽ có số mới trong Pacioli.',
    pl: 'Czy poza tym dokumentem od zaksięgowania faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie, poproś potem agenta AI, aby anulował fakturę i wprowadził ją ponownie z tą samą datą i tym samym VAT, numerem od dostawcy i plikiem. Jeśli Pacioli wskaże późniejszy dokument do wcześniejszego anulowania, wykonaj podane kroki. Zrób to, zanim sprzedasz więcej tego towaru. Faktura dostanie w Pacioli nowy numer.',
  },
  many: {
    en: "Apart from these documents, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, then have your agent cancel the bill and enter it again with the same date and VAT, the supplier's bill number and the file. If Pacioli names a later document to cancel first, follow its steps. Do this before you sell more of these goods. The bill gets a new number in Pacioli.",
    vi: 'Ngoài các chứng từ này, từ khi ghi sổ hóa đơn, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Nếu chưa, sau đó hãy yêu cầu trợ lý AI hủy hóa đơn và nhập lại với cùng ngày, cùng thuế GTGT, số hóa đơn của nhà cung cấp và tệp hóa đơn. Nếu Pacioli nêu chứng từ sau đó cần hủy trước, hãy làm theo các bước được nêu. Hãy làm việc này trước khi bán thêm hàng này. Hóa đơn sẽ có số mới trong Pacioli.',
    pl: 'Czy poza tymi dokumentami od zaksięgowania faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie, poproś potem agenta AI, aby anulował fakturę i wprowadził ją ponownie z tą samą datą i tym samym VAT, numerem od dostawcy i plikiem. Jeśli Pacioli wskaże późniejszy dokument do wcześniejszego anulowania, wykonaj podane kroki. Zrób to, zanim sprzedasz więcej tego towaru. Faktura dostanie w Pacioli nowy numer.',
  },
};
const STAY: HouseholdWords = {
  en: "Don't cancel the bill for it: {reason}. Give this amount to your accountant.",
  vi: 'Đừng hủy hóa đơn vì việc này: {reason}. Hãy đưa số tiền này cho kế toán.',
  pl: 'Nie anuluj z tego powodu faktury: {reason}. Przekaż tę kwotę księgowemu.',
};
const NO_AMOUNT: HouseholdWords = {
  en: "Part of the bill can then stay in the wrong place. Pacioli can't work out the amount. Ask your accountant.",
  vi: 'Khi đó một phần của hóa đơn có thể nằm sai chỗ. Pacioli không tính được số tiền. Hãy hỏi kế toán.',
  pl: 'Część faktury może wtedy zostać w niewłaściwym miejscu. Pacioli nie potrafi obliczyć kwoty. Zapytaj księgowego.',
};
const FILED: HouseholdWords = {
  en: 'If a return for {year} is filed already, ask your accountant first.',
  vi: 'Nếu đã nộp tờ khai thuế của năm {year}, hãy hỏi kế toán trước.',
  pl: 'Jeśli zeznanie za {year} jest już złożone, najpierw zapytaj księgowego.',
};
/** Issue 323: a debit note's units that go back, dated before their bill. */
const GOES_BACK: HouseholdWords = {
  en: "This return is dated {date}, before bill {bill} of {billDate}. Draft it again, dated on the bill's day or later. Otherwise goods of this receipt that you sell after it can get a wrong cost, and the cost of sales can stay wrong until they are all sold. If the goods have to be shown as gone before that day, ask your accountant.",
  vi: 'Phiếu trả hàng này có ngày {date}, trước ngày {billDate} của hóa đơn {bill}. Hãy soạn lại với ngày của hóa đơn hoặc muộn hơn. Nếu không, hàng của phiếu nhập này bán sau đó có thể có giá vốn sai, và giá vốn hàng bán có thể sai cho đến khi bán hết. Nếu hàng phải được ghi là đã xuất trước ngày đó, hãy hỏi kế toán.',
  pl: 'Ten zwrot ma datę {date}, wcześniejszą niż faktura {bill} z {billDate}. Przygotuj go ponownie z datą faktury lub późniejszą. W przeciwnym razie towar z tego przyjęcia sprzedany później może mieć błędny koszt, a koszt sprzedaży może pozostać błędny, aż wszystko zostanie sprzedane. Jeśli towar musi być wykazany jako wydany przed tym dniem, zapytaj księgowego.',
};
type OneOrMany = Record<'one' | 'many', HouseholdWords>;
/**
 * Issue 333: dated after the bill, before goods that had gone out or come
 * back when it was entered.
 */
const PASSED: OneOrMany = {
  one: {
    en: 'This document is dated {date}, before goods that had already gone out or come back when bill {bill} of {billDate} was entered.',
    vi: 'Chứng từ này có ngày {date}, trước ngày của lần xuất hoặc trả lại hàng đã ghi sổ trước khi nhập hóa đơn {bill} ngày {billDate}.',
    pl: 'Ten dokument ma datę {date}, wcześniejszą niż wydanie lub zwrot towaru zapisane już przy wprowadzaniu faktury {bill} z {billDate}.',
  },
  many: {
    en: '{count} documents of this batch are dated before goods that had already gone out or come back when bill {bill} of {billDate} was entered.',
    vi: 'Lô này có {count} chứng từ có ngày trước ngày của lần xuất hoặc trả lại hàng đã ghi sổ trước khi nhập hóa đơn {bill} ngày {billDate}.',
    pl: 'Dokumenty z tego pakietu z datą wcześniejszą niż wydanie lub zwrot towaru zapisane już przy wprowadzaniu faktury {bill} z {billDate}: {count}.',
  },
};
const LACKS: OneOrMany = {
  one: {
    en: "If you post this document now, its cost lacks {amount} of the bill's VAT, and the stock is too high by that amount.",
    vi: 'Nếu ghi sổ chứng từ này ngay, giá vốn của chứng từ thiếu {amount} thuế GTGT của hóa đơn, và giá trị tồn kho cao hơn đúng số đó.',
    pl: 'Jeśli zaksięgujesz ten dokument teraz, w jego koszcie zabraknie {amount} VAT z tej faktury, a wartość zapasów będzie o tyle za wysoka.',
  },
  many: {
    en: "If you post them now, their cost lacks {amount} of the bill's VAT, and the stock is too high by that amount.",
    vi: 'Nếu ghi sổ các chứng từ này ngay, giá vốn của chúng thiếu {amount} thuế GTGT của hóa đơn, và giá trị tồn kho cao hơn đúng số đó.',
    pl: 'Jeśli zaksięgujesz je teraz, w ich koszcie zabraknie {amount} VAT z tej faktury, a wartość zapasów będzie o tyle za wysoka.',
  },
};
const CAN_BE_WRONG: OneOrMany = {
  one: {
    en: "If you post this document now, its cost, or the cost of later sales of these goods, can be wrong. Pacioli can't work out the amount.",
    vi: 'Nếu ghi sổ chứng từ này ngay, giá vốn của chứng từ, hoặc của các lần bán sau của hàng này, có thể sai. Pacioli không tính được số tiền.',
    pl: 'Jeśli zaksięgujesz ten dokument teraz, jego koszt albo koszt późniejszej sprzedaży tego towaru może być błędny. Pacioli nie potrafi obliczyć kwoty.',
  },
  many: {
    en: "If you post them now, their cost, or the cost of later sales of these goods, can be wrong. Pacioli can't work out the amount.",
    vi: 'Nếu ghi sổ các chứng từ này ngay, giá vốn của chúng, hoặc của các lần bán sau của hàng này, có thể sai. Pacioli không tính được số tiền.',
    pl: 'Jeśli zaksięgujesz je teraz, ich koszt albo koszt późniejszej sprzedaży tego towaru może być błędny. Pacioli nie potrafi obliczyć kwoty.',
  },
};
const FIRST: OneOrMany = {
  one: {
    en: "Don't approve or post it yet. Apart from this document, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, have your agent cancel the bill, then ask for a new approval of this document and post it, and then enter the bill again with the same date and VAT, the supplier's bill number and the file. If Pacioli names another document to cancel first, follow its steps, and enter the bill last. The bill gets a new number in Pacioli.",
    vi: 'Chưa duyệt và chưa ghi sổ chứng từ này. Ngoài chứng từ này, từ khi ghi sổ hóa đơn, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Nếu chưa, hãy yêu cầu trợ lý AI hủy hóa đơn, xin duyệt lại rồi ghi sổ chứng từ này, sau đó nhập lại hóa đơn với cùng ngày, cùng thuế GTGT, số hóa đơn của nhà cung cấp và tệp hóa đơn. Nếu Pacioli nêu chứng từ khác cần hủy trước, hãy làm theo các bước được nêu và nhập hóa đơn sau cùng. Hóa đơn sẽ có số mới trong Pacioli.',
    pl: 'Nie zatwierdzaj ani nie księguj go jeszcze. Czy poza tym dokumentem od zaksięgowania faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie, poproś agenta AI, aby anulował fakturę, potem ponownie poprosił o zatwierdzenie tego dokumentu i go zaksięgował, a na końcu wprowadził fakturę ponownie z tą samą datą i tym samym VAT, numerem od dostawcy i plikiem. Jeśli Pacioli wskaże inny dokument do wcześniejszego anulowania, wykonaj podane kroki, a fakturę wprowadź jako ostatnią. Faktura dostanie w Pacioli nowy numer.',
  },
  many: {
    en: "Don't approve or post them yet. Apart from these documents, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, have your agent cancel the bill, then ask for a new approval of these documents and post them, and then enter the bill again with the same date and VAT, the supplier's bill number and the file. If Pacioli names another document to cancel first, follow its steps, and enter the bill last. The bill gets a new number in Pacioli.",
    vi: 'Chưa duyệt và chưa ghi sổ các chứng từ này. Ngoài các chứng từ này, từ khi ghi sổ hóa đơn, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Nếu chưa, hãy yêu cầu trợ lý AI hủy hóa đơn, xin duyệt lại rồi ghi sổ các chứng từ này, sau đó nhập lại hóa đơn với cùng ngày, cùng thuế GTGT, số hóa đơn của nhà cung cấp và tệp hóa đơn. Nếu Pacioli nêu chứng từ khác cần hủy trước, hãy làm theo các bước được nêu và nhập hóa đơn sau cùng. Hóa đơn sẽ có số mới trong Pacioli.',
    pl: 'Nie zatwierdzaj ani nie księguj ich jeszcze. Czy poza tymi dokumentami od zaksięgowania faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie, poproś agenta AI, aby anulował fakturę, potem ponownie poprosił o zatwierdzenie tych dokumentów i je zaksięgował, a na końcu wprowadził fakturę ponownie z tą samą datą i tym samym VAT, numerem od dostawcy i plikiem. Jeśli Pacioli wskaże inny dokument do wcześniejszego anulowania, wykonaj podane kroki, a fakturę wprowadź jako ostatnią. Faktura dostanie w Pacioli nowy numer.',
  },
};
/** The same while the bill waits earlier in the batch. */
const PASSED_WAITS: OneOrMany = {
  one: {
    en: 'This document is dated {date}, before goods that have already gone out or come back. Bill {bill} of {billDate} comes earlier in this batch. Have your agent request the batch again, with this document before the bill. Otherwise the cost of this document, or of later sales of these goods, can be wrong.',
    vi: 'Chứng từ này có ngày {date}, trước ngày của lần xuất hoặc trả lại hàng đã ghi sổ trước đó. Hóa đơn {bill} ngày {billDate} lại đứng trước trong lô này. Hãy yêu cầu trợ lý AI gửi lại lô, xếp chứng từ này trước hóa đơn. Nếu không, giá vốn của chứng từ này, hoặc của các lần bán sau của hàng này, có thể sai.',
    pl: 'Ten dokument ma datę {date}, wcześniejszą niż zapisane już wydanie lub zwrot towaru. Faktura {bill} z {billDate} jest w tym pakiecie przed nim. Poproś agenta AI o ponowne zgłoszenie pakietu z tym dokumentem przed fakturą. W przeciwnym razie koszt tego dokumentu albo późniejszej sprzedaży tego towaru może być błędny.',
  },
  many: {
    en: '{count} documents of this batch are dated before goods that have already gone out or come back. Bill {bill} of {billDate} comes earlier in this batch. Have your agent request the batch again, with these documents before the bill. Otherwise the cost of these documents, or of later sales of these goods, can be wrong.',
    vi: 'Lô này có {count} chứng từ có ngày trước ngày của lần xuất hoặc trả lại hàng đã ghi sổ trước đó. Hóa đơn {bill} ngày {billDate} lại đứng trước trong lô này. Hãy yêu cầu trợ lý AI gửi lại lô, xếp các chứng từ này trước hóa đơn. Nếu không, giá vốn của các chứng từ này, hoặc của các lần bán sau của hàng này, có thể sai.',
    pl: 'Dokumenty z tego pakietu z datą wcześniejszą niż zapisane już wydanie lub zwrot towaru: {count}. Faktura {bill} z {billDate} jest w tym pakiecie przed nimi. Poproś agenta AI o ponowne zgłoszenie pakietu z tymi dokumentami przed fakturą. W przeciwnym razie koszt tych dokumentów albo późniejszej sprzedaży tego towaru może być błędny.',
  },
};
const REASON: Record<BillStays['why'], HouseholdWords> = {
  DISCOUNT: {
    en: "its discount can't be entered again in Pacioli",
    vi: 'chiết khấu của hóa đơn không nhập lại được trong Pacioli',
    pl: 'jej rabatu nie można ponownie wprowadzić w Pacioli',
  },
  PAID: {
    en: 'it has a payment ({by})',
    vi: 'hóa đơn đã có thanh toán ({by})',
    pl: 'ma płatność ({by})',
  },
  NOTED: {
    en: 'it has a debit note ({by})',
    vi: 'hóa đơn có chứng từ trả lại hàng mua ({by})',
    pl: 'ma fakturę korygującą zakupu ({by})',
  },
  MOVED: {
    en: 'entries move a part of it to another year ({by})',
    vi: 'đã có bút toán chuyển một phần của hóa đơn sang năm khác ({by})',
    pl: 'zapisy przenoszą jej część do innego roku ({by})',
  },
  COUNTED: {
    en: 'a sale or use of these goods counted it already and has to stay ({by})',
    vi: 'đã có chứng từ xuất hàng tính hóa đơn này vào giá vốn và không hủy được ({by})',
    pl: 'wydanie tego towaru już ją uwzględniło i musi zostać ({by})',
  },
  REFUSED: {
    en: "Pacioli can't cancel it now",
    vi: 'hiện Pacioli không hủy được hóa đơn này',
    pl: 'Pacioli nie może jej teraz anulować',
  },
};

/** Another draft of the batch that will count it, too. */
type Stays = BillStays | { why: 'COUNTED'; by: string[] };

function reasonOf(stays: Stays): HouseholdWords {
  const words = REASON[stays.why];
  if (!('by' in stays)) return words;
  const by = (stays.by as (string | KeepsCost)[]).map((x) =>
    typeof x === 'string' ? x : x.referenceName
  );
  const named = [...new Set(by)];
  return fillReturnWords(words, {
    by: named.slice(0, 5).join(', ') + (named.length > 5 ? ', …' : ''),
  });
}

/** Where the goods went, by the document's own lines. */
function accountOf(doc: Doc, x: { item: string; location: string }): string {
  const { fyo } = doc;
  if (doc.schemaName === ModelNameEnum.PurchaseReceipt)
    return receivedNotBilledAccount(fyo) ?? '';
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  if (doc.schemaName !== ModelNameEnum.StockMovement) return cost;
  const line = ((doc.items as Doc[] | undefined) ?? []).find(
    (l) => l.item === x.item && l.fromLocation === x.location
  );
  return String(line?.account || cost);
}

/** What one draft takes of one bill, with the account it went to. */
interface Taken extends LateOutflow {
  account: string;
}

/** It can't be posted on a closed day, and its refusal says what to do. */
async function openDays(fyo: Fyo): Promise<(date: string) => boolean> {
  const { lockDate } = await getPeriodLock(fyo);
  return (date) => !lockDate || date > lockDate;
}

/** What a draft with these entries takes of bills dated after it. */
export async function takenBeforeBills(
  doc: Doc,
  entries: PendingStockEntry[]
): Promise<Taken[]> {
  const parts = await lateOutflows(doc.fyo, entries);
  if (!parts.length || !(await openDays(doc.fyo))(entries[0].date)) return [];
  return parts.map((x) => ({ ...x, account: accountOf(doc, x) }));
}

/** One bill's note, on one draft or on several of a batch. */
async function noteOf(
  fyo: Fyo,
  parts: Taken[],
  about: {
    /** The draft's day; of several, the first. */
    date: string;
    /** How many drafts. */
    count: number;
    /** The last of them leaves none of the goods. */
    noneLeft: boolean;
    /** Another draft of the batch that will count the bill in its cost. */
    counted?: string[];
  }
): Promise<BeforeItsBill | null> {
  const { bill, billDate } = parts[0];
  const { date, count, noneLeft } = about;
  const many = count > 1;
  const days = {
    bill,
    count: String(count),
    date: dayWords(date),
    billDate: dayWords(billDate),
  };
  const back = parts.filter((x) => x.goesBack);
  if (back.length === parts.length)
    return {
      bill,
      billDate,
      date,
      amount: null,
      accounts: [],
      noneLeft: false,
      goesBack: true,
      words: fillReturnWords(GOES_BACK, days),
    };
  const known = !back.length && parts.every((x) => x.amount);
  const to = new Map<string, Money>();
  if (known)
    for (const x of parts)
      to.set(x.account, (to.get(x.account) ?? fyo.pesa(0)).add(x.amount!));
  const accounts = [...to].filter(([, m]) => !m.isZero());
  if (known && !accounts.length) return null;
  const total = accounts.reduce((a, [, m]) => a.add(m), fyo.pesa(0));
  const stays: Stays | null =
    (await whyBillStays(fyo, bill)) ??
    (about.counted?.length ? { why: 'COUNTED', by: about.counted } : null);
  const kind =
    stays?.why !== 'DISCOUNT' ? 'vat' : total.isNegative() ? 'low' : 'high';
  // A value below 0 on no goods is refused (issue 208), so nothing is said.
  if (kind === 'low' && noneLeft) return null;
  const staying =
    kind === 'low' ? STAYS.low.left : STAYS[kind][noneLeft ? 'none' : 'left'];
  const its = many ? 'many' : 'one';
  const year = billDate.slice(0, 4);
  const open = receivedNotBilledAccount(fyo);
  const wordsFor = (account: string, m: Money) =>
    account === open ? LEFT_ON : m.isNegative() ? TOO_HIGH : TOO_LOW;
  return {
    bill,
    billDate,
    date,
    amount: known ? moneyToString(total) : null,
    accounts: accounts.map(([account, m]) => ({
      account,
      amount: moneyToString(m),
    })),
    noneLeft,
    again: !stays,
    ...(stays ? { why: stays.why } : {}),
    words: joinWords([
      fillReturnWords(many ? DATED_MANY : DATED, days),
      ...(known
        ? [
            fillReturnWords(staying, {
              ifPosted: IF_POSTED[its],
              amount: amountIn(fyo, total.abs()),
            }),
            ...accounts.map(([account, m]) =>
              fillReturnWords(wordsFor(account, m), {
                account,
                amount: amountIn(fyo, m.abs()),
              })
            ),
            CAN_POST[its],
            stays
              ? fillReturnWords(STAY, { reason: reasonOf(stays) })
              : AGAIN[its],
            ...(year < companyTodaySync(fyo).slice(0, 4)
              ? [fillReturnWords(FILED, { year })]
              : []),
          ]
        : [NO_AMOUNT]),
    ]),
  };
}

/** Issue 333: what one draft lacks of one bill, with the account it goes to. */
interface Passed extends PassedOutflow {
  account: string;
}

/** For a draft that stands before what bills dated before it counted. */
export async function passedByBills(
  doc: Doc,
  entries: PendingStockEntry[]
): Promise<Passed[]> {
  const found = await passedOutflows(doc.fyo, entries);
  if (!found.length || !(await openDays(doc.fyo))(entries[0].date)) return [];
  return found.map((x) => ({ ...x, account: accountOf(doc, x) }));
}

/** One bill's note, on one draft or on several of a batch. */
async function passedNoteOf(
  fyo: Fyo,
  parts: Passed[],
  about: { date: string; count: number }
): Promise<BeforeItsBill> {
  const { bill, billDate } = parts[0];
  const { date, count } = about;
  const its = count > 1 ? 'many' : 'one';
  const alone = parts.every((x) => x.alone);
  const known = alone && parts.every((x) => x.amount?.isPositive());
  const to = new Map<string, Money>();
  if (known)
    for (const x of parts)
      to.set(x.account, (to.get(x.account) ?? fyo.pesa(0)).add(x.amount!));
  const total = [...to.values()].reduce((a, m) => a.add(m), fyo.pesa(0));
  const stays = await whyBillStays(fyo, bill);
  const again = alone && !stays;
  const year = billDate.slice(0, 4);
  return {
    bill,
    billDate,
    date,
    amount: known ? moneyToString(total) : null,
    accounts: [...to].map(([account, m]) => ({
      account,
      amount: moneyToString(m),
    })),
    noneLeft: false,
    passed: true,
    again,
    ...(stays ? { why: stays.why } : {}),
    words: joinWords([
      fillReturnWords(PASSED[its], {
        bill,
        date: dayWords(date),
        billDate: dayWords(billDate),
        count: String(count),
      }),
      ...(known
        ? [
            fillReturnWords(LACKS[its], { amount: amountIn(fyo, total) }),
            ...[...to].map(([account, m]) =>
              fillReturnWords(TOO_LOW, { account, amount: amountIn(fyo, m) })
            ),
          ]
        : again
        ? [CAN_BE_WRONG[its]]
        : [NO_AMOUNT]),
      ...(again
        ? [FIRST[its]]
        : known && stays
        ? [CAN_POST[its], fillReturnWords(STAY, { reason: reasonOf(stays) })]
        : []),
      ...((known || again) && year < companyTodaySync(fyo).slice(0, 4)
        ? [fillReturnWords(FILED, { year })]
        : []),
    ]),
  };
}

const byBillOf = <T extends { bill: string }>(parts: T[]) => {
  const out = new Map<string, T[]>();
  for (const x of parts) out.set(x.bill, [...(out.get(x.bill) ?? []), x]);
  return out;
};

/** From a draft's stock entries, as `pendingStockEntriesOf` gives them. */
export async function beforeItsBillOf(
  doc: Doc,
  entries: PendingStockEntry[]
): Promise<BeforeItsBill[]> {
  const out: BeforeItsBill[] = [];
  for (const parts of byBillOf(await takenBeforeBills(doc, entries)).values()) {
    const note = await noteOf(doc.fyo, parts, {
      date: entries[0].date,
      count: 1,
      noneLeft: parts.every((x) => x.noneLeft),
    });
    if (note) out.push(note);
  }
  return out;
}

/** A stock draft of a batch, costed after the batch's earlier ones. */
export interface BatchOutflow {
  schemaName: string;
  name: string;
  date: string;
  taken: Taken[];
  /** Issue 333: and of bills dated before it. */
  passed: Passed[];
  /** Waiting bills of the batch that it stands so with. */
  passedWaiting: string[];
  /** The goods it takes out, by place (`keyOf`) and lot (`sourceOf`). */
  outs: { key: string; source: string; account: string }[];
  /** They go on to another place or into others: not gone yet. */
  goesOn: boolean;
}

/** What a draft's stock entries take out, for `BatchOutflow`. */
export const outsOf = (
  doc: Doc,
  entries: PendingStockEntry[]
): Pick<BatchOutflow, 'outs' | 'goesOn'> => ({
  outs: entries
    .filter((e) => e.quantity < 0)
    .flatMap((e) =>
      (e.lots ?? []).map((l) => ({
        key: keyOf(e.item, e.location, e.batch),
        source: l.source,
        account: accountOf(doc, e),
      }))
    ),
  goesOn:
    doc.schemaName === ModelNameEnum.StockMovement &&
    entries.some((e) => e.quantity > 0),
});

/**
 * Whether the batch leaves no goods at a place, and nothing goes out there
 * after `date`. A draft is costed on its own day, so with an outflow dated
 * after it, it doesn't take all that is left, though it is entered last.
 */
type IsLastOut = (key: string, date: string) => Promise<boolean>;

/**
 * What the batch's later drafts leave of what `x`, taken by `drafts[i]`, says.
 * A draft dated on the bill's day or later takes the VAT that stayed on the
 * goods with it: all of it with the last unit. Null: how much isn't known.
 */
async function afterTheBatch(
  fyo: Fyo,
  drafts: BatchOutflow[],
  i: number,
  x: Taken,
  isLastOut: IsLastOut
): Promise<Taken | null> {
  // Without an amount it can't be said either that nothing stays wrong: the
  // late draft itself may move the goods to another place.
  if (x.goesBack || !x.amount) return x;
  const key = keyOf(x.item, x.location, x.batch);
  const takes = (d: BatchOutflow) =>
    d.outs.filter((o) => o.key === key && o.source === x.source);
  const since = drafts.slice(i + 1).filter((d) => takes(d).length);
  const counts = since.filter((d) => d.date >= x.billDate);
  if (!counts.length) return x;
  const unknown = { ...x, amount: null };
  const last = since[since.length - 1];
  if (!counts.includes(last) || !(await isLastOut(key, last.date)))
    return unknown;
  const year = await fiscalYearStartOn(fyo, drafts[i].date);
  for (const d of counts)
    if (
      d.goesOn ||
      takes(d).some((o) => o.account !== x.account) ||
      d.date.slice(0, 4) !== drafts[i].date.slice(0, 4) ||
      (await fiscalYearStartOn(fyo, d.date)) !== year
    )
      return unknown;
  return null;
}

/** A supplier's bill of a batch, not posted, that will change goods' value. */
export interface BatchBill {
  bill: string;
  billDate: string;
  /** Its receipt's lot source. */
  source: string;
  /** How many of the batch's stock drafts come before it. */
  after: number;
  /** And how many of their stock entries. */
  entries: number;
}

/** A batch's notes: one line per bill, with the drafts it is about. */
export async function beforeItsBillInBatch(
  fyo: Fyo,
  all: BatchOutflow[],
  bills: BatchBill[],
  isLastOut: IsLastOut
): Promise<BeforeItsBillInBatch[]> {
  const drafts: BatchOutflow[] = [];
  for (const [i, d] of all.entries()) {
    const taken: Taken[] = [];
    for (const x of d.taken) {
      const then = await afterTheBatch(fyo, all, i, x, isLastOut);
      if (then) taken.push(then);
    }
    drafts.push({ ...d, taken });
  }
  const out: BeforeItsBillInBatch[] = [];
  const named = (ds: BatchOutflow[]) =>
    ds.map(({ schemaName, name }) => ({ schemaName, name }));
  const firstDay = (ds: BatchOutflow[]) =>
    ds.reduce((a, d) => (d.date < a ? d.date : a), ds[0].date);
  const isOpen = await openDays(fyo);
  for (const b of bills) {
    const late = drafts
      .slice(b.after)
      .filter(
        (d) =>
          d.date < b.billDate &&
          isOpen(d.date) &&
          d.outs.some((o) => o.source === b.source)
      );
    if (!late.length) continue;
    const date = firstDay(late);
    out.push({
      bill: b.bill,
      billDate: b.billDate,
      date,
      amount: null,
      accounts: [],
      noneLeft: false,
      waits: true,
      documents: named(late),
      words: fillReturnWords(late.length > 1 ? WAITS_MANY : WAITS, {
        bill: b.bill,
        billDate: dayWords(b.billDate),
        date: dayWords(date),
        count: String(late.length),
      }),
    });
  }
  for (const b of bills) {
    const so = drafts.filter(
      (d) => d.passedWaiting.includes(b.bill) && isOpen(d.date)
    );
    if (!so.length) continue;
    const date = firstDay(so);
    out.push({
      bill: b.bill,
      billDate: b.billDate,
      date,
      amount: null,
      accounts: [],
      noneLeft: false,
      passed: true,
      waits: true,
      documents: named(so),
      words: fillReturnWords(PASSED_WAITS[so.length > 1 ? 'many' : 'one'], {
        bill: b.bill,
        billDate: dayWords(b.billDate),
        date: dayWords(date),
        count: String(so.length),
      }),
    });
  }
  const note = async (
    of: BatchOutflow[],
    bill: string,
    goesBack: boolean
  ): Promise<void> => {
    const mine = (d: BatchOutflow) =>
      d.taken.filter((x) => x.bill === bill && !x.goesBack === !goesBack);
    const parts = of.flatMap(mine);
    const said = await noteOf(fyo, parts, {
      date: firstDay(of),
      count: of.length,
      noneLeft: mine(of[of.length - 1]).every((x) => x.noneLeft),
      // Their cost will count the bill, and they are in the batch to stay.
      counted: drafts
        .filter(
          (d) =>
            d.date >= parts[0].billDate &&
            parts.some((x) => d.outs.some((o) => o.source === x.source))
        )
        .map((d) => d.name),
    });
    if (said) out.push({ ...said, documents: named(of) });
  };
  const has = (bill: string, goesBack: boolean) => (d: BatchOutflow) =>
    d.taken.some((x) => x.bill === bill && !x.goesBack === !goesBack);
  for (const bill of byBillOf(drafts.flatMap((d) => d.taken)).keys()) {
    const late = drafts.filter(has(bill, false));
    if (late.length) await note(late, bill, false);
    // Goods that go back are said one by one: each needs another day.
    for (const d of drafts.filter(has(bill, true))) await note([d], bill, true);
  }
  // Issue 333: one bill is cancelled once, for all of them.
  for (const [bill, parts] of byBillOf(drafts.flatMap((d) => d.passed))) {
    const of = drafts.filter((d) => d.passed.some((x) => x.bill === bill));
    const about = { date: firstDay(of), count: of.length };
    out.push({
      ...(await passedNoteOf(fyo, parts, about)),
      documents: named(of),
    });
  }
  return out;
}

/** The same for a draft by itself, outside any batch; else nothing. */
export async function beforeItsBillIn(doc: Doc): Promise<SaidBeforeItsBill> {
  if (!STOCK.includes(doc.schemaName) || doc.submitted || doc.cancelled)
    return {};
  try {
    const entries = await pendingStockEntriesOf(doc);
    const rows = await beforeItsBillOf(doc, entries);
    const passed = byBillOf(await passedByBills(doc, entries));
    for (const parts of passed.values()) {
      const about = { date: entries[0].date, count: 1 };
      rows.push(await passedNoteOf(doc.fyo, parts, about));
    }
    return rows.length ? { beforeItsBill: rows } : {};
  } catch (err) {
    // Its goods can't go out as it is: its own refusal says why.
    if (err instanceof ValidationError) return {};
    throw err;
  }
}

/** The same for an approval's answer. */
export async function withBeforeItsBill(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<SaidBeforeItsBill> {
  const { schemaName, name } = approval;
  if (!STOCK.includes(schemaName) || !(await fyo.db.exists(schemaName, name)))
    return {};
  return await beforeItsBillIn(
    await fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
  );
}
