/**
 * Issue 319: what is said about income in advance, in one place: on the
 * approval, at Month end, on "Prepaid and deferred" and when a schedule is
 * made. English and Vietnamese are finance-architect's (26 December 2026) or
 * made from them. The account always has its own name, which Circular 99
 * changed.
 */
import type { PageWords } from './returnedWords';

type Each = (l: 'en' | 'vi' | 'pl') => string;
const inEach = (f: (l: 'en' | 'vi' | 'pl') => string): PageWords => ({
  en: f('en'),
  vi: f('vi'),
  pl: f('pl'),
});

/** An invoice's line on such an account, on its approval. */
export const deferredLineWords = (account: string): PageWords => ({
  en: `This goes to ${account}. It isn't income until its months are posted, and each month needs its own approval.`,
  vi: `Khoản này được ghi vào ${account}. Khoản này chỉ thành doanh thu khi từng tháng được ghi sổ, và mỗi tháng cần một phê duyệt riêng.`,
  pl: `Ta kwota trafia na konto ${account}. Przychodem staje się dopiero po zaksięgowaniu kolejnych miesięcy, a każdy miesiąc wymaga osobnego zatwierdzenia.`,
});

/** Vietnam: the part the customer hasn't paid. `invoice` null: on its approval. */
export const unpaidWords = (
  amount: Each,
  account: string,
  invoice: string | null
): PageWords =>
  inEach(
    (l) =>
      ({
        en: invoice
          ? `${amount(
              l
            )} of ${invoice} is on ${account}, but the customer hasn't paid for it yet. In Vietnam this account is only for money received. Profit isn't affected, but what customers owe and this account are both too high by it. Ask your accountant.`
          : `${amount(
              l
            )} of this goes to ${account}, but the customer hasn't paid for it yet. In Vietnam this account is only for money received. Profit isn't affected, but what customers owe and this account would both be too high by it. Ask your accountant before you approve.`,
        vi: `${amount(l)} của ${
          invoice ? `hóa đơn ${invoice} đang nằm trên` : 'hóa đơn này ghi vào'
        } ${account} nhưng khách hàng chưa trả tiền. Tại Việt Nam, tài khoản này chỉ dùng cho tiền đã thu được. Lợi nhuận không bị ảnh hưởng, nhưng phải thu của khách hàng và tài khoản này đều bị ghi cao hơn thực tế đúng số này. Hãy hỏi kế toán${
          invoice ? '' : ' trước khi duyệt'
        }.`,
        pl: `${amount(l)} z ${
          invoice ? `faktury ${invoice} jest` : 'tej faktury trafia'
        } na ${
          invoice ? 'koncie' : 'konto'
        } ${account}, ale klient jeszcze za to nie zapłacił. W Wietnamie to konto jest przeznaczone tylko na pieniądze już otrzymane. Wynik się nie zmienia, ale należności od klientów i to konto ${
          invoice ? 'są' : 'byłyby'
        } zawyżone o tę kwotę. Zapytaj księgowego${
          invoice ? '' : ', zanim zatwierdzisz'
        }.`,
      }[l])
  );

/** Vietnam, on the invoice's approval: tax goes by revenue on its day. */
export const spreadsRevenueWords: PageWords = {
  en: 'This company pays tax as a percentage of revenue. Spreading this income takes it out of the month whose tax it belongs to. Ask your accountant before you go on.',
  vi: 'Công ty này nộp thuế theo tỷ lệ % trên doanh thu. Nếu phân bổ khoản này, doanh thu sẽ không nằm trong tháng phải tính thuế của khoản đó. Hãy hỏi kế toán trước khi tiếp tục.',
  pl: 'Ta firma płaci podatek jako procent przychodu. Rozłożenie tego przychodu usuwa go z miesiąca, w którym należy się od niego podatek. Zapytaj księgowego, zanim przejdziesz dalej.',
};

/** Vietnam: the same, where nobody has said yet how the company is taxed. */
export const spreadsUnknownTaxWords: PageWords = {
  en: "Pacioli doesn't know yet how this company pays its taxes. If it pays VAT or income tax as a percentage of revenue, spreading this income takes it out of the month whose tax it belongs to. Ask your accountant, and have the owner say it in Settings.",
  vi: 'Pacioli chưa biết công ty này nộp thuế theo cách nào. Nếu công ty nộp thuế GTGT hoặc thuế thu nhập theo tỷ lệ % trên doanh thu, việc phân bổ sẽ đưa khoản này ra khỏi tháng phải tính thuế. Hãy hỏi kế toán, và nhờ chủ sở hữu khai báo trong phần Cài đặt.',
  pl: 'Pacioli nie wie jeszcze, jak ta firma płaci podatki. Jeśli płaci VAT lub podatek dochodowy jako procent przychodu, rozłożenie tego przychodu usuwa go z miesiąca, w którym należy się od niego podatek. Zapytaj księgowego i poproś właściciela o podanie tego w Ustawieniach.',
};

