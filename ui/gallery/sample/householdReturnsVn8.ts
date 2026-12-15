/**
 * Task vn8: the returns card's Decree 252/2026 lines (Product/UX ask 1's
 * states), derived from the server dumps in ./householdReturns. Figures
 * made up (shared rule 9); the words as the server fills them.
 *
 * - QTT_EXEMPT: [17] 40,000, so [18] 40,000 exempt (its basis under it);
 *   overpaid 260,000 after the 30 %: refunded or offset as the owner chooses.
 * - QTT_SMALL_BLOCK: [20] 0; overpaid 30,000 after the 30 %: offset, said
 *   in the block.
 * - QTT_SMALL_20: a loss, [15] 35,000 so [20] 35,000: offset, said under it.
 * - REFUND_SMALL_PIT: VAT 10.04 m and PIT 20,000 given back: the PIT offset.
 * - REFUND_SMALL_BOTH: VAT 40,000 and PIT 20,000 given back: both offset.
 */
import type {
  CitedOffset,
  HouseholdIncomeSettlement,
  HouseholdReturnsCard,
  ReturnNote,
  TknReturn,
} from '../../src/lib/householdReturns';
import {
  RETURNS_QTT,
  RETURNS_QTT_LOSS,
  RETURNS_REFUND,
} from './householdReturns';

/**
 * The server gives the signed text's Official Gazette URL; the gallery is a
 * static site that names no other host (testGallery), so a fragment here.
 */
export const ND252 = '#nd252-signed-text';

const exemptBasis = {
  en: 'Decree 252/2026/NĐ-CP Art. 32(2)(b)',
  vi: 'Nghị định 252/2026/NĐ-CP Điều 32 khoản 2 điểm b',
  pl: 'dekret 252/2026/NĐ-CP art. 32 ust. 2 lit. b',
};
const offsetBasis = {
  en: 'Decree 252/2026/NĐ-CP Art. 29(4)(b)',
  vi: 'Nghị định 252/2026/NĐ-CP Điều 29 khoản 4 điểm b',
  pl: 'dekret 252/2026/NĐ-CP art. 29 ust. 4 lit. b',
};
const offsetCited: CitedOffset = {
  upTo: '50000.00',
  basis: 'Decree 252/2026/NĐ-CP Art. 29(4)(b)',
  basisWords: offsetBasis,
  url: ND252,
};
/** What every settlement carries since vn8. */
export const EXEMPT: NonNullable<HouseholdIncomeSettlement['exempt']> = {
  upTo: '50000.00',
  basis: 'Decree 252/2026/NĐ-CP Art. 32(2)(b)',
  basisWords: exemptBasis,
  url: ND252,
  words: {
    en: `Tax of 50,000 đồng or less on the return is exempt: ${exemptBasis.en}.`,
    vi: `Số thuế phải nộp từ 50.000 đồng trở xuống được miễn: ${exemptBasis.vi}.`,
    pl: `Podatek do 50 000 đồng z deklaracji jest zwolniony: ${exemptBasis.pl}.`,
  },
};

const smallOverpaid = (amount: string): ReturnNote => ({
  key: 'smallOverpaid',
  words: {
    en: `The year is overpaid by ${amount} đồng. An overpayment of 50,000 đồng or less isn’t refunded: it’s offset against your tax for the next period (${offsetBasis.en}). Don’t ask for it back in [21]–[24].`,
    vi: `Số thuế nộp thừa của năm là ${amount} đồng. Số nộp thừa từ 50.000 đồng trở xuống không được hoàn mà được bù trừ với số thuế phải nộp của kỳ tính thuế tiếp theo (${offsetBasis.vi}). Không đề nghị hoàn số này ở [21]–[24].`,
    pl: `Nadpłata za rok wynosi ${amount} đồng. Nadpłata do 50 000 đồng nie jest zwracana: zalicza się ją na podatek za następny okres (${offsetBasis.pl}). Nie wnoś o jej zwrot w [21]–[24].`,
  },
});
/** The server's template: {amount} for the card to fill (S3-1). */
const smallTemplate = smallOverpaid('{amount}').words;
const overAfter = (amount: string): ReturnNote => ({
  key: 'overAfterReduction',
  words: {
    en: `After Decree 398/2026’s 30% off [13], the year is overpaid by ${amount}.`,
    vi: `Sau khi giảm 30% số thuế [13] theo Nghị định 398/2026, số thuế của năm nộp thừa ${amount}.`,
    pl: `Po obniżce [13] o 30% wg dekretu 398/2026 rok jest nadpłacony o ${amount}.`,
  },
});

const qtt = RETURNS_QTT.settlement as HouseholdIncomeSettlement;
const withLines = (
  s: HouseholdIncomeSettlement,
  figures: Record<string, string>
) =>
  (s.lines ?? []).map((l) =>
    l.code in figures ? { ...l, amount: figures[l.code] } : l
  );

