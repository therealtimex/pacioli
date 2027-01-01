/**
 * Issue 360, part 5: what reaches the passkeys, the approval controls, and
 * the facts that the owner's passkey guards. Read from the code itself: a
 * tool, a route or a caller that is added later fails here until somebody
 * says which it is, and why.
 *
 * An agent tool that writes an approval control is never added here: that is
 * the Human's to decide.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { SETTINGS_FIELDS } from '../../agent-tools/approverHttp';
import { AGENT_TOOLS } from '../../agent-tools/registry';
import { PASSKEY_SETTINGS } from '../../models/passkeySettings';
import { Router } from '../http';
import { OWNER_KEY_ALONE } from '../passkeyGuard';
import { registerRoutes } from '../routes';

const CONTROLS = [
  'requireSecondApprover',
  'purchaseOrderApprovalAbove',
  'approvalAddress',
  'ownerApproverName',
  'agentDraftsFor',
  'requirePostingApproval',
  'approvalRules',
  ...PASSKEY_SETTINGS,
];

/**
 * An agent changes these with its own key, and the owner needs the passkey
 * (the plan's P2). None of them approves or posts.
 */
const FACTS: Record<string, string> = {
  update_accounting_settings: 'companyTaxCode',
  set_company_contact: 'companyContact',
  // Only while e-invoicing is off.
  set_einvoice_settings: 'einvoice',
  update_hoa_settings: 'associationKind',
  set_party_foreign_contractor: 'foreignContractorTerms',
  set_party_1099: 'payee1099',
  record_1099_received: 'received1099',
  // A first number; the owner's corrects one that is there.
  set_party_gst_registration_number: 'partyGstRegistrationCorrection',
  // The party's own; the owner's is for documents from before.
  set_party_legal_identity: 'invoiceNowLegacyIdentity',
  set_vnd_rates: 'vndRates',
  set_till_settings: 'POST /api/approvals/card-clearing',
  create_donor_restriction: 'POST /api/approvals/donor-restrictions',
  update_donor_restriction: 'POST /api/approvals/donor-restrictions',
  set_contribution_value: 'POST /api/approvals/contribution-value',
  // Records that the letter was produced.
  print_donor_letter: 'POST /api/approvals/donor-letter',
  create_property_unit: 'POST /api/approvals/property-units',
  record_unit_owner: 'POST /api/approvals/property-units',
};

/** Every other tool that writes: nothing that the owner's passkey guards. */
const OTHERS = `
create_party set_party_gst set_company_peppol_id set_unit_unece_code
set_shipping_bill set_account_schedule_c_line set_account_form_1120_line
set_account_form_1120s_line create_item update_item create_account
rename_account set_account_disabled set_account_contribution
set_account_investment_share change_account_type delete_account
set_number_series set_party_contact create_tax_template update_tax_template
create_cost_center update_cost_center create_project update_project
create_draft_restriction_release draft_fund_transfer
create_assessment_schedule draft_due_assessments redraft_assessment_period
draft_late_fees attach_source detach_source create_draft_sales_invoice
create_draft_purchase_invoice update_draft_invoice create_location
update_inventory_settings create_draft_purchase_receipt create_draft_shipment
create_draft_stock_movement update_draft_stock_document
draft_receipt_from_invoice draft_shipment_from_invoice
draft_invoice_from_receipt draft_invoice_from_shipment
draft_stock_return_for_note draft_stock_return
draft_receipt_discount_correction
draft_late_bill_entries create_draft_quote update_draft_quote
convert_quote_to_invoice create_draft_sales_order create_draft_purchase_order
update_draft_order confirm_order amend_order close_order cancel_order
draft_invoice_from_order draft_shipment_from_order draft_receipt_from_order
convert_quote_to_order create_lead update_lead convert_lead_to_customer
create_price_list update_price_list create_pricing_rule update_pricing_rule
create_coupon_code update_coupon_code create_loyalty_program
update_loyalty_program set_customer_loyalty_program create_unit set_item_units
create_draft_credit_note create_draft_payment discard_draft request_approval
submit_document cancel_document request_batch_approval submit_batch
set_statement_classification set_up_owner_accounts create_fixed_asset
create_draft_depreciation create_draft_asset_disposal
create_allocation_schedule create_draft_allocations
create_draft_opening_from_tt132 create_draft_opening_stock_offset
draft_card_payout set_household_payment_account
create_draft_household_owner_money create_rental_property
update_rental_property create_lease update_lease end_lease
add_lease_compensation prepare_invoicenow_files draft_member_capital
draft_shareholder_distribution draft_income_distribution
draft_partner_contribution draft_partner_distribution draft_guaranteed_payment
draft_grant draft_grant_payment draft_grant_reduction
draft_fair_value_adjustment import_bank_statement reconcile_bank_line
unreconcile_bank_line remove_bank_line create_draft_from_bank_line create_draft_journal_entry
set_journal_links create_draft_revaluation create_draft_vn_payroll_entry
set_payroll_mapping import_payroll_run set_csv_mapping import_csv
create_recurring_template update_recurring_template
set_recurring_template_disabled draft_due_recurring redraft_recurring_period
set_budget discard_budget_draft create_whatif refresh_whatif delete_whatif
create_draft_employee_advance create_draft_expense_claim settle_expense_claim
create_draft_advance_return create_draft_reimbursement update_party_account
update_party_payment_terms create_draft_closing_entries
create_draft_settlement import_journal import_chart_from_trial_balance
import_opening_balances create_draft_opening_from_tt200 import_sales_invoices
import_purchase_invoices compare_old_trial_balance
write_question withdraw_question take_question_message
report_question_message record_question_reply link_question_draft
take_new_findings confirm_owner_told set_party_sales_tax_exemption
draft_customs_declaration draft_customs_booking draft_customs_slip
`
  .trim()
  .split(/\s+/);

