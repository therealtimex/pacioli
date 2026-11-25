/**
 * Pacioli headless server: start/stop the HTTP server around the core.
 */
import http from 'http';
import { AddressInfo } from 'net';
import { closeCore, CoreInfo, initCore } from './core';
import { HOST, ServerConfig } from './config';
import { Router } from './http';
import { registerRoutes } from './routes';

export interface RunningServer {
  server: http.Server;
  router: Router;
  core: CoreInfo;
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
  config: Pick<ServerConfig, 'port' | 'dbPath' | 'newCompany'>
): Promise<RunningServer> {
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

  let core: CoreInfo;
  try {
    core = await initCore({
      dbPath: config.dbPath,
      newCompany: config.newCompany,
    });
  } catch (error) {
    await closeHttp(server);
    await closeCore();
    throw error;
  }

  const { port } = server.address() as AddressInfo;
  let closed = false;

  return {
    server,
    router,
    core,
    port,
    url: `http://${HOST}:${port}`,
    close: async () => {
      if (closed) {
        return;
      }

      closed = true;
      await closeHttp(server);
      await closeCore();
    },
  };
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
