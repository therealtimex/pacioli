/**
 * Issue 414: how a user's password is kept and checked, and what the temporary
 * passphrase looks like. Nothing here reads or writes a file, and nothing puts
 * a password into an error.
 *
 * What is stored is scrypt's answer under an HMAC with a key of its own, which
 * comes from the approver key. So a copy of the company file alone can't be
 * guessed at. The HMAC covers the user's id and scrypt's costs and salt: a
 * value moved to another user's row never fits.
 */
import {
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from 'crypto';

export const PASSWORD_MIN = 12;
/** Longer is refused, so that nobody can send megabytes to be hashed. */
export const PASSWORD_MAX = 200;

interface Costs {
  N: number;
  r: number;
  p: number;
}
const COSTS: Costs = { N: 65536, r: 8, p: 2 };
/** 64 MB each: no more than this many at once, and a short line after them. */
const AT_ONCE = 2;
const IN_LINE = 20;

/** Too many are being checked: whoever comes now tries again a little later. */
export class PasswordsBusy extends Error {
  constructor() {
    super(
      'Too many sign-ins are being checked at once. Try again in a moment.'
    );
    this.name = 'PasswordsBusy';
  }
}

let running = 0;
const line: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) {
    if (line.length >= IN_LINE) throw new PasswordsBusy();
    // Whoever ends hands its place on, so `running` stays as it is.
    await new Promise<void>((go) => line.push(go));
  } else running++;
  try {
    return await work();
  } finally {
    const next = line.shift();
    if (next) next();
    else running--;
  }
}

const slowHash = (secret: string, salt: string, { N, r, p }: Costs) =>
  inTurn(
    () =>
      new Promise<string>((resolve, reject) =>
        scrypt(
          secret,
          Buffer.from(salt, 'hex'),
          32,
          // Node's own limit is 32 MB, half of what these costs need.
          { N, r, p, maxmem: 256 * N * r },
          (e, key) => (e ? reject(e) : resolve(key.toString('hex')))
        )
      )
  );

const LABEL = 'pacioli-password-1';

/** Not the approver key itself, which signs rows. */
const passwordKey = (approverKey: string) =>
  createHmac('sha256', approverKey).update(LABEL).digest();

const sealed = (
  approverKey: string,
  user: string,
  { N, r, p }: Costs,
  salt: string,
  hash: string
) =>
  createHmac('sha256', passwordKey(approverKey))
    .update(JSON.stringify([LABEL, user, N, r, p, salt, hash]))
    .digest('hex');

/** What a person types, the same whichever keyboard composed its letters. */
const typed = (password: string) => password.normalize('NFKC');

/** What is stored for this user's password. */
export async function hashPassword(
  approverKey: string,
  user: string,
  password: string
): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const { N, r, p } = COSTS;
  const hash = await slowHash(typed(password), salt, COSTS);
  return [
    'scrypt',
    N,
    r,
    p,
    salt,
    sealed(approverKey, user, COSTS, salt, hash),
  ].join('$');
}

const STORED =
  /^scrypt\$(\d{4,6})\$8\$([1-4])\$([0-9a-f]{32})\$([0-9a-f]{64})$/;

/**
 * The costs, salt and seal of a stored value; null for what this Pacioli
 * didn't write. Costs far above today's are refused, so that a made-up row
 * can't take the computer's memory.
 */
function partsOf(stored: unknown) {
  const m = typeof stored === 'string' ? STORED.exec(stored) : null;
  if (!m) return null;
  const N = Number(m[1]);
  if (N < 16384 || N > 262144 || (N & (N - 1)) !== 0) return null;
  return { costs: { N, r: 8, p: Number(m[2]) }, salt: m[3], seal: m[4] };
}

const NOBODY = { costs: COSTS, salt: '0'.repeat(32), seal: '0'.repeat(64) };

/**
 * Whether this is the user's password. With no user, or a stored value that is
 * none, it takes as long and answers no.
 */
