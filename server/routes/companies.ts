/**
 * #46 P2 (lead tools-task r43/r46): which company a session is, and the
 * installation's companies.
 *
 * - `GET /api/session` (an approver token): the company that token is for,
 *   so the approval UI signs in by token and names the company.
 *   #84 (lead core2 r105 item 1): with its time zone (`timeZone`,
 *   `timeZoneSource`, as `get_company_context` has them), for a cashier
 *   too, who can't read `/api/view/company`. r106 item 2: each row of
 *   `GET /api/companies` carries its own company's zone too.
 * - `GET /api/companies` (an approver token): with `main`'s, the
 *   installation owner's, every company (id and name, and folders that
 *   didn't open); with any other company's, only that company.
 * - `POST /api/companies` (`main`'s approver token only): makes a further
 *   company and returns its two tokens once.
 *
 * - #83 (lead r101): the owner binds a company to a RealTimeX workspace,
 *   unbinds it (its agent key replaced), or replaces its agent key; the
 *   owner's list says which workspace keeps each company.
 *
 * Agent tokens are refused (403), as on the approver surface.
 */
import type { Fyo } from 'fyo';
import type { CompanyCopyView } from '../../agent-tools/viewTypes';
import {
  currentCompany,
  MAIN_COMPANY,
  runInCompany,
} from '../../agent-tools/companyContext';
import { companyCopy, copyView } from '../../agent-tools/companyCopy';
import {
  authorizeCredential,
  authorizeOwner,
  authorizeTill,
  credentialOf,
  recordReadBy,
} from '../../agent-tools/approverHttp';
import { isCashierShaped } from '../../agent-tools/cashierCredential';
import { bearerOf } from '../../agent-tools/http';
import { AgentToolError, httpStatusFor } from '../../agent-tools/errors';
import {
  CompanyError,
  companies,
  companyById,
  mainCompany,
  mainRefusal,
  toldToOwner,
} from '../companies';
import {
  archiveCompany,
  auditOwner,
  bindCompanyWorkspace,
  OwnerAct,
  renameCompany,
  replaceCompanyAgentToken,
  revealAgentToken,
  revealApproverToken,
  unarchiveCompany,
  unbindCompanyWorkspace,
} from '../companyArchive';
import {
  archivedCompanies,
  assertCanMakeCompany,
  brokenCompanies,
  createCompanyFolder,
} from '../companyFolders';
import { offeredCountries } from '../companySetup';
import { timeZoneName, timeZoneRefusal } from 'models/companyTimeZone';
import {
  NewCompanyOptions,
  assertSetupCurrency,
  SetupInputError,
  setupChartName,
  statedFiscalYear,
  typedChart,
} from '../core';
import { HttpError, RouteContext, Router } from '../http';
import { companyCard, ownerName } from '../lastRead';
import { agentRefusalsView, RefusalReason } from '../agentRefusals';
import { bindingOf, contestOf } from '../workspaceBinding';
import {
  assertNotThroughWebServer,
  KEYS_THROUGH_WEB_SERVER,
  spendRelease,
} from '../ownPage';
import type { KeyGate } from '../ownPage';
import { releaseForOwner, releaseNotShown } from '../keyRelease';

/** #83 P3: the refusals that say a company's agent key is out of place. */
const WORKSPACE_REASONS: readonly RefusalReason[] = [
  'workspace_mismatch',
  'workspace_has_company',
  'workspace_required',
];

/**
 * #83 P3 (lead r106, r108): a further company's workspace refusal reaches
 * only its own approver, who can't replace or unlink its key; the owner's
 * list flags it on the company's row. The alert's tells: a key from another
 * workspace (or one keeping another company) over one that named none,
 * then the latest. Only while the company's alert is up; no slug, no key.
 * `count` is every workspace refusal, so `firstAt` (the earliest) says
 * since when (#83 P4, Product/UX on 727d3146: the count spans reasons).
 * `reasons` (lead r113, Product/UX's release check): each reason's own
 * count and times, the told one first, then the latest, so the row can say
 * each with its count instead of the first reason with all of them.
 */
