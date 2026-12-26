import { h } from 'vue';
import type { BackupsView } from '../../../agent-tools/viewTypes';
import BackupsGroup from '../../src/components/BackupsGroup.vue';
import { as, SIGNED_IN } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 362: the backups and their room, in Settings. */
const MB = 1024 * 1024;
const backups = (
  automatic: [number, number],
  other: [number, number],
  folder = '/srv/sample/pacioli/backups',
  ofCopies: [number, number] = [0, 0]
): BackupsView => ({
  checkedAt: '2026-12-24T08:05:00.000Z',
  folder,
  room: {
    automatic: { files: automatic[0], bytes: automatic[1] },
    ofCopies: { files: ofCopies[0], bytes: ofCopies[1] },
    other: { files: other[0], bytes: other[1] },
  },
});
const group = (view: Answers['view'], lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    answered({ view }, () => h(BackupsGroup))
  );
const USUAL = views({
  backups: { backups: backups([57, 171.4 * MB], [3, 9.2 * MB]) },
});

export default defineEntry({
  id: 'backups-group',
  title: 'Settings: backups',
  group: 'Setup',
  source: 'BackupsGroup.vue',
  about:
    'Settings’ Backups group (issue 362): how many copies Pacioli has made of this company file and how much room they take, then the same for the other files in that folder, which it never removes; where the folder is, and how to name a copy that stays (issue 373). To read only. When the folder can’t be checked it says so, with Try again, and never shows 0 instead.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Copies, and files of the owner’s own',
      render: group(USUAL),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No copy yet',
      render: group(views({ backups: { backups: backups([0, 0], [0, 0]) } })),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Many large copies, in Polish',
      render: group(
        views({
          backups: {
            backups: backups(
              [1214, 48211 * MB],
              [2210, 903 * MB],
              `/srv/sample/${'long-folder-name/'.repeat(9)}backups`
            ),
          },
        }),
        'pl'
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Checking',
      render: group(WAITING),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be checked',
      render: group(refused(0, 'NETWORK', 'offline')),
    },
    {
      id: 'unreadable',
      kind: 'other',
      label: 'The folder couldn’t be read',
      render: group(
        views({
          backups: { backups: { ...backups([0, 0], [0, 0]), room: null } },
        })
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Try again, focused',
      focus: '#set-backups-again',
      render: group(refused(0, 'NETWORK', 'offline')),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: group(USUAL, 'vi'),
    },
    { id: 'pl', kind: 'other', label: 'In Polish', render: group(USUAL, 'pl') },
  ],
  notApplicable: {
    disabled:
      'There is nothing to turn off: the row is to read. Try again waits while it checks.',
  },
});
