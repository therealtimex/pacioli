/**
 * Issue 309: the days that a trial balance's title names, however old
 * software writes them: "Từ ngày 01/01/2027 đến ngày 31/01/2027", "Tháng 01
 * năm 2027", "Kỳ: 01/2027", "Quý I/2027", "Năm 2026". A month, a quarter or a
 * year is its first and its last day; of several, the first and the last.
 */
import { parseSourceDate } from '../imports/nkc';

const two = (n: number) => String(n).padStart(2, '0');
const lastOf = (year: number, month: number) =>
  `${year}-${two(month)}-${two(
    new Date(Date.UTC(year, month, 0)).getUTCDate()
  )}`;

const QUARTER: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 };
const YEAR = '((?:19|20)\\d{2})(?!\\d)';
/** In this order: each takes its words away from the next. */
const FORMS: [
  RegExp,
  (m: string[]) => string[] | { from: string; to: string } | null
][] = [
  [
    /(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g,
    ([, y, m, d]) => dayOf(d, m, y),
  ],
  [
    /(?<![\d/.-])(\d{1,2})\s*([/.-])\s*(\d{1,2})\s*\2\s*(\d{4})(?!\d)/g,
    ([, d, , m, y]) => dayOf(d, m, y),
  ],
  [
    new RegExp(`(\\d{1,2})\\s*tháng\\s*(\\d{1,2})\\s*năm\\s*${YEAR}`, 'g'),
    ([, d, m, y]) => dayOf(d, m, y),
  ],
  [
    new RegExp(`tháng\\s*(\\d{1,2})\\s*(?:năm|[/.-])\\s*${YEAR}`, 'g'),
    ([, m, y]) => months(Number(y), Number(m), Number(m)),
  ],
  [
    new RegExp(`quý\\s*(iv|i{1,3}|[1-4])\\s*(?:năm|[/.,-])?\\s*${YEAR}`, 'g'),
    ([, q, y]) => {
      const n = QUARTER[q] ?? Number(q);
      return months(Number(y), n * 3 - 2, n * 3);
    },
  ],
  // "Thông tư 133/2016" is no month: its number has three digits.
  [
    new RegExp(
      `(?<![\\d/.-])(\\d{1,2})\\s*[/.-]\\s*${YEAR}(?!\\s*/\\s*tt)`,
      'g'
    ),
    ([, m, y]) => months(Number(y), Number(m), Number(m)),
  ],
  // "6 tháng đầu năm 2027", "9 tháng năm 2027": its first or last months.
  [
    new RegExp(
      `(?<!\\d)(\\d{1,2})\\s*tháng\\s*(đầu|cuối)?\\s*(?:của\\s*)?năm\\s*${YEAR}`,
      'g'
    ),
    ([, n, end, y]) =>
      end === 'cuối'
        ? months(Number(y), 13 - Number(n), 12)
        : months(Number(y), 1, Number(n)),
  ],
  [
    new RegExp(`năm(?:\\s*tài\\s*chính)?\\s*:?\\s*${YEAR}`, 'g'),
    ([, y]) => months(Number(y), 1, 12),
  ],
];

const dayOf = (d: string, m: string, y: string) => {
  const day = parseSourceDate(`${Number(d)}/${Number(m)}/${y}`);
  return day ? [day] : null;
};
const months = (year: number, first: number, last: number) =>
  first >= 1 && last <= 12
    ? { from: `${year}-${two(first)}-01`, to: lastOf(year, last) }
    : null;

/** Each day once, days first as they stand, then the months' span. */
export function headingDates(heading: string[]): string[] {
  let words = heading.join('\n').normalize('NFC').toLowerCase();
  const days: string[] = [];
  const spans: { from: string; to: string }[] = [];
  for (const [form, read] of FORMS)
    words = words.replace(form, (...m) => {
      const found = read(m.map(String));
      if (!found) return m[0];
      if (Array.isArray(found)) days.push(...found);
      else spans.push(found);
      return ' ';
    });
  if (spans.length)
    days.push(
      spans.map((s) => s.from).reduce((a, b) => (a < b ? a : b)),
      spans.map((s) => s.to).reduce((a, b) => (a > b ? a : b))
    );
  return [...new Set(days)];
}
