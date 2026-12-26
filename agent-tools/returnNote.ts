/**
 * Issue 384: what whoever approves a return should know of its amount.
 * Display only: not in the content, nor in what is signed.
 *
 * - `sums`: it takes all that is left, and the returns together don't come to
 *   what was charged. Someone may have given back less on purpose. Or they do,
 *   and this one makes up for a return before that gave back a wrong amount.
 * - `charged`: a line of its invoice isn't what was charged, and nobody can
 *   put it back (the owner's page can't): the right amount, to compare.
 *
 * Issue 395, `sums` too: a line or a tax row has what is left of the invoice's,
 * a cent or a dong from what this return alone would give.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  allGivenBack,
  chargedFor,
  entriesLinked,
  madeUpFor,
  nettedLines,
  rightTotal,
  waitsForLines,
} from 'models/baseModels/Invoice/returnOfMoved';
import type { MadeUpFor } from 'models/baseModels/Invoice/returnOfMoved';
import { taxRests } from 'models/baseModels/Invoice/lineRest';
import type { NotCounted } from 'models/baseModels/Invoice/linkedEntries';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { getPostingGate } from 'models/posting/gate';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';

export interface ReturnNote {
  kind: 'sums' | 'charged';
  /** The invoice it returns: a sale or a bill. */
  schemaName: string;
  invoice: string;
  /** The returns before that the words name, where this one makes up for them. */
  returns?: string[];
  words: { en: string; vi: string; pl: string };
}

type Lang = keyof ReturnNote['words'];
const MARKS: Record<Lang, { group: string; decimal: string; from: number }> = {
  en: { group: ',', decimal: '.', from: 4 },
  vi: { group: '.', decimal: ',', from: 4 },
  // Polish writes 1234, but 12 345.
  pl: { group: '\u00a0', decimal: ',', from: 5 },
};

