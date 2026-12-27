/** Issue 414: the owner's name and password, made up. */
import type { OwnerAccountView } from '../../src/lib/ownerAccount';

const NONE: OwnerAccountView = {
  exists: false,
  isCopy: false,
  name: 'Sample Owner',
  setAt: null,
  wrongTries: 0,
  unknownNamesTried: 0,
  openApprovals: [],
  browsers: [],
  signedOut: [],
};
const MADE: OwnerAccountView = {
  ...NONE,
  exists: true,
  setAt: '2026-12-01T02:00:00.000Z',
  browsers: [
    {
      id: 'SIB-5A0F31C2D9E84B76',
      madeAt: '2026-12-28T01:12:00.000Z',
      seenAt: '2026-12-28T03:40:00.000Z',
      isThis: true,
      openApprovals: [],
    },
  ],
};
export const ACCOUNT: Record<
  'none' | 'noName' | 'copy' | 'made' | 'busy',
  OwnerAccountView
> = {
  none: NONE,
  noName: { ...NONE, name: null },
  copy: { ...NONE, isCopy: true },
  made: MADE,
  busy: {
    ...MADE,
    wrongTries: 7,
    unknownNamesTried: 2,
    // The last one from a browser that has signed out since.
    openApprovals: ['AP-0007', 'AB-0003', 'AP-0012'],
    browsers: [
      ...MADE.browsers,
      {
        id: 'SIB-91C4E07F3B6D28A5',
        madeAt: '2026-12-27T08:30:00.000Z',
        seenAt: '2026-12-28T03:39:00.000Z',
        isThis: false,
        openApprovals: ['AP-0007', 'AB-0003'],
      },
      {
        id: 'SIB-0D7B62F8A1E9354C',
        madeAt: '2026-12-26T09:05:00.000Z',
        seenAt: '2026-12-27T11:20:00.000Z',
        isThis: false,
        openApprovals: [],
      },
    ],
    signedOut: [
      {
        id: 'SIB-3E8A10D5C7F2496B',
        madeAt: '2026-12-26T02:10:00.000Z',
        endedAt: '2026-12-26T09:45:00.000Z',
        openApprovals: ['AP-0012'],
      },
    ],
  },
};
