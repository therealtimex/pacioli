/**
 * Hash routes (#/…), so the server only ever serves `/` and `/assets/…`.
 * Without a token every route but sign-in redirects to sign-in, and no page
 * that shows approvals or the books is rendered.
 */
import { createRouter, createWebHashHistory } from 'vue-router';
import { keepPlace } from './lib/keepPlace';
import { isNamedApprover, session } from './lib/session';
import { mainRefused, setupNeeded } from './lib/setupGate';
import { nextBlocked } from './lib/credentials';
import { staysHere } from './lib/device';
import { guard } from './lib/routeGuard';
import { settingsEntry } from './lib/nav';
import ApprovalRules from './pages/ApprovalRules.vue';
import BooksCheck from './pages/BooksCheck.vue';
import Asking from './pages/Asking.vue';
import Passkeys from './pages/Passkeys.vue';
import ConfirmApprover from './pages/ConfirmApprover.vue';
import Credentials from './pages/Credentials.vue';
import TillCashiers from './pages/TillCashiers.vue';
import Activity from './pages/Activity.vue';
import AgentKey from './pages/AgentKey.vue';
import ApprovalList from './pages/ApprovalList.vue';
import Device from './pages/Device.vue';
import NewInvoice from './pages/NewInvoice.vue';
import NewJournalEntry from './pages/NewJournalEntry.vue';
import NewPayment from './pages/NewPayment.vue';
import Settings from './pages/Settings.vue';
import Companies from './pages/Companies.vue';
import Bank from './pages/Bank.vue';
import CardClearing from './pages/CardClearing.vue';
import Detail from './pages/Detail.vue';
import DocumentPage from './pages/DocumentPage.vue';
import Home from './pages/Home.vue';
import Reports from './pages/Reports.vue';
import Lists from './pages/Lists.vue';
import Ledger from './pages/Ledger.vue';
import SignIn from './pages/SignIn.vue';
import TrialBalance from './pages/TrialBalance.vue';
import ProfitAndLoss from './pages/ProfitAndLoss.vue';
import BalanceSheet from './pages/BalanceSheet.vue';
import GeneralLedger from './pages/GeneralLedger.vue';
import Vat from './pages/Vat.vue';
import PurchaseVat from './pages/PurchaseVat.vue';
import CustomsImports from './pages/CustomsImports.vue';
import CustomsImportDetail from './pages/CustomsImportDetail.vue';
import VatReturn from './pages/VatReturn.vue';
import GstF5Return from './pages/GstF5Return.vue';
import InvoiceNowConfirm from './pages/InvoiceNowConfirm.vue';
import { confirmRouteProps } from './lib/invoiceNowConfirm';
import PartyGstCorrection from './pages/PartyGstCorrection.vue';
import { gstRouteProps } from './lib/partyGstCorrection';
import PitReturn from './pages/PitReturn.vue';
import CitQuarters from './pages/CitQuarters.vue';
import CitReturn from './pages/CitReturn.vue';
import PayrollTaxes from './pages/PayrollTaxes.vue';
import Form1099 from './pages/Form1099.vue';
import ContractorReturn from './pages/ContractorReturn.vue';
import ContractorTax from './pages/ContractorTax.vue';
import RelatedParties from './pages/RelatedParties.vue';
import RelatedYear from './pages/RelatedYear.vue';
import VndRates from './pages/VndRates.vue';
import EInvoices from './pages/EInvoices.vue';
import Household from './pages/Household.vue';
import HouseholdMethods from './pages/HouseholdMethods.vue';
import RevenueTax from './pages/RevenueTax.vue';
import CooperativeRevenueTax from './pages/CooperativeRevenueTax.vue';
import Landlord from './pages/Landlord.vue';
import MemberBusiness from './pages/MemberBusiness.vue';
import IncomeDistribution from './pages/IncomeDistribution.vue';
import CoopMembers from './pages/CoopMembers.vue';
import Shareholders from './pages/Shareholders.vue';
import Partners from './pages/Partners.vue';
import EInvoice from './pages/EInvoice.vue';
import ScheduleC from './pages/ScheduleC.vue';
import Form1120 from './pages/Form1120.vue';
import Form1120S from './pages/Form1120S.vue';
import Form1065 from './pages/Form1065.vue';
import MonthEnd from './pages/MonthEnd.vue';
import ChangedInvoices from './pages/ChangedInvoices.vue';
import RecurringOpen from './pages/RecurringOpen.vue';
import NoteTotals from './pages/NoteTotals.vue';
import OpenAmounts from './pages/OpenAmounts.vue';
import ControlFindings from './pages/ControlFindings.vue';
import FixedAssets from './pages/FixedAssets.vue';
import Schedules from './pages/Schedules.vue';
import Loyalty from './pages/Loyalty.vue';
import CustomerLoyalty from './pages/CustomerLoyalty.vue';
import Pricing from './pages/Pricing.vue';
import LeadDetail from './pages/LeadDetail.vue';
import StockBalance from './pages/StockBalance.vue';
import StockLedger from './pages/StockLedger.vue';
import StockTie from './pages/StockTie.vue';
import StockTrace from './pages/StockTrace.vue';
import ReceivedNotBilled from './pages/ReceivedNotBilled.vue';
import GroupAccounts from './pages/GroupAccounts.vue';
import Dimensions from './pages/Dimensions.vue';
import PartyStatement from './pages/PartyStatement.vue';
import Overdue from './pages/Overdue.vue';
import Collections from './pages/Collections.vue';
import CollectionsParty from './pages/CollectionsParty.vue';
import Donors from './pages/Donors.vue';
import DonorRestrictions from './pages/DonorRestrictions.vue';
import Foundation from './pages/Foundation.vue';
import Units from './pages/Units.vue';
import UnitLedger from './pages/UnitLedger.vue';
import Assessments from './pages/Assessments.vue';
import DelinquentUnits from './pages/DelinquentUnits.vue';
import Quotes from './pages/Quotes.vue';
import QuoteDetail from './pages/QuoteDetail.vue';
import Orders from './pages/Orders.vue';
import OrderDetail from './pages/OrderDetail.vue';
import PricesUnits from './pages/PricesUnits.vue';
import PriceListDetail from './pages/PriceListDetail.vue';
import CashFlow from './pages/CashFlow.vue';
import Why from './pages/Why.vue';
import ChangesInEquity from './pages/ChangesInEquity.vue';
import StatutoryForms from './pages/StatutoryForms.vue';
import AccountingBooks from './pages/AccountingBooks.vue';
import TaxTemplates from './pages/TaxTemplates.vue';
import Contacts from './pages/Contacts.vue';
import SetupCompany from './pages/SetupCompany.vue';
import CsvImports from './pages/CsvImports.vue';
import Budgets from './pages/Budgets.vue';
import ProjectComparison from './pages/ProjectComparison.vue';
import GstRegister from './pages/GstRegister.vue';
/** #21: the till's pages, their own chunk, loaded on first use. */
const tillPages = () => import('./pages/tillPages');

