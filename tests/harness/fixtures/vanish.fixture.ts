/**
 * #55 fixture (lead tools-task r41): removes the run's own temp folder in
 * a test, as another process's clean-up once did to a live run. The run
 * must go on: the harness makes the folder again and fails this file by
 * name, and the next file runs as usual.
 */
import fs from 'fs';
import os from 'os';
import test from 'tape';

test('vanish: the run folder removed from outside', (t) => {
  fs.rmSync(os.tmpdir(), { recursive: true, force: true });
  t.notOk(fs.existsSync(os.tmpdir()), 'gone');
  t.end();
});
