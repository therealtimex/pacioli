/**
 * What vatShippedLater.ts says at Month end (issues 258 and 462), in the three
 * languages (finance-architect, 31 December 2026). Words only, so the gallery
 * can show them. An invoice's date doesn't show what was posted first, and a
 * shipment's date doesn't show when the goods became the buyer's: neither is
 * said.
 */
type Words = Record<'en' | 'vi' | 'pl', string>;

export interface ShippedLater {
  kind: 'cut' | 'fuel';
  name: string;
  /** The sale's own day. */
  date: string;
  party: string;
  /** The last day of the rate. */
  through: string;
  /** `isPart`: some of the line left by then. */
  lines: { line: number; item: string; isPart: boolean }[];
  shipments: { name: string; date: string }[];
}

/** 2026-12-31 → 31/12/2026, as Vietnamese papers write it. */
const dmy = (iso: string) => iso.split('-').reverse().join('/');

/** One sale: its lines, and the shipments that took them after the day. */
export function shippedLaterLine(s: ShippedLater): Words {
  const last = dmy(s.through);
  const lines = (word: string, part: string) =>
    s.lines
      .map((l) => `${word} ${l.line}, ${l.item}${l.isPart ? ` (${part})` : ''}`)
      .join('; ');
  const left = s.shipments.map((x) => `${dmy(x.date)} (${x.name})`).join(', ');
  const who = `${s.name} (${dmy(s.date)}), ${s.party}`;
  const vat =
    s.kind === 'cut'
      ? { en: '8% VAT on', vi: 'thuế GTGT 8% ở', pl: 'VAT 8%,' }
      : { en: 'no VAT on', vi: 'không có thuế GTGT ở', pl: 'bez VAT,' };
  return {
    en: `${who}: ${vat.en} ${lines(
      'line',
      `part shipped by ${last}`
    )}. Left on ${left}.`,
    vi: `${who}: ${vat.vi} ${lines(
      'dòng',
      `một phần đã xuất đến hết ngày ${last}`
    )}. Xuất ngày ${left}.`,
    pl: `${who}: ${vat.pl} ${lines(
      'wiersz',
      `część wydano do ${last}`
    )}. Wydano ${left}.`,
  };
}

const join = (between: string, ...parts: Words[]): Words => ({
  en: parts.map((p) => p.en).join(between),
  vi: parts.map((p) => p.vi).join(between),
  pl: parts.map((p) => p.pl).join(between),
});

/** What the books show, and what they don't. */
const seen = (last: string): Words => ({
  en: `These invoices are dated on or before ${last}. The stock records show some goods leaving later. Check when the buyer took ownership or got the right to use each delivery. The VAT law also names the invoice date. If the dates differ, ask your accountant.`,
  vi: `Các hóa đơn này ghi ngày ${last} hoặc trước đó. Theo sổ kho, một số hàng được xuất sau ngày này. Hãy kiểm tra ngày bên mua nhận quyền sở hữu hoặc quyền sử dụng hàng hóa của từng đợt giao. Luật Thuế GTGT cũng nêu thời điểm lập hóa đơn. Nếu hai ngày khác nhau, hãy hỏi kế toán.`,
  pl: `Te faktury noszą datę ${last} lub wcześniejszą. Według ewidencji magazynowej część towaru wydano później. Sprawdź dla każdej dostawy, kiedy nabywca uzyskał własność towaru lub prawo do korzystania z niego. Ustawa o VAT wymienia też datę wystawienia faktury. Jeśli daty się różnią, zapytaj księgowego.`,
});

const TEN = (last: string): Words => ({
  en: ` For goods transferred after ${last}, 10% may apply unless relief is extended.`,
  vi: ` Hàng chuyển giao sau ngày ${last} có thể chịu thuế suất 10% nếu chính sách ưu đãi không được gia hạn.`,
  pl: ` Jeśli ulga nie zostanie przedłużona, do towarów przekazanych po ${last} może mieć zastosowanie stawka 10%.`,
});

const NOT_CONFIRMED: Words = {
  en: ' No accountant has confirmed our reading yet.',
  vi: ' Chưa có kế toán nào xác nhận cách hiểu này của chúng tôi.',
  pl: ' Żaden księgowy nie potwierdził jeszcze naszego odczytania przepisów.',
};