// Task gp3 item 3: Back and Forward return to the place on the page, once
// it has loaded (lib/keepPlace); a new visit doesn't scroll, as before.
const place = keepPlace();
export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: place,
  routes: [
    { path: '/signin', name: 'signin', component: SignIn },
    // #25: the company, created once, while the server has none.
    { path: '/setup-company', name: 'setup-company', component: SetupCompany },
    { path: '/', name: 'home', component: Home },
    { path: '/approvals', name: 'list', component: ApprovalList },
    // Issue 360: a person's own device, at the approval listener's address.
    { path: '/device', name: 'device', component: Device },
    // G3 S6 (D3): Reports and Lists, each a page of links to its pages.
    { path: '/reports', name: 'reports', component: Reports },
    { path: '/lists', name: 'lists', component: Lists },
    // #11: a person drafts a journal entry or an invoice, and may approve
    // it themselves (recorded as self-approved).
    {
      path: '/new/journal-entry',
      name: 'new-journal-entry',
      component: NewJournalEntry,
    },
    {
      path: '/new/sales-invoice',
      name: 'new-sales-invoice',
      component: NewInvoice,
      props: { side: 'sales' },
    },
    {
      path: '/new/purchase-invoice',
      name: 'new-purchase-invoice',
      component: NewInvoice,
      props: { side: 'purchase' },
    },
    // Issue 253: money received or paid on one invoice, from its page.
    {
      path: '/new/payment/:schemaName/:name',
      name: 'new-payment',
      component: NewPayment,
      props: true,
    },
    // #11: "Require a second approver" and its action log.
    {
      path: '/settings',
      name: 'settings',
      component: Settings,
      // task set5: an old address into a register that has its page now.
      // Issue 247: a sign-in not the owner's opens This device only.
      beforeEnter: (to) => settingsEntry(to.query),
    },
    // #46: this installation's companies; New company for the owner.
    { path: '/companies', name: 'companies', component: Companies },
    { path: '/a/:id', name: 'detail', component: Detail, props: true },
    // Read-only views (WP5).
    { path: '/tb', name: 'trial-balance', component: TrialBalance },
    // #2, #3, #4: the financial statements.
    { path: '/pl', name: 'profit-and-loss', component: ProfitAndLoss },
    { path: '/bs', name: 'balance-sheet', component: BalanceSheet },
    { path: '/gl', name: 'general-ledger', component: GeneralLedger },
    { path: '/ledger', name: 'ledger', component: Ledger },
    {
      path: '/doc/:schemaName/:name',
      name: 'document',
      component: DocumentPage,
      props: true,
    },
    { path: '/bank', name: 'bank', component: Bank },
    // ui r157 (issue 74): card takings waiting for the processor's payout.
    {
      path: '/card-clearing',
      name: 'card-clearing',
      component: CardClearing,
    },
    { path: '/vat', name: 'vat', component: Vat },
    // issue 109 (ui r141): Vietnam's VAT return 01/GTGT, a preview.
    { path: '/vat-return', name: 'vat-return', component: VatReturn },
    // issue 287: purchases whose VAT isn't where the VAT method puts it.
    { path: '/purchase-vat', name: 'purchase-vat', component: PurchaseVat },
    // issue 403: customs declarations, by number.
    { path: '/customs', name: 'customs', component: CustomsImports },
    {
      path: '/customs/:name',
      name: 'customs-declaration',
      component: CustomsImportDetail,
      props: true,
    },
    // issue 120 SG7: Singapore's GST F5 return, a preview.
    { path: '/gst-f5-return', name: 'gst-f5-return', component: GstF5Return },
    // issue 120 (task inf0, lic): the owner confirms older invoices' UEN,
    // one party at a time (?party=); the owner's only (OWNER_PAGES).
    {
      path: '/invoicenow/confirm',
      name: 'invoicenow-confirm',
      component: InvoiceNowConfirm,
      props: confirmRouteProps,
    },
    // Issue 120 (task gn1): the owner corrects or removes a customer's GST
    // registration number, one party at a time (?party=); the owner's only.
    {
      path: '/party-gst',
      name: 'party-gst',
      component: PartyGstCorrection,
      props: gstRouteProps,
    },
    // issue 109 part 2 (ui r143): the PIT return 05/KK-TNCN and provisional
    // CIT by quarter, previews.
    { path: '/pit-return', name: 'pit-return', component: PitReturn },
    { path: '/cit-quarters', name: 'cit-quarters', component: CitQuarters },
    // issue 112: a household business's page (hộ kinh doanh).
    { path: '/household', name: 'household', component: Household },
    // issue 112 (task vn12): its income tax by each method, side by side.
    {
      path: '/household-methods',
      name: 'household-methods',
      component: HouseholdMethods,
    },
    // issue 116 (task vn12): a micro-enterprise's VAT and CIT on revenue.
    { path: '/revenue-tax', name: 'revenue-tax', component: RevenueTax },
    {
      path: '/cooperative-revenue-tax',
      name: 'cooperative-revenue-tax',
      component: CooperativeRevenueTax,
    },
    // issue 139 (task hh5): an individual landlord's page (cho thuê nhà).
    { path: '/landlord', name: 'landlord', component: Landlord },
    // task k113 (issue 113 C7): a cooperative's business with members.
    {
      path: '/member-business',
      name: 'member-business',
      component: MemberBusiness,
    },
    // task d113 (issue 113 C7 part 2): its year's income distribution.
    {
      path: '/income-distribution',
      name: 'income-distribution',
      component: IncomeDistribution,
    },
    // issue 109 part 3 (ui r144): the CIT return 03/TNDN, a preview.
    { path: '/cit-return', name: 'cit-return', component: CitReturn },
    // issue 103 round 4 (task 103p): US payroll taxes, a preview.
    { path: '/payroll-taxes', name: 'payroll-taxes', component: PayrollTaxes },
    // task n99 (issue 172 follow-ups): Forms 1099, a US company's.
    { path: '/form-1099', name: 'form-1099', component: Form1099 },
    // issue 109 (task vn11): the contractor tax return 01/NTNN, by month.
    {
      path: '/contractor-return',
      name: 'contractor-return',
      component: ContractorReturn,
    },
    // issue 111 (task vn11): a Vietnamese company's foreign contractors.
    {
      path: '/contractor-tax',
      name: 'contractor-tax',
      component: ContractorTax,
    },
    // issue 111 (task vn11): who is related to a Vietnamese company.
    {
      path: '/related-parties',
      name: 'related-parties',
      component: RelatedParties,
    },
    // and the year's transactions with them, opened from there and from the
    // CIT return.
    {
      path: '/related-parties/year',
      name: 'related-year',
      component: RelatedYear,
    },
    // issue 111 (task vn11): documents' VND rates, for books in another currency.
    { path: '/vnd-rates', name: 'vnd-rates', component: VndRates },
    // issue 114 (task 114p): Vietnam's e-invoices, and one invoice's.
    { path: '/einvoices', name: 'einvoices', component: EInvoices },
    {
      path: '/einvoices/:invoice',
      name: 'einvoice',
      component: EInvoice,
      props: true,
    },
    { path: '/schedule-c', name: 'schedule-c', component: ScheduleC },
    // issue 102 (ui r159): Form 1120, a C corporation's preview.
    { path: '/form-1120', name: 'form-1120', component: Form1120 },
    // issue 101 (ui r161): Form 1120-S, an S corporation's preview.
    { path: '/form-1120-s', name: 'form-1120-s', component: Form1120S },
    // issue 100 P5 (ui r162): Form 1065, a US partnership's.
    { path: '/form-1065', name: 'form-1065', component: Form1065 },
    { path: '/activity', name: 'activity', component: Activity },
    // #68: connect your agent: its key, shown on purpose, and where it goes.
    { path: '/agent-key', name: 'agent-key', component: AgentKey },
    // r15, read-only: #28, #29, #32/#27, #8, #10/#13.
    { path: '/cf', name: 'cash-flow', component: CashFlow },
    // Issue 239 round 4: why a figure changed (from a statement's figure).
    { path: '/why', name: 'why', component: Why },
    { path: '/equity', name: 'changes-in-equity', component: ChangesInEquity },
    { path: '/forms', name: 'statutory-forms', component: StatutoryForms },
    // task 108b (issue 108): TT133's accounting books (Vietnam).
    { path: '/books', name: 'accounting-books', component: AccountingBooks },
    { path: '/tax-templates', name: 'tax-templates', component: TaxTemplates },
    { path: '/contacts', name: 'contacts', component: Contacts },
    // r30 (#45): a party's statement; what is overdue.
    { path: '/statement', name: 'party-statement', component: PartyStatement },
    { path: '/overdue', name: 'overdue', component: Overdue },
    // Issue 236 round 3: who to call this week, and how one customer pays.
    { path: '/collections', name: 'collections', component: Collections },
    {
      path: '/collections/:party',
      name: 'collections-party',
      component: CollectionsParty,
    },
    // #91: donors and their acknowledgment letters.
    { path: '/donors', name: 'donors', component: Donors },
    // #90: donor restrictions, their balances and a release (a draft).
    {
      path: '/restrictions',
      name: 'restrictions',
      component: DonorRestrictions,
    },
    // issue 105 piece 105-7: a private foundation's year.
    { path: '/foundation', name: 'foundation', component: Foundation },
    // ui r186 (issue 104 P6): an association's units, and a unit's ledger.
    { path: '/units', name: 'units', component: Units },
    { path: '/units/:unit', name: 'unit-ledger', component: UnitLedger },
    // task k113 (Product/UX S2-1): a cooperative's members register.
    { path: '/members', name: 'coop-members', component: CoopMembers },
    // task set5 (issue 147): the S corporation's and partnership's registers.
    { path: '/shareholders', name: 'shareholders', component: Shareholders },
    { path: '/partners', name: 'partners', component: Partners },
    // task u104 (issue 104 P6): its assessment schedules and delinquent units.
    { path: '/assessments', name: 'assessments', component: Assessments },
    {
      path: '/delinquent-units',
      name: 'delinquent-units',
      component: DelinquentUnits,
    },
    // #35: the pre-close check, closing and reopening the books.
    { path: '/month-end', name: 'month-end', component: MonthEnd },
    // Issue 237 round 3: a period's control findings, its answers and
    // sign-offs (under Month end in the menu, Product/UX 237 r3 Q2).
    {
      path: '/control-findings',
      name: 'control-findings',
      component: ControlFindings,
    },
    // Issue 384: posted invoices whose lines an earlier version changed.
    {
      path: '/changed-invoices',
      name: 'changed-invoices',
      component: ChangedInvoices,
    },
    // Issue 308: recurring periods that nobody billed or booked.
    {
      path: '/recurring-open',
      name: 'recurring-open',
      component: RecurringOpen,
    },
    // Issue 413: notes from Frappe Books with a wrong total.
    { path: '/note-totals', name: 'note-totals', component: NoteTotals },
    { path: '/open-amounts', name: 'open-amounts', component: OpenAmounts },
    // r20: #37 and #38.
    { path: '/assets', name: 'fixed-assets', component: FixedAssets },
    { path: '/schedules', name: 'schedules', component: Schedules },
    // r20: #16, #15 and #13.
    { path: '/loyalty', name: 'loyalty', component: Loyalty },
    {
      path: '/loyalty/customer/:party',
      name: 'customer-loyalty',
      component: CustomerLoyalty,
      props: true,
    },
    { path: '/pricing', name: 'pricing', component: Pricing },
    { path: '/leads/:name', name: 'lead', component: LeadDetail, props: true },
    // r22: #18.
    { path: '/stock/balance', name: 'stock-balance', component: StockBalance },
    { path: '/stock/ledger', name: 'stock-ledger', component: StockLedger },
    { path: '/stock/tie', name: 'stock-tie', component: StockTie },
    { path: '/stock/trace', name: 'stock-trace', component: StockTrace },
    // r28 (agent-dev r55): goods received not yet invoiced; accounts on groups.
    {
      path: '/stock/received-not-billed',
      name: 'received-not-billed',
      component: ReceivedNotBilled,
    },
    {
      path: '/group-accounts',
      name: 'group-accounts',
      component: GroupAccounts,
    },
    // #42 P4: cost centres (a tree) and projects, read-only.
    { path: '/dimensions', name: 'dimensions', component: Dimensions },
    // v0.3, read-only: #12 quotes, #14 price lists, #17 units.
    { path: '/quotes', name: 'quotes', component: Quotes },
    {
      path: '/quotes/:name',
      name: 'quote',
      component: QuoteDetail,
      props: true,
    },
    // #47: sales and purchase orders, read-only (an order never posts).
    { path: '/orders', name: 'orders', component: Orders },
    {
      path: '/orders/:name',
      name: 'order',
      component: OrderDetail,
      props: true,
    },
    { path: '/prices', name: 'prices', component: PricesUnits },
    {
      path: '/prices/:name',
      name: 'price-list',
      component: PriceListDetail,
      props: true,
    },
    // #21 point of sale (lib/till.ts), lazy: tillPages.ts.
    {
      path: '/till',
      name: 'till',
      component: () => tillPages().then((m) => m.Till),
    },
    {
      path: '/till/close',
      name: 'till-close',
      component: () => tillPages().then((m) => m.TillClose),
    },
    {
      path: '/till/sessions',
      name: 'till-sessions',
      component: () => tillPages().then((m) => m.TillSessions),
    },
    {
      path: '/till/sessions/:name',
      name: 'till-session',
      component: () => tillPages().then((m) => m.TillSession),
      props: true,
    },
    // #65, issue 414: the Users page, at its cashiers (the owner only).
    { path: '/till/cashiers', name: 'till-cashiers', component: TillCashiers },
    // #95: named approvers and viewers (the owner only), from Settings.
    {
      path: '/settings/sign-ins',
      name: 'credentials',
      component: Credentials,
    },
    // Issue 414 U3: the owner's tap on an approver's first sign-in.
    {
      path: '/settings/users/:id/confirm',
      name: 'confirm-approver',
      component: ConfirmApprover,
      props: true,
    },
    // Issue 359: who has to approve what (the owner only), from Settings.
    {
      path: '/settings/approval-rules',
      name: 'approval-rules',
      component: ApprovalRules,
    },
    // Issue 361: what another program changed (the owner only), as well.
    {
      path: '/settings/changes-outside',
      name: 'books-check',
      component: BooksCheck,
    },
    // Issue 360: the passkeys (the owner only), from Settings.
    { path: '/settings/passkeys', name: 'passkeys', component: Passkeys },
    // Issue 310: whom the agent may ask (the owner only), from Settings.
    { path: '/settings/asking', name: 'asking', component: Asking },
    // #22: the CSV mappings and imports (in Lists).
    { path: '/csv-imports', name: 'csv-imports', component: CsvImports },
    // #43: budgets against actuals (in Reports), read-only.
    { path: '/budgets', name: 'budgets', component: Budgets },
    // #93: projects compared (in Reports, from Budgets), read-only.
    {
      path: '/budgets/projects',
      name: 'project-comparison',
      component: ProjectComparison,
    },
    // r40 (#24): India's GST register (in Reports, India only).
    { path: '/gst', name: 'gst-register', component: GstRegister },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
});

// Task hm6 item 2: the link or button the owner leaves from, remembered
// before the page changes, so Back gives it focus again (lib/keepPlace).
// First of the guards: the next one waits on the server.
router.beforeEach((to, from) => place.leaving(to, from));

// #25, #65, #95, issues 234 and 387: where each page goes (lib/routeGuard).
router.beforeEach((to, from) => {
  const toName = String(to.name ?? '');
  // Issue 360: a person's own device has only its few pages.
  if (
    session.token &&
    staysHere(session.device, String(from.name ?? ''), toName)
  ) {
    session.blocked = 'device.notHere';
    return false;
  }
  const named = isNamedApprover();
  return guard(
    { name: toName, path: to.path, fullPath: to.fullPath },
    {
      setupNeeded,
      token: Boolean(session.token),
      role: session.role,
      named,
      device: session.device,
      company: session.company?.id ?? null,
      mainRefused,
    },
    // r139 (Product/UX S4 2): and says why, in one line, where it lands; the
    // line lasts for that page.
    () => {
      session.blocked = nextBlocked(
        session.role,
        named,
        toName,
        Boolean(to.redirectedFrom),
        session.blocked
      );
    }
  );
});
