/**
 * #46 several companies on one installation (server/routes/companies.ts):
 * - `GET /api/session` (an approver token): the company that token is for;
 * - `GET /api/companies` (an approver token): with main's (the owner's),
 *   every company and the folders that didn't open (`broken`); with any
 *   other company's, only that company (`owner: false`);
 * - `POST /api/companies` (main's approver token only): a further company;
 *   its two tokens come back once, and the page shows them once.
 *
 * Switching company is signing in with that company's approver token:
 * there is no picker across tokens, and no token is kept for another
 * company. No Vue, no DOM.
 */
import { SETUP_REFUSALS } from './setup';

export interface SessionCompany {
  id: string;
  name: string | null;
  currency: string | null;
  country: string | null;
}

export type BrokenReason = 'incomplete' | 'company_limit' | 'open_failed';

export interface CompaniesView {
  owner: boolean;
  companies: SessionCompany[];
  broken: { id: string; reason: BrokenReason | string }[];
}

export interface MadeCompany {
  company: SessionCompany;
  /** Shown once: the Human approves with it. */
  approverToken: string;
  /** Shown once: given to this company's agent. */
  agentToken: string;
}

/** A company id: lowercase letters, digits and hyphens, at most 40. */
export const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A broken folder's reason in words; an unknown one has no key. */
export function brokenReasonKey(reason: string): string | null {
  return ['incomplete', 'company_limit', 'open_failed'].includes(reason)
    ? `companies.broken.${reason}`
    : null;
}

export interface NewCompanyForm {
  id: string;
  companyName: string;
  country: string;
  currency: string;
}

/** The form's problems, by field (i18n keys); empty when it may be sent. */
export function newCompanyIssues(
  f: NewCompanyForm
): Partial<Record<keyof NewCompanyForm, string>> {
  const out: Partial<Record<keyof NewCompanyForm, string>> = {};
  const id = f.id.trim();
  if (!id) out.id = 'companies.new.idRequired';
  else if (!COMPANY_ID.test(id) || id === 'main')
    out.id = 'companies.new.idBad';
  if (!f.companyName.trim()) out.companyName = 'companies.new.nameRequired';
  if (!f.country.trim()) out.country = 'companies.new.countryRequired';
  return out;
}

/** What POST /api/companies is sent. */
export function newCompanyBody(f: NewCompanyForm) {
  return {
    id: f.id.trim(),
    companyName: f.companyName.trim(),
    country: f.country.trim(),
    ...(f.currency.trim() ? { currency: f.currency.trim() } : {}),
  };
}

/**
 * A company id suggested from its name: lowercase ASCII letters and digits,
 * words joined by hyphens, at most 40 (accents dropped: "Công ty Mẫu" →
 * "cong-ty-mau"). The owner may change it.
 */
export function suggestedId(name: string): string {
  const s = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s === 'main' ? 'main-2' : s;
}

/** The server's refusal of a new company in words (an i18n key). */
export const COMPANY_REFUSALS: Record<string, string> = {
  owner_only: 'companies.refused.ownerOnly',
  company_id: 'companies.refused.id',
  company_exists: 'companies.refused.exists',
  company_fields: 'companies.refused.fields',
  company_limit: 'companies.refused.limit',
  no_data_dir: 'companies.refused.noDataDir',
  approver_token_required: SETUP_REFUSALS.approver_token_required,
};
