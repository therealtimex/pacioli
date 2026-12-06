/**
 * Route registry. Each route module exports `register(router)`.
 *
 * To add routes (e.g. agent-dev's `/api/agent-tools/*`), create a module
 * under server/routes/ and add one line below.
 */
import type { Router } from '../http';
import * as agentAccess from './agentAccess';
import * as agentTools from './agentTools';
import * as approvals from './approvals';
import * as cashiers from './cashiers';
import * as companies from './companies';
import * as companySetup from './companySetup';
import * as health from './health';
import * as localApp from './localApp';
import * as setup from './setup';
import * as till from './till';
import * as ui from './ui';
import * as uiDrafts from './uiDrafts';
import * as view from './view';

export function registerRoutes(router: Router) {
  health.register(router);
  localApp.register(router);
  agentTools.register(router);
  agentAccess.register(router);
  approvals.register(router);
  companies.register(router);
  till.register(router);
  cashiers.register(router);
  view.register(router);
  setup.register(router);
  companySetup.register(router);
  ui.register(router);
  uiDrafts.register(router);
}
