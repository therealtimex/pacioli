/**
 * RealTimeX Local App contract (see local-app/README.md and Signals'
 * docs/local-app.md): GET /api/health for the host's health check, GET /
 * as the home URL (the approval UI, server/routes/ui.ts) and GET /api as a
 * JSON index of the endpoints.
 */
import { automaticBackups } from 'backend/database/backupRoom';
import { MAIN_COMPANY } from '../../agent-tools/companyContext';
import { actTime } from '../../agent-tools/writeQueue';
import packageJson from '../../package.json';
import { knownLimitsPage } from '../../utils/knownLimits';
import { companies, companiesOpening, mainCompany, mainRefusal, refusalShown } from '../companies';
import { companySetupPending } from '../companySetup';
import { getCoreInfo, isCoreReady } from '../core';
import { RouteContext, Router, sendJson } from '../http';
import { copyField } from './companies';
import { setupState } from './setup';

function rtx() {
  return {
    embedded: Boolean(process.env.RTX_APP_ID),
    appId: process.env.RTX_APP_ID || null,
    appName: process.env.RTX_APP_NAME || null,
  };
}

function runtime() {
  return { node: process.version, abi: process.versions.modules, platform: process.platform, arch: process.arch };
}

const approvals = () => ({ approverConfigured: Boolean(process.env.PACIOLI_APPROVER_TOKEN?.trim()) });

/** The version, and the page of what it doesn't do yet. */
const release = (version: string) => ({ version, knownLimits: knownLimitsPage(version) });

/** A plugin install: whether the approver token was shown, and when. */
function setupField() {
  const state = setupState();
  return state ? { setup: state } : {};
}

/**
 * Issue 362: how many backups Pacioli has made and still keeps, of all open
 * companies, and their size. Null when a folder can't be read. This answers
 * without a key, so there are no names; Settings says more.
 */
function backups() {
  const out = { copies: 0, bytes: 0 };
  try {
    for (const company of companies()) {
      const kept = automaticBackups(company.fyo()?.db.dbPath);
      out.copies += kept?.files ?? 0;
      out.bytes += kept?.bytes ?? 0;
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Issue 376: the one company open is a copy, for the band on the sign-in
 * page. A failed read says nothing here: the host waits for this answer.
 */
async function isCopy() {
  const fyo = mainCompany().fyo();
  try {
    return fyo ? await copyField(MAIN_COMPANY, fyo) : {};
  } catch {
    return {};
  }
}

/** Issue 303: a write now would wait for an act that goes on (a large batch). */
const busy = () =>
  companies().some(({ id }) => actTime(id) > 1000) ? { busy: true } : {};

async function health(ctx: RouteContext) {
  // #25: waiting for the setup page is running and healthy (the host swaps
  // an update in on this check), with no company yet.
  if (companySetupPending()) {
    sendJson(ctx.res, 200, { status: 'ok', app: 'pacioli', ...release(packageJson.pacioliVersion), setupNeeded: true, company: null, ...setupField(), rtx: rtx(), runtime: runtime() });
    return;
  }
  // Issue 234: main refused (a what-if copy): running, at the company list
  // (the reason only: no path or evidence without a token).
  const refused = mainRefusal();
  if (refused && !companiesOpening()) {
    sendJson(ctx.res, 200, { status: 'ok', app: 'pacioli', ...release(packageJson.pacioliVersion), company: null, mainRefused: refusalShown(refused), ...(companies().length > 1 ? { companies: companies().length } : {}), approvals: approvals(), ...setupField(), rtx: rtx(), runtime: runtime() });
    return;
  }
  if (!isCoreReady()) {
    sendJson(ctx.res, 503, { status: 'starting', app: 'pacioli', ...release(packageJson.pacioliVersion), rtx: rtx(), runtime: runtime() });
    return;
  }

  // lead r82 (#46): while the companies open, none is named (only main is
  // registered yet). Healthy, as the host waits for main only.
  if (companiesOpening()) {
    sendJson(ctx.res, 200, { status: 'ok', app: 'pacioli', ...release(packageJson.pacioliVersion), company: null, companiesOpening: true, approvals: approvals(), ...setupField(), rtx: rtx(), runtime: runtime() });
    return;
  }

  const info = getCoreInfo();
  // #46: with several companies, none is named without a token.
  const several = companies().length > 1;
  sendJson(ctx.res, 200, {
    status: 'ok',
    app: 'pacioli',
    ...release(info.pacioliVersion),
    company: several ? null : { name: info.companyName, country: info.countryCode, currency: info.currency },
    ...(several ? { companies: companies().length } : await isCopy()),
    ...busy(),
    approvals: approvals(),
    ...setupField(),
    backups: backups(),
    rtx: rtx(),
    runtime: runtime(),
  });
}

function index(ctx: RouteContext) {
  sendJson(ctx.res, 200, {
    app: 'pacioli',
    description: 'Pacioli: agent-first accounting. The agent drafts; an approver approves; only approved drafts post.',
    ready: isCoreReady(),
    endpoints: {
      ui: 'GET / (the approval UI: sign in with the approver token)',
      health: 'GET /api/health',
      signInHelp: 'GET /api/sign-in-help (where the approver token is: its file path, never the token)',
      agentTools: 'GET /api/agent-tools (manifest), POST /api/agent-tools/<tool>',
      ...(setupState()
        ? {
            setup:
              "GET /setup: the Human's first run, showing the approver token once. Not for agents.",
          }
        : {}),
      companySetup: 'GET /api/setup/company (whether the company exists; while it does not, the countries offered), POST /api/setup/company (the Human creates it once, with the approver token). Not for agents: they read get_setup_status.',
      approvals: 'GET /api/approvals[?kind=batch], GET /api/approvals/<APR-id|APB-id>, POST /api/approvals/<APR-id|APB-id>/decide, POST /api/approvals/<APR-id|APB-id>/withdraw (approver token only)',
      agentAccess: "GET /api/agent-access (the agent's refused calls), POST /api/agent-token (show the company's agent token, recorded): approver token only (#68)",
    },
    docs: ['agent-tools/README.md', 'agent-tools/APPROVALS.md', 'local-app/README.md'],
  });
}

export function register(router: Router) {
  router.get('/api/health', health, { concurrent: true, noCompany: true });
  router.get('/api', index, { concurrent: true, noCompany: true });
}
