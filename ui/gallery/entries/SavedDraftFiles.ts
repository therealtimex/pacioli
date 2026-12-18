import { h } from 'vue';
import type { VNodeChild } from 'vue';
import SavedDraftFiles from '../../src/components/SavedDraftFiles.vue';
import { ApiError } from '../../src/lib/api';
import type { FileChip, SourceFile } from '../../src/lib/sources';
import { as, SIGNED_IN } from '../as';
import { answered, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { ATTACHED_AT, sampleSha } from '../sample/sources';
import { defineEntry } from '../types';

/** A chosen file of `size` bytes (the gallery never reads its content). */
const chip = (
  fileName: string,
  size: number,
  mediaType = 'application/pdf'
): FileChip<File> => ({
  file: new File([new Uint8Array(size)], fileName, { type: mediaType }),
  fileName,
  mediaType,
});
const TWO = [
  chip('hoa-don-ncc-thang-9.pdf', 48212),
  chip('anh-chup.png', 9100, 'image/png'),
];

/**
 * The saved invoice, answered as the route does: a PDF is attached; a PNG
 * whose bytes aren't one is refused (TYPE_MISMATCH).
 */
function sent(attach?: Answers['attachOwnSource']): Answers {
  const list: SourceFile[] = [];
  let seed = 2330;
  return {
    view: () => ({
      sources: list,
      history: list.map((f, i) => ({
        auditRecord: `AUD-3${i}`,
        tool: 'attach_source',
        kind: 'SourceAttached',
        before: null,
        after: f,
        note: 'attach_source by human:Lan Nguyen: Drafted in the approval UI by Lan Nguyen',
        at: ATTACHED_AT,
      })),
    }),
    attachOwnSource:
      attach ??
      ((_tk: string, body: { fileName: string; mediaType: string }) => {
        if (body.fileName.endsWith('.png'))
          return new ApiError(400, 'VALIDATION_ERROR', 'not a PNG', {
            field: 'contentBase64',
            sourceCode: 'TYPE_MISMATCH',
          });
        const file: SourceFile = {
          fileName: body.fileName,
          mediaType: body.mediaType,
          bytes: 48212,
          sha256: sampleSha(seed++),
        };
        list.push(file);
        return { draftedBy: 'Lan Nguyen', result: { changed: true, file } };
      }),
  };
}

type Props = InstanceType<typeof SavedDraftFiles>['$props'];
const saved =
  (answers: Answers, o: Partial<Props> = {}, lang?: 'vi') =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      answered(answers, () =>
        h('div', { class: 'space-y-4' }, [
          h(SavedDraftFiles, {
            schemaName: 'PurchaseInvoice',
            name: 'PINV-1201',
            files: [chip('hoa-don-ncc-thang-9.pdf', 48212)],
            requested: false,
            posted: false,
            prefix: 'inv',
            ...o,
          }),
        ])
      )
    );

export default defineEntry({
  id: 'saved-draft-files',
  title: 'A new draft’s files, after Save (issue 231)',
  group: 'Document',
  source: 'SavedDraftFiles.vue',
  about:
    'On the New journal entry and New invoice forms, after Save: the files chosen as chips are sent to the new draft one by one under one status line; the ones refused are listed in one alert. Then the draft’s Source files card is live; once a request for approval exists, it lists the files without changes and points to the draft’s page. The page holds its approval and “another” buttons until each file has its result.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One file sent: said, and the card live',
      render: saved(sent()),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Sending: the status line',
      render: saved(sent(WAITING), { files: TWO }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'One attached, one refused: the alert',
      render: saved(sent(), { files: TWO }),
    },
    {
      id: 'requested',
      kind: 'other',
      label: 'A request exists: the files listed, a line to the draft’s page',
      render: saved(sent(), { requested: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the link to the draft',
      focus: '[data-test=inv-files-on-draft] a',
      // No file to send: the status line would take focus when it settles.
      render: saved(sent(), { requested: true, files: [] }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'One refused, in Vietnamese',
      alone: true,
      render: saved(sent(), { files: TWO }, 'vi'),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing here is disabled: while files go, the page leaves out its buttons; the card’s own Attach is SourceFiles’.',
  },
});
