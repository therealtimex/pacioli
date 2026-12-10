/**
 * Pacioli (#114): the installed e-invoice providers, and where a company's
 * provider account comes from.
 *
 * - **Providers.** Round 1 installs none: only a test (or the farm) installs
 *   the fake with `installProvider`. A company whose `einvoiceProvider`
 *   names a provider that isn't installed gets its records refused
 *   `PACIOLI_NO_PROVIDER`, nothing sent.
 * - **Credentials** (plan-114 §1). The kind of secret: the provider account's
 *   username and password. They live in RealTimeX secrets and reach the
 *   Pacioli process as environment variables at launch, as the approver
 *   token does: `PACIOLI_EINVOICE_<COMPANY>_USER` and `_PASSWORD`, where
 *   `<COMPANY>` is the company's id (`main`, or a further company's folder
 *   name) in capitals, anything but letters and digits as `_`. Read at each
 *   send; never stored in the company file, an audit row, a view or a log.
 */
import type { EInvoiceProvider, ProviderCredentials } from './provider';

const installed = new Map<string, EInvoiceProvider>();

export function installProvider(p: EInvoiceProvider): void {
  installed.set(p.id, p);
}

export function uninstallProvider(id: string): void {
  installed.delete(id);
}

export function providerById(id: string): EInvoiceProvider | null {
  return installed.get(id) ?? null;
}

/**
 * tools r149 (Product/UX r148 S4): the providers' names as the owner knows
 * them (plan-114-einvoice.md §3), for a setting that names one by its id.
 * An installed adapter's own `name` wins; an id not listed is shown as it
 * is. Brand names: the same in every language.
 */
export const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  fake: 'Fake provider (tests)',
  viettel: 'Viettel S-Invoice',
  vnpt: 'VNPT Invoice',
  fpt: 'FPT eInvoice',
  bkav: 'BKAV eHoadon',
};

/** A provider's name for the pages: its adapter's, a known one, or the id. */
export function providerName(id: string): string {
  const key = id.trim().toLowerCase();
  return installed.get(id)?.name ?? PROVIDER_NAMES[key] ?? id;
}

/** The environment variable names for a company's provider account. */
export function credentialEnvNames(companyId: string): {
  user: string;
  password: string;
} {
  const key = companyId.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  return {
    user: `PACIOLI_EINVOICE_${key}_USER`,
    password: `PACIOLI_EINVOICE_${key}_PASSWORD`,
  };
}

export function credentialsFor(
  companyId: string,
  env: NodeJS.ProcessEnv = process.env
): ProviderCredentials | null {
  const names = credentialEnvNames(companyId);
  const username = env[names.user]?.trim();
  const password = env[names.password];
  return username && password ? { username, password } : null;
}
