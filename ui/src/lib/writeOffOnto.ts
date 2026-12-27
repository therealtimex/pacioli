import { amt } from './format';
import type { WriteOffOnto } from './view';

type T = (key: string, params?: Record<string, string>) => string;

/** Issue 245: what the write-offs do, added up per direction; then what to do. */
export function writeOffOntoWords(
  all: WriteOffOnto[],
  currency: string | null,
  t: T
): string[] {
  const lines = [true, false].flatMap((tooHigh) => {
    const some = all.filter((w) => w.tooHigh === tooHigh);
    if (!some.length) return [];
    const { kind, account } = some[0];
    return [
      t(`writeOffOnto.${kind}.${tooHigh ? 'more' : 'less'}`, {
        amount: amt(sum(some.map((w) => w.amount)), currency),
        account,
      }),
    ];
  });
  return [...lines, t('writeOffOnto.next')];
}

/** Decimal strings added without floats. */
function sum(amounts: string[]): string {
  const places = Math.max(
    0,
    ...amounts.map((a) => (a.split('.')[1] ?? '').length)
  );
  const total = amounts.reduce((acc, a) => {
    const [whole, part = ''] = a.split('.');
    return acc + BigInt(whole + part.padEnd(places, '0'));
  }, 0n);
  const digits = String(total).padStart(places + 1, '0');
  return places
    ? `${digits.slice(0, -places)}.${digits.slice(-places)}`
    : digits;
}
