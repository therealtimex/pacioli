/**
 * Issue 360: a change that waits for a passkey, in words: what it is about,
 * and what it would record. A person signs it by these words, so nothing is
 * left to Pacioli's own names where there are better ones, and whatever isn't
 * said in words stays there to be read.
 */
import { approverActionWords } from './approverLog';
import { changedLineWords, type ChangedLine } from './changedInvoices';
import { companyLogWords } from './companyProfile';
import { typeWords } from './organizationType';
import { sgLogWords } from './sgIdentifiers';
import { thresholdWords, zoneState } from './settingsWords';

type Tr = (key: string, params?: Record<string, string | number>) => string;
type Detail = Record<string, unknown>;

/** Actions that Settings words with a row of its own: that row's title. */
const TITLES: Record<string, string> = {
  set_require_second_approver: 'settings.second.title',
  set_purchase_order_approval_above: 'settings.threshold.title',
  set_company_time_zone: 'settings.zone.title',
  set_organization_type: 'settings.orgType.title',
  set_micro_tax_group: 'settings.microGroup.title',
  set_sg_identifiers: 'passkeys.what.sgIdentifiers',
  set_company_tax_code: 'company.tax.label.default',
  set_company_contact: 'passkeys.what.contact',
};

/** What each member of the settings route is recorded as. */
export const RECORDED_AS: Record<string, string> = {
  requireSecondApprover: 'set_require_second_approver',
  purchaseOrderApprovalAbove: 'set_purchase_order_approval_above',
  approvalAddress: 'set_approval_address',
  timeZone: 'set_company_time_zone',
  ownerApproverName: 'set_owner_approver_name',
  agentDraftsFor: 'set_agent_drafts_for',
  organizationType: 'set_organization_type',
  companyTaxCode: 'set_company_tax_code',
  companyContact: 'set_company_contact',
  einvoice: 'set_einvoice_settings',
  microTaxGroup: 'set_micro_tax_group',
  vatMethod: 'set_vat_method',
  microBusinessKinds: 'set_micro_business_kinds',
  cooperativeRevenueChoice: 'set_cooperative_revenue_choice',
  householdTaxStatus: 'set_household_tax_status',
  householdTaxSetup: 'set_household_tax_setup',
  householdVatCut: 'set_household_vat_cut',
  landlordYear: 'set_landlord_year',
  annualFiling: 'set_annual_filing',
  citReturnChoices: 'set_cit_return_choices',
  fctChoices: 'set_fct_choices',
  fctDeclareByMonth: 'set_fct_declare_by_month',
  taxFilingFrequency: 'set_tax_filing_frequency',
  vatCutExtensions: 'set_vat_cut_extensions',
  tellOwner: 'set_tell_owner',
  vatCarLimit: 'set_vat_car_limit',
  vatFiled: 'set_vat_filed',
  vatAnswered: 'answer_vat_filed',
  vatLines: 'set_vat_lines',
  // Or take_back_vat_account_numbers: its own words say which.
  vatNumbers: 'give_vat_account_numbers',
  fctTaxForPayment: 'set_fct_tax_for_payment',
  goodsPricedApart: 'set_fct_goods_priced_apart',
  foreignContractorTerms: 'set_party_foreign_contractor',
  relatedParty: 'set_related_party',
  vndRates: 'record_vnd_rates',
  vndStatementRates: 'set_vnd_statement_rates',
  cooperativeCharter: 'set_cooperative_charter',
  withdrawCooperativeCharter: 'withdraw_cooperative_charter',
  cooperativeMember: 'record_cooperative_member',
  withdrawCooperativeMember: 'withdraw_cooperative_member',
  distributionEntry: 'name_distribution_entry',
  withdrawDistributionEntry: 'withdraw_distribution_entry',
  cooperativePurposes: 'mark_cooperative_purposes',
  withdrawCooperativePurpose: 'withdraw_cooperative_purpose',
  memberAgreement: 'record_member_agreement',
  noMemberAgreement: 'record_no_member_agreement',
  withdrawMemberAgreement: 'withdraw_member_agreement',
  cooperativeYear: 'state_cooperative_year',
  withdrawCooperativeYear: 'withdraw_cooperative_year',
  scheduleCChoices: 'set_schedule_c_choices',
  payee1099: 'set_party_1099',
  received1099: 'set_received_1099',
  taxDepreciation: 'set_tax_depreciation',
  shareholding: 'set_shareholding',
  withdrawShareholding: 'withdraw_shareholding',
  sCorpOpeningAAA: 'set_s_corp_opening_aaa',
  shareholderPayrollCode: 'set_shareholder_payroll_code',
  partnerShares: 'set_partner_shares',
  withdrawPartnerShares: 'withdraw_partner_shares',
  partnershipAllocation: 'set_partnership_allocation',
  associationKind: 'set_association_kind',
  lateFeeRule: 'set_late_fee_rule',
  form1120hCount: 'set_form_1120h_count',
  investmentValuation: 'set_investment_valuation',
  form990pfFigure: 'set_form_990pf_figure',
  sgIdentifiers: 'set_sg_identifiers',
  sgCitChoices: 'set_sg_cit_choices',
  covenants: 'set_covenants',
  addEquityGroup: 'add_equity_group',
  partyGstRegistrationCorrection: 'correct_party_gst_registration_number',
  invoiceNowLegacyIdentity: 'confirm_invoicenow_legacy_identity',
};

