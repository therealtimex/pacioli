/**
 * Issue 266 (task py1): an amount in Vietnamese words, as a payment paper
 * needs beside its figure (Accounting Law 88/2015, Art. 16(1)).
 *
 * No regulation says how to read a number; these are usage, chosen by the
 * finance architect: "lẻ" (not "linh"), "nghìn" (not "ngàn"), "tỷ" (not
 * "tỉ"), "tư" and "mốt" after "mươi", "lăm" after "mười" and "mươi", and no
 * "chẵn" at the end.
 */
import { formatUnits, parseUnits } from '../decimal';

const DIGITS = [
  'không',
  'một',
  'hai',
  'ba',
  'bốn',
  'năm',
  'sáu',
  'bảy',
  'tám',
  'chín',
];
const BILLION = 1_000_000_000n;

/** The units digit after a ten: 21 hai mươi mốt, 15 mười lăm. */
function unitAfterTen(unit: number, ten: number): string {
  if (unit === 5) return 'lăm';
  if (ten > 1 && unit === 1) return 'mốt';
  if (ten > 1 && unit === 4) return 'tư';
  return DIGITS[unit];
}

/**
 * Three digits. `inside`: something is read before them, so an empty hundred
 * is said ("một triệu không trăm lẻ năm nghìn").
 */
function group(n: number, inside: boolean): string[] {
  const hundred = Math.floor(n / 100);
  const ten = Math.floor(n / 10) % 10;
  const unit = n % 10;
  const words = hundred || inside ? [DIGITS[hundred], 'trăm'] : [];
  if (ten) {
    words.push(...(ten === 1 ? ['mười'] : [DIGITS[ten], 'mươi']));
    if (unit) words.push(unitAfterTen(unit, ten));
  } else if (unit) {
    if (words.length) words.push('lẻ');
    words.push(DIGITS[unit]);
  }
  return words;
}

/** Below 1,000,000,000; an empty group of three isn't read. */
function belowBillion(n: number, inside: boolean): string[] {
  const words: string[] = [];
  for (const [size, name] of [
    [1_000_000, 'triệu'],
    [1000, 'nghìn'],
    [1, ''],
  ] as const) {
    const part = Math.floor(n / size) % 1000;
    if (!part) continue;
    words.push(...group(part, inside || words.length > 0));
    if (name) words.push(name);
  }
  return words;
}

/** Any whole number from 0: 3,000,000,000,000 is "ba nghìn tỷ". */
export function numberInVietnamese(n: bigint): string {
  if (n === 0n) return DIGITS[0];
  const read = (value: bigint): string[] => {
    const above = value / BILLION;
    const head = above ? [...read(above), 'tỷ'] : [];
    return [...head, ...belowBillion(Number(value % BILLION), above > 0n)];
  };
  return read(n).join(' ');
}

/** The currencies with a Vietnamese name; any other is said by its code. */
const CURRENCIES: Record<string, { name: string; cent?: string }> = {
  VND: { name: 'đồng' },
  USD: { name: 'đô la Mỹ', cent: 'xu' },
  EUR: { name: 'euro', cent: 'xu' },
};

/**
 * "Một nghìn hai trăm ba mươi tư đô la Mỹ và năm mươi sáu xu", "Một trăm lẻ
 * năm CHF và 50/100". Null when `amount` isn't an amount from 0: nothing is
 * said rather than something wrong.
 */
export function amountInVietnamese(
  amount: string,
  currency: string
): string | null {
  const units = parseUnits(amount);
  if (units === null || units < 0n) return null;
  const [whole, rest = ''] = formatUnits(units, 0).split('.');
  const { name, cent } = CURRENCIES[currency] ?? { name: currency };
  let words = `${numberInVietnamese(BigInt(whole))} ${name}`;
  if (rest) {
    const digits = rest.padEnd(2, '0');
    words +=
      cent && digits.length === 2
        ? ` và ${numberInVietnamese(BigInt(digits))} ${cent}`
        : ` và ${digits}/1${'0'.repeat(digits.length)}`;
  }
  return words[0].toUpperCase() + words.slice(1);
}
