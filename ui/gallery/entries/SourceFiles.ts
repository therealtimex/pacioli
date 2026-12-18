import { h } from 'vue';
import SourceFiles from '../../src/components/SourceFiles.vue';
import type { SourceFile, SourceHistory } from '../../src/lib/sources';
import { as, SIGNED_IN } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import { ApiError } from '../../src/lib/api';
import { freeFileName } from '../../src/lib/sources';
import type { Answers } from '../sampleApi';
import {
  ATTACHED_AT,
  ATTACHED_NOTE,
  PDF_FILE,
  PHOTO_FILE,
  sampleSha,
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
/**
 * Issue 231 part 2: the drafter's own draft, answered as the routes do: a
 * name the draft has gets the next free one; a PNG whose bytes aren't one
 * is refused (TYPE_MISMATCH); the list grows as files are attached.
 */
function ownDraft(start: SourceFile[] = []): Answers {
  let list = [...start];
  let seed = 2310;
  return {
    view: () => ({
      sources: list,
      history: list.map((f, i) => attached(f, i)),
    }),
    attachOwnSource: (
      _tk: string,
      body: { fileName: string; mediaType: string }
    ) => {
      if (body.fileName.endsWith('.png'))
        return new ApiError(400, 'VALIDATION_ERROR', 'not a PNG', {
          field: 'contentBase64',
          sourceCode: 'TYPE_MISMATCH',
        });
      const fileName = freeFileName(
        body.fileName,
        new Set(list.map((f) => f.fileName))
      );
      const file: SourceFile = {
        fileName,
        mediaType: body.mediaType,
        bytes: 48212,
        sha256: sampleSha(seed++),
      };
      list = [...list, file];
      return {
        draftedBy: 'Lan Nguyen',
        result: {
          changed: true,
          file,
          ...(fileName !== body.fileName ? { renamedFrom: body.fileName } : {}),
        },
      };
    },
    detachOwnSource: (_tk: string, body: { fileName: string }) => {
      list = list.filter((f) => f.fileName !== body.fileName);
      return { draftedBy: 'Lan Nguyen', result: { removed: body.fileName } };
    },
    putBackOwnSource: () =>
      new ApiError(400, 'VALIDATION_ERROR', 'not the same file', {
        reason: 'NOT_THE_SAME_FILE',
      }),
  };
}
const MISSING: SourceFile = { ...PDF_FILE, missing: true };

type Props = InstanceType<typeof SourceFiles>['$props'];
const files =
  (
    answers: Answers,
    o: Partial<Props> = {},
    who = SIGNED_IN.vnOwner,
    lang?: 'vi' | 'pl'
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
      id: 'own-none',
      kind: 'other',
      label: 'Your own draft, no files yet: Attach (issue 231)',
      render: files(ownDraft(), { own: true }),
    },
    {
      id: 'own',
      kind: 'other',
      label: 'Your own draft with two files: Remove on each',
      render: files(ownDraft([PDF_FILE, PHOTO_FILE]), { own: true }),
    },
    {
      id: 'own-missing',
      kind: 'other',
      label: 'Your own draft: a file missing, with Put the file back',
      render: files(ownDraft([MISSING, PHOTO_FILE]), { own: true }),
    },
    {
      id: 'posted-missing',
      kind: 'other',
      label:
        'A posted record, a file missing: Put the file back (owner or approver; pick a file to see the mismatch)',
      render: files(
        {
          view: listed([MISSING, PHOTO_FILE]),
          putBackPostedSource: () =>
            new ApiError(400, 'VALIDATION_ERROR', 'not the same file', {
              reason: 'NOT_THE_SAME_FILE',
            }),
        },
        { posted: true }
      ),
    },
    {
      id: 'own-sending',
      kind: 'other',
      label:
        'Your own draft: a file going up (pick files to see the status line)',
      render: files(
        { ...ownDraft([PDF_FILE]), attachOwnSource: WAITING },
        { own: true }
      ),
    },
    {
      id: 'own-vi',
      kind: 'other',
      label: 'Your own draft, a file missing, in Vietnamese',
      alone: true,
      render: files(
        ownDraft([MISSING, PHOTO_FILE]),
        { own: true },
        SIGNED_IN.vnOwner,
        'vi'
      ),
    },
    {
      id: 'own-pl',
      kind: 'other',
      label: 'Your own draft, a file missing, in Polish',
      alone: true,
      render: files(
        ownDraft([MISSING, PHOTO_FILE]),
        { own: true },
        SIGNED_IN.vnOwner,
        'pl'
      ),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Someone else’s draft: a file missing, no action',
      render: files({ view: listed([MISSING, PHOTO_FILE]) }),
    },
    {
      id: 'missing-signed',
      kind: 'other',
      label: 'On an approval: a signed file missing',
      render: files(
        { view: listed([MISSING]) },
        { signed: [PDF_FILE], onApproval: true }
      ),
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