/** [13] 1 m, [15] 960,000: [17] = [18] 40,000; overpaid 260,000 after 30 %. */
export const QTT_EXEMPT: HouseholdReturnsCard = {
  ...RETURNS_QTT,
  settlement: {
    ...qtt,
    exempt: EXEMPT,
    offset: null,
    lines: withLines(qtt, {
      '13': '1000000.00',
      '15': '960000.00',
      '17': '40000.00',
      '18': '40000.00',
      '19': '0.00',
      '20': '0.00',
    }),
    reduction: {
      ...qtt.reduction!,
      amount: '300000.00',
      net: '700000.00',
      stillDue: '0.00',
      overpaid: '260000.00',
    },
    notes: qtt.notes.map((n) =>
      n.key === 'afterReduction' ? overAfter('260.000') : n
    ),
  },
};

/** [13] 1 m, [15] 730,000: [17] 270,000, [20] 0; overpaid 30,000 after 30 %. */
export const QTT_SMALL_BLOCK: HouseholdReturnsCard = {
  ...RETURNS_QTT,
  settlement: {
    ...qtt,
    exempt: EXEMPT,
    offset: {
      ...offsetCited,
      amount: '30000.00',
      on: 'reduction',
      template: smallTemplate,
    },
    lines: withLines(qtt, {
      '13': '1000000.00',
      '15': '730000.00',
      '17': '270000.00',
      '18': '0.00',
      '19': '270000.00',
      '20': '0.00',
    }),
    reduction: {
      ...qtt.reduction!,
      amount: '300000.00',
      net: '700000.00',
      stillDue: '0.00',
      overpaid: '30000.00',
    },
    notes: qtt.notes
      .map((n) => (n.key === 'afterReduction' ? overAfter('30.000') : n))
      .map((n) => (n.key === 'refundOwner' ? smallOverpaid('30.000') : n)),
  },
};

const loss = RETURNS_QTT_LOSS.settlement as HouseholdIncomeSettlement;
/** A loss: [13] 0, [15] 35,000, so [20] 35,000: offset, under [20]. */
export const QTT_SMALL_20: HouseholdReturnsCard = {
  ...RETURNS_QTT_LOSS,
  settlement: {
    ...loss,
    exempt: EXEMPT,
    offset: {
      ...offsetCited,
      amount: '35000.00',
      on: '20',
      template: smallTemplate,
    },
    lines: withLines(loss, { '15': '35000.00', '20': '35000.00' }),
    notes: loss.notes.map((n) =>
      n.key === 'refundOwner' ? smallOverpaid('35.000') : n
    ),
  },
};

const refund = RETURNS_REFUND.opened as TknReturn;
const givenBackSmall = (what: {
  en: string;
  vi: string;
  pl: string;
}): ReturnNote => ({
  key: 'givenBackSmall',
  words: {
    en: `${what.en}: not refunded, but offset against your tax for the next period (${offsetBasis.en}). Each tax is counted on its own: that is Pacioli’s reading; check it with your accountant.`,
    vi: `${what.vi}: không được hoàn mà được bù trừ với số thuế phải nộp của kỳ tính thuế tiếp theo (${offsetBasis.vi}). Mỗi loại thuế tính riêng: đây là cách Pacioli hiểu quy định; hãy đối chiếu với kế toán.`,
    pl: `${what.pl}: bez zwrotu, zaliczenie na podatek za następny okres (${offsetBasis.pl}). Każdy podatek liczony osobno: tak Pacioli odczytuje przepisy; sprawdź to z księgowym.`,
  },
});
const refundWith = (
  vat: string,
  pit: string,
  taxes: ('vat' | 'pit')[],
  what: { en: string; vi: string; pl: string }
): HouseholdReturnsCard => {
  const at = refund.notes.findIndex((n) => n.key === 'givenBack') + 1;
  return {
    ...RETURNS_REFUND,
    opened: {
      ...refund,
      givenBack: {
        ...refund.givenBack!,
        vat,
        pit,
        offset: { ...offsetCited, taxes },
      },
      notes: [
        ...refund.notes.slice(0, at),
        givenBackSmall(what),
        ...refund.notes.slice(at),
      ],
    },
  };
};

/** VAT 10.04 m and PIT 20,000 given back: only the PIT is offset. */
export const REFUND_SMALL_PIT = refundWith('10040000.00', '20000.00', ['pit'], {
  en: 'The PIT given back is 50,000 đồng or less',
  vi: 'Thuế TNCN được giảm lại từ 50.000 đồng trở xuống',
  pl: 'Oddany PIT nie przekracza 50 000 đồng',
});

/** VAT 40,000 and PIT 20,000 given back: both offset. */
export const REFUND_SMALL_BOTH = refundWith(
  '40000.00',
  '20000.00',
  ['vat', 'pit'],
  {
    en: 'The VAT and the PIT given back are each 50,000 đồng or less',
    vi: 'Thuế GTGT và thuế TNCN được giảm lại đều từ 50.000 đồng trở xuống',
    pl: 'Oddany VAT i oddany PIT nie przekraczają po 50 000 đồng',
  }
);
