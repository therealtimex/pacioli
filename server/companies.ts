/**
 * #46 P1 (lead tools-task r43/r44): the companies this installation serves.
 *
 * P1 registers only `main`, today's company, with today's sources: the core's
 * one Fyo and the env tokens. So one company behaves exactly as before.
 * P2 adds further companies (`<dataDir>/companies/<id>/`), each with its own
 * Fyo and tokens.
 *
 * The cap: at most `PACIOLI_MAX_OPEN_COMPANIES` (default 10) companies are
 * open. Opening one more is refused (503 `company_limit`); an open company is
 * never closed to make room. So a company with an unfinished till session or
 * batch, or a write waiting in its queue, is never closed under them.
 */
import { createHash, timingSafeEqual } from 'crypto';
import http from 'http';
import type { Fyo } from 'fyo';
import {
  CompanyContext,
  currentCompany,
  MAIN_COMPANY,
  onFurtherCompanies,
} from '../agent-tools/companyContext';
import { getFyo, isCoreReady } from './core';

export class CompanyError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'CompanyError';
  }
}

const main: CompanyContext = {
  id: MAIN_COMPANY,
  fyo: () => (isCoreReady() ? getFyo() : null),
  approverToken: () => process.env.PACIOLI_APPROVER_TOKEN,
  agentToken: () => process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

const registry = new Map<string, CompanyContext>([[MAIN_COMPANY, main]]);
// The approval core (lead r42): outside a request, `main`'s token only while
// no other company is open.
onFurtherCompanies(() => registry.size > 1);

export function maxOpenCompanies(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.PACIOLI_MAX_OPEN_COMPANIES ?? '');
  return Number.isInteger(n) && n >= 1 ? n : 10;
}

/** The companies registered (open), `main` first. */
export function companies(): CompanyContext[] {
  return [...registry.values()];
}

export function companyById(id: string): CompanyContext | undefined {
  return registry.get(id);
}

/**
 * Registers a further company (P2 opens them through this). Refused at the
 * cap; an open company is never closed to make room.
 */
export function registerCompany(company: CompanyContext): void {
  if (registry.has(company.id)) {
    throw new CompanyError(
      409,
      'company_exists',
      `Company ${company.id} is already open`
    );
  }
  if (registry.size >= maxOpenCompanies()) {
    throw new CompanyError(
      503,
      'company_limit',
      `At most ${maxOpenCompanies()} companies are open at once (PACIOLI_MAX_OPEN_COMPANIES); none is closed to make room`
    );
  }
  registry.set(company.id, company);
}

/** For tests: back to `main` only. */
export function resetCompanies(): void {
  for (const id of [...registry.keys()])
    if (id !== MAIN_COMPANY) registry.delete(id);
}

const digest = (s: string) => createHash('sha256').update(s).digest();
function same(a: string | undefined, b: string): boolean {
  if (!a) return false;
  return timingSafeEqual(digest(a), digest(b));
}

function bearer(req: http.IncomingMessage): string | null {
  const h = req.headers.authorization;
  const m = typeof h === 'string' ? /^Bearer\s+(.+)$/i.exec(h.trim()) : null;
  return m ? m[1].trim() : null;
}

/**
 * The company a request is for, from its token. With one company it is
 * always `main`, whatever the token: the routes' own auth then refuses a
 * wrong one exactly as before. With several, the Bearer must be one
 * company's approver or agent token (compared over all of them, in constant
 * time), and a request without one is refused rather than taken as `main`.
 * `X-Pacioli-Company`, if sent, must name that same company.
 */
export function resolveCompany(req: http.IncomingMessage): CompanyContext {
  const all = companies();
  let company: CompanyContext | undefined;
  if (all.length === 1) {
    company = all[0];
  } else {
    const token = bearer(req);
    if (token)
      company = all.find(
        (c) => same(c.approverToken(), token) || same(c.agentToken(), token)
      );
    if (!company)
      throw new CompanyError(
        401,
        'company_token_required',
        "This installation keeps several companies: use the company's own token"
      );
  }
  const named = req.headers['x-pacioli-company'];
  if (typeof named === 'string' && named.trim() !== company.id)
    throw new CompanyError(
      403,
      'company_mismatch',
      "X-Pacioli-Company doesn't name the company this token is for"
    );
  return company;
}

/** The Fyo of the request's company (`main`'s outside a request). */
export function companyFyo(): Fyo | null {
  return (currentCompany() ?? main).fyo();
}
