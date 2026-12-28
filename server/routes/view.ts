/**
 * Read-only view API for the Human (see agent-tools/viewHttp.ts): GET only,
 * the approver token as Bearer, agent credentials refused.
 */
import {
  BODY_VIEWS,
  handlePartyStatementPdfRequest,
  handleSourceFileRequest,
  handleStatutoryFormPdfRequest,
  handleAccountingBookPdfRequest,
  handleViewRequest,
  TILL_VIEWS,
  ViewRoute,
} from '../../agent-tools/viewHttp';
import { BOOKS_MARK_HEADER, booksMark } from '../../agent-tools/booksMark';
import { fyoOrSetupRequired } from '../companySetup';
import { companyFyo } from '../companies';
import { RouteContext, Router, sendJson } from '../http';

// #25: while no company exists, say so (setupRequired), not just "not open".
const options = {
  getFyo: () => fyoOrSetupRequired(companyFyo),
};

function respond(route: ViewRoute) {
  return async (ctx: RouteContext) => {
    // Issue 284: as it is before the figures are read, never after.
    const open = TILL_VIEWS.includes(route) ? null : companyFyo();
    const mark = open && booksMark(open);
    const out = await handleViewRequest(
      {
        method: ctx.method,
        route,
        params: ctx.params,
        query: Object.fromEntries(ctx.query.entries()),
        headers: ctx.req.headers,
        path: ctx.path,
        body: ctx.body,
      },
      options
    );
    if (mark && out.status === 200)
      ctx.res.setHeader(BOOKS_MARK_HEADER, mark);
    sendJson(ctx.res, out.status, out.payload);
  };
}

/**
 * r129: every view in VIEW_ROUTES and its path. A Record over ViewRoute, so a
 * view added to VIEW_ROUTES without a path here is a type error, not a 404
 * (form-990-summary, sales-tax and 1099-totals were; the sweep in
 * server/tests/testViewRoutesServed.spec.ts pins it at runtime too).
 */