/** The other routes that can wait, after `/api/`. */
export const OTHER_ROUTES: Record<string, string> = {
  'approvals/credentials': 'signIn',
  users: 'user',
  'users/:id/passphrase': 'passphrase',
  'users/:id/passkey-confirm': 'confirmPerson',
  'approvals/rules': 'rules',
  'approvals/rules/confirm': 'rulesConfirm',
  'approvals/rules/confirm-here': 'rulesHere',
  'approvals/rules/older-file': 'olderFile',
  'approvals/period-lock': 'periodLock',
  'approvals/card-clearing': 'cardClearing',
  'approvals/donor-restrictions': 'donorRestrictions',
  'approvals/property-units': 'propertyUnits',
  'approvals/contribution-value': 'contributionValue',
  'approvals/donor-letter': 'donorLetter',
  'approvals/donor-settlement-purpose': 'settlementPurpose',
  'approvals/loyalty-points-correction': 'points',
  'approvals/put-lines-back': 'linesBack',
  'agent-access/always': 'agentKey',
  'company-copy/change': 'companyCopy',
  'company-copy/books': 'companyBooks',
  'owner-account': 'ownerAccount',
  'books-check/on': 'recordOn',
  'books-check/documents': 'recordDocuments',
  'books-check/off': 'recordOff',
  'books-check/again': 'recordAgain',
  'asking/approve': 'askPerson',
  'asking/limits': 'askLimits',
  'asking/start': 'askStart',
  'asking/go-on': 'askGoOn',
  'asking/settle': 'askSettle',
  'books-check/accept': 'companyFile',
};

/** An action without its values: "Related party set". */
function titleOf(action: string, t: Tr): string {
  const own = TITLES[action];
  return own
    ? t(own)
    : approverActionWords(action, null, t).replace(/[\s:]+$/, '');
}