/** An amount as the page around it writes it (ui/src/lib/money.ts). */
function moneyIn(amount: Money, currency: string, lang: Lang): string {
  const { group, decimal, from } = MARKS[lang];
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const [int, rest] = amount.round(decimals).split('.');
  const its = (rest ?? '').padEnd(decimals, '0').slice(0, decimals);
  const grouped =
    int.replace('-', '').length < from
      ? int
      : int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${grouped}${its ? `${decimal}${its}` : ''}`;
}

/** What the till paid too much or too little: the last return makes up for it. */
const LATER: ReturnNote['words'] = {
  en: "The session can still post. Don't pay out or record the difference while more of this sale can come back: the last return makes up for it. If nothing more comes back, ask your accountant how to record it.",
  vi: 'Ca vẫn ghi sổ được. Khi hàng của giao dịch này còn có thể được trả lại, đừng trả thêm hay ghi sổ phần chênh lệch: phiếu trả cuối cùng sẽ bù phần đó. Nếu không còn hàng nào được trả lại, hãy hỏi kế toán cách ghi nhận.',
  pl: 'Zmianę kasy nadal można zaksięgować. Dopóki z tej sprzedaży może jeszcze coś wrócić, nie wypłacaj ani nie księguj tej różnicy: wyrówna ją ostatni zwrot. Jeśli nic więcej nie wróci, zapytaj księgowego, jak ją zapisać.',
};

/** Why the last return's amount isn't that of its goods (madeUpFor). */
function makesUpWords(
  x: MadeUpFor,
  invoice: string,
  total: Money,
  money: (amount: Money) => ReturnNote['words']
): ReturnNote['words'] {
  const [all, paid] = [money(total), money(x.paid)];
  if (!x.wrong || !x.due) {
    const notes = x.notes.join(', ');
    return {
      en: `An earlier version of Pacioli had changed the lines of ${invoice} before ${notes} was made, so ${notes} can have given back a wrong amount. This return makes up for it: all returns together come to the ${all.en} that was charged.`,
      vi: `Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} trước khi lập ${notes}, nên ${notes} có thể đã hoàn sai số tiền. Phiếu này bù lại phần đó: tính chung tất cả các phiếu trả, số tiền hoàn đúng bằng ${all.vi} đã tính.`,
      pl: `Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice}, ${
        x.notes.length > 1
          ? `zanim powstały zwroty ${notes}, więc mogły one oddać złe kwoty`
          : `zanim powstał zwrot ${notes}, więc mógł on oddać złą kwotę`
      }. Ten zwrot to wyrównuje: wszystkie zwroty razem dają ${
        all.pl
      }, czyli tyle, ile naliczono.`,
    };
  }
  const due = money(x.due);
  const list =
    (
      one: Record<
        Lang,
        (
          name: string,
          by: string,
          was: string,
          right: string,
          more: boolean
        ) => string
      >
    ) =>
    (lang: Lang) =>
      x
        .wrong!.map((w) =>
          one[lang](
            w.name,
            money(w.paid.sub(w.due).abs())[lang],
            money(w.paid)[lang],
            money(w.due)[lang],
            w.paid.gt(w.due)
          )
        )
        .join(', ');
  const wrong = list({
    en: (name, by, was, right, more) =>
      `${name} gave back ${by} too ${
        more ? 'much' : 'little'
      } (${was} instead of ${right})`,
    vi: (name, by, was, right, more) =>
      `${name} đã hoàn ${
        more ? 'thừa' : 'thiếu'
      } ${by} (${was} thay vì ${right})`,
    pl: (name, by, was, right, more) =>
      `w ${name} oddano o ${by} za ${
        more ? 'dużo' : 'mało'
      } (${was} zamiast ${right})`,
  });
  return {
    en: `An earlier version of Pacioli had changed the lines of ${invoice}, so ${wrong(
      'en'
    )}. This return makes up for it: it gives back ${paid.en} instead of ${
      due.en
    }. All returns together come to the ${all.en} that was charged.`,
    vi: `Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice}, nên ${wrong(
      'vi'
    )}. Phiếu này bù lại phần đó: hoàn ${paid.vi} thay vì ${
      due.vi
    }. Tính chung tất cả các phiếu trả, số tiền hoàn đúng bằng ${
      all.vi
    } đã tính.`,
    pl: `Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice}, więc ${wrong(
      'pl'
    )}. Ten zwrot to wyrównuje: oddaje ${paid.pl} zamiast ${
      due.pl
    }. Wszystkie zwroty razem dają ${all.pl}, czyli tyle, ile naliczono.`,
  };
}

/** A wrong return is made up for on another line (nettedLines). */
const NETTED: Record<
  Lang,
  (
    amount: string,
    notes: string,
    from: string,
    to: string,
    taxes: boolean
  ) => string
> = {
  en: (amount, notes, from, to, taxes) =>
    `The total and the tax are right, but ${notes} gave back a wrong amount for ${from}, and this return makes up for it on ${to}: ${amount} is on the wrong one of the two${
      taxes ? ', also in the amounts before tax at each tax rate' : ''
    }. Ask your accountant to correct it.`,
  vi: (amount, notes, from, to, taxes) =>
    `Tổng tiền và thuế đúng, nhưng ${notes} đã hoàn sai số tiền của ${from}, và phiếu này bù lại trên ${to}: ${amount} đang nằm sai ở một trong hai mục này${
      taxes ? ', kể cả trong số tiền trước thuế theo từng thuế suất' : ''
    }. Hãy nhờ kế toán điều chỉnh.`,
  pl: (amount, notes, from, to, taxes) =>
    `Suma i podatek są prawidłowe, ale w ${notes} oddano złą kwotę za ${from}, a ten zwrot wyrównuje ją na ${to}: ${amount} jest w złej z tych dwóch pozycji${
      taxes ? ', także w kwotach przed podatkiem dla każdej stawki' : ''
    }. Poproś księgowego o korektę.`,
};

/** A line that takes back what earlier returns gave too much of it. */
const ABOVE_ZERO: Record<Lang, (amount: string, item: string) => string> = {
  en: (amount, item) =>
    `Earlier returns gave back ${amount} more for ${item} than was charged for all of it. This return takes that back, so its line for ${item} is above zero. The total and the tax are right.`,
  vi: (amount, item) =>
    `Các phiếu trả trước đã hoàn cho ${item} nhiều hơn ${amount} so với toàn bộ số tiền đã tính cho mặt hàng này. Phiếu này thu lại phần đó, nên dòng ${item} có số dương. Tổng tiền và thuế đúng.`,
  pl: (amount, item) =>
    `Wcześniejsze zwroty oddały za ${item} o ${amount} więcej, niż naliczono za całość tej pozycji. Ten zwrot to odlicza, więc pozycja ${item} jest powyżej zera. Suma i podatek są prawidłowe.`,
};
const ABOVE_ZERO_VN: ReturnNote['words'] = {
  en: "Don't issue an e-invoice from this return before your accountant has seen it.",
  vi: 'Đừng lập hóa đơn điện tử từ phiếu này trước khi kế toán xem.',
  pl: 'Nie wystawiaj e-faktury na podstawie tego zwrotu, zanim zobaczy go księgowy.',
};

const UNCHECKED = (invoice: string): ReturnNote['words'] => ({
  en: `Pacioli couldn't check whether an earlier return of ${invoice} gave back a wrong amount for one of its items. Compare the returns with ${invoice}, item by item, before you approve this one.`,
  vi: `Pacioli không kiểm tra được liệu một phiếu trả trước của ${invoice} có hoàn sai số tiền cho mặt hàng nào không. Hãy đối chiếu các phiếu trả với ${invoice} theo từng mặt hàng trước khi duyệt phiếu này.`,
  pl: `Pacioli nie mogło sprawdzić, czy wcześniejszy zwrot z ${invoice} nie oddał złej kwoty za którąś z pozycji. Zanim zatwierdzisz ten zwrot, porównaj zwroty z ${invoice}, pozycja po pozycji.`,
});

