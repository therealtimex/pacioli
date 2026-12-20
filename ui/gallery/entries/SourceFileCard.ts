import { h } from 'vue';
import type { VNodeChild } from 'vue';
import SourceFileCard from '../../src/components/SourceFileCard.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { num, when } from '../../src/lib/format';
import { t } from '../../src/lib/session';
import { attachNote, sizeParts } from '../../src/lib/sources';
import type { SourceFile } from '../../src/lib/sources';
import {
  ATTACHED_AT,
  ATTACHED_NOTE,
  PDF_FILE,
  PHOTO_FILE,
  SHEET_FILE,
} from '../sample/sources';
import { defineEntry } from '../types';

type Props = InstanceType<typeof SourceFileCard>['$props'];
/** As SourceFiles fills it: the size and who attached it, in words. */
const card =
  (file: SourceFile, o: Partial<Props> = {}, lang?: 'vi') =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () => {
      const p = sizeParts(file.bytes);
      return h('div', { class: 'max-w-xl' }, [
        h(SourceFileCard, {
          file,
          size: `${num(p.value)} ${t(p.unit)}`,
          who: t('sources.attachedAtBy', {
            ...attachNote(ATTACHED_NOTE)!,
            at: when(ATTACHED_AT),
          }),
          busy: false,
          error: null,
          ...o,
        }),
      ]);
    });

/** Sweep 12-19 item 28: a posted record's file, put back, as SourceFiles says it. */
const putBackCard = (lang?: 'vi' | 'pl') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => {
    const p = sizeParts(PDF_FILE.bytes);
    return h('div', { class: 'max-w-xl' }, [
      h(SourceFileCard, {
        file: PDF_FILE,
        size: `${num(p.value)} ${t(p.unit)}`,
        who: t('sources.attachedAtBy', {
          ...attachNote(ATTACHED_NOTE)!,
          at: when(ATTACHED_AT),
        }),
        putBackBy: t('ownFiles.putBackAtBy', {
          who: 'Hoa Pham',
          at: when(ATTACHED_AT),
        }),
        putBack: true,
        busy: false,
        error: null,
      }),
    ]);
  });

export default defineEntry({
  id: 'source-file-card',
  title: 'Document: a source file',
  group: 'Document',
  source: 'SourceFileCard.vue',
  about:
    'One source file in a document’s list: its name, type, size, SHA-256 and who attached it, with View (a PDF or a picture) or Save (anything else). A badge marks the current file of a pair (“Not signed”). A file whose bytes no longer match its hash says so.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The supplier’s invoice as a PDF: View',
      render: card(PDF_FILE),
    },
    {
      id: 'photo',
      kind: 'other',
      label: 'A photo of the receipt: View',
      render: card(PHOTO_FILE),
    },
    {
      id: 'save',
      kind: 'other',
      label: 'A spreadsheet: Save, not View',
      render: card(SHEET_FILE),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on View',
      focus: '[data-test=source-view]',
      render: card(PDF_FILE),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Fetching the file to show it',
      render: card(PDF_FILE, { busy: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The stored file no longer has its hash: not served',
      render: card(PDF_FILE, {
        error: { text: t('sources.fileChanged'), warn: false },
      }),
    },
    {
      id: 'mismatch',
      kind: 'other',
      label: 'What arrived doesn’t match the hash: a warning, not shown',
      render: card(PHOTO_FILE, {
        error: { text: t('sources.hashMismatch'), warn: true },
      }),
    },
    {
      id: 'not-signed',
      kind: 'other',
      label: 'The current file of a pair: “Not signed”',
      render: card(PHOTO_FILE, {
        badge: { text: t('sources.notSigned'), test: 'source-new' },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long file name with one unbroken word',
      render: card({ ...PDF_FILE, fileName: `${LONG_WORD}-PINV-1199.pdf` }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card(PDF_FILE, {}, 'vi'),
    },
    {
      id: 'put-back',
      kind: 'other',
      label: 'Put back on a posted record: who and when (issue 231)',
      render: putBackCard(),
    },
    {
      id: 'put-back-pl',
      kind: 'other',
      label: 'Put back, in Polish',
      render: putBackCard('pl'),
    },
  ],
  notApplicable: {
    disabled: 'View and Save are always offered; a file not served says why.',
  },
});
