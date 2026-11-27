/**
 * Pacioli approval UI: the approver's session.
 *
 * The approver token is kept in memory and in sessionStorage only (this tab,
 * until sign-out or the tab closes). Never localStorage, never a cookie,
 * never sent anywhere but the Authorization header of /api/approvals.
 * The language choice is a harmless preference and may use localStorage.
 */
import { reactive } from 'vue';
import type { Lang } from './money';
import { translate, translateCount } from './i18n';

const SESSION_KEY = 'pacioli.approver.session';
const LANG_KEY = 'pacioli.ui.lang';

interface Stored {
  token: string;
  name: string;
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

function readLang(): Lang {
  try {
    const v = window.localStorage.getItem(LANG_KEY);
    if (v === 'en' || v === 'vi') return v;
  } catch {
    /* storage unavailable */
  }
  return navigator.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

const stored = readSession();

export const session = reactive({
  token: stored?.token ?? (null as string | null),
  name: stored?.name ?? '',
  /** Why the last session ended, shown on the sign-in screen. */
  notice: '' as string,
  lang: readLang(),
  company: null as null | { name: string; currency: string },
  /** /api/view/company once loaded (decimals, fiscal year, accounts). */
  companyView: null as null | import('./views').CompanyView,
  /**
   * The decide panel's last "Deciding as" choice (memory only, this page,
   * this session): sign-out resets it to Human, so the next person to sign in
   * never starts on someone else's Delegate id and authority.
   */
  decider: {
    kind: 'human' as 'human' | 'delegate',
    delegateId: '',
    authority: '',
  },
});

export function signIn(token: string, name: string) {
  session.token = token;
  session.name = name;
  session.notice = '';
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token, name }));
  } catch {
    /* memory only */
  }
}

export function signOut(notice = '') {
  session.token = null;
  session.company = null;
  session.companyView = null;
  Object.assign(session.decider, {
    kind: 'human',
    delegateId: '',
    authority: '',
  });
  session.notice = notice;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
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
  return translate(session.lang, key, params);
}

/** A count with its noun, pluralised for the language: tn('count.batch', 2). */
export function tn(
  key: string,
  count: number,
  params: Record<string, string | number> = {}
) {
  return translateCount(session.lang, key, count, params);
}
