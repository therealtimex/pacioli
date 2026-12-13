import { h } from 'vue';
import SourceFiles from '../../src/components/SourceFiles.vue';
import type { SourceFile, SourceHistory } from '../../src/lib/sources';
import { as, SIGNED_IN } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import {
  ATTACHED_AT,
  ATTACHED_NOTE,
  PDF_FILE,
  PHOTO_FILE,
  SHEET_FILE,
} from '../sample/sources';
import { defineEntry } from '../types';

const ROUTE = 'sources/PurchaseInvoice/PINV-1199';
const attached = (f: SourceFile, n: number): SourceHistory => ({
  auditRecord: `AUD-20${n}`,
  tool: 'attach_source',
  kind: 'SourceAttached',
  before: null,
  after: f,
  note: ATTACHED_NOTE,
  at: ATTACHED_AT,
});
const listed = (sources: SourceFile[]) =>
  views({
    [ROUTE]: {
      sources,
      history: sources.map((f, i) => attached(f, i)),
    },
  });
type Props = InstanceType<typeof SourceFiles>['$props'];
const files =
  (
    answers: Answers,
    o: Partial<Props> = {},
    who = SIGNED_IN.vnOwner,
    lang?: 'vi'
  ) =>
  () =>
    as({ ...who, lang }, () =>
      answered(answers, () =>
        h(SourceFiles, {
          schemaName: 'PurchaseInvoice',
          name: 'PINV-1199',
          boxed: true,
          ...o,
        })
      )
    );

export default defineEntry({
  id: 'source-files',
  title: 'Document: its source files',
  group: 'Document',
  source: 'SourceFiles.vue',
  about:
    'The files a document was made from (the supplier’s PDF, a photo of a receipt), each with its fingerprint, and what the agent did with them. On an approval, the files the request signed, and any change since. Here the list is answered from sample data; the files themselves aren’t in the gallery, so View says the file doesn’t match (SourceFileCard and SourceViewer show a file opened).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A purchase invoice with its PDF and a photo',
      render: files({ view: listed([PDF_FILE, PHOTO_FILE]) }),
    },
    {
      id: 'signed',
      kind: 'other',
      label: 'On an approval: the file it signed, unchanged',
      render: files(
        { view: listed([PDF_FILE]) },
        { signed: [PDF_FILE], onApproval: true }
      ),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'On an approval: a file added since it was signed',
      render: files(
        { view: listed([PDF_FILE, SHEET_FILE]) },
        { signed: [PDF_FILE], onApproval: true }
      ),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No source file',
      render: files({ view: listed([]) }),
    },
    {
      id: 'viewer',
      kind: 'disabled',
      label: 'A viewer: source files aren’t theirs to read',
      render: files({}, {}, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on View',
      focus: '[data-test=sources] button',
      render: files({ view: listed([PDF_FILE]) }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading the list',
      render: files({ view: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: files({ view: refused(0, 'NETWORK', 'offline') }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: files(
        { view: listed([PDF_FILE, PHOTO_FILE]) },
        {},
        SIGNED_IN.vnOwner,
        'vi'
      ),
    },
  ],
});