const root = path.resolve(__dirname, '../..');
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory())
      return ['tests', 'node_modules'].includes(e.name) ? [] : walk(rel);
    return /\.ts$/.test(e.name) ? [rel] : [];
  });
/** The code without what is only said about it. */
const code = new Map(
  [
    'agent-tools',
    'server',
    'models',
    'fyo',
    'backend',
    'scripts',
    'setup',
    'reports',
    'utils',
  ]
    .flatMap(walk)
    .map(
      (f) =>
        [
          f,
          fs
            .readFileSync(path.join(root, f), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/^\s*\/\/.*$/gm, ''),
        ] as const
    )
);
const filesWith = (re: RegExp) =>
  [...code].filter(([, text]) => re.test(text)).map(([f]) => f);

/** Every field a tool takes, also inside lists and objects. */
function fieldsOf(spec: unknown, seen = new Set<unknown>()): string[] {
  if (!spec || typeof spec !== 'object' || seen.has(spec)) return [];
  seen.add(spec);
  const shape = (spec as { shape?: object }).shape;
  return [
    ...(shape ? Object.keys(shape) : []),
    ...Object.values(spec).flatMap((v) => fieldsOf(v, seen)),
  ];
}

const writers = Object.values(AGENT_TOOLS).filter((t) => t.kind === 'write');

test('360: every agent tool that writes is named', (t) => {
  t.deepEqual(
    writers.map((w) => w.name).filter((n) => !FACTS[n] && !OTHERS.includes(n)),
    [],
    'is it a fact that the owner’s passkey guards?'
  );
  t.deepEqual(
    [...Object.keys(FACTS), ...OTHERS].filter(
      (n) => AGENT_TOOLS[n]?.kind !== 'write'
    ),
    [],
    'and none that is not there'
  );
  t.deepEqual(
    OTHERS.filter((n) => FACTS[n]),
    []
  );

  const router = new Router();
  registerRoutes(router);
  const routes = router.routes.map((r) => `${r.method} ${r.pattern}`);
  for (const [tool, owner] of Object.entries(FACTS))
    t.ok(
      owner.startsWith('POST ')
        ? routes.includes(owner) && !OWNER_KEY_ALONE[owner]
        : (SETTINGS_FIELDS as string[]).includes(owner),
      `${tool}: ${owner} waits for the owner’s passkey`
    );
  t.end();
});