/** What a waiting change is about. */
export function waitingWhat(
  c: { route: string; member: string },
  t: Tr
): string {
  const path = c.route
    .replace(/^\S+ \/api\//, '')
    .replace(/^users\/[^/]+/, 'users/:id');
  const other = OTHER_ROUTES[path];
  if (other) return t(`passkeys.what.${other}`);
  const members = c.member.split(', ');
  const known = members.filter((m) => RECORDED_AS[m]);
  // `organizationTypeFrom` says something of `organizationType`.
  return (known.length ? known : members)
    .map((m) => (RECORDED_AS[m] ? titleOf(RECORDED_AS[m], t) : m))
    .join(', ');
}

/** What an action would record; `all`: its words say every value of it. */
export function actInWords(
  action: string,
  detail: Detail | null | undefined,
  { t, lang, currency }: { t: Tr; lang: string; currency: string }
): { words: string; all: boolean } {
  const d = detail ?? {};
  const said = (words: string) => ({ words, all: true });
  switch (action) {
    case 'set_require_second_approver': {
      const on = (v: unknown) =>
        v === true ? t('settings.on') : v === false ? t('settings.off') : '—';
      return said(`${titleOf(action, t)}: ${on(d.from)} → ${on(d.to)}`);
    }
    case 'set_purchase_order_approval_above': {
      const above = (v: unknown) => thresholdWords(v, t, currency);
      return said(`${titleOf(action, t)}: ${above(d.from)} → ${above(d.to)}`);
    }
    case 'people_confirmed': {
      // Issue 414 U3.2b (the Lead): the person and the role, as signed.
      const people = Array.isArray(d.people)
        ? (d.people as { fullName?: unknown; kind?: unknown }[])
        : [];
      const role = (kind: unknown) => t(`users.role.${String(kind)}`);
      const who = people.map((p) => `${String(p.fullName)} (${role(p.kind)})`);
      return said(`${titleOf(action, t)}: ${who.join(', ')}`);
    }
    case 'set_company_time_zone':
      return said(
        t('settings.zone.change', {
          from: zoneState(d.from, d.fromSource, t, lang),
          to: zoneState(d.to, d.toSource, t, lang),
        })
      );
    case 'set_organization_type': {
      const type = (v: unknown) =>
        typeWords(v as string | null, t) || t('settings.orgType.none');
      return {
        words: t('settings.orgType.log', {
          from: type(d.from),
          to: type(d.to),
        }),
        all: false,
      };
    }
    case 'give_vat_account_numbers':
    case 'take_back_vat_account_numbers': {
      const { numbers } = d as {
        numbers?: { number: string; account: string }[];
      };
      const one = action.startsWith('give') ? 'gets' : 'loses';
      return {
        words: [
          titleOf(action, t),
          ...(numbers ?? []).map(({ number, account }) =>
            t(`vatNumbers.${one}`, { number, account })
          ),
        ].join('\n'),
        all: false,
      };
    }
    case 'set_company_tax_code':
    case 'set_company_contact':
      return said(companyLogWords(action, d, t));
    case 'set_sg_identifiers':
      return said(sgLogWords(d, t));
    case 'put_lines_back': {
      // Issue 384: each line as the page Changed invoices says it.
      const { name, approval, lines, notes, coupons } = d as {
        name: string;
        approval: string;
        lines: ChangedLine[];
        notes?: string[];
        coupons?: unknown;
      };
      return {
        words: [
          t('passkeys.act.linesBack', { invoice: name, approval }),
          ...lines.map((l) => changedLineWords(l, t)),
          ...(notes
            ? [t('changedInvoices.notes', { returns: notes.join(', ') })]
            : []),
        ].join(' '),
        all: !coupons,
      };
    }
    case 'settle_ask_message':
      // Issue 310: only "it wasn't sent" waits.
      return said(
        t('passkeys.act.askSettle', {
          number: String(d.number),
          person: String(d.person),
        })
      );
    case 'set_agent_key_always':
      // What it means, for whoever has to decide it.
      return said(
        [
          approverActionWords(action, d, t),
          ...(d.after === 'off' ? [t('passkeys.agentKeyOff')] : []),
        ].join('. ')
      );
  }
  const words = TITLES[action]
    ? titleOf(action, t)
    : approverActionWords(action, d, t).replace(/[\s:]+$/, '');
  return { words, all: false };
}
