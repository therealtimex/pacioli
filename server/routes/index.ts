/**
 * Route registry. Each route module exports `register(router)`.
 *
 * To add routes (e.g. agent-dev's `/api/agent-tools/*`), create a module
 * under server/routes/ and add one line below.
 */
import type { Router } from '../http';
import * as agentAccess from './agentAccess';
import * as agentTools from './agentTools';
import * as approvalRules from './approvalRules';
import * as approvals from './approvals';
import * as asking from './asking';
import * as cardClearing from './cardClearing';
import * as cashiers from './cashiers';
import * as einvoice from './einvoice';
import * as companies from './companies';
import * as booksCheck from './booksCheck';
import * as booksMark from './booksMark';
import * as noteTotals from './noteTotals';
import * as openAmounts from './openAmounts';
import * as companyCopy from './companyCopy';
import * as companySetup from './companySetup';
import * as credentials from './credentials';
import * as health from './health';
import * as localApp from './localApp';
import * as passkeys from './passkeys';
import * as setup from './setup';
import * as till from './till';
import * as ui from './ui';
import * as uiDrafts from './uiDrafts';
import * as users from './users';
import * as view from './view';
import { makeSecretsWith } from '../../agent-tools/keptSecrets';
import { secretAhead } from '../secretsAhead';

export function registerRoutes(router: Router) {
  // Issue 414 U3.2b (core-dev's D4): what a passkey signs for is made first.
  makeSecretsWith(secretAhead);
  health.register(router);
  localApp.register(router);
  agentTools.register(router);
  agentAccess.register(router);
  // Issue 376: this company file is a copy, or the books.
  booksCheck.register(router);
  // Issue 284: whether the figures of an open page may be old.
  booksMark.register(router);
  noteTotals.register(router);
  openAmounts.register(router);
  companyCopy.register(router);
  // #95: before approvals, whose /api/approvals/:id would read "whoami"
  // and "credentials" as ids.
  credentials.register(router);
  // Issue 414: signing in with a password, and the owner's account.
  users.register(router);
  // Issue 359: the same, for "rules".
  approvalRules.register(router);
  // Issue 360: and for "passkeys".
  passkeys.register(router);
  approvals.register(router);
  // Issue 310: whom the agent may ask about a transaction.
  asking.register(router);
  companies.register(router);
  till.register(router);
  cashiers.register(router);
  // #114: the owner's retry of an e-invoice.
  einvoice.register(router);
  view.register(router);
  setup.register(router);
  companySetup.register(router);
  ui.register(router);
  uiDrafts.register(router);
  cardClearing.register(router);
}
