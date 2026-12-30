/**
 * The navigation's sections and their pages (was in NavBar.vue). #71 (ui
 * r94, the left sidebar): the sidebar from 1024 px and the Menu's panel
 * below it list the same links: Home and Approvals on top, then the
 * sections in three groups (NAV_GROUPS). ROUTE_TITLES names every page for
 * the browser tab (S4-1).
 */
import { computed, onUnmounted, ref, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isNamedApprover, isOwnerSignIn, session, t } from './session';
import { isUs } from './donors';
import { isIndia } from './gst';
import { OWNER_PAGES, pageMayOpen, viewerMayOpen } from './credentials';
import { nonOwnerSettingsQuery } from './deviceSettings';
import type { LocationQuery } from 'vue-router';
import { keepsRestrictions } from './restrictions';
import { isAssociation } from './association';
import { isVietnam } from './vatReturn';
import { isSingapore } from './sgGst';
import { isHousehold } from './household';
import { isLandlord } from './landlord';
import { isCooperative } from './cooperative';
import { typesFor } from './typeHistory';
import { isSoleProprietor } from './scheduleC';
import { isCCorporation } from './form1120';
import { isSCorporation } from './form1120s';
import { isPartnership } from './form1065';
import { wasFoundation } from './foundation';
import type { IconName } from '../components/ui/types';

/** #71 (task 71): which side of the books a page is on. */
export type Side = 'sales' | 'purchase';

export interface Link {
  /** A path, with a query when the page has one for its side. */
  to: string;
  key: string;
  exact?: boolean;
  /**
   * #71 (task 71): the link is this side's only. Orders are one page for
   * both sides (?side=purchase); an order's own page says its side
   * (pageSide). Unsaid, a page is on the sales side.
   */
  side?: Side;
  /** Other pages that belong to this link (a lead's page to Contacts). */
  also?: string[];
  /** r40 (#24): shown only for an India company (the GST register). */
  india?: boolean;
  /** issue 109: shown only for a Vietnamese company (the VAT return). */
  vietnam?: boolean;
  /** issue 111: shown only when the books are in a currency other than VND. */
  foreignBooks?: boolean;
  /** issue 120 SG7: shown only for a Singapore company (the GST F5 return). */
  singapore?: boolean;
  /** #91 (task 91b): shown only for a US company (Donors). */
  us?: boolean;
  /** #90: shown only for a company on the US nonprofit pack. */
  pack?: boolean;
  /** ui r186 (issue 104 P6): only for a homeowners' or condo association. */
  association?: boolean;
  /** issue 112: shown only for a household business (hộ kinh doanh). */
  household?: boolean;
  /** issue 139 (task hh5): shown only for an individual landlord. */
  landlord?: boolean;
  /** issue 116 (task vn12): shown only for a micro-enterprise. */
  micro?: boolean;
  /** task k113 (issue 113 C7): shown only for a cooperative (hợp tác xã). */
  cooperative?: boolean;
  /**
   * task 112b, ui r149 (issue 116, 112b follow-up 8): Statutory forms, not
   * shown for a household business (no form is its own) unless an earlier
   * type of the company had Circular 133's statements (lib/typeHistory). A
   * micro-enterprise has its own B01-DNSN and B02-DNSN there.
   */
  formsOfType?: boolean;
  /**
   * ui r148a (Product/UX 112b S2): not shown for a household business,
   * which doesn't file corporate income tax (the CIT pages).
   */
  notHousehold?: boolean;
  /** issue 99: shown only for a US sole proprietor (Schedule C). */
  soleProprietor?: boolean;
  /** ui r159: a US C corporation only (Form 1120). */
  cCorporation?: boolean;
  /** ui r161: a US S corporation only (Form 1120-S). */
  sCorporation?: boolean;
  /** ui r162: a US partnership only (Form 1065). */
  partnership?: boolean;
  /** issue 105 piece 105-7: a private foundation only. */
  foundation?: boolean;
  /** #65: the approver's only (a cashier never sees it). */
  approverOnly?: boolean;
  /**
   * G3 S6 (D3): on a section's own page (Reports, Lists), the heading the
   * link is listed under (SECTION_PARTS), and its one line (a locale key).
   */
  part?: string;
  about?: string;
}
export interface Group extends Link {
  children?: Link[];
  /** G3 S6 (D1): the section's icon, beside its name in the menu. */
  icon?: IconName;
  /**
   * G3 S6 (D3): the section opens a page of its own (SectionPage) that
   * lists its pages, so the menu shows the section alone: no pages under
   * it, and the section is the current item on each of them.
   */
  page?: boolean;
}

/**
 * ui r149: whether Statutory forms has a form for this company: not for a
 * household business, unless an earlier type had DNN forms.
 * Task u126 (issue 126): only a country with forms of its own (regional/
 * forms: Vietnam, India; the United States' Form 990 lines for a company on
 * the nonprofit pack). A country not known yet: offered, as before.
 */
export function formsOffered(): boolean {
  const country = session.companyView?.country;
  if (country && !isVietnam(country) && !isIndia(country)) {
    return isUs(country) && keepsRestrictions(session.companyView);
  }
  // issue 139 (task hh5): nor for an individual landlord (no form is its own).
  if (!isHousehold(session.companyView) && !isLandlord(session.companyView))
    return true;
  return typesFor(session.company?.id)?.dnnForms === true;
}

