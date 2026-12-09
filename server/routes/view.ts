/**
 * Read-only view API for the Human (see agent-tools/viewHttp.ts): GET only,
 * the approver token as Bearer, agent credentials refused.
 */
import {
  handlePartyStatementPdfRequest,
  handleSourceFileRequest,
  handleViewRequest,
  ViewRoute,
} from '../../agent-tools/viewHttp';
import { fyoOrSetupRequired } from '../companySetup';
import { companyFyo } from '../companies';
import { RouteContext, Router, sendJson } from '../http';

// #25: while no company exists, say so (setupRequired), not just "not open".
const options = {
  getFyo: () => fyoOrSetupRequired(companyFyo),
};

function respond(route: ViewRoute) {
  return async (ctx: RouteContext) => {
    const out = await handleViewRequest(
      {
        method: ctx.method,
        route,
        params: ctx.params,
        query: Object.fromEntries(ctx.query.entries()),
        headers: ctx.req.headers,
        path: ctx.path,
      },
      options
    );
    sendJson(ctx.res, out.status, out.payload);
  };
}

export function register(router: Router) {
  router.get('/api/view/company', respond('company'));
  router.get('/api/view/trial-balance', respond('trial-balance'));
  router.get('/api/view/ledger', respond('ledger'));
  router.get('/api/view/profit-and-loss', respond('profit-and-loss'));
  router.get('/api/view/balance-sheet', respond('balance-sheet'));
  router.get('/api/view/general-ledger', respond('general-ledger'));
  router.get('/api/view/period-close', respond('period-close'));
  router.get('/api/view/statutory-forms', respond('statutory-forms'));
  router.get('/api/view/statutory-form', respond('statutory-form'));
  router.get('/api/view/cash-flow', respond('cash-flow'));
  router.get('/api/view/changes-in-equity', respond('changes-in-equity'));
  router.get('/api/view/fixed-assets', respond('fixed-assets'));
  router.get('/api/view/allocations', respond('allocations'));
  router.get('/api/view/document/:schemaName/:name', respond('document'));
  router.get('/api/view/stock-ledger', respond('stock-ledger'));
  router.get('/api/view/stock-balance', respond('stock-balance'));
  router.get('/api/view/stock-value-tie', respond('stock-value-tie'));
  // #91: donors and the acknowledgment check.
  router.get('/api/view/donors', respond('donors'));
  router.get('/api/view/donor-check', respond('donor-check'));
  // #90: donor restrictions and what's left of each.
  router.get('/api/view/donor-restrictions', respond('donor-restrictions'));
  router.get('/api/view/party-statement.pdf', async (ctx: RouteContext) => {
    const out = await handlePartyStatementPdfRequest(
      {
        method: ctx.method,
        query: Object.fromEntries(ctx.query),
        headers: ctx.req.headers,
      },
      options
    );
    ctx.res.writeHead(out.status, out.headers);
    ctx.res.end(ctx.method === 'HEAD' ? undefined : out.body);
  });
  router.get('/api/view/party-statement', respond('party-statement'));
  router.get('/api/view/overdue', respond('overdue'));
  router.get('/api/view/batch', respond('batch'));
  router.get('/api/view/serial', respond('serial'));
  router.get('/api/view/item-batches', respond('item-batches'));
  router.get('/api/view/item-serials', respond('item-serials'));
  router.get(
    '/api/view/group-account-references',
    respond('group-account-references')
  );
  router.get('/api/view/received-not-billed', respond('received-not-billed'));
  router.get('/api/view/tills', respond('tills'));
  router.get('/api/view/till-sessions', respond('till-sessions'));
  router.get('/api/view/till-sessions/:name', respond('till-session'));
  router.get('/api/view/till-items', respond('till-items'));
  router.get('/api/view/till-return-source', respond('till-return-source'));
  router.get('/api/view/vat-invoices', respond('vat-invoices'));
  router.get('/api/view/gst-register', respond('gst-register'));
  router.get('/api/view/gstr-1', respond('gstr-1'));
  router.get('/api/view/bank', respond('bank'));
  router.get('/api/view/bank/lines', respond('bank-lines'));
  router.get('/api/view/agent-actions', respond('agent-actions'));
  router.get('/api/view/accounts', respond('accounts'));
  router.get('/api/view/number-series', respond('number-series'));
  router.get('/api/view/number-series-history', respond('number-series-history'));
  router.get('/api/view/contacts', respond('contacts'));
  router.get('/api/view/tax-templates', respond('tax-templates'));
  router.get('/api/view/payroll-mappings', respond('payroll-mappings'));
  router.get('/api/view/csv-imports', respond('csv-imports'));
  router.get('/api/view/budgets', respond('budgets'));
  router.get('/api/view/budget-variance', respond('budget-variance'));
  router.get('/api/view/project-comparison', respond('project-comparison'));
  router.get('/api/view/expense-claims', respond('expense-claims'));
  // #42 P4: the cost centres and projects (ui-dev's pickers and settings).
  router.get('/api/view/dimensions', respond('dimensions'));
  router.get('/api/view/print/:schemaName/:name', respond('print'));
  router.get('/api/view/till-receipt/:invoice', respond('till-receipt'));
  router.get('/api/view/sources/:schemaName/:name', respond('sources'));
  // #36: raw bytes, not the JSON envelope.
  router.get('/api/view/source-file/:sha256', async (ctx: RouteContext) => {
    const out = await handleSourceFileRequest(
      { method: ctx.method, params: ctx.params, headers: ctx.req.headers },
      options
    );
    ctx.res.writeHead(out.status, out.headers);
    ctx.res.end(ctx.method === 'HEAD' ? undefined : out.body);
  });
  router.get('/api/view/quotes', respond('quotes'));
  router.get('/api/view/quotes/:name', respond('quote'));
  router.get('/api/view/orders', respond('orders'));
  router.get('/api/view/order/:name', respond('order'));
  router.get('/api/view/price-lists', respond('price-lists'));
  router.get('/api/view/price-lists/:name', respond('price-list'));
  router.get('/api/view/units', respond('units'));
  router.get('/api/view/leads', respond('leads'));
  router.get('/api/view/leads/:name', respond('lead'));
  router.get('/api/view/recurring', respond('recurring'));
  router.get('/api/view/pricing-rules', respond('pricing-rules'));
  router.get('/api/view/coupon-codes', respond('coupon-codes'));
  router.get('/api/view/loyalty-programs', respond('loyalty-programs'));
  router.get('/api/view/customer-loyalty/:party', respond('customer-loyalty'));
}
