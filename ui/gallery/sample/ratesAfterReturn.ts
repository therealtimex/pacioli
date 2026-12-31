import type { RatesAfterReturn } from '../../src/lib/periodClose';

/** Issue 470: agent-tools/vat/filedRates.ts. Made-up figures. */
export const RATES_AFTER_RETURN: RatesAfterReturn = [
  {
    period: '2026-08',
    say: [
      {
        words: {
          en: 'A VND exchange rate changed after the return for {period} was recorded. Open that return and check any later adjustments before filing.',
          vi: 'Tỷ giá quy đổi sang VND đã thay đổi sau khi ghi nhận tờ khai kỳ {period}. Hãy mở tờ khai đó và kiểm tra các điều chỉnh sau đó trước khi nộp.',
          pl: 'Po zapisaniu deklaracji za okres {period} zmienił się kurs przeliczenia na VND. Przed złożeniem deklaracji otwórz tamtą deklarację i sprawdź późniejsze korekty.',
        },
        names: { period: '2026-08' },
        amounts: {},
        apart: true,
      },
    ],
  },
  {
    period: '2026-09',
    say: [
      {
        words: {
          en: '{document} — The exchange rate adjustment of {amount} VND appears twice, in box {line} for {later} and in the return for {period} recorded afterwards. Show both returns to your accountant before making another adjustment or filing.',
          vi: '{document} — Khoản điều chỉnh {amount} đồng do thay đổi tỷ giá xuất hiện hai lần, ở chỉ tiêu {line} của kỳ {later} và trên tờ khai kỳ {period} được ghi nhận sau đó. Hãy cho kế toán xem cả hai tờ khai trước khi điều chỉnh tiếp hoặc nộp tờ khai.',
          pl: '{document} — Korekta o {amount} VND z tytułu zmiany kursu występuje dwa razy, w polu {line} za okres {later} oraz w zapisanej później deklaracji za okres {period}. Pokaż obie deklaracje księgowemu przed kolejną korektą lub złożeniem deklaracji.',
        },
        names: {
          document: 'SINV-1001',
          period: '2026-09',
          later: '2026-10',
          line: '[37]',
        },
        amounts: { amount: '100000.00' },
        apart: true,
      },
    ],
  },
];
