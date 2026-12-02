/**
 * #46 P1 (lead tools-task r43/r44): which company a request is for.
 *
 * The server resolves it once per request, from the caller's token (never
 * from a company the request names), and runs the request inside it. Code
 * that needs the company (the write queue here; the approval core's signing
 * key, core-dev-2's part) reads it with `currentCompany()`. Outside a
 * request (the CLI, tests, boot) there is none, and callers fall back to
 * today's single company.
 *
 * With one company (`main`, today's file) everything is as before.
 */
import { AsyncLocalStorage } from 'async_hooks';
import type { Fyo } from 'fyo';

/** The id of the existing company: today's `<dataDir>/pacioli.books.db`. */
export const MAIN_COMPANY = 'main';

export interface CompanyContext {
  /** `main`, or a further company's folder name (P2). */
  id: string;
  /** Its open Fyo, or null while it is not open yet (or still being set up). */
  fyo(): Fyo | null;
  /** Its approver token (today `PACIOLI_APPROVER_TOKEN` for `main`). */
  approverToken(): string | undefined;
  /** Its agent tool token (today `PACIOLI_AGENT_TOOL_TOKEN` for `main`). */
  agentToken(): string | undefined;
}

const store = new AsyncLocalStorage<CompanyContext>();

/** Runs `fn` as a request of `company`. */
export function runInCompany<T>(company: CompanyContext, fn: () => T): T {
  return store.run(company, fn);
}

/** The company of the request being served, if any. */
export function currentCompany(): CompanyContext | undefined {
  return store.getStore();
}

/** The current company's id, `main` outside a request. */
export function currentCompanyId(): string {
  return store.getStore()?.id ?? MAIN_COMPANY;
}

let furtherCompanies: () => boolean = () => false;

/**
 * #46 (core-dev-2, lead r42/r43): `server/companies.ts` says here whether a
 * company other than `main` is open. Outside a request the approval core
 * signs and verifies with `main`'s token (the env), and only while none is.
 */
export function onFurtherCompanies(check: () => boolean): void {
  furtherCompanies = check;
}

/** Whether a company other than `main` is open in this process. */
export function furtherCompaniesOpen(): boolean {
  return furtherCompanies();
}