const NOT_COUNTED: Record<
  Lang,
  (entry: string, notes: string, why: string) => string
> = {
  en: (entry, notes, why) =>
    `Journal entry ${entry} is linked to ${notes} but isn't counted: ${why}.`,
  vi: (entry, notes, why) =>
    `Bút toán ${entry} được liên kết với ${notes} nhưng không được tính: ${why}.`,
  pl: (entry, notes, why) =>
    `Zapis ${entry} jest powiązany z ${notes}, ale nie jest uwzględniony: ${why}.`,
};
const WHY_NOT: Record<NotCounted, ReturnNote['words']> = {
  otherInvoice: {
    en: 'it is linked to another invoice or its return too',
    vi: 'bút toán còn liên kết với hóa đơn khác hoặc phiếu trả của hóa đơn khác',
    pl: 'jest powiązany także z inną fakturą lub jej zwrotem',
  },
  later: {
    en: 'its date is after the date of this return',
    vi: 'ngày của bút toán sau ngày của phiếu trả này',
    pl: 'ma datę późniejszą niż ten zwrot',
  },
  otherAccount: {
    en: "it uses an account that is neither one of the invoice's lines nor its VAT",
    vi: 'bút toán có tài khoản khác với tài khoản các dòng và thuế GTGT của hóa đơn',
    pl: 'jest na koncie innym niż konta pozycji faktury i jej VAT',
  },
  otherAmount: {
    en: "its VAT isn't what was given back too much, or a part of that",
    vi: 'thuế GTGT của bút toán không phải là số đã hoàn thừa hoặc một phần số đó',
    pl: 'jego VAT nie jest kwotą zwróconą w nadmiarze ani jej częścią',
  },
};

/** Finance-architect's words (issue 395); `vat`: Vietnam's. */
const TAX_LEFT: Record<
  Lang,
  (
    row: { rate: string; amount: string; own: string },
    invoice: string,
    vat: boolean
  ) => string