test('360: no agent tool writes an approval control', (t) => {
  const taken = writers.flatMap((w) =>
    fieldsOf(w.input)
      .filter((f) => CONTROLS.includes(f))
      .map((f) => `${w.name}.${f}`)
  );
  t.deepEqual(
    taken,
    ['update_accounting_settings.purchaseOrderApprovalAbove'],
    'the one that is taken is refused'
  );
  const masters = code.get('agent-tools/tools/masters.ts')!;
  t.match(
    masters,
    /if \(input\.purchaseOrderApprovalAbove !== undefined\) \{\s*throw /,
    'at once, whatever its value'
  );
  // The settings with a control's name, wherever a tool's code says one.
  const said = [...code]
    .filter(([f]) => f.startsWith('agent-tools/tools/'))
    .flatMap(([f, text]) =>
      CONTROLS.filter((c) => new RegExp(`\\b${c}\\b`).test(text)).map(
        (c) => `${path.basename(f)} ${c}`
      )
    );
  t.deepEqual(
    said.sort(),
    [
      'masters.ts purchaseOrderApprovalAbove',
      // Reads the limit.
      'orders.ts purchaseOrderApprovalAbove',
      // Tells the agent which rules apply.
      'read.ts approvalRules',
    ],
    'no other tool names one'
  );
  t.end();
});

/** Who calls what writes a control or a passkey. */
const CALLERS: Record<string, string[]> = {
  setRequireSecondApprover: ['agent-tools/approverHttp.ts'],
  setPurchaseOrderApprovalAbove: ['agent-tools/approverHttp.ts'],
  setOwnerApproverName: [
    'agent-tools/approverHttp.ts',
    // Issue 414: the name, with the owner's account. It waits for a passkey.
    'server/users.ts',
  ],
  setAgentDraftsFor: ['agent-tools/approverHttp.ts'],
  saveApprovalRules: [
    'agent-tools/ruleSettings.ts',
    'server/routes/approvalRules.ts',
  ],
  confirmApprovalRules: ['server/credentials.ts'],
  confirmRulesHere: ['server/routes/approvalRules.ts'],
  goOnWithOlderFile: ['server/credentials.ts'],
  recordRevoke: ['server/credentials.ts'],
  // Issue 414, people.ts: viewers only, from a route that waits for a passkey.
  makeCredential: ['server/people.ts', 'server/routes/credentials.ts'],
  revokeCredential: ['server/people.ts', 'server/routes/credentials.ts'],
  addPasskey: ['agent-tools/passkeyCeremonies.ts'],
  recordPasskeyAct: ['agent-tools/passkeyCeremonies.ts'],
  askDevice: [
    'agent-tools/passkeyCeremonies.ts',
    'agent-tools/passkeySigning.ts',
  ],
  answered: [
    'agent-tools/passkeyCeremonies.ts',
    'agent-tools/passkeySigning.ts',
  ],
  updateOneWay: [
    'agent-tools/passkeyCeremonies.ts',
    'agent-tools/passkeyChanges.ts',
    'agent-tools/passkeyCopy.ts',
    'agent-tools/passkeys.ts',
    'backend/database/bespoke.ts',
    'fyo/core/dbHandler.ts',
  ],
  putPasskeysBack: ['server/routes/device.ts'],
  startDecision: ['server/routes/device.ts'],
  finishDecision: ['server/routes/device.ts'],
  startChange: ['server/routes/device.ts'],
  finishChange: ['server/routes/device.ts'],
  // Issue 414 U3.2b (core-dev's D4): a passphrase or key the device signs for.
  makeSecretsWith: ['server/routes/index.ts'],
  madeAhead: ['agent-tools/passkeyChanges.ts'],
  passphraseAhead: ['server/secretsAhead.ts'],
  proposeChange: ['server/passkeyGuard.ts'],
  headersOfSigned: ['server/passkeyGuard.ts'],
  startCeremony: ['server/routes/device.ts'],
  // Issue 376: it only ends them.
  endCeremonies: ['agent-tools/companyCopy.ts'],
  typedBack: ['server/routes/device.ts'],
  letIn: ['server/routes/device.ts'],
  setApprovalAddress: ['agent-tools/approverHttp.ts'],
  newCertificateUsed: ['server/passkeyListener.ts'],
};

test('360: who writes the controls and the passkeys', (t) => {
  for (const [name, files] of Object.entries(CALLERS))
    t.deepEqual(
      filesWith(new RegExp(`(?<!function )\\b${name}(<[^>(]*>)?\\(`)).sort(),
      files,
      name
    );
  // `created`, `signed` and the rest of a ceremony, by their file.
  t.deepEqual(
    filesWith(/from '\.{1,2}\/[^']*passkeyCeremonies'/).sort(),
    [
      'agent-tools/companyCopy.ts',
      'agent-tools/passkeyChanges.ts',
      'agent-tools/passkeyDecisions.ts',
      'agent-tools/passkeySigning.ts',
      // Issue 268: a statement of its own; it only takes an approval back.
      'agent-tools/passkeyWithdrawals.ts',
      'server/routes/device.ts',
    ],
    'the ceremonies'
  );
  t.end();
});
