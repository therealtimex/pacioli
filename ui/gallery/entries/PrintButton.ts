import { h } from 'vue';
import PrintButton from '../../src/components/PrintButton.vue';
import { as, clicked, SIGNED_IN } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const ROUTE = 'print/SalesInvoice/SINV-1351';
const props = { schemaName: 'SalesInvoice', name: 'SINV-1351', draft: false };
/** The print view's answer for a file that isn't a PDF (a damaged answer). */
const NOT_A_PDF = {
  print: {
    fileName: 'SINV-1351.pdf',
    contentType: 'application/pdf',
    bytes: 6,
    pages: 1,
    sha256: '',
    watermark: null,
    pdfBase64: btoa('<html>'),
  },
};
const print =
  (answers: Answers, o: Partial<typeof props> = {}, lang?: 'vi') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      answered(answers, () => h(PrintButton, { ...props, ...o }))
    );
const pressed = (answers: Answers) => () =>
  as(SIGNED_IN.vnOwner, () =>
    answered(answers, () =>
      clicked('[data-test=print-send]', () => h(PrintButton, props))
    )
  );

export default defineEntry({
  id: 'print-button',
  title: 'Print (PDF)',
  group: 'Document',
  source: 'PrintButton.vue',
  about:
    'Prints a document or a draft as Pacioli lays it out (the print view), and saves the PDF. Here the server is answered from sample data: pressing Print in the first state saves a small sample PDF. A draft says so on the button and on every page. A failure says why, in the person’s words: a missing font names the characters and the font to install.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A posted invoice',
      render: print({
        view: views({
          [ROUTE]: {
            print: {
              fileName: 'SINV-1351.pdf',
              contentType: 'application/pdf',
              bytes: 30,
              pages: 1,
              sha256: '',
              watermark: null,
              pdfBase64: btoa('%PDF-1.4\n% sample\n%%EOF\n'.padEnd(30, ' ')),
            },
          },
        }),
      }),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'A draft: marked DRAFT',
      render: print({ view: views({}) }, { draft: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Print',
      focus: '[data-test=print-send]',
      render: print({ view: views({}) }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Pressed: making the PDF',
      render: pressed({ view: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A font missing: the characters, and the font to install',
      render: pressed({
        view: refused(422, 'FONT_MISSING', 'missing glyphs', {
          characters: ['ữ', 'ặ'],
          suggestedFont: 'Noto Sans',
          fontDir: 'the fonts folder (sample)',
        }),
      }),
    },
    {
      id: 'not-a-pdf',
      kind: 'other',
      label: 'The answer isn’t a PDF: nothing saved',
      render: pressed({ view: views({ [ROUTE]: NOT_A_PDF }) }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, a draft',
      alone: true,
      render: print({ view: views({}) }, { draft: true }, 'vi'),
    },
  ],
  notApplicable: {
    disabled:
      'Print is always offered; while a PDF is being made it is busy (loading).',
  },
});
