/**
 * #55 fixture: loaded after leaky.fixture.ts, it must see none of what that
 * file changed. Its own load-time env is its own.
 */
import fs from 'fs';
import os from 'os';
import test from 'tape';
import { Widget } from './widget';

process.env.PACIOLI_ISOLATE_OTHER = 'clean';
const cwd = process.cwd();

test('clean: nothing from the leaky file', (t) => {
  t.equal(process.env.PACIOLI_ISOLATE_LOAD, undefined, 'no load-time env');
  t.equal(process.env.PACIOLI_ISOLATE_TEST, undefined, 'no test-time env');
  t.equal(process.env.PACIOLI_ISOLATE_OTHER, 'clean', 'its own env');
  const u = process.umask(0o022);
  process.umask(u);
  t.equal(u.toString(8), process.env.PACIOLI_ISOLATE_UMASK, 'the umask');
  t.equal(process.cwd(), cwd, 'the working folder');
  t.equal(new Widget().name(), 'pristine', 'the prototype');
  t.equal('extra' in Widget, false, 'no static added');
  t.deepEqual(
    fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('pacioli-leaky')),
    [],
    'its temp folders removed'
  );
  t.end();
});
