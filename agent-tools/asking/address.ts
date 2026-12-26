/** Issue 310: one person's exact address on one channel. */
import { validationError } from '../errors';
import type { AskChannel } from './viewTypes';

export const CHANNELS: AskChannel[] = [
  'email',
  'zalo',
  'whatsapp',
  'telegram',
  'sms',
];

const EMAIL = /^[^\s@,;:<>()"]+@[^\s@,;:<>()"]+\.[^\s@,;:<>()".]+$/;
const TELEGRAM = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/;
/** A telephone number; a group's id has other signs in it. */
const PHONE = /^\+?[0-9(][0-9 .()-]*$/;

/**
 * How a number is written inside the country: what comes before it there
 * (`trunk`), and how many digits it has without that.
 */
const INSIDE: Record<
  string,
  { code: string; trunk: string; digits: number[] }
> = {
  vn: { code: '84', trunk: '0', digits: [9, 10] },
  pl: { code: '48', trunk: '', digits: [9] },
  sg: { code: '65', trunk: '', digits: [8] },
  us: { code: '1', trunk: '1', digits: [10] },
  in: { code: '91', trunk: '0', digits: [10] },
};

/**
 * "+84912345678", however it was typed, so that the same number is the same
 * text; null if it isn't one person's number. Without a + it is taken as a
 * number of the company's own country; where Pacioli doesn't know how those
 * are written, the + is needed.
 */
export function phoneOf(typed: string, country: string): string | null {
  if (!PHONE.test(typed)) return null;
  const digits = typed.replace(/\D/g, '');
  const abroad = typed.startsWith('+')
    ? digits
    : digits.startsWith('00')
    ? digits.slice(2)
    : null;
  if (abroad !== null) {
    const known = Object.values(INSIDE).find((c) => abroad.startsWith(c.code));
    if (!known) return /^[1-9]\d{7,14}$/.test(abroad) ? `+${abroad}` : null;
    // "+84 (0)912 …" is written too.
    const rest = abroad.slice(known.code.length);
    const own = known.trunk === '0' ? rest.replace(/^0/, '') : rest;
    return known.digits.includes(own.length) ? `+${known.code}${own}` : null;
  }
  const here = INSIDE[country];
  if (!here) return null;
  const { code, trunk, digits: long } = here;
  for (const before of trunk ? [trunk, '', code] : ['', code])
    if (digits.startsWith(before)) {
      const own = digits.slice(before.length);
      if (long.includes(own.length) && !(trunk && own.startsWith(trunk)))
        return `+${code}${own}`;
    }
  return null;
}

/**
 * One person's, never a group's or a list, or refused. An e-mail address and
 * a @name as typed, a telephone number as `phoneOf` writes it. `country`: the
 * company's, "vn".
 */
export function addressOf(
  channel: AskChannel,
  value: unknown,
  country: string
): string {
  const address =
    typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (channel === 'email') {
    if (address.length <= 254 && EMAIL.test(address)) return address;
  } else {
    if (channel === 'telegram' && TELEGRAM.test(address)) return address;
    const phone = phoneOf(address, country);
    if (phone) return phone;
  }
  throw validationError([
    {
      field: 'address',
      message:
        channel === 'email'
          ? "one person's e-mail address, not a list"
          : channel === 'telegram'
          ? "one person's telephone number, with + and the country code, or @name, not a group's"
          : "one person's telephone number, with + and the country code, not a group's",
    },
  ]);
}

/** Capitals make no other address; a telephone number is written one way. */
export const sameAddress = (address: string) => address.toLowerCase();

/**
 * What lists and the approver log show of it, never enough to write to: the
 * end, or where an e-mail address is, as nearly all of them end in ".com".
 */
export function endOf(address: string): string {
  const at = address.lastIndexOf('@');
  if (at > 0) return address.slice(at);
  return address.slice(address.length >= 8 ? -4 : -2);
}