export const VIEW_PATHS: Readonly<Record<ViewRoute, string>> = {
  company: '/api/view/company',
  'trial-balance': '/api/view/trial-balance',
  ledger: '/api/view/ledger',
  'profit-and-loss': '/api/view/profit-and-loss',
  'balance-sheet': '/api/view/balance-sheet',
  'general-ledger': '/api/view/general-ledger',
  'period-close': '/api/view/period-close',
  'statutory-forms': '/api/view/statutory-forms',
  'statutory-form': '/api/view/statutory-form',
  // #108 part 3: the accounting books.
  'accounting-books': '/api/view/accounting-books',
  'accounting-book': '/api/view/accounting-book',
  // agent r191: the organization types in force since the books began.
  'organization-types': '/api/view/organization-types',
  // #112 part 1: a household business's page.
  household: '/api/view/household',
  'household-methods': '/api/view/household-methods',
  'micro-untaken': '/api/view/micro-untaken',
  'micro-size': '/api/view/micro-size',
  // Issue 293: Home's card.
  'pay-by-bank': '/api/view/pay-by-bank',
  // Issue 237 round 3: the findings page.
  'control-findings': '/api/view/control-findings',
  // Issue 309: comparisons with the old trial balance.
  'old-books': '/api/view/old-books',
  // #111 C2 (task vn11): a fiscal year's rates for its statements in VND.
  'vnd-statement-rates': '/api/view/vnd-statement-rates',
  'micro-revenue-tax': '/api/view/micro-revenue-tax',
  'cooperative-revenue-tax': '/api/view/cooperative-revenue-tax',
  // #139 (task hh5): a Vietnamese landlord's page.
  landlord: '/api/view/landlord',
  'cash-flow': '/api/view/cash-flow',
  // Issue 239 round 4: the cash bridge and the drivers page.
  'cash-bridge': '/api/view/cash-bridge',
  why: '/api/view/why',
  'changes-in-equity': '/api/view/changes-in-equity',
  'fixed-assets': '/api/view/fixed-assets',
  'fixed-asset-matches': '/api/view/fixed-asset-matches',
  allocations: '/api/view/allocations',
  document: '/api/view/document/:schemaName/:name',
  'stock-ledger': '/api/view/stock-ledger',
  'stock-balance': '/api/view/stock-balance',
  'stock-value-tie': '/api/view/stock-value-tie',
  // #91: donors and the acknowledgment check.
  donors: '/api/view/donors',
  'donor-check': '/api/view/donor-check',
  // #90: donor restrictions and what's left of each.
  'donor-restrictions': '/api/view/donor-restrictions',
  // core2 r182 (#104 P6): an association's reserve, per component.
  'reserve-components': '/api/view/reserve-components',
  // core r138 (#104 P6): an association's funds, units and a unit's ledger.
  funds: '/api/view/funds',
  'property-units': '/api/view/property-units',
  'unit-ledger': '/api/view/unit-ledger',
  'member-business': '/api/view/member-business',
  'coop-members': '/api/view/coop-members',
  'income-distribution': '/api/view/income-distribution',
  'assessment-schedules': '/api/view/assessment-schedules',
  'delinquent-units': '/api/view/delinquent-units',
  'party-statement': '/api/view/party-statement',
  overdue: '/api/view/overdue',
  collections: '/api/view/collections',
  'collections-party': '/api/view/collections-party',
  batch: '/api/view/batch',
  serial: '/api/view/serial',
  'item-batches': '/api/view/item-batches',
  'item-serials': '/api/view/item-serials',
  'group-account-references': '/api/view/group-account-references',
  'received-not-billed': '/api/view/received-not-billed',
  tills: '/api/view/tills',
  'till-sessions': '/api/view/till-sessions',
  'till-session': '/api/view/till-sessions/:name',
  'till-items': '/api/view/till-items',
  'till-return-source': '/api/view/till-return-source',
  'vat-invoices': '/api/view/vat-invoices',
  // #109 (lead r182 addendum): the VAT, PIT and CIT pages.
  'vat-return': '/api/view/vat-return',
  // Issue 403: a period's return as it was filed.
  'vat-filed': '/api/view/vat-filed',
  // Issue 287: purchases whose VAT isn't where the VAT method puts it.
  'purchase-vat': '/api/view/purchase-vat',
  customs: '/api/view/customs',
  'pit-return': '/api/view/pit-return',
  'cit-quarters': '/api/view/cit-quarters',
  'cit-return': '/api/view/cit-return',
  // #130 (task set2): its saved choices.
  'cit-return-choices': '/api/view/cit-return-choices',
  // #109 part 4 (task 109q).
  'pit-finalisation': '/api/view/pit-finalisation',
  'fct-return': '/api/view/fct-return',
  // #111 (task vn11).
  'foreign-contractors': '/api/view/foreign-contractors',
  'contractor-goods': '/api/view/contractor-goods',
  'related-parties': '/api/view/related-parties',
  'related-party-year': '/api/view/related-party-year',
  'vnd-rates': '/api/view/vnd-rates',
  einvoices: '/api/view/einvoices',
  'gst-register': '/api/view/gst-register',
  'gstr-1': '/api/view/gstr-1',
  // #120 SG7: Singapore's GST F5 return (preview).
  'gst-f5': '/api/view/gst-f5',
  // #235 round 4: how often VAT or GST is filed.
  'tax-filing': '/api/view/tax-filing',
  'invoicenow-older-identity': '/api/view/invoicenow-older-identity',
  // task gn1 (#120): the owner's correction of a party's GST number.
  'party-gst-correction': '/api/view/party-gst-correction',
  // r129 (milestone v0.4.7 S2-3): listed and implemented, but 404 until now.
  'sales-tax': '/api/view/sales-tax',
  '1099-totals': '/api/view/1099-totals',
  'form-990-summary': '/api/view/form-990-summary',
  'form-990pf-excise-tax': '/api/view/form-990pf-excise-tax',
  'investment-values': '/api/view/investment-values',
  'form-990pf-distribution': '/api/view/form-990pf-distribution',
  'form-990pf-summary': '/api/view/form-990pf-summary',
  grants: '/api/view/grants',
  'form-1120h-preview': '/api/view/form-1120h-preview',
  'schedule-c-summary': '/api/view/schedule-c-summary',
  // #177 (task us3): Schedule SE to date (preview).
  'schedule-se-preview': '/api/view/schedule-se-preview',
  'form-1120-summary': '/api/view/form-1120-summary',
  'form-1120s-summary': '/api/view/form-1120s-summary',
  'form-1065-summary': '/api/view/form-1065-summary',
  'payroll-liabilities': '/api/view/payroll-liabilities',
  'deposit-schedule': '/api/view/deposit-schedule',
  'form-941': '/api/view/form-941',
  // #103 (core r104).
  'form-940': '/api/view/form-940',
  'w2-totals': '/api/view/w2-totals',
  bank: '/api/view/bank',
  'bank-lines': '/api/view/bank/lines',
  // #74 (agent r203c).
  'card-clearing': '/api/view/card-clearing',
  'agent-actions': '/api/view/agent-actions',
  accounts: '/api/view/accounts',
  'number-series': '/api/view/number-series',
  'number-series-history': '/api/view/number-series-history',
  // task set3: Settings' read-only rows.
  settings: '/api/view/settings',
  // Issue 362: the backups and their room, for Settings.
  backups: '/api/view/backups',
  contacts: '/api/view/contacts',
  'tax-templates': '/api/view/tax-templates',
  'payroll-mappings': '/api/view/payroll-mappings',
  'csv-imports': '/api/view/csv-imports',
  budgets: '/api/view/budgets',
  'budget-variance': '/api/view/budget-variance',
  'project-comparison': '/api/view/project-comparison',
  'expense-claims': '/api/view/expense-claims',
  // #42 P4: the cost centres and projects (ui-dev's pickers and settings).
  dimensions: '/api/view/dimensions',
  print: '/api/view/print/:schemaName/:name',
  'till-receipt': '/api/view/till-receipt/:invoice',
  sources: '/api/view/sources/:schemaName/:name',
  'link-candidates': '/api/view/link-candidates/:schemaName',
  quotes: '/api/view/quotes',
  quote: '/api/view/quotes/:name',
  orders: '/api/view/orders',
  order: '/api/view/order/:name',
  'price-lists': '/api/view/price-lists',
  'price-list': '/api/view/price-lists/:name',
  units: '/api/view/units',
  leads: '/api/view/leads',
  lead: '/api/view/leads/:name',
  recurring: '/api/view/recurring',
  'recurring-open': '/api/view/recurring-open',
  'pricing-rules': '/api/view/pricing-rules',
  'coupon-codes': '/api/view/coupon-codes',
  'loyalty-programs': '/api/view/loyalty-programs',
  'customer-loyalty': '/api/view/customer-loyalty/:party',
  'foreign-sale-points': '/api/view/foreign-sale-points',
  'changed-invoices': '/api/view/changed-invoices',
  'books-check': '/api/view/books-check',
};

export function register(router: Router) {
  for (const [route, path] of Object.entries(VIEW_PATHS)) {
    router.get(path, respond(route as ViewRoute));
    // r183: a body view also takes POST (its GET answers USE_POST).
    if (BODY_VIEWS.includes(route as ViewRoute))
      router.post(path, respond(route as ViewRoute));
  }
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
  // #108: a statutory form as a PDF.
  router.get('/api/view/statutory-form.pdf', async (ctx: RouteContext) => {
    const out = await handleStatutoryFormPdfRequest(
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
  // #108 part 3: an accounting book as a PDF.
  router.get('/api/view/accounting-book.pdf', async (ctx: RouteContext) => {
    const out = await handleAccountingBookPdfRequest(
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
  // #36: raw bytes, not the JSON envelope.
  router.get('/api/view/source-file/:sha256', async (ctx: RouteContext) => {
    const out = await handleSourceFileRequest(
      { method: ctx.method, params: ctx.params, headers: ctx.req.headers },
      options
    );
    ctx.res.writeHead(out.status, out.headers);
    ctx.res.end(ctx.method === 'HEAD' ? undefined : out.body);
  });
}