const REPORTS: Link[] = [
  // issue 112: a household business's own page, first among its reports.
  {
    to: '/household',
    key: 'nav.household',
    household: true,
    part: 'statements',
    about: 'nav.about.household',
  },
  // issue 139 (task hh5, Product/UX hh5 ask 1 Q1): a landlord's own page,
  // in the household's place.
  {
    to: '/landlord',
    key: 'nav.landlord',
    landlord: true,
    part: 'statements',
    about: 'nav.about.landlord',
  },
  {
    to: '/tb',
    key: 'nav.trialBalance',
    part: 'ledgers',
    about: 'nav.about.trialBalance',
  },
  {
    to: '/pl',
    key: 'nav.profitAndLoss',
    part: 'statements',
    about: 'nav.about.profitAndLoss',
  },
  {
    to: '/bs',
    key: 'nav.balanceSheet',
    part: 'statements',
    about: 'nav.about.balanceSheet',
  },
  // r15: #28 and #29.
  {
    to: '/cf',
    key: 'nav.cashFlow',
    part: 'statements',
    about: 'nav.about.cashFlow',
  },
  {
    to: '/equity',
    key: 'nav.changesInEquity',
    part: 'statements',
    about: 'nav.about.changesInEquity',
  },
  {
    to: '/gl',
    key: 'nav.generalLedger',
    part: 'ledgers',
    about: 'nav.about.generalLedger',
  },
  // r15: #32, #27, the country's own forms.
  // task 112b: not for a household (no form is its own; its books are on
  // its page), unless an earlier type had DNN forms (ui r149).
  {
    to: '/forms',
    key: 'nav.statutoryForms',
    formsOfType: true,
    part: 'tax',
    about: 'nav.about.statutoryForms',
  },
  { to: '/vat', key: 'nav.vat', part: 'tax', about: 'nav.about.vat' },
  // issue 116 (task vn12): VAT and CIT on revenue (tax groups 1 to 3).
  {
    to: '/revenue-tax',
    key: 'nav.revenueTax',
    micro: true,
    part: 'tax',
    about: 'nav.about.revenueTax',
  },
  {
    to: '/cooperative-revenue-tax',
    key: 'nav.cooperativeRevenueTax',
    cooperative: true,
    part: 'tax',
    about: 'nav.about.cooperativeRevenueTax',
  },
  // issue 109 (ui r141): the VAT return 01/GTGT, for a Vietnamese company only.
  {
    to: '/vat-return',
    key: 'nav.vatReturn',
    vietnam: true,
    part: 'tax',
    about: 'nav.about.vatReturn',
  },
  // issue 287: purchases whose VAT isn't where the VAT method puts it.
  {
    to: '/purchase-vat',
    key: 'nav.purchaseVat',
    vietnam: true,
    part: 'tax',
    about: 'nav.about.purchaseVat',
  },
  // issue 109 (task vn11): the contractor tax return 01/NTNN, by month.
  {
    to: '/contractor-return',
    key: 'nav.contractorReturn',
    vietnam: true,
    part: 'tax',
    about: 'nav.about.contractorReturn',
  },
  // issue 111 (task vn11): foreign contractors and their terms.
  {
    to: '/contractor-tax',
    key: 'nav.contractorTax',
    vietnam: true,
    part: 'tax',
    about: 'nav.about.contractorTax',
  },
  // issue 120 SG7: the GST F5 return, for a Singapore company only.
  {
    to: '/gst-f5-return',
    key: 'nav.gstF5',
    singapore: true,
    part: 'tax',
    about: 'nav.about.gstF5',
  },
  // issue 109 part 2 (ui r143): the PIT return and CIT by quarter, Vietnam only.
  {
    to: '/pit-return',
    key: 'nav.pitReturn',
    vietnam: true,
    part: 'tax',
    about: 'nav.about.pitReturn',
  },
  {
    to: '/cit-quarters',
    key: 'nav.citQuarters',
    vietnam: true,
    notHousehold: true,
    part: 'tax',
    about: 'nav.about.citQuarters',
  },
  // issue 109 part 3 (ui r144): the CIT return 03/TNDN, Vietnam only.
  {
    to: '/cit-return',
    key: 'nav.citReturn',
    vietnam: true,
    notHousehold: true,
    part: 'tax',
    about: 'nav.about.citReturn',
  },
  // issue 111 (task vn11): related parties, for the CIT return's cap.
  {
    to: '/related-parties',
    key: 'nav.relatedParties',
    vietnam: true,
    notHousehold: true,
    part: 'tax',
    about: 'nav.about.relatedParties',
  },
  // issue 111 (task vn11): VND rates, for a Vietnamese company keeping its
  // books in another currency.
  {
    to: '/vnd-rates',
    key: 'nav.vndRates',
    vietnam: true,
    foreignBooks: true,
    part: 'tax',
    about: 'nav.about.vndRates',
  },
  // task 108b (issue 108): TT133's accounting books, Vietnam only.
  {
    to: '/books',
    key: 'nav.accountingBooks',
    vietnam: true,
    part: 'ledgers',
    about: 'nav.about.accountingBooks',
  },
  // issue 99 (task 99): Schedule C, for a US sole proprietor only.
  {
    to: '/schedule-c',
    key: 'nav.scheduleC',
    soleProprietor: true,
    part: 'tax',
    about: 'nav.about.scheduleC',
  },
  // issue 102 (ui r159): Form 1120, for a US C corporation only.
  {
    to: '/form-1120',
    key: 'nav.form1120',
    cCorporation: true,
    part: 'tax',
    about: 'nav.about.form1120',
  },
  // issue 101 (ui r161): Form 1120-S, for a US S corporation only.
  {
    to: '/form-1120-s',
    key: 'nav.form1120s',
    sCorporation: true,
    part: 'tax',
    about: 'nav.about.form1120s',
  },
  // issue 100 P5 (ui r162): Form 1065, for a US partnership only.
  {
    to: '/form-1065',
    key: 'nav.form1065',
    partnership: true,
    part: 'tax',
    about: 'nav.about.form1065',
  },
  // r40 (#24): India's GST register, for an India company only.
  {
    to: '/gst',
    key: 'nav.gst',
    india: true,
    part: 'tax',
    about: 'nav.about.gst',
  },
  // #43: budgets against actuals.
  {
    to: '/budgets',
    key: 'nav.budgets',
    exact: true,
    part: 'planning',
    about: 'nav.about.budgets',
  },
  // #93: projects (events) compared across years.
  {
    to: '/budgets/projects',
    key: 'nav.projectComparison',
    part: 'planning',
    about: 'nav.about.projectComparison',
  },
  // #91: donors, acknowledgment letters and the quid pro quo check.
  // g3 v8 S4 (lead 12-12, task w1215b): a US nonprofit's or private
  // foundation's (the nonprofit pack), as Donor restrictions; not a C corp's.
  {
    to: '/donors',
    key: 'nav.donors',
    us: true,
    pack: true,
    part: 'giving',
    about: 'nav.about.donors',
  },
  // issue 103 round 4 (task 103p): US payroll taxes, a preview.
  {
    to: '/payroll-taxes',
    key: 'nav.payrollTaxes',
    us: true,
    part: 'tax',
    about: 'nav.about.payrollTaxes',
  },
  // task n99 (issue 172 follow-ups): Forms 1099, what each supplier marked as
  // needing one was paid; the owner marks them there. Not a viewer's.
  {
    to: '/form-1099',
    key: 'nav.form1099',
    us: true,
    part: 'tax',
    about: 'nav.about.form1099',
  },
  // #90: donor restrictions, for a company on the US nonprofit pack only.
  {
    to: '/restrictions',
    key: 'nav.restrictions',
    pack: true,
    part: 'giving',
    about: 'nav.about.restrictions',
  },
  // issue 105 piece 105-7: a private foundation's year.
  {
    to: '/foundation',
    key: 'nav.foundation',
    us: true,
    foundation: true,
    part: 'giving',
    about: 'nav.about.foundation',
  },
];
// #71 (task 71, the sections round): quotes, orders and a new invoice,
// by side (#47's orders are one page for both, by ?side=). Customers and
// suppliers have no list of their own yet: contacts stay in Lists.
const SALES: Link[] = [
  { to: '/quotes', key: 'nav.quotes' },
  { to: '/orders', key: 'nav.orders', side: 'sales' },
  { to: '/new/sales-invoice', key: 'draft.sales.title' },
  // issue 114 (task 114p): e-invoices, for a Vietnamese company only.
  { to: '/einvoices', key: 'nav.einvoices', vietnam: true },
];
const PURCHASES: Link[] = [
  { to: '/orders?side=purchase', key: 'nav.orders', side: 'purchase' },
  { to: '/new/purchase-invoice', key: 'draft.purchase.title' },
  // issue 403: customs declarations, their entries, slips and returns.
  { to: '/customs', key: 'nav.customs', vietnam: true },
];
const LISTS: Link[] = [
  {
    to: '/prices',
    key: 'nav.prices',
    part: 'selling',
    about: 'nav.about.prices',
  },
  // r20: #15 pricing rules and coupons, #16 loyalty.
  {
    to: '/pricing',
    key: 'nav.pricing',
    part: 'selling',
    about: 'nav.about.pricing',
  },
  {
    to: '/loyalty',
    key: 'nav.loyalty',
    part: 'selling',
    about: 'nav.about.loyalty',
  },
  // r15: #8, #10 and #13 (r20: a lead's own page).
  {
    to: '/tax-templates',
    key: 'nav.taxTemplates',
    part: 'accounts',
    about: 'nav.about.taxTemplates',
  },
  {
    to: '/contacts',
    key: 'nav.contacts',
    also: ['/leads'],
    part: 'people',
    about: 'nav.about.contacts',
  },
  // r28: settings and masters that name a group account.
  {
    to: '/group-accounts',
    key: 'nav.groupRefs',
    part: 'accounts',
    about: 'nav.about.groupRefs',
  },
  // #42 P4: cost centres and projects (read-only).
  {
    to: '/dimensions',
    key: 'nav.dimensions',
    part: 'accounts',
    about: 'nav.about.dimensions',
  },
  // Issue 236 round 3: who to call this week, and why (a customer's page
  // from there).
  {
    to: '/collections',
    key: 'nav.collections',
    part: 'people',
    about: 'nav.about.collections',
  },
  // r30 (#45): what is overdue, by party (a party's statement from there).
  {
    to: '/overdue',
    key: 'nav.overdue',
    also: ['/statement'],
    part: 'people',
    about: 'nav.about.overdue',
  },
  // task set5 (issue 147, Settings audit §3 item 7): an S corporation's
  // shareholders and a partnership's partners, each register on its page
  // (Settings keeps a summary row with Open), under its type's heading
  // (Product/UX set5 Q1, as The association and The cooperative).
  {
    to: '/shareholders',
    key: 'nav.shareholders',
    sCorporation: true,
    part: 'sCorporation',
    about: 'nav.about.shareholders',
  },
  {
    to: '/partners',
    key: 'nav.partners',
    partnership: true,
    part: 'partnership',
    about: 'nav.about.partners',
  },
  // ui r186 (issue 104 P6): an association's units and their owners.
  {
    to: '/units',
    key: 'nav.units',
    association: true,
    part: 'association',
    about: 'nav.about.units',
  },
  // task u104 (issue 104 P6; Product/UX PRODUCTUX-1 Q1): after its units.
  {
    to: '/assessments',
    key: 'nav.assessments',
    association: true,
    part: 'association',
    about: 'nav.about.assessments',
  },
  {
    to: '/delinquent-units',
    key: 'nav.delinquent',
    association: true,
    part: 'association',
    about: 'nav.about.delinquent',
  },
  // task k113 (issue 113 C7; Product/UX Q4): a cooperative's members and
  // its business with members, together under Lists.
  {
    to: '/members',
    key: 'nav.coopMembers',
    cooperative: true,
    part: 'cooperative',
    about: 'nav.about.coopMembers',
  },
  {
    to: '/member-business',
    key: 'nav.memberBusiness',
    cooperative: true,
    part: 'cooperative',
    about: 'nav.about.memberBusiness',
  },
  // task d113 (issue 113 C7 part 2; Product/UX PRODUCTUX-1 Q1): the year's
  // income distribution, after business with members.
  {
    to: '/income-distribution',
    key: 'nav.incomeDistribution',
    cooperative: true,
    part: 'cooperative',
    about: 'nav.about.incomeDistribution',
  },
  // r34 (#22): the CSV mappings and what was imported with them.
  {
    to: '/csv-imports',
    key: 'nav.csvImports',
    part: 'imports',
    about: 'nav.about.csvImports',
  },
];
// r20: the month's closing, and what it posts each month: depreciation of
// the fixed assets (#37) and the prepaid and deferred schedules (#38).
const MONTH_END: Link[] = [
  { to: '/month-end', key: 'nav.closing' },
  // Issue 237 round 3 (Product/UX 237 r3 Q2): reviewing a period's control
  // findings is part of closing it.
  { to: '/control-findings', key: 'nav.controlFindings' },
  { to: '/assets', key: 'nav.assets' },
  { to: '/schedules', key: 'nav.schedules' },
];
// r22 (#18): the stock balance, its ledger and its tie to the accounts.
const STOCK: Link[] = [
  { to: '/stock/balance', key: 'nav.stockBalance' },
  { to: '/stock/ledger', key: 'nav.stockLedger' },
  { to: '/stock/tie', key: 'nav.stockTie' },
  // r27 (#20): where a batch or serial number is.
  { to: '/stock/trace', key: 'nav.stockTrace' },
  // r28: goods received, not yet invoiced (3389), tied to the account.
  { to: '/stock/received-not-billed', key: 'nav.rnb' },
];
// #21: the till, its closing and its sessions (the till page itself is
// exact: its closing and sessions are pages of their own).
const TILL: Link[] = [
  { to: '/till', key: 'nav.tillSell', exact: true },
  { to: '/till/close', key: 'nav.tillClose' },
  { to: '/till/sessions', key: 'nav.tillSessions' },
  // #65: the company's cashiers and their sign-ins.
  { to: '/till/cashiers', key: 'nav.tillCashiers', approverOnly: true },
  // ui r157 (issue 74): card takings waiting on the clearing account.
  { to: '/card-clearing', key: 'nav.cardClearing', approverOnly: true },
];
export const GROUPS: Group[] = [
  { to: '/', key: 'nav.home', exact: true, icon: 'house' },
  { to: '/approvals', key: 'nav.approvals', icon: 'seal-check' },
  // #71 v2 (S4 2): a sales or purchase document's own page opens its
  // section (its pages under it, none current).
  {
    to: '/quotes',
    key: 'nav.sales',
    icon: 'receipt',
    children: SALES,
    also: ['/doc/SalesInvoice', '/doc/SalesQuote', '/doc/SalesOrder'],
  },
  {
    to: '/orders?side=purchase',
    key: 'nav.purchases',
    icon: 'shopping-cart',
    children: PURCHASES,
    also: ['/doc/PurchaseInvoice', '/doc/PurchaseOrder'],
  },
  // G3 S6 (D3): Reports and Lists open a page that lists their pages.
  {
    to: '/reports',
    key: 'nav.reports',
    icon: 'chart-bar',
    children: REPORTS,
    page: true,
  },
  { to: '/bank', key: 'nav.bank', icon: 'bank' },
  {
    to: '/stock/balance',
    key: 'nav.stock',
    icon: 'package',
    children: STOCK,
  },
  { to: '/till', key: 'nav.till', icon: 'cash-register', children: TILL },
  {
    to: '/lists',
    key: 'nav.lists',
    icon: 'address-book',
    children: LISTS,
    page: true,
  },
  { to: '/activity', key: 'nav.activity', icon: 'robot' },
  // #35: where the Human closes the month; r20: with its registers.
  {
    to: '/month-end',
    key: 'nav.monthEnd',
    icon: 'calendar-check',
    children: MONTH_END,
  },
  // #11: Require a second approver, and its action log.
  { to: '/settings', key: 'nav.settings', icon: 'gear' },
  // #46: the company you're in; every company and New company for the owner.
  { to: '/companies', key: 'nav.companies', icon: 'buildings' },
];

