/**
 * Pacioli approval UI: the approver's session.
 *
 * The approver token is kept in memory and in sessionStorage only (this tab,
 * until sign-out or the tab closes). Never localStorage, never a cookie,
 * never sent anywhere but the Authorization header of /api/approvals.
 * The language choice is a harmless preference and may use localStorage.
 */
import { reactive, watch } from 'vue';
import type { Lang } from './money';
import { isPasswordToken } from './ownerAccount';
import { TABLES, translate, translateCount } from './i18n';
import { isLang, langFor } from '../locales';

const SESSION_KEY = 'pacioli.approver.session';

/**
 * The company a token is for, as the page keeps it. ui r135 (#84, core-dev-2
 * r105): `/api/session` gives its time zone for every role, the cashier's
 * included (a cashier can't read the company view), so every page's times
 * read it from here; absent from an older server.
 */
export interface SessionZoneCompany {
  id: string;
  name: string;
  currency: string;
  timeZone?: string;
  timeZoneSource?: 'set' | 'country' | 'fallback';
}
/** "Deciding as" and the Delegate's id and authority: this tab, this session. */
const DECIDER_KEY = 'pacioli.approver.decider';
const LANG_KEY = 'pacioli.ui.lang';

/**
 * #65: who the token is: the company's approver, or one of its cashiers
 * (GET /api/session `role`), which picks the menu. Kept with the token.
 */
export type Role = 'approver' | 'cashier' | 'viewer';
export interface CashierSelf {
  id: string;
  fullName: string;
}

interface Stored {
  token: string;
  name: string;
  role?: Role;
  cashier?: CashierSelf | null;
  /** #95: `owner`, a named approver's or viewer's id (APC-…), or unknown. */
  credential?: string | null;
  /** Issue 360: signed in at the approval listener's address. */
  device?: boolean;
  /** Issue 414: this browser came in with a name and a password. */
  isPassword?: boolean;
}

function readSession(): Stored | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    return typeof v.token === 'string' && v.token && typeof v.name === 'string'
      ? v
      : null;
  } catch {
    return null;
  }
}

interface Decider {
  kind: 'human' | 'delegate';
  delegateId: string;
  authority: string;
}

const HUMAN: Decider = { kind: 'human', delegateId: '', authority: '' };

/** The stored "Deciding as", only alongside a stored sign-in. */
export function readDecider(raw: string | null): Decider {
  try {
    if (!raw) return { ...HUMAN };
    const v = JSON.parse(raw) as Partial<Decider>;
    const str = (x: unknown) => (typeof x === 'string' ? x : '');
    return {
      kind: v.kind === 'delegate' ? 'delegate' : 'human',
      delegateId: str(v.delegateId),
      authority: str(v.authority),
    };
  } catch {
    return { ...HUMAN };
  }
}

function storedDecider(): Decider {
  try {
    return readDecider(window.sessionStorage.getItem(DECIDER_KEY));
  } catch {
    return { ...HUMAN };
  }
}

function readLang(): Lang {
  try {
    const v = window.localStorage.getItem(LANG_KEY);
    if (isLang(v)) return v;
  } catch {
    /* storage unavailable */
  }
  return langFor(navigator.language);
}

const stored = readSession();

export const session = reactive({
  token: stored?.token ?? (null as string | null),
  name: stored?.name ?? '',
  /**
   * #65: the approver, or a cashier (who sees only the till). #95: or a
   * viewer, who reads the books and changes nothing.
   */
  role: (stored?.role === 'cashier' || stored?.role === 'viewer'
    ? stored.role
    : 'approver') as Role,
  cashier: null as CashierSelf | null,
  /** Issue 414: this browser came in with a name and a password. */
  isPassword: stored?.isPassword === true,
  /**
   * #95: the credential signed in: `owner` (the company's approver key) or
   * a named approver's or viewer's `APC-…` (whose name is the sign-in's:
   * it can't be changed here). Null: not said (an older server: the owner).
   */
  credential: (stored?.credential ?? null) as string | null,
  /**
   * Issue 360: this is the address where a person approves on their own
   * device with a passkey (lib/device). It has only a few of the pages.
   */
  device: stored?.device === true,
  /** Why the last session ended, shown on the sign-in screen. */
  notice: '' as string,
  /**
   * #95 r139 (Product/UX S4 2): why the router sent this sign-in elsewhere
   * (an i18n key, lib/credentials blockedNoticeFor), shown in one line until
   * the next page; '' when it didn't.
   */
  blocked: '' as string,
  lang: readLang(),
  /**
   * #46: the company this token is for (GET /api/session), loaded after
   * sign-in. Every sign-in starts without it, so another company's token
   * never shows the first one's name, figures or settings.
   */
  company: null as null | SessionZoneCompany,
  /**
   * Issue 376: this company file is a copy (lib/companyCopy); null: the
   * books. Signed out, the one company open here, as /api/health says.
   */
  companyCopy: null as null | import('./companyCopy').CompanyCopyView,
  /** #46: whether this token is the installation owner's (main's). */
  owner: false,
  /** /api/view/company once loaded (decimals, fiscal year, accounts). */
  companyView: null as null | import('./views').CompanyView,
  /**
   * ui r135 (Product/UX S4 2): the company's zone is being loaded after a
   * sign-in. Pages wait for it (App.vue), so no time is shown first in the
   * browser's zone and then changed; after the tries fail, the browser's.
   */
  zoneLoading: false,
  /**
   * ui r144 (Product/UX r143, verifier-2 r99): the company is being loaded
   * after a sign-in, its view (fiscal year) not yet read. Pages wait for
   * it as for the zone, so a page's default period is the company's fiscal
   * year from the start: never the calendar year read first, then again.
   */
  companyLoading: false,
  /** Issue 414: wrong tries for this name before this sign-in with it. */
  wrongTries: 0,
  /**
   * The decide panel's last "Deciding as" choice, with the Delegate's id and
   * authority, kept for this tab's session (sessionStorage, as the token is),
   * so a reload keeps all three together. Sign-out resets it to Human, so the
   * next person to sign in never starts on someone else's Delegate.
   */
  decider: stored ? storedDecider() : { ...HUMAN },
});
if (session.role === 'cashier') session.cashier = stored?.cashier ?? null;