/** What the owner does; the same for both. */
const SHOW: Words = {
  en: 'Show this list to your accountant before you change anything, and before you file the VAT return. Is the VAT wrong on an invoice already issued? Ask your accountant how to adjust or replace the invoice. Changing the books alone won’t correct it. If you already filed, ask whether the return needs correcting too. If your accountant has already resolved this, do not correct it again just because it is listed.',
  vi: 'Hãy cho kế toán xem danh sách này trước khi thay đổi bất cứ điều gì và trước khi nộp tờ khai thuế GTGT. Hóa đơn đã lập có sai sót về thuế GTGT không? Hãy hỏi kế toán cách điều chỉnh hoặc thay thế hóa đơn. Chỉ sửa sổ sách thì hóa đơn vẫn sai. Nếu đã nộp tờ khai, hãy hỏi kế toán xem có cần khai bổ sung không. Nếu kế toán đã xử lý xong, đừng điều chỉnh lại chỉ vì hóa đơn còn trong danh sách này.',
  pl: 'Pokaż tę listę księgowemu, zanim cokolwiek zmienisz i zanim złożysz deklarację VAT. Czy na wystawionej fakturze jest błąd w VAT? Zapytaj księgowego, jak skorygować lub zastąpić fakturę. Sama zmiana w księgach jej nie poprawi. Jeśli deklaracja została już złożona, zapytaj, czy ją też trzeba skorygować. Jeśli księgowy już to załatwił, nie koryguj ponownie tylko dlatego, że faktura jest na liście.',
};

/**
 * While nobody has said how the company pays VAT: asked before any 10 %
 * (finance-architect). The sale is posted, so nothing is to be added or taken.
 */
const METHOD_NOT_SAID: Words = {
  en: 'Do you pay VAT on revenue? Then ask your accountant whether the reduction in your percentage still applies to these deliveries. If you aren’t sure how you pay VAT, ask your accountant first, and change nothing. What follows about 10% is only for the deduction method.',
  vi: 'Bạn nộp thuế GTGT theo tỷ lệ trên doanh thu? Khi đó hãy hỏi kế toán xem mức giảm tỷ lệ này có còn áp dụng cho các lần giao hàng này không. Nếu chưa rõ mình nộp thuế GTGT theo phương pháp nào, hãy hỏi kế toán trước và đừng thay đổi gì. Phần dưới đây về mức 10% chỉ dành cho phương pháp khấu trừ.',
  pl: 'Płacisz VAT od przychodu? Wtedy zapytaj księgowego, czy do tych dostaw nadal stosuje się obniżony procent przychodu przy obliczaniu VAT. Jeśli nie masz pewności, jak rozliczasz VAT, najpierw zapytaj księgowego i niczego nie zmieniaj. Dalsze informacje o 10% dotyczą tylko metody odliczenia.',
};

/**
 * `method`: the words for a company that pays VAT on its revenue
 * (invoicedBefore.ts `ON_REVENUE`), which is never told 10 %; null while nobody
 * has said how it pays; undefined on the deduction method.
 */
export const cutShippedLaterWords = (
  through: string,
  basis: string,
  method?: Words | null
): Words => {
  const last = dmy(through);
  const rate: Words = {
    en: `The 8% rate ended on ${last} (${basis}).`,
    vi: `Thuế suất 8% hết hiệu lực sau ngày ${last} (${basis}).`,
    pl: `Stawka 8% skończyła się ${last} (${basis}).`,
  };
  const its = join(' ', rate, seen(last));
  if (method) return join('\n', method, its, SHOW);
  return join(
    '\n',
    ...(method === null ? [METHOD_NOT_SAID] : []),
    join('', its, TEN(last), NOT_CONFIRMED),
    SHOW
  );
};

/** `question` and `rule`: fuelVat.ts `FUEL_QUESTION` and `fuelRule`. */
export const fuelShippedLaterWords = (
  through: string,
  { question, rule }: { question: Words; rule: Words },
  isMethodKnown: boolean
): Words => {
  const last = dmy(through);
  return join(
    '\n',
    question,
    ...(isMethodKnown ? [] : [METHOD_NOT_SAID]),
    rule,
    join('', seen(last), TEN(last), NOT_CONFIRMED),
    {
      en: 'If none is fuel, this fuel warning does not apply.',
      vi: 'Nếu không có xăng dầu thuộc diện này thì cảnh báo về xăng dầu không áp dụng.',
      pl: 'Jeśli to nie jest paliwo objęte ulgą, to ostrzeżenie nie ma zastosowania.',
    },
    SHOW
  );
};
