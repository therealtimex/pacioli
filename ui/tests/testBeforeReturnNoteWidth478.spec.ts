/**
 * Issue 478: in a batch the note is set in from the left, under its document.
 * It ended 19 px to the right of its card on a wide screen: a Notice is as
 * wide as its parent, so a margin on it pushes it out. Measured in a browser
 * on the gallery's own page; nothing here but the made-up note.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { openGallery, WIDTHS } from './galleryPass';

test('issue 478: in a batch the note stays inside its card', async (t) => {
  const source = (file: string) =>
    fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const set = /<BeforeReturnNote\b[^>]*\sclass="([^"]+)"/.exec(
    source('src/pages/BatchDetail.vue')
  )?.[1];
  t.ok(set, `a batch sets it: ${set}`);
  t.ok(
    source('gallery/entries/BeforeReturnNote.ts').includes(`class: '${set}'`),
    'the page measured here sets it the same way'
  );

  const gallery = await openGallery(t);
  if (!gallery) return;
  try {
    const page = await (await gallery.browser.newContext()).newPage();
    await page.goto(gallery.base);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(
        `${gallery.base.replace(
          /\/$/,
          ''
        )}/?frame=1&page=before-return-note&scenario=batch&theme=light`
      );
      const note = page.locator('[data-test="before-return-note"]');
      await note.waitFor();
      const [n, c] = [
        await note.boundingBox(),
        await page.locator('[data-test="batch-card"]').boundingBox(),
      ];
      const out = n!.x + n!.width - (c!.x + c!.width);
      t.ok(out <= 0, `${width} px: ${Math.round(-out)} px inside on the right`);
      t.ok(n!.x >= c!.x, `${width} px: and on the left`);
    }
  } finally {
    await gallery.close();
  }
  t.end();
});
