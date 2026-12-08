/**
 * Pacioli headless server: start/stop the HTTP server around the core.
 */
import path from 'path';
import { companies, whileCompaniesOpen } from './companies';
import { runInCompany } from '../agent-tools/companyContext';
import { noteApproverKey } from '../agent-tools/approverKeyLog';
import { resetAgentRefusals } from './agentRefusals';
import { closeCompanyFolders, openCompanyFolders } from './companyFolders';
import http from 'http';
import { AddressInfo } from 'net';
import fs from 'fs';
import { awaitCompanySetup, resetCompanySetup } from './companySetup';
import { setWorkspaceDataDir } from './workspaceBinding';
import { closeCore, CoreInfo, getCoreInfo, initCore } from './core';
import { HOST, ServerConfig } from './config';
import { Router } from './http';
import { registerRoutes } from './routes';
import {
  CASHIER_TOKEN_PREFIX,
  isCashierShaped,
} from '../agent-tools/cashierCredential';

export interface RunningServer {
  server: http.Server;
  router: Router;
  /** The company (throws while setup is pending: see setupPending). */
  core: CoreInfo;
  /** #25: started without a company, waiting for POST /api/setup/company. */
  setupPending: boolean;
  url: string;
  port: number;
  close: () => Promise<void>;
}

/**
 * Binds the port first, then creates or opens the company file. If the port
 * cannot be bound (e.g. EADDRINUSE) the company file is never touched. While
 * the core is starting, /health answers 503 and routes that need fyo get 503
 * `core_not_ready`.
 */
export async function startServer(
  config: Pick<ServerConfig, 'port' | 'dbPath' | 'newCompany'> &
    Partial<Pick<ServerConfig, 'companySetup'>>
): Promise<RunningServer> {
  // agent-dev r117 note 2: an approver or agent token is never of a
  // cashier's shape (it would be refused everywhere as a cashier's).
  for (const name of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'])
    if (isCashierShaped(process.env[name]?.trim()))
      throw new Error(
        `${name} starts with ${CASHIER_TOKEN_PREFIX}, the prefix of a cashier's till sign-in: make a new token`
      );
  const router = new Router();
  registerRoutes(router);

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
        await initCore({
          dbPath: config.dbPath,
          newCompany: config.newCompany,
        });
        // #46 P2: the further companies, one folder each beside main's file.
        if (config.dbPath !== ':memory:')
          await openCompanyFolders(path.dirname(config.dbPath));
        // #87 3c (lead r170): a replaced approver key, in each company's log.
        await noteApproverKeys();
      });
    } catch (error) {
      await closeHttp(server);
      resetAgentRefusals();
      await closeCompanyFolders();
      await closeCore();
      throw error;
    }
  }

  const { port } = server.address() as AddressInfo;
  let closed = false;

  return {
    server,
    router,
    get core() {
      return getCoreInfo();
    },
    setupPending,
    port,
    url: `http://${HOST}:${port}`,
    close: async () => {
      if (closed) {
        return;
      }

      closed = true;
      await closeHttp(server);
      // #68: what's pending is written, before the data folder is forgotten.
      resetAgentRefusals();
      await closeCompanyFolders();
      await closeCore();
      resetCompanySetup();
    },
  };
}

/**
 * #87 3c (lead r170): each open company compares its approver key's id
 * with the one it last ran with and records a replacement (ids only). A
 * failure is said without the key and doesn't stop the start: the next
 * start compares again.
 */
async function noteApproverKeys(): Promise<void> {
  for (const company of companies()) {
    const fyo = company.fyo();
    if (!fyo) continue;
    try {
      const id = await runInCompany(company, () =>
        noteApproverKey(fyo, company.approverToken())
      );
      if (id)
        console.log(
          `[pacioli] ${company.id}: the approver key was replaced since the last start; recorded as ${id}`
        );
    } catch (e) {
      console.error(
        `[pacioli] ${
          company.id
        }: the approver key's id could not be compared or stored (${
          e instanceof Error ? e.name : 'error'
        }); it is compared again at the next start`
      );
    }
  }
}

function closeHttp(server: http.Server): Promise<void> {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
    // Node >= 18.2; not in the repo's @types/node@17.
    (
      server as unknown as { closeAllConnections?: () => void }
    ).closeAllConnections?.();
  });
}
