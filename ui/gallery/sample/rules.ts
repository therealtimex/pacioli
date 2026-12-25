/**
 * Issue 359: sample approval rules for the gallery and the pages' tests, of
 * the Vietnamese sample company. Made-up people and amounts.
 */
import type {
  ApprovalRule,
  NamedPerson,
  OfferedVersion,
  RulesInForceView,
  RulesPageView,
  RulesPreview,
  RulesToConfirmView,
} from '../../../agent-tools/ruleViewTypes';
import type { RulesView } from '../../../agent-tools/viewTypes';

export const MAI = { id: 'APC-0001', name: 'Mai Sample' };
export const NAM = { id: 'APC-0002', name: 'Nam Sample' };
export const LAN = { id: 'APC-0003', name: 'Lan Sample' };

/** Payments out above 50,000,000: Mai or the owner, a week together. */
export const PAYMENTS: ApprovalRule = {
  id: 'R1',
  kinds: [{ schemaName: 'Payment', action: 'submit', paymentType: 'pay' }],
  above: '50000000',
  approvers: ['owner', MAI.id],
  together: 7,
};
/** Cancelling anything: the owner alone. */
export const CANCELS: ApprovalRule = {
  id: 'R2',
  kinds: [{ schemaName: 'any', action: 'cancel' }],
  above: null,
  approvers: ['owner'],
  together: 0,
};
export const named = (
  p: { id: string; name: string },
  signIn: NamedPerson['signIn'] = 'same'
): NamedPerson => ({
  ...p,
  signIn,
  checked: signIn === 'same',
  revokedAt: signIn === 'revoked' ? '2026-12-20T03:00:00.000Z' : null,
});

export const IN_FORCE: RulesInForceView = {
  version: 3,
  hash: 'c'.repeat(64),
  rules: [PAYMENTS, CANCELS],
  setBy: 'Sample Owner',
  setAt: '2026-12-20T02:30:00.000Z',
  cause: 'set',
  confirmedHere: true,
  people: [named(MAI)],
};
export const NO_RULES: RulesPageView = {
  state: 'none',
  inForce: null,
  toConfirm: null,
  mayBeNamed: [
    { ...MAI, not: null },
    { ...NAM, not: null },
    { ...LAN, not: 'unchecked' },
  ],
  ownerName: 'Sample Owner',
  history: [],
  withoutRules: { decisions: [], more: 0 },
  currency: 'VND',
  hasTill: false,
  noChange: null,
};
export const RULES: RulesPageView = {
  ...NO_RULES,
  state: 'inForce',
  inForce: IN_FORCE,
  history: [
    {
      version: 3,
      hash: IN_FORCE.hash,
      rules: IN_FORCE.rules,
      people: [MAI],
      setBy: 'Sample Owner',
      setAt: IN_FORCE.setAt,
      cause: 'set',
      reason: 'Cancelling is mine alone',
      took: null,
      standing: 'checked',
      confirmedAt: null,
    },
    {
      version: 2,
      hash: 'b'.repeat(64),
      rules: [PAYMENTS],
      people: [MAI],
      setBy: 'Sample Owner',
      setAt: '2026-12-12T02:30:00.000Z',
      cause: 'cannot_check',
      reason: 'New approver key',
      took: { from: 'file', version: 1, hash: 'a'.repeat(64) },
      standing: 'checked',
      confirmedAt: null,
    },
    {
      version: 1,
      hash: 'a'.repeat(64),
      rules: null,
      people: [],
      setBy: 'Sample Owner',
      setAt: '2026-12-01T02:30:00.000Z',
      cause: 'set',
      reason: '',
      took: null,
      standing: 'unchecked',
      confirmedAt: '2026-12-12T02:30:00.000Z',
    },
  ],
};