/**
 * Task vn12 piece 7 (issues 112, 116): whether this sign-in gets the
 * owner's menu, without a chart of accounts: a household business's, an
 * individual landlord's or a micro-enterprise's owner, and their named
 * approvers (the lead's decision). A viewer, often the accountant, keeps
 * the full menu. It says what is offered, never what may be opened.
 */
export const hasOwnerMenu = (): boolean =>
  session.role === 'approver' &&
  (isHousehold(session.companyView) ||
    isLandlord(session.companyView) ||
    session.companyView?.organizationType === 'micro');

/** Pages of Lists, Month end and Stock an owner keeps where they were. */
const OWNER_KEEPS: ReadonlySet<string> = new Set([
  '/prices',
  '/pricing',
  '/loyalty',
  '/tax-templates',
  '/contacts',
  '/csv-imports',
  '/month-end',
  '/control-findings',
  '/assets',
  '/stock/balance',
  '/stock/ledger',
  '/stock/trace',
]);
/** The accountant's page's heading and line for a page moved to it. */
const ACCOUNTANT_PLACE: Record<string, Pick<Link, 'part' | 'about'>> = {
  '/group-accounts': { part: 'ledgers' },
  '/dimensions': { part: 'planning' },
  // Issue 236 round 3: the customers' Overdue, one link from Collections.
  '/overdue': { part: 'ledgers' },
  '/schedules': { part: 'planning', about: 'nav.about.schedules' },
  '/stock/tie': { part: 'ledgers', about: 'nav.about.stockTie' },
  '/stock/received-not-billed': { part: 'ledgers', about: 'nav.about.rnb' },
};
/** One page for both sides, as orders: customers', then suppliers'. */
const OVERDUE = LISTS.find((l) => l.to === '/overdue')!;
/**
 * Issue 236 round 3 (Product/UX Q1): the owner's one entry for "who owes
 * me", in the customers' Overdue place under Sales; Overdue stays under
 * Purchases, on the accountant's page and one link away from it.
 */
