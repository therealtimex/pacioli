/**
 * The page helper (sfc.ts): a module of the app that was first loaded while a
 * page with imitated modules was mounted is bound to the imitation. The next
 * spec file has to get it anew, whichever files a shard puts together.
 */
import { createRequire } from 'module';
import path from 'path';
import test from 'tape';
import { forgetPageMocks, mountPage } from './sfc';

const load = createRequire(__filename);
const lib = (name: string) =>
  path.resolve(__dirname, '..', 'src', 'lib', `${name}.ts`);
/** The files of the app that a loaded module got from Node, not from a page. */
const got = (name: string) =>
  (load.cache[lib(name)]?.children ?? []).map((m) => m.filename);

test('what was loaded beside a mounted page is loaded anew', async (t) => {
  forgetPageMocks();
  const before = load(lib('format')) as object;
  delete load.cache[lib('notByBank')];
  const page = await mountPage('ui/src/components/ui/Skeleton.vue', {
    mocks: { 'lib/format': { formatDate: () => 'imitated' } },
  });
  const imitated = load(lib('notByBank')) as object;
  t.notOk(got('notByBank').includes(lib('format')), 'it has the imitation');
  t.equal(load(lib('notByBank')), imitated, 'and keeps it in this file');
  page.unmount();
  t.equal(load(lib('notByBank')), imitated, 'also after the page');

  // What tests/harness/isolate.ts does before the next spec file.
  forgetPageMocks();
  t.notEqual(load(lib('notByBank')), imitated, 'the next file gets it anew');
  t.ok(got('notByBank').includes(lib('format')), 'with the real module');
  t.equal(load(lib('format')), before, 'one loaded before stays the same');
  t.end();
});

test('and so is what holds it, also when loaded after the page', async (t) => {
  forgetPageMocks();
  const holders = ['notByBank', 'vatReturnNotices'];
  for (const name of holders) delete load.cache[lib(name)];
  const page = await mountPage('ui/src/components/ui/Skeleton.vue', {
    mocks: { 'lib/format': { formatDate: () => 'imitated' } },
  });
  const imitated = load.cache[(load(lib('notByBank')), lib('notByBank'))];
  page.unmount();
  const holder = load(lib('vatReturnNotices')) as object;
  t.ok(
    load.cache[lib('vatReturnNotices')]?.children.includes(imitated!),
    'loaded after the page, it holds the one from there'
  );
  forgetPageMocks();
  t.notEqual(load(lib('vatReturnNotices')), holder, 'the next file: anew');
  const now = load.cache[lib('vatReturnNotices')]?.children ?? [];
  t.notOk(now.includes(imitated!), 'without the old one');
  t.ok(now.includes(load.cache[lib('notByBank')]!), 'with the new one');
  t.end();
});