const FILE_VERSION: OfferedVersion = {
  version: 2,
  hash: 'b'.repeat(64),
  from: 'file',
  rules: [PAYMENTS],
  people: [named(MAI, 'ends')],
  setBy: 'Sample Owner',
  setAt: '2026-12-12T02:30:00.000Z',
  checked: false,
};
/** Issue 360: no rules, and a copy of passkeys that the file lacks. */
export const OLDER_FILE: RulesToConfirmView = {
  why: 'before_passkeys',
  way: 'goOn',
  passkeysSince: '2026-12-12T02:30:00.000Z',
  missing: null,
  lastRan: null,
  offered: [],
  more: 0,
  file: 'none',
  endsSignIns: [],
  endsAgain: [],
  cannotBeMet: [],
  lapses: 0,
  seen: 'c'.repeat(64),
};
export const TO_CONFIRM: RulesToConfirmView = {
  why: 'older',
  way: 'choose',
  passkeysSince: null,
  missing: null,
  lastRan: {
    version: 3,
    hash: IN_FORCE.hash,
    setBy: 'Sample Owner',
    setAt: IN_FORCE.setAt,
  },
  offered: [
    FILE_VERSION,
    {
      ...FILE_VERSION,
      version: 3,
      hash: IN_FORCE.hash,
      from: 'copy',
      rules: IN_FORCE.rules,
      people: [named(MAI)],
      setAt: IN_FORCE.setAt,
      checked: true,
    },
  ],
  more: 0,
  file: null,
  endsSignIns: [MAI],
  endsAgain: [],
  cannotBeMet: [],
  lapses: 2,
  seen: 'd'.repeat(64),
};
/** From before the first passkey, with rules of its own; newer ones beside. */
export const OLDER_WITH_RULES: RulesToConfirmView = {
  ...OLDER_FILE,
  offered: TO_CONFIRM.offered,
  file: null,
};
/** The same, where the owner revoked somebody after this backup. */
export const OLDER_ENDS_AGAIN: RulesToConfirmView = {
  ...OLDER_WITH_RULES,
  offered: [
    {
      ...FILE_VERSION,
      rules: [PAYMENTS, { ...CANCELS, approvers: [MAI.id] }],
    },
    TO_CONFIRM.offered[1],
  ],
  endsAgain: [{ ...MAI, at: '2026-12-20T03:00:00.000Z' }],
  cannotBeMet: ['R2'],
  lapses: 2,
};
export const UNVERIFIED: RulesPageView = {
  ...NO_RULES,
  state: 'unverified',
  toConfirm: TO_CONFIRM,
};

/** Rules in force with everything that can wait for the owner. */
export const ALL_WAITING: RulesPageView = {
  ...RULES,
  inForce: {
    ...IN_FORCE,
    confirmedHere: false,
    people: [named(MAI, 'changed')],
  },
  mayBeNamed: [
    { ...MAI, not: 'changed' },
    { ...NAM, not: null },
  ],
  withoutRules: {
    decisions: [
      {
        kind: 'approval',
        id: 'APR-0041',
        schemaName: 'Payment',
        name: 'PAY-1019',
        approverId: 'Nam Sample',
        decidedAt: '2026-12-22T02:00:00.000Z',
        checked: true,
      },
      {
        kind: 'batch',
        id: 'BAT-0007',
        schemaName: null,
        name: null,
        approverId: 'Nam Sample',
        decidedAt: '2026-12-22T03:00:00.000Z',
        checked: false,
      },
    ],
    more: 2,
  },
};

/** Saving would stop something in every way there is. */
export const PREVIEW: RulesPreview = {
  rules: [PAYMENTS, CANCELS],
  changed: true,
  wouldBlock: {
    requests: [
      {
        kind: 'approval',
        id: 'APR-0052',
        schemaName: 'Payment',
        name: 'PAY-1022',
      },
    ],
    more: 1,
  },
  forNobody: {
    requests: [
      {
        kind: 'batch',
        id: 'BAT-0009',
        schemaName: 'PurchaseInvoice',
        name: 'PINV-1031',
      },
    ],
    more: 0,
  },
  nobodyInAll: [
    { schemaName: 'Payment', action: 'submit', rules: ['R1', 'R3'] },
  ],
  tillNobodyInAll: ['R1', 'R4'],
  lookBack: {
    days: 30,
    looked: 240,
    cut: false,
    documents: 12,
    byRule: [
      { rule: 'R1', documents: 9, onlyTogether: 4 },
      { rule: 'R2', documents: 3, onlyTogether: 0 },
    ],
  },
};
export const QUIET_PREVIEW: RulesPreview = {
  ...PREVIEW,
  wouldBlock: { requests: [], more: 0 },
  forNobody: { requests: [], more: 0 },
  nobodyInAll: [],
  tillNobodyInAll: null,
};

/** The rules on a payment of 30,000,000 that another one is added to. */
export const ON_REQUEST: RulesView = {
  rulesApply: [
    {
      rule: 'R1',
      above: '50000000',
      approvers: ['owner', MAI.id],
      together: {
        days: 7,
        by: 'party',
        of: 'Sample Supplies',
        sum: '65000000',
        count: 1,
        documents: [
          {
            schemaName: 'Payment',
            name: 'PAY-1019',
            action: 'submit',
            amount: '35000000',
            state: 'posted',
          },
        ],
      },
    },
  ],
  counted: { what: 'payment', amount: '30000000' },
  whoCanApprove: [{ id: 'owner', name: null }, MAI],
};