const COLLECTIONS = LISTS.find((l) => l.to === '/collections')!;

/**
 * The owner's sections. Their own page is in the menu itself, Collections
 * under Sales, Overdue under Purchases, and every page not placed here is on the
 * accountant's page (Reports' address), so a page added to a section
 * later is never left out.
 */
function ownerGroups(): Group[] {
  const micro = session.companyView?.organizationType === 'micro';
  const cooperative = isCooperative(session.companyView);
  const report = (to: string) => REPORTS.find((l) => l.to === to)!;
  const books = micro ? ['/books', '/forms'].map(report) : [];
  // A household's books (S2c-HKD and the rest) and its staff's PIT return
  // sit under its own page, which holds its taxes: no Tax section, which
  // would open a form a household without staff doesn't file (Product/UX).
  // A landlord's are the accountant's.
  const underOwn = isHousehold(session.companyView)
    ? ['/books', '/pit-return'].map(report)
    : [];
  const taxes = micro
    ? [
        '/vat-return',
        '/revenue-tax',
        '/cit-quarters',
        '/cit-return',
        '/pit-return',
      ].map(report)
    : cooperative
    ? ['/cooperative-revenue-tax', '/cit-return'].map(report)
    : [];
  const own = REPORTS.filter((l) => l.household || l.landlord);
  const placed = new Set([
    ...books,
    ...underOwn,
    ...taxes,
    ...own,
    COLLECTIONS,
  ]);
  const kept = (links: Link[]) => links.filter((l) => OWNER_KEEPS.has(l.to));
  const accountant = [...REPORTS, ...LISTS, ...MONTH_END, ...STOCK]
    .filter((l) => !placed.has(l) && !OWNER_KEEPS.has(l.to))
    .map((l) => ({ ...l, ...ACCOUNTANT_PLACE[l.to] }));
  const out: Group[] = GROUPS.flatMap((g): Group[] => {
    if (g.key === 'nav.sales')
      return [
        { ...g, children: [...SALES, { ...COLLECTIONS, side: 'sales' }] },
      ];
    if (g.key === 'nav.purchases')
      return [
        {
          ...g,
          children: [
            ...PURCHASES,
            { ...OVERDUE, to: '/overdue?side=payable', side: 'purchase' },
          ],
        },
      ];
    if (g.key === 'nav.stock')
      return [
        {
          ...g,
          children: kept(STOCK).map((l) =>
            l.key === 'nav.stockLedger'
              ? { ...l, key: 'nav.stockLedger.owner' }
              : l
          ),
        },
      ];
    if (g.key === 'nav.lists') return [{ ...g, children: kept(LISTS) }];
    if (g.key === 'nav.monthEnd') return [{ ...g, children: kept(MONTH_END) }];
    if (g.key === 'nav.reports')
      return [
        {
          ...g,
          key: 'nav.accountant',
          icon: 'user-circle',
          children: accountant,
        },
      ];
    return [g];
  });
  const mine = own.filter((l) =>
    l.landlord
      ? isLandlord(session.companyView)
      : isHousehold(session.companyView)
  );
  out.push(
    ...mine.map(
      (l): Group => ({
        to: l.to,
        key: l.key,
        icon: 'file-text',
        ...(underOwn.length ? { children: [l, ...underOwn] } : {}),
      })
    )
  );
  if (books.length)
    out.push({
      to: books[0].to,
      key: 'nav.books',
      icon: 'file-text',
      children: books,
    });
  if (taxes.length)
    out.push({
      to: taxes[0].to,
      key: 'nav.tax',
      icon: 'coins',
      children: taxes,
    });
  return out;
}

