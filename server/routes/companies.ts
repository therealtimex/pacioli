/**
 * #46 P2 (lead tools-task r43/r46): which company a session is, and the
 * installation's companies.
 *
 * - `GET /api/session` (an approver token): the company that token is for,
 *   so the approval UI signs in by token and names the company.
 * - `GET /api/companies` (an approver token): with `main`'s, the
 *   installation owner's, every company (id and name, and folders that
 *   didn't open); with any other company's, only that company.
 * - `POST /api/companies` (`main`'s approver token only): makes a further
 *   company and returns its two tokens once.
 *
 * Agent tokens are refused (403), as on the approver surface.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { currentCompany, MAIN_COMPANY } from '../../agent-tools/companyContext';
import { authorizeApprover } from '../../agent-tools/approverHttp';
import { AgentToolError, httpStatusFor } from '../../agent-tools/errors';
import { CompanyError, companies, mainCompany } from '../companies';
import { brokenCompanies, createCompanyFolder } from '../companyFolders';
import { NewCompanyOptions } from '../core';
import { HttpError, RouteContext, Router } from '../http';

function asHttp(e: unknown): unknown {
  if (e instanceof AgentToolError)
    return new HttpError(httpStatusFor(e.code), e.code, e.message);
  if (e instanceof CompanyError)
    return new HttpError(e.status, e.code, e.message);
  return e;
}

async function describe(id: string, fyo: Fyo | null) {
  if (!fyo) return { id, name: null, currency: null, country: null };
  const get = async (schema: string, field: string) =>
    ((await fyo.getValue(schema, field)) as string | undefined) ?? null;
  return {
    id,
    name: await get(ModelNameEnum.AccountingSettings, 'companyName'),
    currency: await get(ModelNameEnum.SystemSettings, 'currency'),
    country: await get(ModelNameEnum.SystemSettings, 'countryCode'),
  };
}

const company = () => currentCompany() ?? mainCompany();

async function session(ctx: RouteContext) {
  try {
    authorizeApprover(ctx.req.headers);
    const c = company();
    return { company: await describe(c.id, c.fyo()) };
  } catch (e) {
    throw asHttp(e);
  }
}

async function list(ctx: RouteContext) {
  try {
    authorizeApprover(ctx.req.headers);
    const c = company();
    if (c.id !== MAIN_COMPANY)
      return {
        owner: false,
        companies: [await describe(c.id, c.fyo())],
        broken: [],
      };
    return {
      owner: true,
      companies: await Promise.all(
        companies().map((x) => describe(x.id, x.fyo()))
      ),
      broken: brokenCompanies(),
    };
  } catch (e) {
    throw asHttp(e);
  }
}

const FIELDS = [
  'companyName',
  'country',
  'currency',
  'fullname',
  'email',
  'bankName',
  'fiscalYearStart',
  'fiscalYearEnd',
  'chartOfAccounts',
] as const;

async function create(ctx: RouteContext) {
  try {
    authorizeApprover(ctx.req.headers);
    if (company().id !== MAIN_COMPANY)
      throw new HttpError(
        403,
        'owner_only',
        "Only the installation owner (main's approver token) makes companies"
      );
    const body = (ctx.body ?? {}) as Record<string, unknown>;
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const newCompany: Record<string, string> = {};
    for (const k of FIELDS)
      if (typeof body[k] === 'string' && (body[k] as string).trim())
        newCompany[k] = (body[k] as string).trim();
    if (!newCompany.companyName || !newCompany.country)
      throw new HttpError(
        400,
        'company_fields',
        'companyName and country are required'
      );
    const made = await createCompanyFolder(id, newCompany as NewCompanyOptions);
    return {
      company: await describe(made.id, made.fyo),
      // Shown once: the Human approves with the first, and gives the second
      // to this company's agent (lead r43). Kept 0600 in its folder.
      approverToken: made.approverToken,
      agentToken: made.agentToken,
    };
  } catch (e) {
    throw asHttp(e);
  }
}

export function register(router: Router) {
  router.get('/api/session', session, { concurrent: true });
  router.get('/api/companies', list, { concurrent: true });
  router.post('/api/companies', create);
}