> = {
  en: ({ rate, amount, own }, invoice, vat) =>
    `${
      vat ? 'VAT' : 'Tax'
    } at ${rate}%: ${amount}. This is what is left of the ${
      vat ? 'VAT' : 'tax'
    } on ${invoice}; worked out on this note alone it would be ${own}.`,
  vi: ({ rate, amount, own }, invoice, vat) =>
    `Thuế${
      vat ? ' GTGT' : ''
    } ${rate}%: ${amount}. Đây là phần thuế còn lại của hóa đơn ${invoice}; nếu chỉ tính trên phiếu này thì là ${own}.`,
  pl: ({ rate, amount, own }, invoice, vat) =>
    `${vat ? 'VAT' : 'Podatek'} ${rate}%: ${amount}. Tyle zostało z ${
      vat ? 'VAT' : 'podatku'
    } na ${invoice}; liczony tylko od tego zwrotu wyniósłby ${own}.`,
};
const LINE_LEFT: Record<
  Lang,
  (
    row: {
      item: string;
      amount: string;
      quantity: string;
      price: string;
      own: string;
    },
    invoice: string
  ) => string
> = {
  en: ({ item, amount, quantity, price, own }, invoice) =>
    `${item}: ${amount}. This is what is left of this line on ${invoice}; ${quantity} × ${price} would be ${own}.`,
  vi: ({ item, amount, quantity, price, own }, invoice) =>
    `${item}: ${amount}. Đây là phần còn lại của dòng này trên hóa đơn ${invoice}; ${quantity} × ${price} thì là ${own}.`,
  pl: ({ item, amount, quantity, price, own }, invoice) =>
    `${item}: ${amount}. Tyle zostało z tej pozycji na ${invoice}; ${quantity} × ${price} dałoby ${own}.`,
};
/** Once for the note, in Vietnam. */
const SAME_ON_E_INVOICE: ReturnNote['words'] = {
  en: 'The electronic invoice should have the same amount.',
  vi: 'Hóa đơn điện tử cần ghi cùng số tiền.',
  pl: 'E-faktura powinna mieć tę samą kwotę.',
};