/** Vietnam: the income reaches into a later financial year. */
export const severalYearsWords: PageWords = {
  en: 'For corporate income tax, income paid ahead for several years can be spread over the years or taken all at once. Ask your accountant which applies here.',
  vi: 'Khi tính thuế thu nhập doanh nghiệp, khoản thu trước cho nhiều năm có thể được phân bổ đều cho số năm trả tiền trước hoặc tính hết một lần. Hãy hỏi kế toán trường hợp nào áp dụng ở đây.',
  pl: 'W podatku dochodowym od firm przychód opłacony z góry za kilka lat można rozłożyć na te lata albo ująć jednorazowo. Zapytaj księgowego, co ma tu zastosowanie.',
};

/** The United States: the tax often doesn't follow the months. */
export const usAheadWords: PageWords = {
  en: 'For income tax in the United States, income paid ahead often counts earlier than in the books: when it is received, or by the next year at the latest. Ask your accountant.',
  vi: 'Khi tính thuế thu nhập tại Hoa Kỳ, khoản thu trước thường được tính sớm hơn so với sổ sách: khi nhận tiền, hoặc chậm nhất là vào năm sau. Hãy hỏi kế toán.',
  pl: 'W podatku dochodowym w Stanach Zjednoczonych przychód opłacony z góry często liczy się wcześniej niż w księgach: w chwili otrzymania albo najpóźniej w następnym roku. Zapytaj księgowego.',
};

/** What the income was booked on. */
export interface TaxSource {
  kind: 'invoice' | 'entry';
  name: string;
}
export interface TaxChange {
  /** The first day, YYYY-MM-DD, written per language. */
  since: Each;
  /** The month's amount; null: all months from then on. */
  amount: Each | null;
  /** Null: it was before these books. */
  source: TaxSource | null;
}

const NOUN = {
  invoice: { en: 'invoice', vi: 'hóa đơn', pl: 'fakturze' },
  entry: { en: 'entry', vi: 'bút toán', pl: 'zapisie' },
};
const sourceIn = ({ kind, name }: TaxSource, l: 'en' | 'vi' | 'pl') =>
  `${NOUN[kind][l]} ${name}`;

/** VAT became a percentage of revenue, and the source had its VAT already. */
export const vatChangedWords = (
  x: TaxChange & { source: TaxSource }
): PageWords =>
  inEach(
    (l) =>
      ({
        en: `Since ${x.since(
          'en'
        )} this company pays VAT as a percentage of revenue. ${
          x.amount
            ? `This month's ${x.amount('en')} was`
            : 'What is left for the months from then on was'
        } on ${sourceIn(
          x.source,
          'en'
        )}, with its VAT, before that. It shouldn't be in the VAT again. Ask your accountant before you file.`,
        vi: `Từ ngày ${x.since(
          'vi'
        )}, công ty nộp thuế GTGT theo tỷ lệ % trên doanh thu. ${
          x.amount
            ? `Khoản ${x.amount('vi')} của tháng này`
            : 'Phần còn lại cho các tháng từ ngày đó'
        } đã nằm trên ${sourceIn(
          x.source,
          'vi'
        )} trước ngày đó và đã tính thuế GTGT, nên không tính thuế GTGT lần nữa. Hãy hỏi kế toán trước khi nộp tờ khai.`,
        pl: `Od ${x.since('pl')} ta firma płaci VAT jako procent przychodu. ${
          x.amount
            ? `Kwota ${x.amount('pl')} za ten miesiąc`
            : 'Reszta przypadająca na miesiące od tego dnia'
        } była wcześniej w ${sourceIn(
          x.source,
          'pl'
        )}, razem z VAT. Nie powinna być objęta VAT ponownie. Zapytaj księgowego przed złożeniem deklaracji.`,
      }[l])
  );

