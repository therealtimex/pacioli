/**
 * Issue 360: the fields of AccountingSettings that say where approvals are
 * signed and what the passkeys hang on. The model refuses other changes of
 * them (guardPasskeySettings), and a what-if copy leaves them out.
 */
export const PASSKEY_SETTINGS = [
  'approvalOrigin',
  'approvalRpId',
  'approvalProxyCert',
  'passkeyChainId',
  'recoveryPublicKey',
];

/** The tables of the passkeys, left out of a what-if copy too. */
export const PASSKEY_TABLES = [
  'ApproverPasskey',
  'ApproverChange',
  'PasskeyChallenge',
];
