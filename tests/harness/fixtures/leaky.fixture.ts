/**
 * #55 fixture (run by tests/harness/testIsolate.spec.ts, not by the suite):
 * leaves everything changed, at load and in a test.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { Widget } from './widget';

// Its own setup, at load: the harness gives it back to this file's tests.
process.env.PACIOLI_ISOLATE_LOAD = 'leaky';
Widget.prototype.name = () => 'patched at load';
const loadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-leaky-load-'));

test('leaky: sees its own load-time setup', (t) => {
  t.equal(process.env.PACIOLI_ISOLATE_LOAD, 'leaky', 'its env');
  t.equal(process.env.PACIOLI_ISOLATE_OTHER, undefined, "not the other file's");
  t.equal(new Widget().name(), 'patched at load', 'its patch');
  t.notOk('label' in Widget.prototype, "not the other file's patch");
  t.ok(fs.existsSync(loadDir), 'its temp folder');
  t.end();
});

test('leaky: leaves things changed', (t) => {
  process.env.PACIOLI_ISOLATE_TEST = 'leaked';
  process.umask(0o077);
  process.chdir(os.tmpdir());
  (Widget as unknown as { extra: () => number }).extra = () => 1;
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-leaky-test-'));
  t.pass('changed');
  t.end();
});
