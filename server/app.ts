/**
 * Pacioli headless server: start/stop the HTTP server around the core.
 */
import path from 'path';
import { startWithAgentKeyAlways } from '../agent-tools/agentKeyAlways';
import { MAIN_COMPANY, runInCompany } from '../agent-tools/companyContext';
import { serialized, untilActsEnd } from '../agent-tools/invoke';
import {
  companies,
  isRefusedFile,
  mainCompany,
  mainRefusal,
  setMainRefusal,
  whileCompaniesOpen,
} from './companies';
import { noteApproverKeys } from './approverKeys';
import { expireWhatIfCopies } from './whatifOnOpen';
import { keepAgentKeyMemory } from './agentKeyMemory';
import { keepEndMemory, noteEndsAtStop } from './ledgerEndMemory';
import {
  isOwnerBrowserShaped,
  OWNER_BROWSER_PREFIX,
} from '../agent-tools/signInUsers';
import { keepRulesMemory, setAsideKeptRules } from './rulesMemory';
import { resetAgentRefusals } from './agentRefusals';
import { closeCompanyFolders, openCompanyFolders } from './companyFolders';
import http from 'http';
import { AddressInfo } from 'net';
import fs from 'fs';
import { awaitCompanySetup, resetCompanySetup } from './companySetup';
import { setWorkspaceDataDir } from './workspaceBinding';
import {
  closeCore,
  CoreInfo,
  getCoreInfo,
  initCore,
  SetupInputError,
} from './core';
import { HOST, ServerConfig } from './config';
import { Router } from './http';
import {
  keepPlaceMemory,
  newCompanyHere,
  noteCompanyPlaces,
} from './companyCopyPlace';
import { keepAskingNote } from './askingNote';
import { keepWithdrawnNote } from './withdrawnNote';
import { refuseInCopy } from './copyGuard';
import { admitOwnersPassword } from './ownerPasswordMay';
import {
  lookForDueChecks,
  startBooksChecks,
  stopBooksChecks,
} from './booksChecks';
import { startEInvoices, stopEInvoices } from './einvoice';
import { readAtOpening } from './lastRead';
import { watchWrites } from './oneQueue';
import { passkeyGuard } from './passkeyGuard';
import {
  ApprovalListener,
  approvalListener,
  startApprovalListener,
} from './passkeyListener';
import { registerRoutes } from './routes';
import { setApprovalPages } from '../agent-tools/approvalPages';
import {
  CASHIER_TOKEN_PREFIX,
  isCashierShaped,
} from '../agent-tools/cashierCredential';
import {
  APPROVER_TOKEN_PREFIX,
  VIEWER_TOKEN_PREFIX,
  personShapeOf,
} from '../agent-tools/personCredential';
import { openRelease, tooShortWords } from './keyRelease';

/** Issue 303: the host gives a stop 5 seconds before it kills the process. */
const STOP_WAIT_MS = 3000;

export interface RunningServer {
  server: http.Server;
  router: Router;
  /** The company (throws while setup is pending: see setupPending). */
  core: CoreInfo;
  /** #25: started without a company, waiting for POST /api/setup/company. */
  setupPending: boolean;
  url: string;
  port: number;
  /** Issue 360: null unless it is configured. */
  approvals: ApprovalListener | null;
  /** Issue 303: acts get so long to end (ms); one that takes longer is undone. */
  close: (waitMs?: number) => Promise<void>;
}

/**
 * Binds the port first, then creates or opens the company file. If the port
 * cannot be bound (e.g. EADDRINUSE) the company file is never touched. While
 * the core is starting, /health answers 503 and routes that need fyo get 503
 * `core_not_ready`.
 */