function workspaceRefusal(id: string): {
  reason: RefusalReason;
  count: number;
  firstAt: string;
  lastAt: string;
  tied: boolean;
  reasons: {
    reason: RefusalReason;
    count: number;
    firstAt: string;
    lastAt: string;
    tied: boolean;
  }[];
} | null {
  const v = agentRefusalsView(id);
  if (!v.open) return null;
  const ours = v.byReason.filter((b) => WORKSPACE_REASONS.includes(b.reason));
  if (!ours.length) return null;
  const worst = ours.filter((b) => b.reason !== 'workspace_required');
  const pick = (worst.length ? worst : ours).reduce((a, b) =>
    Date.parse(b.lastAt) > Date.parse(a.lastAt) ? b : a
  );
  return {
    reason: pick.reason,
    count: ours.reduce((n, b) => n + b.count, 0),
    firstAt: ours.reduce(
      (m, b) => (Date.parse(b.firstAt) < Date.parse(m) ? b.firstAt : m),
      ours[0].firstAt
    ),
    lastAt: pick.lastAt,
    tied: pick.lastTied,
    reasons: [
      pick,
      ...ours
        .filter((b) => b !== pick)
        .sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt)),
    ].map((b) => ({
      reason: b.reason,
      count: b.count,
      firstAt: b.firstAt,
      lastAt: b.lastAt,
      tied: b.lastTied,
    })),
  };
}

function asHttp(e: unknown): unknown {
  if (e instanceof AgentToolError)
    return new HttpError(httpStatusFor(e.code), e.code, e.message);
  if (e instanceof CompanyError)
    return new HttpError(e.status, e.code, e.message, e.details);
  return e;
}

/**
 * Issue 376: that this company file is a copy; {} for the books. Read as its
 * own company: what was in its place, and its keys, are kept per company.
 */
export async function copyField(
  id: string,
  fyo: Fyo
): Promise<{ companyCopy?: CompanyCopyView }> {
  const c = companyById(id);
  const copy = c && copyView(await runInCompany(c, () => companyCopy(fyo)));
  return copy ? { companyCopy: copy } : {};
}

async function describe(id: string, fyo: Fyo | null) {
  if (!fyo) return { id, name: null, currency: null, country: null };
  const { name, currency, country } = await companyCard(fyo);
  return { id, name, currency, country, ...(await copyField(id, fyo)) };
}

const company = () => currentCompany() ?? mainCompany();

/**
 * #84 (lead core2 r105/r106): a company's zone as `get_company_context`
 * gives it (the one source), from that company's own file; nulls when its
 * file isn't open.
 */
async function zoneOf(fyo: Fyo | null) {
  if (!fyo) return { timeZone: null, timeZoneSource: null };
  const { timeZone, timeZoneSource } = await companyCard(fyo);
  return { timeZone, timeZoneSource };
}

/** A company as the session and the companies list describe it. */
async function describeWithZone(id: string, fyo: Fyo | null) {
  return { ...(await describe(id, fyo)), ...(await zoneOf(fyo)) };
}