/**
 * #71 (ui r94): the sidebar's groups, by section key, in order. Home and
 * Approvals sit above them (NAV_TOP). Task 71: Sales and Purchases lead
 * Trading, with quotes and orders under them.
 */
export const NAV_TOP = ['nav.home', 'nav.approvals'];
export const NAV_GROUPS: { key: string; sections: string[] }[] = [
  {
    key: 'nav.group.trading',
    sections: [
      'nav.sales',
      'nav.purchases',
      'nav.till',
      'nav.bank',
      'nav.stock',
    ],
  },
  { key: 'nav.group.books', sections: ['nav.reports', 'nav.monthEnd'] },
  {
    key: 'nav.group.manage',
    sections: ['nav.lists', 'nav.activity', 'nav.settings', 'nav.companies'],
  },
];

/** Task vn12 piece 7: the same groups for an owner's menu. */
export const OWNER_NAV_GROUPS: typeof NAV_GROUPS = NAV_GROUPS.map((g) =>
  g.key === 'nav.group.books'
    ? {
        key: 'nav.group.booksTax',
        sections: [
          'nav.household',
          'nav.landlord',
          'nav.books',
          'nav.tax',
          'nav.monthEnd',
          'nav.accountant',
        ],
      }
    : g
);

/**
 * G3 S6 (D3): a section page's headings, in order, each with the links
 * whose `part` it is (Link.part). A heading with no link for this company
 * or sign-in isn't shown.
 */
export const SECTION_PARTS: Record<string, { key: string; title: string }[]> = {
  'nav.reports': [
    { key: 'statements', title: 'nav.part.statements' },
    { key: 'ledgers', title: 'nav.part.ledgers' },
    { key: 'tax', title: 'nav.part.tax' },
    { key: 'planning', title: 'nav.part.planning' },
    { key: 'giving', title: 'nav.part.giving' },
  ],
  // Task vn12 piece 7: the accountant's page of an owner's menu.
  'nav.accountant': [
    { key: 'statements', title: 'nav.part.statements' },
    { key: 'ledgers', title: 'nav.part.ledgers' },
    { key: 'tax', title: 'nav.part.tax' },
    { key: 'planning', title: 'nav.part.planning' },
  ],
  'nav.lists': [
    { key: 'people', title: 'nav.part.people' },
    { key: 'selling', title: 'nav.part.selling' },
    { key: 'accounts', title: 'nav.part.accounts' },
    { key: 'association', title: 'nav.part.association' },
    { key: 'cooperative', title: 'nav.part.cooperative' },
    { key: 'sCorporation', title: 'nav.part.sCorporation' },
    { key: 'partnership', title: 'nav.part.partnership' },
    { key: 'imports', title: 'nav.part.imports' },
  ],
};

/**
 * #71 (task 71): the side of the page shown, when its address doesn't say
 * it (an order's own page, once read). Set with usePageSide.
 */
export const pageSide = ref<Side | null>(null);

/**
 * A page that knows its side (an order) tells the navigation, which opens
 * Sales or Purchases by it; unset again when the page goes.
 */
export function usePageSide(get: () => Side | null) {
  watchEffect(() => {
    pageSide.value = get();
  });
  onUnmounted(() => {
    pageSide.value = null;
  });
}

/** A link's path, without its query. */
const pathOf = (to: string) => to.split('?')[0];

/**
 * Which section and page the route is in, for the bar and the Menu alike.
 * A cashier sees only the till (#65); the GST register only for an India
 * company (r40).
 */