export async function startServer(
  config: Pick<ServerConfig, 'port' | 'dbPath' | 'newCompany'> &
    Partial<Pick<ServerConfig, 'companySetup' | 'approvalListener'>>
): Promise<RunningServer> {
  // agent-dev r117 note 2: an approver or agent token is never of a
  // cashier's shape (it would be refused everywhere as a cashier's).
  for (const name of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN']) {
    if (isCashierShaped(process.env[name]?.trim()))
      throw new Error(
        `${name} starts with ${CASHIER_TOKEN_PREFIX}, the prefix of a cashier's till sign-in: make a new token`
      );
    // #95: nor of a named approver's or a viewer's.
    if (personShapeOf(process.env[name]?.trim()))
      throw new Error(
        `${name} starts with the prefix of a named approver's or a viewer's sign-in (${APPROVER_TOKEN_PREFIX}, ${VIEWER_TOKEN_PREFIX}): make a new token`
      );
  }
  // Issue 414: nor of a browser that the owner signed in to.
  for (const name of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'])
    if (isOwnerBrowserShaped(process.env[name]?.trim()))
      throw new Error(
        `${name} starts with ${OWNER_BROWSER_PREFIX}, the prefix of the owner's signed-in browser: make a new token`
      );
  // A release given before this start: its 10 minutes count from now, or
  // from when an earlier start first saw it (server/keyRelease.ts).
  openRelease();
  const tooShort = tooShortWords();
  if (tooShort) console.error(`[pacioli] ${tooShort}`);
  const router = new Router();
  registerRoutes(router);
  watchWrites();
  // Issue 360: with passkeys the owner's key alone loosens nothing.
  router.guardWrites(passkeyGuard(router));
  // Issue 376: a copy that is read only refuses before anything is asked.
  router.checkWrites(refuseInCopy);
  // Issue 414: the owner's password opens only what is listed.
  router.checkPasswords(admitOwnersPassword);

  const server = http.createServer((req, res) => {
    void router.handle(req, res);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });
  // #114: each open company with e-invoicing on is swept on a timer (it
  // skips a company that isn't open yet).
  startEInvoices(router);
  // Issue 361: and its ledger is compared with the record of it.
  startBooksChecks();

  // Issue 363: what the owner chose about the agent key, beside each file.
  keepAgentKeyMemory();
  // Issue 359: and the approval rules it last ran with.
  keepRulesMemory();
  // Issue 361: and where the record of the ledger rows ended.
  keepEndMemory();
  // Issue 376: and whether the books or a copy were here.
  keepPlaceMemory();
  // Issue 310: and what the owner said last about asking people.
  keepAskingNote();
  keepWithdrawnNote();

  // #25: with PACIOLI_COMPANY_SETUP=page and no company file, wait for the
  // setup page instead of creating one from the variables.
  const setupPending =
    config.companySetup === 'page' &&
    (config.dbPath === ':memory:' || !fs.existsSync(config.dbPath));
  if (setupPending) {
    // #83 (core-dev r87 note 3): a binding made before setup goes in the
    // data folder too, not only in memory (openCompanyFolders reads it back).
    setWorkspaceDataDir(
      config.dbPath === ':memory:' ? null : path.dirname(config.dbPath)
    );
    awaitCompanySetup(config.dbPath, config.newCompany);
  } else {
    resetCompanySetup();
    try {
      // lead r82: one opening, main's file and then the folders, so no
      // request sees main alone before the further companies are open.
      await whileCompaniesOpen(async () => {
        // Issue 234 (RFC 10 §8 C7, lead): main's file refused as a what-if
        // copy leaves the server at the company list, not stopped: the
        // other companies open, and main's routes name the refusal.
        setMainRefusal(null);
        try {
          await initCore({
            dbPath: config.dbPath,
            newCompany: config.newCompany,
          });
        } catch (error) {
          if (!isRefusedFile(error)) throw error;
          setMainRefusal(error);
          console.error(`[pacioli] main company not opened: ${error.message}`);
        }
        // #46 P2: the further companies, one folder each beside main's file.
        if (config.dbPath !== ':memory:')
          await openCompanyFolders(path.dirname(config.dbPath));
        if (!mainRefusal() && getCoreInfo().created) {
          setAsideKeptRules(MAIN_COMPANY, config.dbPath);
          newCompanyHere(MAIN_COMPANY);
        }
        // #87 3c (lead r170): a replaced approver key, in each company's log.
        await noteApproverKeys();
        // Issue 372: a company made at the start asks for the agent's key
        // from the first call, as one made on the setup page does.
        const made = mainCompany().fyo();
        if (made && !mainRefusal() && getCoreInfo().created)
          await runInCompany(mainCompany(), () =>
            serialized(() => startWithAgentKeyAlways(made))
          );
        // Issue 234: what-if copies not used for the TTL go.
        await expireWhatIfCopies();
        await noteCompanyPlaces();
        for (const company of companies()) await readAtOpening(company);
      });
    } catch (error) {
      stopBooksChecks();
      await stopEInvoices();
      await closeHttp(server)();
      resetAgentRefusals();
      await closeCompanyFolders();
      await closeCore();
      setMainRefusal(null);
      throw startupSetupError(error);
    }
  }

  void lookForDueChecks();

  const { port } = server.address() as AddressInfo;
  // Issue 360: where people approve on their own device; off unless set up.
  const approvals = config.approvalListener
    ? await startApprovalListener(
        router,
        config.approvalListener,
        config.dbPath
      )
    : null;
  // Only while a server runs: a CLI has no pages, and says nothing of them.
  setApprovalPages(() => !!approvalListener()?.port);
  let closed = false;

  return {
    server,
    router,
    get core() {
      return getCoreInfo();
    },
    setupPending,
    approvals,
    port,
    url: `http://${HOST}:${port}`,
    close: async (waitMs = STOP_WAIT_MS) => {
      if (closed) {
        return;
      }

      closed = true;
      stopBooksChecks();
      // Issue 303: a stop used to wait for the act that ran, since nothing came
      // in between. Now it could cut any act, so it waits for them a while.
      const cut = closeHttp(server);
      await Promise.all([stopEInvoices(), untilActsEnd(waitMs)]);
      await approvals?.close();
      setApprovalPages(null);
      await cut();
      // #68: what's pending is written, before the data folder is forgotten.
      resetAgentRefusals();
      await noteEndsAtStop();
      await closeCompanyFolders();
      await closeCore();
      resetCompanySetup();
      setMainRefusal(null);
    },
  };
}

/** No new connection from now on; what it returns cuts those that are left. */
function closeHttp(server: http.Server): () => Promise<void> {
  const ended = new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  return () => {
    // Node >= 18.2; not in the repo's @types/node@17.
    (
      server as unknown as { closeAllConnections?: () => void }
    ).closeAllConnections?.();
    return ended;
  };
}

/**
 * #168 (task cur2, lead's OK 1): a company created at start from the
 * PACIOLI_* variables is refused in the variable's name, e.g.
 * `PACIOLI_CURRENCY: "BGN" is no longer in use: … Choose EUR.` Only a
 * new company reaches the check; an existing one opens as it is.
 */
const SETUP_FIELD_VARIABLES: Record<string, string> = {
  currency: 'PACIOLI_CURRENCY',
};

function startupSetupError(error: unknown): unknown {
  if (!(error instanceof SetupInputError) || !error.field) return error;
  const variable = SETUP_FIELD_VARIABLES[error.field];
  if (!variable) return error;
  const rest = error.message.replace(new RegExp(`^${error.field}: `), '');
  const named = new SetupInputError(
    `${variable}${rest.startsWith('is required') ? ' ' : ': '}${rest}`,
    error.field,
    error.details
  );
  return named;
}
