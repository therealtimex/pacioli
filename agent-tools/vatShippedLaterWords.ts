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
  en: 'Show this list to your accountant before you change anything, and before you file the VAT return. Is an invoice wrong that the customer has already? Then the invoice itself must be corrected: changing the books alone doesn’t correct it. If your accountant has already resolved this, do not correct it again just because it is listed.',
  vi: 'Hãy cho kế toán xem danh sách này trước khi thay đổi bất cứ điều gì và trước khi nộp tờ khai thuế GTGT. Hóa đơn đã giao cho khách bị sai? Khi đó phải điều chỉnh hoặc thay thế chính hóa đơn đó: chỉ sửa sổ sách thì hóa đơn vẫn sai. Nếu kế toán đã xử lý xong, đừng điều chỉnh lại chỉ vì hóa đơn còn trong danh sách này.',
  pl: 'Pokaż tę listę księgowemu, zanim cokolwiek zmienisz i zanim złożysz deklarację VAT. Faktura, którą klient już ma, jest błędna? Wtedy trzeba skorygować samą fakturę: zmiana w księgach jej nie poprawia. Jeśli księgowy już to załatwił, nie koryguj ponownie tylko dlatego, że faktura jest na liście.',
};

/**
 * `onRevenue`: for a company that pays VAT on its revenue, said `instead` of
 * 10 %; `besides` it while nobody has said how it pays (invoicedBefore.ts).
 */
export const cutShippedLaterWords = (
  through: string,
  basis: string,
  onRevenue: { instead?: Words; besides?: Words } = {}
): Words => {
  const last = dmy(through);
  const rate: Words = {
    en: `The 8% rate ended on ${last} (${basis}). `,
    vi: `Thuế suất 8% hết hiệu lực sau ngày ${last} (${basis}). `,
    pl: `Stawka 8% skończyła się ${last} (${basis}). `,
  };
  const { instead, besides } = onRevenue;
  const what = instead
    ? join(' ', seen(last), instead)
    : join(
        '',
        seen(last),
        TEN(last),
        NOT_CONFIRMED,
        ...(besides ? [besides] : [])
      );
  return join('\n', join('', rate, what), SHOW);
};

/** `about`: the question and the rule on fuel (fuelVat.ts `aboutWords`). */
export const fuelShippedLaterWords = (through: string, about: Words): Words => {
  const last = dmy(through);
  return join(
    '\n',
    about,
    join('', seen(last), TEN(last), NOT_CONFIRMED),
    {
      en: 'If none is fuel, this fuel warning does not apply.',
      vi: 'Nếu không có xăng dầu thuộc diện này thì cảnh báo về xăng dầu không áp dụng.',
      pl: 'Jeśli to nie jest paliwo objęte ulgą, to ostrzeżenie nie ma zastosowania.',
    },
    SHOW
  );
};
