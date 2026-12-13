import { defineComponent, h, ref } from 'vue';
import type { VNodeChild } from 'vue';
import SourceViewer from '../../src/components/SourceViewer.vue';
import Button from '../../src/components/ui/Button.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { t } from '../../src/lib/session';
import type { SourceFile } from '../../src/lib/sources';
import { PHOTO_FILE, RECEIPT_PICTURE } from '../sample/sources';
import { defineEntry } from '../types';

/** Open from the start, as after View; Close closes, the button opens it again. */
const viewer = (file: SourceFile, note = '') =>
  defineComponent({
    setup() {
      const open = ref(true);
      return () => [
        h(
          Button,
          { variant: 'outline', onClick: () => (open.value = true) },
          () => t('sources.view')
        ),
        h(SourceViewer, {
          file: open.value ? file : null,
          kind: 'image',
          url: RECEIPT_PICTURE,
          bytes: new Uint8Array([0]),
          note,
          labels: {
            save: t('sources.save'),
            close: t('sources.close'),
            unreadable: t('sources.pdf.unreadable'),
          },
          onClose: () => (open.value = false),
        }),
      ];
    },
  });
const shown =
  (file: SourceFile, o: { note?: string; lang?: 'vi' } = {}) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(viewer(file, o.note ? t(o.note) : ''))
    );

export default defineEntry({
  id: 'source-viewer',
  title: 'Document: a source file shown',
  group: 'Document',
  source: 'SourceViewer.vue',
  about:
    'One source file shown in place, from the bytes already fetched and checked against its hash: a picture in the page, with Save and Close. A PDF is drawn by the sandboxed PDF frame (PdfFrame), which the gallery doesn’t carry: its pdf.js reads files over the network, which the gallery’s check refuses. So the gallery shows a picture (a drawn sample receipt).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A photo of the receipt, shown',
      alone: true,
      focus: '[role=dialog]',
      render: shown(PHOTO_FILE),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Save',
      alone: true,
      focus: '[data-test=source-save-shown]',
      render: shown(PHOTO_FILE),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'The approved file of a pair: which version it is, said first',
      alone: true,
      focus: '[role=dialog]',
      render: shown(PHOTO_FILE, { note: 'sources.state.approved' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long file name with one unbroken word',
      alone: true,
      focus: '[role=dialog]',
      render: shown({ ...PHOTO_FILE, fileName: `${LONG_WORD}-PINV-1199.jpg` }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      focus: '[role=dialog]',
      render: shown(PHOTO_FILE, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled: 'Save and Close are always offered.',
    loading:
      'It opens once the file’s bytes are fetched and checked; View is busy until then (see “Document: a source file”).',
    error:
      'A PDF pdf.js can’t read says so here, but that needs the PDF frame, which the gallery doesn’t carry; a file not served says why on its card.',
  },
});