/** A price, a quantity or a rate in full, without the zeros at its end. */
function inFull(figure: string, lang: Lang): string {
  const { group, decimal, from } = MARKS[lang];
  const [int, rest = ''] = figure.split('.');
  const its = rest.replace(/0+$/, '');
  const grouped =
    int.length < from ? int : int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${grouped}${its ? `${decimal}${its}` : ''}`;
}

/**
 * Issue 395: the lines whose amount isn't their price times the quantity, and
 * the tax rows that aren't their rate on the return's own sum.
 */
async function restsTaken(
  ret: Invoice,
  money: (amount: Money) => ReturnNote['words']
): Promise<ReturnNote | null> {
  const lines = (ret.items ?? []).flatMap((row) => {
    if (row.donorRestriction || !row.rate || !row.amount) return [];
    const own = ret.roundToMinorUnit(row.rate.mul(row.quantity ?? 0));
    return own.eq(row.amount) ? [] : [{ row, own }];
  });
  const { rows } = await ret.computeTaxSummary();
  const taxes = (await taxRests(ret, rows)).filter(({ row, amount }) =>
    (ret.taxes ?? []).some(
      (tax) =>
        tax.account === row.account &&
        Number(tax.rate) === Number(row.rate) &&
        !!tax.amount?.eq(amount)
    )
  );
  if (!lines.length && !taxes.length) return null;
  const invoice = ret.returnAgainst!;
  const vat = isVietnamCompany(ret.fyo);
  const say = (lang: Lang) =>
    [
      ...lines.map(({ row, own }) =>
        LINE_LEFT[lang](
          {
            item: row.item!,
            amount: money(row.amount!.abs())[lang],
            quantity: inFull(String(Math.abs(row.quantity ?? 0)), lang),
            price: inFull(row.rate!.abs().round(6), lang),
            own: money(own.abs())[lang],
          },
          invoice
        )
      ),
      ...taxes.map(({ row, amount }) =>
        TAX_LEFT[lang](
          {
            rate: inFull(String(row.rate), lang),
            amount: money(amount.abs())[lang],
            own: money(row.amount.abs())[lang],
          },
          invoice,
          vat
        )
      ),
      ...(vat ? [SAME_ON_E_INVOICE[lang]] : []),
    ].join(' ');
  return {
    kind: 'sums',
    schemaName: ret.schemaName,
    invoice,
    words: { en: say('en'), vi: say('vi'), pl: say('pl') },
  };
}

export async function returnNote(doc: Doc): Promise<ReturnNote | null> {
  if (!doc.isReturn || !doc.returnAgainst || !('getReturnTakes' in doc))
    return null;
  const ret = doc as Invoice;
  const books = String(doc.fyo.singles.SystemSettings?.currency ?? '');
  const currency = ret.currency || books;
  const money = (amount: Money, its = currency): ReturnNote['words'] => {
    const named = (lang: Lang) =>
      `${moneyIn(amount, its, lang)}${currency === books ? '' : ` ${its}`}`;
    return { en: named('en'), vi: named('vi'), pl: named('pl') };
  };
  const invoice = ret.returnAgainst!;
  const { schemaName } = doc;
  if (ret.tillSession && (await waitsForLines(ret)))
    return {
      kind: 'charged',
      schemaName,
      invoice,
      words: {
        en: `The till paid the right amount for this return, but it can't post yet: an earlier version of Pacioli changed the lines of ${invoice} after it had posted. The owner puts them back on the page Changed invoices. Then it can be approved.`,
        vi: `Quầy đã hoàn đúng số tiền cho phiếu trả này, nhưng chưa ghi sổ được: một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ. Chủ cửa hàng cần khôi phục các dòng đó trên trang Hóa đơn bị thay đổi, sau đó mới duyệt được.`,
        pl: `Kasa wypłaciła ten zwrot w prawidłowej kwocie, ale nie można go jeszcze zaksięgować: wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu. Właściciel musi je przywrócić na stronie „Zmienione faktury”. Potem można go zatwierdzić.`,
      },
    };
  const sums = await allGivenBack(ret);
  // All of it, and exactly what was charged: nothing to compare.
  if (sums?.given.eq(sums.total)) {
    const linked = await entriesLinked(ret);
    // Only words: a fault in them never keeps the approval's page from opening.
    const netted = await nettedLines(ret).catch(() => 'unchecked' as const);
    const makesUp = await madeUpFor(ret).catch(() => 'unchecked' as const);
    const above = (ret.items ?? []).filter((row) => row.amount?.isPositive());
    if (
      !netted &&
      !makesUp &&
      !above.length &&
      !linked?.counted.length &&
      !linked?.not.length
    )
      return null;
    const lines = netted === 'unchecked' ? null : netted;
    const unchecked = netted === 'unchecked' || makesUp === 'unchecked';
    const makes = makesUp === 'unchecked' ? null : makesUp;
    const made = makes && makesUpWords(makes, invoice, sums.total, money);
    const { counted, not } = linked ?? { counted: [], not: [] };
    const its = counted.map(({ name }) => name).join(', ');
    const of = [...new Set(counted.flatMap((e) => e.notes))].join(', ');
    const say = (lang: Lang, counts: string) =>
      [
        ...(its ? [counts] : []),
        ...(made ? [made[lang]] : []),
        ...(unchecked ? [UNCHECKED(invoice)[lang]] : []),
        ...(lines?.pairs ?? []).map(({ amount, from, to, taxes }) =>
          NETTED[lang](
            money(amount, lines!.inBooks ? books : currency)[lang],
            lines!.notes.join(', '),
            from,
            to,
            taxes
          )
        ),
        ...above.map((row) =>
          ABOVE_ZERO[lang](money(row.amount!)[lang], row.item!)
        ),
        ...(above.length && ret.isSales && isVietnamCompany(doc.fyo)
          ? [ABOVE_ZERO_VN[lang]]
          : []),
        ...not.map((e) =>
          NOT_COUNTED[lang](e.name, e.notes.join(', '), WHY_NOT[e.why][lang])
        ),
      ].join(' ');
    return {
      kind: 'sums',
      schemaName,
      invoice,
      ...(makes
        ? { returns: makes.wrong?.map((w) => w.name) ?? makes.notes }
        : {}),
      words: {
        en: say(
          'en',
          counted.length > 1
            ? `This return counts ${its}, the journal entries that correct the VAT of ${of}. Without them, the amounts would be different. Check those entries before you approve this return, and don't cancel them afterwards.`
            : `This return counts ${its}, the journal entry that corrects the VAT of ${of}. Without it, the amounts would be different. Check that entry before you approve this return, and don't cancel it afterwards.`
        ),
        vi: say(
          'vi',
          `Phiếu trả này có tính đến ${its}, bút toán điều chỉnh thuế GTGT của ${of}. Nếu không có bút toán đó, số tiền sẽ khác. Hãy kiểm tra bút toán trước khi duyệt phiếu này, và đừng hủy bút toán sau đó.`
        ),
        pl: say(
          'pl',
          counted.length > 1
            ? `Ten zwrot uwzględnia ${its}, czyli zapisy korygujące VAT z ${of}. Bez nich kwoty byłyby inne. Sprawdź te zapisy, zanim zatwierdzisz zwrot, i nie anuluj ich później.`
            : `Ten zwrot uwzględnia ${its}, czyli zapis korygujący VAT z ${of}. Bez niego kwoty byłyby inne. Sprawdź ten zapis, zanim zatwierdzisz zwrot, i nie anuluj go później.`
        ),
      },
    };
  }
  if (sums) {
    const [given, total] = [money(sums.given), money(sums.total)];
    return {
      kind: 'sums',
      schemaName,
      invoice,
      words: {
        en: `Nothing of ${invoice} is left after this return. With it, ${given.en} of ${total.en} is given back.`,
        vi: `Phiếu này trả lại toàn bộ phần còn lại của ${invoice}. Tính cả phiếu này, số tiền hoàn là ${given.vi} trên tổng ${total.vi}.`,
        pl: `Po tym zwrocie z ${invoice} nic już nie zostaje. Razem z nim oddano ${given.pl} z ${total.pl}.`,
      },
    };
  }
  const charged = await chargedFor(ret);
  // Only words: a fault in them never keeps the approval's page from opening.
  if (!charged) return await restsTaken(ret, money).catch(() => null);
  const amount = money(charged);
  const right = ret.tillSession ? await rightTotal(ret) : null;
  if (right) {
    const paid = (ret.grandTotal ?? doc.fyo.pesa(0)).abs();
    const off = paid.sub(right);
    if (off.isZero()) return null;
    const [was, due, by] = [paid, right, off.abs()].map((its) => money(its));
    const more = off.isPositive();
    return {
      kind: 'charged',
      schemaName,
      invoice,
      words: {
        en: `The till has already paid this return out: ${
          was.en
        }. An earlier version of Pacioli had changed the lines of ${invoice} after it had posted. ${
          due.en
        } was charged for these goods, discount and tax included, so the customer was paid ${
          by.en
        } too ${more ? 'much' : 'little'}. ${LATER.en}`,
        vi: `Quầy đã trả ${
          was.vi
        } cho phiếu trả này. Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ. Số tiền đã tính cho các mặt hàng này là ${
          due.vi
        }, đã gồm chiết khấu và thuế, nên khách được hoàn ${
          more ? 'thừa' : 'thiếu'
        } ${by.vi}. ${LATER.vi}`,
        pl: `Kasa już wypłaciła ten zwrot: ${
          was.pl
        }. Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu. Za te towary naliczono ${
          due.pl
        }, z rabatem i podatkiem, więc klient dostał o ${by.pl} za ${
          more ? 'dużo' : 'mało'
        }. ${LATER.pl}`,
      },
    };
  }
  if (ret.tillSession)
    return {
      kind: 'charged',
      schemaName,
      invoice,
      words: {
        en: `The till has already paid this return out. An earlier version of Pacioli had changed the lines of ${invoice} after it had posted. ${amount.en} was charged for these goods, before discount and tax. With the discount and the tax on the receipt, that is what the customer should have been paid. If they were paid something else: ${LATER.en}`,
        vi: `Quầy đã trả tiền cho phiếu trả này. Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ. Số tiền đã tính cho các mặt hàng này là ${amount.vi}, trước chiết khấu và thuế. Tính thêm chiết khấu và thuế trên biên lai, đó là số tiền khách phải được hoàn. Nếu khách đã nhận số khác: ${LATER.vi}`,
        pl: `Kasa już wypłaciła ten zwrot. Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu. Za te towary naliczono ${amount.pl}, przed rabatem i podatkiem. Po uwzględnieniu rabatu i podatku z paragonu tyle klient powinien był dostać. Jeśli dostał inną kwotę: ${LATER.pl}`,
      },
    };
  // Its refusal says that the owner puts them back.
  const original = await doc.fyo.doc.getDoc(schemaName, invoice);
  if (await getPostingGate(doc.fyo)?.canPutLinesBack?.(original)) return null;
  return {
    kind: 'charged',
    schemaName,
    invoice,
    words: {
      en: `An earlier version of Pacioli changed the lines of ${invoice} after it had posted, and they can't be put back. The price, the discount or the tax of this return can be wrong. ${amount.en} was charged for these goods, before discount and tax. Take the discount and the tax from the invoice as it was issued, and compare the result with the total of this return. If they differ, don't approve it: return all that is left of ${invoice} in one return, then make a new invoice for what is kept, at the price, discount and tax that were charged. If an e-invoice was issued, ask your accountant first.`,
      vi: `Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${invoice} sau khi ghi sổ, và không khôi phục được. Đơn giá, chiết khấu hoặc thuế trên phiếu trả này có thể sai. Số tiền đã tính cho các mặt hàng này là ${amount.vi}, trước chiết khấu và thuế. Hãy lấy chiết khấu và thuế theo hóa đơn đã phát hành, rồi so kết quả với tổng tiền của phiếu trả này. Nếu khác nhau, đừng duyệt: hãy trả toàn bộ phần còn lại của ${invoice} trong một phiếu, rồi lập hóa đơn mới cho phần hàng được giữ lại, đúng đơn giá, chiết khấu và thuế đã tính. Nếu đã phát hành hóa đơn điện tử, hãy hỏi kế toán trước.`,
      pl: `Wcześniejsza wersja Pacioli zmieniła pozycje ${invoice} po zaksięgowaniu i nie da się ich przywrócić. Cena, rabat lub podatek w tym zwrocie mogą być złe. Za te towary naliczono ${amount.pl}, przed rabatem i podatkiem. Weź rabat i podatek z faktury w postaci, w jakiej została wystawiona, i porównaj wynik z sumą tego zwrotu. Jeśli się różnią, nie zatwierdzaj go: zwróć wszystko, co zostało z ${invoice}, jednym zwrotem, a potem wystaw nową fakturę na to, co zostaje zatrzymane, z naliczoną wtedy ceną, rabatem i podatkiem. Jeśli wystawiono e-fakturę, najpierw zapytaj księgowego.`,
    },
  };
}

/** `{ returnNote }` for the draft's own page; else nothing. */
export async function withReturnNote(
  doc: Doc
): Promise<{ returnNote?: ReturnNote }> {
  const note = doc.submitted ? null : await returnNote(doc);
  return note ? { returnNote: note } : {};
}