export function useNav() {
  const route = useRoute();
  const router = useRouter();
  /**
   * #95: whether this sign-in opens a link's page: a viewer only the pages
   * it reads (lib/credentials VIEWER_PAGES), a named approver anything but
   * the owner's own pages; anyone else, every page. Issue 247: this is the
   * link rule (lib/credentials linkMayOpen): a link to Settings is into its
   * company rows, the owner's; the menu's Settings item is by pageMayOpen.
   */
  const mayOpen = (to: string) => {
    if (session.role !== 'viewer' && !isNamedApprover()) return true;
    const name = String(router.resolve(to).name ?? '');
    return session.role === 'viewer'
      ? viewerMayOpen(name)
      : !OWNER_PAGES.has(name);
  };
  const pageOpens = (to: string) => {
    const r = router.resolve(to);
    return pageMayOpen(
      session.role,
      isNamedApprover(),
      String(r.name ?? ''),
      r.path
    );
  };
  const under = (to: string) =>
    route.path === to || route.path.startsWith(`${to}/`);
  /**
   * The address's side (?side=purchase; Overdue's suppliers: payable), else
   * the page's, else sales.
   */
  const side = computed<Side>(() =>
    route.query.side === 'purchase' || route.query.side === 'payable'
      ? 'purchase'
      : pageSide.value ?? 'sales'
  );
  const within = (l: Link) =>
    ((l.exact ? route.path === pathOf(l.to) : under(pathOf(l.to))) ||
      (l.also ?? []).some(under)) &&
    (!l.side || l.side === side.value);
  const groups = computed(() => {
    const all = hasOwnerMenu() ? ownerGroups() : GROUPS;
    if (session.role === 'cashier')
      return GROUPS.filter((g) => g.to === '/till');
    if (session.role !== 'viewer' && !isNamedApprover()) return all;
    // #95: the sections with a page this sign-in opens, each opening on
    // its first such page when its own isn't one (a viewer's Lists:
    // Cost centres and projects).
    return all.flatMap((g): Group[] => {
      // Issue 247: a section's own page by the page rule (pageMayOpen:
      // Settings is every sign-in's, This device); links into pages, by
      // mayOpen (a company row in Settings stays the owner's).
      if (!g.children) return pageOpens(g.to) ? [g] : [];
      const kids = g.children.filter((l) => mayOpen(l.to));
      if (!kids.length) return [];
      return [mayOpen(g.to) ? g : { ...g, to: kids[0].to }];
    });
  });
  /**
   * The group the current page belongs to, if any: one of its pages, else
   * (#71 v2) a page of its own kind (a sales invoice's page: Sales).
   */
  const openGroup = computed(
    () =>
      groups.value.find((g) => g.children?.some(within)) ??
      groups.value.find((g) => g.children && (g.also ?? []).some(under)) ??
      null
  );
  /** A group's links for this company (the GST register: India only). */
  const shown = (links: Link[]) =>
    links.filter(
      (l) =>
        (!l.india || isIndia(session.companyView?.country)) &&
        (!l.us || isUs(session.companyView?.country)) &&
        (!l.vietnam || isVietnam(session.companyView?.country)) &&
        (!l.singapore || isSingapore(session.companyView?.country)) &&
        (!l.foreignBooks ||
          (!!session.companyView?.currency &&
            session.companyView.currency !== 'VND')) &&
        (!l.soleProprietor || isSoleProprietor(session.companyView)) &&
        (!l.cCorporation || isCCorporation(session.companyView)) &&
        (!l.sCorporation || isSCorporation(session.companyView)) &&
        (!l.partnership || isPartnership(session.companyView)) &&
        (!l.foundation ||
          wasFoundation(session.companyView, typesFor(session.company?.id))) &&
        (!l.pack || keepsRestrictions(session.companyView)) &&
        (!l.association || isAssociation(session.companyView)) &&
        (!l.household || isHousehold(session.companyView)) &&
        (!l.landlord || isLandlord(session.companyView)) &&
        (!l.micro || session.companyView?.organizationType === 'micro') &&
        (!l.cooperative || isCooperative(session.companyView)) &&
        (!l.formsOfType || formsOffered()) &&
        // issue 139: a landlord files no CIT either.
        (!l.notHousehold ||
          (!isHousehold(session.companyView) &&
            !isLandlord(session.companyView))) &&
        (!l.approverOnly || session.role !== 'cashier') &&
        mayOpen(l.to)
    );
  // G3 S6: a section with its own page is current there and on its pages.
  const active = (g: Group) =>
    g.children
      ? openGroup.value === g || (!!g.page && within(g))
      : g.exact
      ? route.path === g.to
      : within(g);
  /**
   * G3 S6: how a section's menu item is current (aria-current): `page` on
   * its own page, `true` on one of the pages a section with a page of its
   * own lists (Reports on the trial balance), else not. A section whose
   * pages show under it is open, not current: one of its pages is.
   */
  const current = (g: Group): 'page' | 'true' | undefined => {
    if (!active(g)) return undefined;
    if (!g.children) return 'page';
    if (!g.page) return undefined;
    return route.path === pathOf(g.to) ? 'page' : 'true';
  };
  /** Home and Approvals, as far as this person sees them. */
  const top = computed(() =>
    groups.value.filter((g) => NAV_TOP.includes(g.key))
  );
  /** The groups with the sections this person sees (a cashier: Trading). */
  const sectionGroups = computed(() =>
    (hasOwnerMenu() ? OWNER_NAV_GROUPS : NAV_GROUPS)
      .map((ng) => ({
        key: ng.key,
        sections: ng.sections
          .map((k) => groups.value.find((g) => g.key === k))
          .filter((g): g is Group => g !== undefined),
      }))
      .filter((ng) => ng.sections.length > 0)
  );
  return {
    groups,
    openGroup,
    shown,
    within,
    active,
    current,
    top,
    sectionGroups,
  };
}

/**
 * Task vn12 piece 7: a report's link back: to Reports, or in an owner's
 * menu to the section the page now sits in, by its name; none on the page
 * its section opens on (the menu has it). Given the page's own path.
 */
export function backFrom(path: string): { to: string; label: string } | null {
  if (!hasOwnerMenu()) return { to: '/reports', label: t('nav.reports') };
  const g = ownerGroups().find((x) =>
    (x.children ?? [x]).some((l) => pathOf(l.to) === path)
  );
  const at = g ?? { to: '/reports', key: 'nav.accountant' };
  return pathOf(at.to) === path ? null : { to: at.to, label: t(at.key) };
}

/** Pages whose name in the tab is another in an owner's menu. */
const OWNER_TITLES: Record<string, string> = {
  // Reports' address is the accountant's page.
  reports: 'nav.accountant',
  'stock-ledger': 'stock.ledger.title.owner',
};
/** A page's name for the tab. */
export const routeTitleKey = (name: string): string | undefined =>
  (hasOwnerMenu() && OWNER_TITLES[name]) || ROUTE_TITLES[name];

