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
const isPhone = (v: string) =>
  /^\+?[0-9][0-9 .()-]*$/.test(v) && /^\d{8,15}$/.test(v.replace(/\D/g, ''));

/** As typed, or refused: one person's, never a group's or a list. */
export function addressOf(channel: AskChannel, value: unknown): string {
  const address =
    typeof value === 'string' ? value.normalize('NFC').trim() : '';
  const fits =
    channel === 'email'
      ? address.length <= 254 && EMAIL.test(address)
      : isPhone(address) || (channel === 'telegram' && TELEGRAM.test(address));
  if (fits) return address;
  throw validationError([
    {
      field: 'address',
      message:
        channel === 'email'
          ? "one person's e-mail address, not a list"
          : channel === 'telegram'
          ? "one person's telephone number or @name, not a group's"
          : "one person's telephone number, 8 to 15 digits, not a group's",
    },
  ]);
}

/**
 * The same address in another spelling is the same: +84 912 345 678 is
 * 0912 345 678, so a telephone number counts by its last 9 digits.
 */
export const sameAddress = (address: string) =>
  address.includes('@')
    ? address.toLowerCase()
    : address.replace(/\D/g, '').slice(-9);

/** What lists and the approver log show of it: never enough to write to. */
export const endOf = (address: string) =>
  address.slice(address.length >= 8 ? -4 : -2);
