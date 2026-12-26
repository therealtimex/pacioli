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

/** How many companies are open (the server's registry sets it). */
let openCompanies: () => number = () => 1;
export function setCompanyCounter(count: () => number): void {
  openCompanies = count;
}

/**
 * agent-dev's r82 note: with several companies open, work outside a request
 * (a scheduler, a heartbeat in-process, a startup repair) must say which
 * company it is for, with runInCompany; otherwise it would land on main's
 * queue and Fyo. So the write queue refuses it plainly.
 */
export function assertCompanyKnown(what: string): void {
  if (!store.getStore() && openCompanies() > 1)
    throw new Error(
      `${what} outside a request while ${openCompanies()} companies are open: run it in its company (runInCompany)`
    );
}

/**
 * #46 (core-dev-2, lead r42/r43): whether a company other than `main` is
 * open (the counter above). Outside a request the approval core signs and
 * verifies with `main`'s token (the env), and only while none is.
 */
export function furtherCompaniesOpen(): boolean {
  return openCompanies() > 1;
}

/** How many companies are open (1 outside a server). */
export function openCompanyCount(): number {
  return openCompanies();
}

/**
 * #87 (lead r164): the open companies (the server's registry sets it), so
 * the approval core can tell a decision signed with another open company's
 * approver key (a copy from that company's file: `invalid`) from one
 * signed with an earlier key of this company's (`earlierKey`).
 */
let openCompanyList: () => CompanyContext[] = () => [];
export function setCompanyLister(list: () => CompanyContext[]): void {
  openCompanyList = list;
}

/** The open company with this file, if it is one of them. */
export const openCompanyOf = (fyo: Fyo): CompanyContext | undefined =>
  openCompanyList().find((c) => c.fyo() === fyo);

/** The approver tokens of the open companies other than the current one. */
export function otherCompaniesApproverTokens(): string[] {
  const id = currentCompanyId();
  return openCompanyList()
    .filter((c) => c.id !== id)
    .map((c) => c.approverToken()?.trim())
    .filter((t): t is string => Boolean(t));
}