/**
 * S4-1: each page's name for the browser tab ("Page · Company · Pacioli"),
 * by route name. A page that shows one document or approval names it
 * itself (usePageTitle), over this.
 */
export const ROUTE_TITLES: Record<string, string> = {
  signin: 'signin.title',
  'setup-company': 'setup.title',
  home: 'nav.home',
  device: 'device.title',
  reports: 'nav.reports',
  lists: 'nav.lists',
  list: 'list.title',
  'new-journal-entry': 'draft.title.journalEntry',
  'new-sales-invoice': 'draft.sales.title',
  'new-purchase-invoice': 'draft.purchase.title',
  'new-payment': 'payForm.title',
  settings: 'settings.title',
  credentials: 'credentials.title',
  // Issue 414 U3: the owner's tap on an approver's first sign-in.
  'confirm-approver': 'confirmPerson.title',
  'approval-rules': 'rules.title',
  passkeys: 'passkeys.title',
  'books-check': 'booksCheck.title',
  asking: 'asking.title',
  companies: 'nav.companies',
  detail: 'list.title',
  'trial-balance': 'tb.title',
  'profit-and-loss': 'pl.title',
  'balance-sheet': 'bs.title',
  'general-ledger': 'gl.title',
  ledger: 'ledger.title',
  document: 'page.document',
  bank: 'bank.title',
  vat: 'vat.title',
  'vat-return': 'vatReturn.title',
  'purchase-vat': 'purchaseVat.title',
  customs: 'customs.title',
  'customs-declaration': 'customs.title',
  'gst-f5-return': 'gstF5.title',
  // issue 120 (task inf0, lic): the owner confirms older invoices' UEN.
  'invoicenow-confirm': 'invoiceNowConfirm.title',
  'party-gst': 'partyGst.title',
  'pit-return': 'pitReturn.title',
  'cit-quarters': 'citQuarters.title',
  household: 'household.title',
  'household-methods': 'methods.title',
  'revenue-tax': 'revenueTax.title',
  'cooperative-revenue-tax': 'coopRevenue.title',
  landlord: 'landlord.title',
  'member-business': 'mb.title',
  'income-distribution': 'dist.title',
  'cit-return': 'citReturn.title',
  'payroll-taxes': 'payrollTaxes.title',
  'form-1099': 'form1099.title',
  'contractor-tax': 'fctTerms.title',
  'contractor-return': 'fctReturn.title',
  'related-parties': 'related.title',
  'related-year': 'relYear.title',
  'vnd-rates': 'rates.title',
  einvoices: 'einv.title',
  einvoice: 'einv.title',
  'schedule-c': 'scheduleC.title',
  'form-1120': 'f1120.title',
  'form-1120-s': 'f1120s.title',
  'form-1065': 'f1065.title',
  activity: 'activity.title',
  'agent-key': 'agentKey.title',
  'cash-flow': 'cf.title',
  why: 'nav.why',
  'changes-in-equity': 'ce.title',
  'statutory-forms': 'forms.title',
  'accounting-books': 'books.title',
  'tax-templates': 'tax.title',
  contacts: 'contacts.title',
  'party-statement': 'statement.title',
  collections: 'collections.title',
  'collections-party': 'collections.title',
  overdue: 'overdue.title',
  donors: 'donors.title',
  restrictions: 'restrictions.title',
  foundation: 'foundation.title',
  units: 'propUnits.title',
  'unit-ledger': 'propUnits.title',
  assessments: 'assess.title',
  'delinquent-units': 'delinq.title',
  'coop-members': 'coop.members.title',
  shareholders: 'sCorp.shareholders.title',
  partners: 'partners.title',
  'month-end': 'close.title',
  'control-findings': 'controlFindings.page.title',
  'changed-invoices': 'changedInvoices.title',
  'recurring-open': 'recurringOpen.title',
  'note-totals': 'noteTotals.title',
  'open-amounts': 'openAmounts.title',
  'fixed-assets': 'assets.title',
  schedules: 'schedules.title',
  loyalty: 'loyalty.title',
  'customer-loyalty': 'loyalty.title',
  pricing: 'pricing.title',
  lead: 'contacts.title',
  'stock-balance': 'stock.balance.title',
  'stock-ledger': 'stock.ledger.title',
  'stock-tie': 'stock.tie.title',
  'stock-trace': 'stock.trace.title',
  'received-not-billed': 'rnb.title',
  'group-accounts': 'groupRefs.title',
  dimensions: 'nav.dimensions',
  quotes: 'quotes.title',
  quote: 'quotes.heading',
  orders: 'nav.orders',
  order: 'nav.orders',
  prices: 'prices.title',
  'price-list': 'prices.title',
  till: 'till.title',
  'till-close': 'nav.tillClose',
  'till-sessions': 'nav.tillSessions',
  'till-session': 'nav.tillSessions',
  'till-cashiers': 'nav.tillCashiers',
  'card-clearing': 'cardClearing.title',
  'csv-imports': 'csvImports.title',
  budgets: 'nav.budgets',
  'project-comparison': 'nav.projectComparison',
  'gst-register': 'gst.title',
};

/**
 * #71 (lead ui r95): the frame is full width and each page's content has a
 * width of its own, left-aligned (no centred column): `full` for the wide
 * reports, the lists and the till; 72, 56 or 48 rem otherwise. Set per route
 * on the content (App.vue `data-width`); tables are as wide as their columns.
 */
export type PageWidth = 'full' | '72' | '56' | '48';

/**
 * Product/UX U1 review S3 6 (lead r103): sign-in and creating the company
 * stand alone, centred at their own width, not at the frame's left.
 */
