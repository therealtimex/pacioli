/**
 * Route registry. Each route module exports `register(router)`.
 *
 * To add routes (e.g. agent-dev's `/api/agent-tools/*`), create a module
 * under server/routes/ and add one line below.
 */
import type { Router } from '../http';
import * as agentTools from './agentTools';
import * as approvals from './approvals';
import * as health from './health';

export function registerRoutes(router: Router) {
  health.register(router);
  agentTools.register(router);
  approvals.register(router);
}