async function session(ctx: RouteContext) {
  try {
    // #65: a cashier signs in too; the role decides what the page offers.
    if (isCashierShaped(bearerOf(ctx.req.headers))) {
      const who = authorizeTill(ctx.req.headers);
      if (who.kind === 'cashier') {
        const c = company();
        return {
          company: await describeWithZone(c.id, c.fyo()),
          role: 'cashier',
          cashier: { id: who.cashier.id, fullName: who.cashier.fullName },
        };
      }
    }
    // #95: the owner, a named approver, or a viewer (whose read of the
    // session is recorded, as every read of theirs is). `person` says who;
    // the owner's is { kind: "owner", credential: "owner" }.
    const { who } = authorizeCredential(ctx.req.headers);
    const c = company();
    const fyo = c.fyo();
    if (fyo && who.kind !== 'owner')
      // A write, so theirs does wait for the queue.
      await recordReadBy(fyo, who, { route: 'session', path: ctx.path });
    // #84 (lead core2 r105): the zone the pages show times in, from the one
    // source `get_company_context` reads.
    const described = await describeWithZone(c.id, fyo);
    return {
      company: described,
      role: who.kind === 'viewer' ? 'viewer' : 'approver',
      // Issue 360: the page shows the approver's own device's pages.
      ...(ctx.device ? { device: true } : {}),
      person: {
        kind: who.kind,
        name:
          who.kind !== 'owner'
            ? who.fullName
            : // Issue 414: signed in as somebody; the key alone says nobody.
            who.browser && fyo
            ? await ownerName(fyo)
            : null,
        credential: credentialOf(who),
      },
    };
  } catch (e) {
    throw asHttp(e);
  }
}