export const PAGE_CENTRED: ReadonlySet<string> = new Set([
  'signin',
  'setup-company',
]);
export const PAGE_WIDTHS: Record<string, PageWidth> = {
  // Full: many columns, or the till's item buttons.
  'profit-and-loss': 'full',
  'balance-sheet': 'full',
  'cash-flow': 'full',
  // Issue 239 round 4: the drivers table, with Volume and Price.
  why: 'full',
  'changes-in-equity': 'full',
  'general-ledger': 'full',
  ledger: 'full',
  // task u104 (Product/UX PRODUCTUX-1 Q2): nine columns.
  'delinquent-units': 'full',
  // task d113 (Product/UX Q3): four money columns with their basis.
  'income-distribution': 'full',
  'stock-ledger': 'full',
  vat: 'full',
  'gst-f5-return': 'full',
  'schedule-c': '72',
  'form-1120': '72',
  'form-1120-s': '72',
  // Task vn11 (Product/UX 15 S3-1): the PIT page holds the year's annex
  // 05-1, eight columns; at 48 rem it scrolled at every desktop width.
  // One width for both returns, so the page never jumps.
  'pit-return': '72',
  'form-1065': '72',
  'gst-register': 'full',
  'statutory-forms': 'full',
  'accounting-books': 'full',
  budgets: 'full',
  'project-comparison': 'full',
  // Task ga2 (Product/UX ga2 S3-3): quotes and orders are 72 rem, not
  // full: their tables are about 350 px, and full width only stretched
  // their intro lines.
  quotes: '72',
  orders: '72',
  till: 'full',
  // 72 rem: review and decide (with its decision panel), Home, the other
  // reports and lists.
  detail: '72',
  home: '72',
  // Issue 360: what waits, at the approval pages' own address.
  device: '72',
  // G3 S6: a section's page of links.
  reports: '72',
  lists: '72',
  bank: '72',
  activity: '72',
  'trial-balance': '72',
  contacts: '72',
  'party-statement': '72',
  collections: '72',
  'collections-party': '72',
  overdue: '72',
  // Task ga4 (Product/UX ask 4 Q1): the quarter's 941 and the year's 940
  // the same width; at full, AppShell's statement rule made the quarter
  // 48 rem and the year 64.
  'payroll-taxes': '72',
  'form-1099': '72',
  'contractor-tax': '72',
  'related-parties': '72',
  'related-year': '72',
  'vnd-rates': '72',
  donors: '72',
  restrictions: '72',
  foundation: '72',
  units: '72',
  'unit-ledger': '72',
  assessments: '72',
  'coop-members': '72',
  shareholders: '72',
  partners: '72',
  'stock-balance': '72',
  'stock-trace': '72',
  'received-not-billed': '72',
  'group-accounts': '72',
  dimensions: '72',
  'csv-imports': '72',
  einvoices: '72',
  household: '72',
  'household-methods': '72',
  'revenue-tax': '72',
  'cooperative-revenue-tax': '72',
  landlord: '72',
  prices: '72',
  pricing: '72',
  loyalty: '72',
  'fixed-assets': '72',
  schedules: '72',
  'tax-templates': '72',
  'till-close': '72',
  'till-sessions': '72',
  'till-session': '72',
  // lead r113 (Product/UX S4-4): Companies' table (each company's workspace,
  // its refusals and its buttons) at 48 rem wrapped a flag to 7 lines.
  companies: '72',
  // Approvals: 72 rem until #70's slimmer list lands (Product/UX U1 review
  // S2 2, lead r103); then 56.
  list: '72',
  // Task ga1 (G3 area 1, issue 131): the Document template, 72 rem, so
  // History sits beside the document from 960 px of content.
  document: '72',
  einvoice: '72',
  order: '72',
  quote: '72',
  // 56 rem: one record.
  'price-list': '56',
  // Task ga2 (G3 area 2, issue 144): a lead's page moves to the Document
  // template's 72 rem.
  lead: '72',
  'customer-loyalty': '56',
  // 48 rem: forms, settings, month end.
  // Task ga4 (G3 area 3 part 2, issue 150; lead's OK Q3): the VN tax
  // returns are 48 rem: AppShell's statement rule made them 48 once their
  // return showed and 64 before, so the page jumped when it arrived.
  // Task ga6 (Product/UX ga6 Q6): a three-column statement.
  'member-business': '48',
  'vat-return': '48',
  'purchase-vat': '72',
  customs: '72',
  'customs-declaration': '72',
  'contractor-return': '48',
  'cit-quarters': '48',
  'cit-return': '48',
  signin: '48',
  'setup-company': '48',
  'new-journal-entry': '48',
  'new-sales-invoice': '48',
  'new-purchase-invoice': '48',
  'new-payment': '48',
  // task inf0 (Product/UX lic sketch): one column, about 42 rem.
  'invoicenow-confirm': '48',
  'party-gst': '48',
  settings: '48',
  'month-end': '48',
  // Issue 237 round 3: a list of findings with their forms, as Month end.
  'control-findings': '48',
  // Issue 384: a list with one action, as it.
  'changed-invoices': '48',
  'recurring-open': '48',
  'note-totals': '48',
  'open-amounts': '48',
  // Task ga7 (Product/UX ga7 Q4): the stock tie is a statement, 48 rem.
  'stock-tie': '48',
  'till-cashiers': '72',
  // ui r157 (issue 74): a summary, a short table and the payout form.
  'card-clearing': '56',
  // #95: the sign-ins list (name, kind, made, state) and its reads.
  credentials: '72',
  'confirm-approver': '48',
  // Issue 359: rules in words, and a form.
  'approval-rules': '56',
  passkeys: '56',
  'books-check': '56',
  // Issue 310: a short list, and a form.
  asking: '56',
  'agent-key': '48',
};

/**
 * task set5 (issue 147): Settings' old addresses into the registers that
 * moved to Lists pages land there: the payroll codes (Form 1120-S's check,
 * the distribution checks) on Shareholders, the partners (Form 1065's "not
 * a recorded partner") on Partners. Null: Settings itself (router.ts).
 */
export function settingsMoved(
  focus: unknown
): { name: string; query: { focus: string } } | null {
  if (focus === 's-corp-codes')
    return { name: 'shareholders', query: { focus: 'codes' } };
  if (focus === 'partners')
    return { name: 'partners', query: { focus: 'record' } };
  return null;
}

/**
 * Issue 247 (task st247): the Settings route's guard. A sign-in that isn't
 * the owner's (a cashier, a named approver, a viewer) opens This device
 * only: an address with the company's tab or a row of it becomes
 * `?tab=device` before anything of the company is drawn. The owner's old
 * register addresses go to their pages, as before (settingsMoved).
 */
export function settingsEntry(
  query: LocationQuery,
  owner: boolean = isOwnerSignIn()
): true | { name: string; query: Record<string, string> } {
  if (!owner) {
    const q = nonOwnerSettingsQuery(query);
    return q ? { name: 'settings', query: q } : true;
  }
  return settingsMoved(query.focus) ?? true;
}
