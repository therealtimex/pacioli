import { h } from 'vue';
import DeviceMemory from '../../src/components/DeviceMemory.vue';
import type { DeviceState } from '../../src/lib/device';
import { keepMemory, readMemory, remembered } from '../../src/lib/deviceMemory';
import { as, SIGNED_IN } from '../as';
import { passkey, passkeysView } from '../sample/passkeys';
import { defineEntry } from '../types';

const AT = '2026-05-04T08:00:00.000Z';
type Sees = DeviceState['sees'];
const SEES: Sees = {
  ...{ record: 'sample-record', links: ['link-1', 'link-2'] },
  code: { hash: 'code-2', endsAt: null },
  rules: {
    ...{ state: 'inForce', version: 5, hash: 'rules-5', asks: true },
    before: ['rules-4', 'rules-3'],
    ...{ setBy: 'Sample Owner', setAt: '2026-04-20T09:00:00.000Z' },
  },
  keyId: 'key-1',
};
type More = Partial<Omit<DeviceState, 'sees'>> & { sees?: Partial<Sees> };
const state = (id: string, { sees, ...more }: More = {}): DeviceState => ({
  ...passkeysView(),
  company: { id: `gallery-${id}`, name: 'Sample Co' },
  who: { approverCredential: 'owner', approverId: 'Sample Owner' },
  waiting: [],
  passkeysInBooks: false,
  ...more,
  sees: { ...SEES, ...sees },
});
/** Each state has a company of its own: they share the browser's storage. */
const at =
  (id: string, now: More, before: More | null = {}, lang?: 'vi') =>
  () =>
    as({ ...SIGNED_IN.owner, lang, device: true }, () => {
      if (before)
        keepMemory(
          remembered(
            readMemory().memory,
            state(id, { ...before, ...(now.who ? { who: now.who } : {}) }),
            AT
          )
        );
      return h(DeviceMemory, { state: state(id, now), made: 0, canAct: true });
    });

const PHONE = passkey();
const LAPTOP = passkey({
  ...{ name: 'PK-000002', credentialId: 'sample-2', deviceName: 'Laptop' },
});
const REVOKED = { ...LAPTOP, revokedAt: AT, counts: false };
const OLDER: More = {
  passkeys: [PHONE, LAPTOP],
  sees: {
    links: ['link-1'],
    code: { hash: 'code-1', endsAt: null },
    rules: {
      ...{ state: 'inForce', version: 3, hash: 'rules-3', asks: false },
      before: [],
      ...{ setBy: 'Sample Owner', setAt: '2026-03-02T09:00:00.000Z' },
    },
  },
};
const LAN = { approverCredential: 'APC-0002', approverId: 'Lan' };

export default defineEntry({
  id: 'device-memory',
  title: 'Approvals: what this device saw last time',
  group: 'Document',
  source: 'DeviceMemory.vue',
  about:
    'Above everything on a person’s own device (issue 394): what is different from what this device saw on its last visit. It warns and stops nothing. Not answered, it comes back.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Older approval rules are in force',
      render: at('rules', {
        sees: {
          rules: {
            ...{ state: 'inForce', version: 4, hash: 'rules-4', asks: true },
            before: ['rules-3'],
            ...{ setBy: 'Sample Owner', setAt: '2026-04-02T09:00:00.000Z' },
          },
        },
      }),
    },
    {
      id: 'put-right',
      kind: 'error',
      label: 'A revoked passkey isn’t revoked any more: first that',
      render: at(
        'revoked',
        { passkeys: [PHONE, LAPTOP], sees: { links: ['link-1'] } },
        { passkeys: [PHONE, REVOKED] }
      ),
    },
    {
      id: 'went-on',
      kind: 'other',
      label: 'No passkey any more, and the file’s own words for it',
      render: at('gone', {
        ...{ registered: false, passkeys: [], code: null },
        wentOn: { at: AT, by: 'Sample Owner', reason: 'The disk was replaced' },
        sees: { record: null, links: [], code: null, rules: { state: 'none' } },
      }),
    },
    {
      id: 'new-passkey',
      kind: 'other',
      label: 'A passkey this device hasn’t seen',
      render: at('new', { passkeys: [PHONE, LAPTOP] }, { passkeys: [PHONE] }),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'What a named approver is told',
      render: at('named', { who: LAN, passkeys: [PHONE] }),
    },
    {
      id: 'copy',
      kind: 'other',
      label: 'A company it doesn’t know, with passkeys it knows',
      render: () => {
        at('copied', {}, { sees: { record: 'copied-record' } })();
        return at('the-copy', { sees: { record: 'copied-record' } }, null)();
      },
    },
    {
      id: 'first',
      kind: 'other',
      label: 'The first visit',
      render: at(
        'first',
        { who: { approverCredential: 'APC-0009', approverId: 'Minh' } },
        null
      ),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'Several at once, in Vietnamese',
      alone: true,
      render: at('vi', OLDER, { passkeys: [PHONE, REVOKED] }, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its controls are Buttons, which have their own entry.',
    disabled: 'A button that can’t be used yet isn’t there.',
    loading: 'It shows what the page has read already.',
  },
});