watch(
  () => ({ ...session.decider }),
  (d) => {
    if (!session.token) return;
    try {
      window.sessionStorage.setItem(DECIDER_KEY, JSON.stringify(d));
    } catch {
      /* memory only */
    }
  }
);

export function signIn(
  token: string,
  name: string,
  role: Role = 'approver',
  cashier: CashierSelf | null = null,
  credential: string | null = null,
  device = false,
  isPassword = false
) {
  // #46: what the last session loaded was for its company: never carried
  // over to this one (switching company is signing in with its token).
  if (token !== session.token) {
    session.company = null;
    session.companyCopy = null;
    session.companyView = null;
    session.zoneLoading = false;
    session.companyLoading = false;
    session.owner = false;
    session.wrongTries = 0;
    Object.assign(session.decider, HUMAN);
  }
  session.token = token;
  session.name = name;
  session.role = role;
  session.cashier = role === 'cashier' ? cashier : null;
  session.credential = credential;
  session.device = device;
  session.isPassword = isPassword;
  session.notice = '';
  const kept: Stored = {
    token,
    name,
    role,
    cashier: session.cashier,
    credential,
    device,
    isPassword,
  };
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(kept));
  } catch {
    /* memory only */
  }
}

/**
 * Issue 376: the same person goes on with a new key of the same company, made
 * on this page: nothing is loaded again, and the page stays.
 */
export function replaceToken(token: string) {
  session.token = token;
  try {
    const kept = readSession();
    if (kept)
      window.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ ...kept, token })
      );
  } catch {
    /* memory only */
  }
}

export function signOut(notice = '') {
  session.token = null;
  session.role = 'approver';
  session.cashier = null;
  session.credential = null;
  session.device = false;
  session.isPassword = false;
  session.company = null;
  session.companyCopy = null;
  session.companyView = null;
  session.zoneLoading = false;
  session.companyLoading = false;
  session.owner = false;
  session.blocked = '';
  Object.assign(session.decider, HUMAN);
  session.notice = notice;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(DECIDER_KEY);
  } catch {
    /* nothing stored */
  }
}

export function setLang(lang: Lang) {
  session.lang = lang;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* not remembered */
  }
}

export function t(key: string, params: Record<string, string | number> = {}) {
  return translate(session.lang, packKey(key), params);
}

/**
 * #89: the one switch for a reporting pack's words. A company set up with
 * the US nonprofit chart (`reportingPack` "us-nonprofit") reads `np.<key>`
 * where the locales have it (the statements' names, net assets, change in
 * net assets); every other key, and every other company, reads the key.
 */
export function packKey(key: string): string {
  const prefix = PACK_PREFIX[session.companyView?.reportingPack ?? ''];
  if (!prefix) return key;
  const own = `${prefix}${key}`;
  return own in TABLES.en ? own : key;
}
/**
 * The packs with their own words: #89 the nonprofit's `np.*`; ui r184
 * (issue 104 P6) a homeowners' association's `hoa.*` (its line's project is
 * the reserve's "Component", Product/UX words-104 P2).
 */
const PACK_PREFIX: Record<string, string> = {
  'us-nonprofit': 'np.',
  'us-hoa': 'hoa.',
};

/** A count with its noun, pluralised for the language: tn('count.batch', 2). */
export function tn(
  key: string,
  count: number,
  params: Record<string, string | number> = {}
) {
  return translateCount(session.lang, key, count, params);
}

/**
 * #95: a named approver's sign-in (its name is fixed: it decides as that
 * person, as a Human, and never opens the owner's pages).
 */
export function isNamedApprover(): boolean {
  return (
    session.role === 'approver' &&
    !!session.credential &&
    session.credential !== 'owner'
  );
}

/** Issue 414: the owner signed in with their name and password. */
export const isPasswordSignIn = (): boolean => isPasswordToken(session.token);

/** #95: the owner's sign-in (the company's approver key, or not said). */
export function isOwnerSignIn(): boolean {
  return session.role === 'approver' && !isNamedApprover();
}
