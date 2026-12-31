/**
 * Issue 247 (task st247): Settings' tabs, This device and Active company.
 *
 * This device holds the preferences this browser keeps in localStorage:
 * the theme (lib/theme), the language (lib/session), the sidebar
 * (lib/sidebar), the owner's remembered sign-in name (lib/signinName) and
 * the notices dismissed on Home (lib/withdrawnCurrency, keysShownSeen). Nothing
 * here reads the company or the server, or stores a token: every role
 * opens it. Active company is the owner's: today's company settings.
 *
 * Who is the owner: isOwnerSignIn() (lib/session): the company's approver
 * key, or an older server's sign-in that doesn't say (credential null).
 * Never session.owner, which is main's installation owner.
 */
import type { LocationQuery } from 'vue-router';

export type SettingsTab = 'device' | 'company';

const one = (v: unknown): string =>
  typeof v === 'string'
    ? v
    : Array.isArray(v) && typeof v[0] === 'string'
    ? v[0]
    : '';

/**
 * The tab an address opens: any `focus` opens the company's (an owner's
 * link to a row there); else `?tab=`; else Active company, the owner's
 * default (Product/UX v1, decision 1). Only for the owner: everyone else
 * sees This device alone.
 */
export function settingsTab(query: LocationQuery): SettingsTab {
  if (one(query.focus)) return 'company';
  const tab = one(query.tab);
  return tab === 'device' ? 'device' : 'company';
}

/**
 * Where a sign-in that isn't the owner's goes from a Settings address with
 * the company's tab or a row of it (`?tab=company`, any `?focus=`): This
 * device, `?tab=device`, the row dropped. Null: the address is fine as it
 * is (plain /settings, `?tab=device`).
 */
export function nonOwnerSettingsQuery(
  query: LocationQuery
): { tab: 'device' } | null {
  const tab = one(query.tab);
  if (
    query.focus !== undefined ||
    (query.tab !== undefined && tab !== 'device')
  )
    return { tab: 'device' };
  return null;
}

/**
 * The `?focus=` values Settings opens a row for (CompanySettings' focus
 * handlers). `s-corp-codes` and `partners` never reach the page: the router
 * sends them to their registers (lib/nav settingsMoved).
 */
export const SETTINGS_FOCUS_KEYS: readonly string[] = [
  'zone',
  'tax-group',
  'vat-method',
  'einvoice',
  'card-clearing',
  's-corp-aaa',
  'partners-allocation',
  'gst-number',
  'drafts-for',
  'household-tax-status',
  'uen',
  'org-type',
  'company-tax',
  'coop-charter',
  'late-fee',
  'association',
  'company-file',
];

/**
 * The company's groups in the jump list's order (Product/UX v1, decision
 * 2), each by its heading's id (SettingsGroup `${idBase}-title`) and its
 * heading's words. The page lists the ones it shows.
 */
export const SETTINGS_SECTIONS: readonly { heading: string; key: string }[] = [
  { heading: 'company-title', key: 'company.title' },
  { heading: 'set-tax-title', key: 'settings.group.tax' },
  { heading: 'set-owners-title', key: 'settings.group.owners' },
  { heading: 'set-approvals-title', key: 'settings.group.approvals' },
  { heading: 'set-lenders-title', key: 'settings.group.lenders' },
  { heading: 'set-selling-title', key: 'settings.group.selling' },
  { heading: 'set-stock-title', key: 'settings.group.stock' },
  { heading: 'set-accounts-title', key: 'settings.group.accounts' },
  { heading: 'set-people-title', key: 'settings.group.people' },
  { heading: 'set-file-title', key: 'settings.group.file' },
  { heading: 'set-backups-title', key: 'settings.group.backups' },
  { heading: 'set-log-title', key: 'settings.log.title' },
];

type Probe = Pick<Storage, 'setItem' | 'removeItem'> | null;

function browserStorage(): Probe {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

const PROBE_KEY = 'pacioli.ui.storageCheck';

/**
 * Whether this device keeps what Settings stores: a throwaway key written
 * and removed. False in a blocked or full storage (some private windows):
 * the choices then last for this page only, and the page says so.
 */
export function storageWorks(storage: Probe = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROBE_KEY, '1');
    storage.removeItem(PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}
