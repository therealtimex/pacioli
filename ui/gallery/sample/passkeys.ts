/** Issue 360: sample passkeys (names made up, as the sample company is). */
import type { PasskeyShown, PasskeysPageView } from '../../src/lib/device';

export const passkey = (more: Partial<PasskeyShown> = {}): PasskeyShown => ({
  name: 'PK-000001',
  credentialId: 'sample-1',
  deviceName: 'My phone',
  approverCredential: 'owner',
  rpId: 'approve.example.test',
  addedAt: '2026-03-02T09:14:00.000Z',
  addedWith: 'first',
  backupEligible: true,
  revokedAt: null,
  halfRevoked: false,
  counts: true,
  signed: [
    {
      ...{ change: 'CHG-000004', route: 'POST /api/approvals/settings' },
      ...{ member: 'timeZone', at: '2026-03-09T10:30:00.000Z' },
    },
  ],
  ...more,
});

export const PASSKEYS: PasskeyShown[] = [
  passkey(),
  passkey({
    name: 'PK-000002',
    deviceName: 'Security key in the safe',
    backupEligible: false,
  }),
  passkey({
    name: 'PK-000003',
    deviceName: 'Tablet',
    approverCredential: 'APC-0002',
    revokedAt: '2026-05-04T08:00:00.000Z',
    counts: false,
  }),
];

export const passkeysView = (
  more: Partial<PasskeysPageView> = {}
): PasskeysPageView => ({
  address: {
    origin: 'approve.example.test',
    rpId: 'approve.example.test',
    certificate: Array(32).fill('AB').join(':'),
    oldCertificate: null,
    changedAt: null,
  },
  registered: true,
  asking: true,
  passkeys: PASSKEYS,
  code: { endsAt: null },
  codeTaken: false,
  events: [],
  damaged: null,
  fork: null,
  onlyInCopy: null,
  wentOn: null,
  changes: [],
  sameElsewhere: false,
  listener: null,
  ...more,
});