async function list(ctx: RouteContext) {
  try {
    authorizeOwner(ctx.req.headers, 'companies');
    const c = company();
    const refused = mainRefusal();
    if (c.id !== MAIN_COMPANY)
      return {
        owner: false,
        companies: [await describeWithZone(c.id, c.fyo())],
        broken: [],
      };
    return {
      owner: true,
      // The owner's release for one showing through a web server (D3: only
      // behind the owner's sign-in), and when keys were shown that way.
      keyRelease: releaseForOwner(),
      // #83: which workspace keeps each company (the owner's list only).
      // Issue 234: main refused (a what-if copy) is listed in `broken` only.
      companies: await Promise.all(
        companies()
          .filter((x) => !(x.id === MAIN_COMPANY && refused))
          .map(async (x) => ({
            // #84 (lead core2 r106 item 2): each company's own zone.
            ...(await describeWithZone(x.id, x.fyo())),
            workspace: bindingOf(x.id),
            // #83 P3: the owner sees a further company's workspace refusal.
            workspaceRefusal: workspaceRefusal(x.id),
            // #83 P4 (verifier r79 note 1): its folder names a workspace that
            // another's names from the same time; neither is linked to it.
            workspaceContest: contestOf(x.id),
          }))
      ),
      // Issue 234: main's own file refused (a what-if copy) comes first.
      broken: [
        ...(refused
          ? [
              {
                id: MAIN_COMPANY,
                reason: refused.shownAs,
                ...toldToOwner(refused),
              },
            ]
          : []),
        ...brokenCompanies(),
      ],
      // #64: archived, never opened (named as when they were archived).
      archived: archivedCompanies(),
      // #64 (lead r65): for the owner's New company form, as the setup
      // page offers them (names, codes, currency, fiscal year, charts).
      countries: offeredCountries(),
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
  'timeZone',
  'organizationType',
] as const;

async function create(ctx: RouteContext) {
  let gate: KeyGate = null;
  try {
    authorizeOwner(ctx.req.headers, 'companies');
    if (company().id !== MAIN_COMPANY)
      throw new HttpError(
        403,
        'owner_only',
        "Only the installation owner (main's approver token) makes companies"
      );
    // Its answer shows the new company's keys. After the sign-in: only the
    // owner learns whether a release is open (D3).
    gate = assertNotThroughWebServer(ctx.req, KEYS_THROUGH_WEB_SERVER);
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
    // #84 (lead r90 answer 5): optional; kept as the IANA name given, in
    // IANA's spelling, never resolved to an alias.
    if (newCompany.timeZone !== undefined) {
      const zone = timeZoneName(newCompany.timeZone);
      if (!zone)
        throw new HttpError(
          400,
          'company_fields',
          `timeZone: "${String(newCompany.timeZone)}" ${
            timeZoneRefusal(newCompany.timeZone) ?? 'is not an IANA time zone'
          }`
        );
      newCompany.timeZone = zone;
    }
    const country = offeredCountries().find(
      (c) => c.name === newCompany.country
    );
    if (!country)
      throw new HttpError(
        400,
        'company_fields',
        `country: "${newCompany.country}" is not one of the countries offered`
      );
    // #107/#98 (core r95): the type (and the chart it decides) checked
    // before the company's folder is made, so a refused one leaves none.
    try {
      // The dates and the chart too: refused later, they would have used a
      // release up and left a folder.
      statedFiscalYear(newCompany.fiscalYearStart, newCompany.fiscalYearEnd);
      // #168 (task cur2): the currency too, by the same check setup runs
      // (resolveSetupWizardOptions), so a refused one leaves no folder.
      assertSetupCurrency(newCompany.country, newCompany.currency);
      const typed = typedChart(
        newCompany.country,
        newCompany.organizationType,
        newCompany.chartOfAccounts
          ? setupChartName(newCompany.country, newCompany.chartOfAccounts)
          : undefined
      );
      if (typed) newCompany.chartOfAccounts = typed.chartOfAccounts;
      const chart = newCompany.chartOfAccounts;
      if (
        chart &&
        !country.charts.includes(setupChartName(country.name, chart))
      )
        throw new SetupInputError(
          `chartOfAccounts: "${chart}" is not offered for ${country.name}`
        );
    } catch (e) {
      if (e instanceof SetupInputError)
        throw new HttpError(400, 'company_fields', e.message);
      throw e;
    }
    const who = ownerAct(body, true);
    const before = companies().length;
    // Every check is done, the id's too: a release is used up only now.
    assertCanMakeCompany(id);
    const through = spendRelease(gate, id);
    const made = await createCompanyFolder(id, newCompany as NewCompanyOptions);
    const described = await describe(made.id, made.fyo);
    // #64 (plan finding A): creation is recorded in main's log too.
    await auditOwner('company_create', who, {
      id: made.id,
      name: described.name,
      ...through,
    });
    return {
      company: described,
      // Shown once: the Human approves with the first, and gives the second
      // to this company's agent (lead r43). Kept 0600 in its folder.
      approverToken: made.approverToken,
      agentToken: made.agentToken,
      ...agentKeysNowRequired(before),
    };
  } catch (e) {
    releaseNotShown(gate);
    throw asHttp(e);
  }
}

/** The owner's request: main's approver token, else 403 owner_only. */
function assertOwner(ctx: RouteContext): void {
  authorizeOwner(ctx.req.headers, 'companies');
  if (company().id !== MAIN_COMPANY)
    throw new HttpError(
      403,
      'owner_only',
      "Only the installation owner (main's approver token) manages companies"
    );
}

/**
 * Who acts (#64: every owner action is audited). `approverId` and
 * `reason` are required, except for creation, which takes them optionally
 * (the owner's form before #64 sends neither).
 */
function ownerAct(body: Record<string, unknown>, optional = false): OwnerAct {
  const text = (k: string) =>
    typeof body[k] === 'string' ? (body[k] as string).trim() : '';
  const approverId = text('approverId');
  const reason = text('reason');
  if (!optional && (!approverId || !reason))
    throw new HttpError(
      400,
      'owner_fields',
      "approverId and reason are required (the owner's action is recorded)"
    );
  const kind = text('approverKind');
  if (kind && kind !== 'human' && kind !== 'delegate')
    throw new HttpError(400, 'owner_fields', 'approverKind: human or delegate');
  return {
    approverId: approverId || 'owner',
    approverKind: (kind || 'human') as 'human' | 'delegate',
    // ApproverAction.reason is required: creation without one says what.
    reason: reason || 'Company created',
  };
}

const bodyOf = (ctx: RouteContext) =>
  (ctx.body ?? {}) as Record<string, unknown>;

async function archive(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const { settled, ...company } = await archiveCompany(
      ctx.params.id,
      ownerAct(bodyOf(ctx))
    );
    // tools r124 (lead r122 S3): the one left in its tie, linked now, as
    // Link's answer carries it.
    return {
      company: { ...company, archived: true },
      ...(settled ? { settled } : {}),
    };
  } catch (e) {
    throw asHttp(e);
  }
}

async function unarchive(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const before = companies().length;
    return {
      ...(await unarchiveCompany(ctx.params.id, ownerAct(bodyOf(ctx)))),
      ...agentKeysNowRequired(before),
    };
  } catch (e) {
    throw asHttp(e);
  }
}

