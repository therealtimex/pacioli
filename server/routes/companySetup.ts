/**
 * #25: the company setup page's server side (server/companySetup.ts).
 *
 *   GET  /api/setup/company   no credentials. { setupNeeded, mode, … }: while
 *                             no company exists, also the claim state and
 *                             the countries offered with their defaults and
 *                             charts. Once one exists, setupNeeded: false
 *                             and nothing about it.
 *   POST /api/setup/company   creates the company, once. Needs the approver
 *                             token (Authorization: Bearer …) and, in plugin
 *                             mode, the /setup claim done first: the Human
 *                             who saw the token on /setup creates the
 *                             company, and a stranger on the machine (or an
 *                             agent, which never holds the approver token)
 *                             cannot race them to it.
 */
import {
  agentToken,
  requireApproverToken,
  tokensEqual,
} from 'agent-tools/approvals';
import {
  checkCompanySetupInput,
  CompanyExistsError,
  CompanySetupFieldError,
  companySetupPending,
  createCompanyFromSetup,
  offeredCountries,
} from '../companySetup';
import { runInCompany } from 'agent-tools/companyContext';
import { mainCompany } from '../companies';
import { NewCompanyOptions, SetupInputError } from '../core';
import { HttpError, RouteContext, Router, sendJson } from '../http';
import { storedOrganizationType } from 'models/organizationType';
import { claimFile, setupState } from './setup';

function status() {
  if (!companySetupPending()) {
    return { setupNeeded: false };
  }
  const claim = setupState();
  return {
    setupNeeded: true,
    mode: 'page',
    /** Plugin mode: the approver token must be shown on /setup first. */
    claim: claim
      ? { required: true, done: claim.firstRun === 'shown' }
      : { required: false, done: true },
    create: {
      method: 'POST',
      path: '/api/setup/company',
      auth: 'Authorization: Bearer <the approver token>',
      fields: {
        companyName: 'required',
        country: 'required, one of countries[].name',
        currency: "optional, the country's currency by default",
        fiscalYearStart:
          "optional, YYYY-MM-DD; the country's fiscal year by default (the calendar year if none)",
        fiscalYearEnd:
          'optional, YYYY-MM-DD; with a start it must be start + 1 year − 1 day',
        chartOfAccounts:
          "optional, one of the country's charts[]; its defaultChart by default (with organizationType: that type's chart, or left out)",
        // #107/#98 (core r95).
        organizationType:
          "optional, one of the country's organizationTypes[] that is available (a type without a pack yet is refused, naming its issue); it decides the chart; the defaultChart's type by default",
        // #84 (lead r90 answer 5).
        timeZone:
          "optional, an IANA time zone (e.g. Asia/Ho_Chi_Minh); the country's countries[].timeZone by default (none when null: the owner picks later)",
      },
    },
    countries: offeredCountries(),
  };
}

function bearer(ctx: RouteContext): string | null {
  const header = ctx.req.headers.authorization ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1].trim() : null;
}

/** Who may create the company: the holder of the approver token. */
function assertMayCreate(ctx: RouteContext) {
  if (claimFile() && setupState()?.firstRun !== 'shown') {
    throw new HttpError(
      409,
      'setup_claim_pending',
      'Show the approver token first, on the setup page (/setup); then create the company with it.'
    );
  }
  // #46 (lead r50/r52): creating the company is main's by design, and the
  // route takes no company token, so main's tokens are read in main's own
  // context: with several companies open, a token read outside a request is
  // refused (approvals.ts).
  let approver: string;
  try {
    approver = runInCompany(mainCompany(), () => requireApproverToken());
  } catch (e) {
    throw new HttpError(503, 'approver_not_configured', (e as Error).message);
  }
  const given = bearer(ctx);
  if (!given) {
    throw new HttpError(
      401,
      'approver_token_required',
      'Creating the company needs the approver token (Authorization: Bearer …), as shown on /setup.'
    );
  }
  const agent = runInCompany(mainCompany(), agentToken);
  if (agent && tokensEqual(given, agent)) {
    throw new HttpError(
      403,
      'setup_not_for_agents',
      'Agents do not create the company; the Human does, on the setup page.'
    );
  }
  if (!tokensEqual(given, approver)) {
    throw new HttpError(
      401,
      'approver_token_required',
      'That is not the approver token.'
    );
  }
}

async function create(ctx: RouteContext) {
  if (!companySetupPending()) {
    throw new HttpError(
      409,
      'company_exists',
      'A company exists: setup creates it once.'
    );
  }
  assertMayCreate(ctx);
  let options: NewCompanyOptions;
  try {
    options = checkCompanySetupInput(ctx.body);
  } catch (e) {
    if (e instanceof CompanySetupFieldError) {
      sendJson(ctx.res, 400, {
        error: { code: 'invalid_setup', message: e.message, field: e.field },
      });
      return;
    }
    throw e;
  }
  try {
    const { info, created } = await createCompanyFromSetup(options);
    const fyo = ctx.fyo;
    const settings = fyo.singles.AccountingSettings;
    const iso = (d: unknown) =>
      d instanceof Date
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
            2,
            '0'
          )}-${String(d.getDate()).padStart(2, '0')}`
        : null;
    return {
      created: true,
      company: {
        name: info.companyName,
        country: options.country,
        countryCode: info.countryCode,
        currency: info.currency,
        fiscalYearStart: iso(settings?.fiscalYearStart),
        fiscalYearEnd: iso(settings?.fiscalYearEnd),
        // The chart it was created with (always explicit: see
        // effectiveCompanyOptions), not a guess.
        chartOfAccounts: created.chartOfAccounts ?? null,
        // #107/#98 (core r95): as stored (null: the country has none).
        organizationType: await storedOrganizationType(fyo),
        dateFormat: (fyo.singles.SystemSettings?.dateFormat as string) ?? null,
      },
    };
  } catch (e) {
    if (e instanceof CompanyExistsError) {
      throw new HttpError(409, 'company_exists', e.message);
    }
    if (e instanceof SetupInputError) {
      // #168 (task cur2): a field refusal from the effective check (the
      // currency, after the variables) names its field, as the input
      // check's do, and a withdrawn code what replaced it.
      sendJson(ctx.res, 400, {
        error: {
          code: 'invalid_setup',
          message: e.message,
          ...(e.field ? { field: e.field } : {}),
          ...(e.details ?? {}),
        },
      });
      return;
    }
    throw e;
  }
}

export function register(router: Router) {
  router.get('/api/setup/company', () => status(), {
    concurrent: true,
    noCompany: true,
  });
  // In the request queue: two creates run one after the other, and the
  // second finds the company made.
  router.post('/api/setup/company', create, { noCompany: true });
}