export async function passwordFits(
  approverKey: string,
  user: string | null,
  stored: unknown,
  password: string
): Promise<boolean> {
  const known = user === null ? null : partsOf(stored);
  const { costs, salt, seal } = known ?? NOBODY;
  // Too long is no password of anybody's; it takes as long all the same.
  const long = password.length > PASSWORD_MAX;
  const hash = await slowHash(long ? '' : typed(password), salt, costs);
  const same = timingSafeEqual(
    Buffer.from(sealed(approverKey, user ?? '', costs, salt, hash), 'hex'),
    Buffer.from(seal, 'hex')
  );
  return same && known !== null && !long;
}

/** Whether a good sign-in should store its password anew, with today's costs. */
export function isOutdated(stored: string): boolean {
  const costs = partsOf(stored)?.costs;
  return !costs || costs.N !== COSTS.N || costs.p !== COSTS.p;
}

/* ------------------------------------------------------------------ */
/* What a person may choose                                             */
/* ------------------------------------------------------------------ */

export type PasswordFault = 'short' | 'long' | 'guessable';

/** Words that stand in the passwords people guess first. */
const COMMON = [
  'password',
  'passwort',
  'passphrase',
  'matkhau',
  'haslo',
  'welcome',
  'letmein',
  'administrator',
  'admin',
  'iloveyou',
  'accounting',
  'ketoan',
  'ksiegowosc',
  'pacioli',
  'realtimex',
];
const ROWS = [
  '01234567890',
  '09876543210',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p',
];

/** Lower case, without marks on letters, spaces or signs. */
const plain = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Without the runs along a keyboard row and without repeated signs. */
function withoutRuns(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; ) {
    let n = 1;
    while (s[i + n] === s[i]) n++;
    for (const row of ROWS) {
      let k = 2;
      while (i + k <= s.length && row.includes(s.slice(i, i + k))) k++;
      n = Math.max(n, k - 1);
    }
    if (n < 3) out += s.slice(i, i + n);
    i += n;
  }
  return out;
}

/**
 * Why this can't be a password, or null. Its length counts, not the kinds of
 * signs in it. `names`: the person's name, their sign-in name, the company's.
 */
export function passwordFault(
  password: string,
  names: (string | null | undefined)[]
): PasswordFault | null {
  const signs = [...typed(password)];
  if (signs.length < PASSWORD_MIN) return 'short';
  if (password.length > PASSWORD_MAX) return 'long';
  let rest = plain(password);
  // "Lan2027Lan2027" is as easy as "Lan2027".
  const unit = /^(.+?)\1+$/u.exec(rest);
  if (unit) rest = unit[1];
  const known = names.flatMap((name) => [
    plain(name ?? ''),
    ...(name ?? '').split(/\s+/).map(plain),
  ]);
  for (const word of [...known, ...COMMON]
    .filter((w) => w.length >= 3)
    .sort((a, b) => b.length - a.length))
    rest = rest.split(word).join('');
  // Signs that aren't letters or digits count only beside something else.
  const left = withoutRuns(rest);
  return left.length < 6 && signs.length - plain(password).length < 6
    ? 'guessable'
    : null;
}

/* ------------------------------------------------------------------ */
/* The temporary passphrase                                             */
/* ------------------------------------------------------------------ */

/** 16 consonants and 4 vowels: two syllables are 12 bits, five blocks 60. */
const CONSONANTS = 'bdfghjklmnprstvz';
const VOWELS = 'aeio';
const syllable = () =>
  CONSONANTS[randomInt(CONSONANTS.length)] + VOWELS[randomInt(VOWELS.length)];

/** "tomi-kare-vosa-…": to be said by phone in any language, used once. */
export const makePassphrase = (): string =>
  Array.from({ length: 5 }, () => syllable() + syllable()).join('-');

/** A passphrase however it was typed: capitals, spaces and dashes aside. */
export const passphraseOf = (input: string): string =>
  input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