async function rename(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const body = bodyOf(ctx);
    const name =
      typeof body.companyName === 'string' ? body.companyName.trim() : '';
    if (!name || name.length > 200)
      throw new HttpError(
        400,
        'company_fields',
        'companyName is required (at most 200 characters)'
      );
    return await renameCompany(ctx.params.id, name, ownerAct(body));
  } catch (e) {
    throw asHttp(e);
  }
}

async function approverToken(ctx: RouteContext) {
  let gate: KeyGate = null;
  try {
    assertOwner(ctx);
    gate = assertNotThroughWebServer(ctx.req, KEYS_THROUGH_WEB_SERVER);
    const body = bodyOf(ctx);
    if (body.confirm !== 'show')
      throw new HttpError(
        400,
        'confirm_required',
        'Send { "confirm": "show" }'
      );
    return await revealApproverToken(ctx.params.id, ownerAct(body), () =>
      spendRelease(gate, ctx.params.id)
    );
  } catch (e) {
    releaseNotShown(gate);
    throw asHttp(e);
  }
}

/**
 * #68 (lead r84/r85): one open company became two. From now on every agent
 * needs its own company's agent token, main's agent too: until now it
 * could call on loopback without one.
 */
function agentKeysNowRequired(before: number) {
  return before === 1 && companies().length === 2
    ? { agentKeysNowRequired: true as const }
    : {};
}

async function agentToken(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const body = bodyOf(ctx);
    if (body.confirm !== 'show')
      throw new HttpError(
        400,
        'confirm_required',
        'Send { "confirm": "show" }'
      );
    return await revealAgentToken(ctx.params.id, ownerAct(body));
  } catch (e) {
    throw asHttp(e);
  }
}

/** #83: a body confirming an action that shows a key once. */
function confirmed(body: Record<string, unknown>, word: string): void {
  if (body.confirm !== word)
    throw new HttpError(
      400,
      'confirm_required',
      `Send { "confirm": "${word}" }`
    );
}

async function replaceAgent(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const body = bodyOf(ctx);
    confirmed(body, 'replace');
    return await replaceCompanyAgentToken(ctx.params.id, ownerAct(body));
  } catch (e) {
    throw asHttp(e);
  }
}

async function bindWorkspace(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const body = bodyOf(ctx);
    return await bindCompanyWorkspace(
      ctx.params.id,
      body.workspaceSlug,
      ownerAct(body)
    );
  } catch (e) {
    throw asHttp(e);
  }
}

async function unbindWorkspace(ctx: RouteContext) {
  try {
    assertOwner(ctx);
    const body = bodyOf(ctx);
    confirmed(body, 'unbind');
    return await unbindCompanyWorkspace(ctx.params.id, ownerAct(body));
  } catch (e) {
    throw asHttp(e);
  }
}

export function register(router: Router) {
  router.get('/api/session', session, { concurrent: true });
  router.get('/api/companies', list, { concurrent: true });
  router.post('/api/companies', create);
  router.post('/api/companies/:id/archive', archive);
  router.post('/api/companies/:id/unarchive', unarchive);
  router.route('PATCH', '/api/companies/:id', rename);
  router.post('/api/companies/:id/approver-token', approverToken);
  router.post('/api/companies/:id/agent-token', agentToken);
  router.post('/api/companies/:id/agent-token/replace', replaceAgent);
  router.post('/api/companies/:id/workspace', bindWorkspace);
  router.post('/api/companies/:id/workspace/unbind', unbindWorkspace);
}