/** The same change, but Pacioli sees no VAT where the income was booked. */
export const vatNotSeenWords = (x: TaxChange): PageWords =>
  inEach(
    (l) =>
      ({
        en: `Since ${x.since(
          'en'
        )} this company pays VAT as a percentage of revenue. Pacioli sees no VAT ${
          x.source ? `on ${sourceIn(x.source, 'en')}` : 'in these books'
        } for ${
          x.amount
            ? `this month's ${x.amount('en')}`
            : 'what is left for the months from then on'
        }. If VAT was never paid for it, it may count now. Ask your accountant before you file.`,
        vi: `Từ ngày ${x.since(
          'vi'
        )}, công ty nộp thuế GTGT theo tỷ lệ % trên doanh thu. Pacioli không thấy thuế GTGT của ${
          x.amount
            ? `khoản ${x.amount('vi')} tháng này`
            : 'phần còn lại cho các tháng từ ngày đó'
        } trên ${
          x.source ? sourceIn(x.source, 'vi') : 'sổ sách này'
        }. Nếu khoản này chưa từng được tính thuế GTGT thì có thể phải tính bây giờ. Hãy hỏi kế toán trước khi nộp tờ khai.`,
        pl: `Od ${x.since(
          'pl'
        )} ta firma płaci VAT jako procent przychodu. Pacioli nie widzi VAT od ${
          x.amount
            ? `kwoty ${x.amount('pl')} za ten miesiąc`
            : 'reszty przypadającej na miesiące od tego dnia'
        } w ${
          x.source ? sourceIn(x.source, 'pl') : 'tych księgach'
        }. Jeśli nigdy nie zapłacono od niej VAT, może trzeba ją ująć teraz. Zapytaj księgowego przed złożeniem deklaracji.`,
      }[l])
  );

const TAX = {
  vat: { en: 'VAT', vi: 'thuế GTGT', pl: 'VAT' },
  income: { en: 'income tax', vi: 'thuế TNDN', pl: 'podatek dochodowy' },
};
const TAXES = {
  ...TAX,
  both: {
    en: 'VAT and income tax',
    vi: 'thuế GTGT và thuế TNDN',
    pl: 'VAT i podatek dochodowy',
  },
  /** A household business or a landlord pays one. */
  one: { en: 'tax', vi: 'thuế', pl: 'podatek' },
};
/** By revenue on the source's day: spreading moves the income out of it. */
export const spreadBeforeWords = (tax: keyof typeof TAXES): PageWords => ({
  en: `When this income was booked, this company paid ${TAXES[tax].en} as a percentage of revenue. Spreading it takes it out of the month whose tax it belongs to. Ask your accountant before you go on.`,
  vi: `Khi khoản này được ghi sổ, công ty nộp ${TAXES[tax].vi} theo tỷ lệ % trên doanh thu. Nếu phân bổ khoản này, doanh thu sẽ không nằm trong tháng phải tính thuế của khoản đó. Hãy hỏi kế toán trước khi tiếp tục.`,
  pl: `Gdy księgowano ten przychód, firma płaciła ${TAXES[tax].pl} jako procent przychodu. Rozłożenie go usuwa go z miesiąca, w którym należy się od niego podatek. Zapytaj księgowego, zanim przejdziesz dalej.`,
});

/** By revenue now; nobody has said how it was on the source's day. */
export const taxBeforeUnknownWords = (
  tax: 'vat' | 'income',
  x: Omit<TaxChange, 'source'>
): PageWords =>
  inEach(
    (l) =>
      ({
        en: `Since ${x.since('en')} this company pays ${
          TAX[tax].en
        } as a percentage of revenue. Pacioli doesn't know how it paid before that. Ask your accountant whether ${
          x.amount
            ? `this month's ${x.amount('en')} counts now`
            : 'what is left for the months from then on counts then'
        }.`,
        vi: `Từ ngày ${x.since('vi')}, công ty nộp ${
          TAX[tax].vi
        } theo tỷ lệ % trên doanh thu. Pacioli không biết trước đó công ty nộp theo cách nào. Hãy hỏi kế toán xem ${
          x.amount
            ? `khoản ${x.amount('vi')} của tháng này có phải tính thuế bây giờ`
            : 'phần còn lại cho các tháng từ ngày đó có phải tính thuế khi đó'
        } không.`,
        pl: `Od ${x.since('pl')} ta firma płaci ${
          TAX[tax].pl
        } jako procent przychodu. Pacioli nie wie, jak płaciła wcześniej. Zapytaj księgowego, czy ${
          x.amount
            ? `kwota ${x.amount('pl')} za ten miesiąc liczy się teraz`
            : 'reszta przypadająca na miesiące od tego dnia liczy się wtedy'
        }.`,
      }[l])
  );

/** Income tax became a percentage of revenue: these months count now. */
export const incomeTaxChangedWords = (x: TaxChange): PageWords =>
  inEach(
    (l) =>
      ({
        en: `Since ${x.since(
          'en'
        )} this company pays income tax as a percentage of revenue. ${
          x.amount
            ? `This month's ${x.amount('en')} hasn't`
            : "What is left for the months from then on hasn't"
        } been taxed yet, unless you took all of ${
          x.source ? sourceIn(x.source, 'en') : 'the income'
        } into an earlier year. Ask your accountant before you file.`,
        vi: `Từ ngày ${x.since(
          'vi'
        )}, công ty nộp thuế TNDN theo tỷ lệ % trên doanh thu. ${
          x.amount
            ? `Khoản ${x.amount('vi')} của tháng này`
            : 'Phần còn lại cho các tháng từ ngày đó'
        } chưa được tính thuế TNDN, trừ khi toàn bộ ${
          x.source ? sourceIn(x.source, 'vi') : 'khoản thu này'
        } đã được tính vào một năm trước. Hãy hỏi kế toán trước khi nộp tờ khai.`,
        pl: `Od ${x.since(
          'pl'
        )} ta firma płaci podatek dochodowy jako procent przychodu. ${
          x.amount
            ? `Kwota ${x.amount('pl')} za ten miesiąc`
            : 'Reszta przypadająca na miesiące od tego dnia'
        } nie była jeszcze opodatkowana, chyba że ${
          x.source
            ? `całość ${x.source.kind === 'invoice' ? 'faktury' : 'zapisu'} ${
                x.source.name
              }`
            : 'cały ten przychód'
        } zaliczono do wcześniejszego roku. Zapytaj księgowego przed złożeniem deklaracji.`,
      }[l])
  );
