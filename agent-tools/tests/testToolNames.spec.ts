/**
 * Every tool that a description, a message or the agent's skill names is
 * there: `get_approval_batch` stood in a description from v0.4.67 to v0.4.70,
 * and the tool is `get_batch_approval`. A name is one in the form of ours: a
 * word that some tool's name begins with, then more after an underscore.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { AGENT_TOOLS, OWNER_ONLY_ACTIONS, RETIRED_TOOLS } from '../registry';

const root = path.resolve(__dirname, '../..');
function filesIn(dir: string, ends: string): string[] {
  return fs
    .readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((e) => {
      const at = `${dir}/${e.name}`;
      if (e.isDirectory())
        return ['tests', 'node_modules', 'dist'].includes(e.name)
          ? []
          : filesIn(at, ends);
      return e.name.endsWith(ends) ? [at] : [];
    });
}
const verbs = new Set(Object.keys(AGENT_TOOLS).map((n) => n.split('_')[0]));
const NAME = /(?<![\w./$-])[a-z]+(?:_[a-z0-9]+)+(?![\w(-])/g;
const texts = new Map(
  [
    ...filesIn('agent-tools', '.ts'),
    ...filesIn('server', '.ts'),
    ...filesIn('agent-tools', '.md'),
    ...filesIn('plugin', '.md'),
  ].map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')])
);
/** What the code has as a value of its own: what an owner does, a reason. */
const values = new Set(
  [...texts].flatMap(([file, text]) =>
    file.endsWith('.ts')
      ? [...text.matchAll(/'([a-z]+(?:_[a-z0-9]+)+)'/g)].map((m) => m[1])
      : []
  )
);
const missing = (text: string) =>
  [...new Set(text.match(NAME) ?? [])].filter(
    (n) => verbs.has(n.split('_')[0]) && !(n in AGENT_TOOLS) && !values.has(n)
  );
/** Without the lines that are comments: they may tell of a former name. */
const code = (text: string) =>
  text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
    .join('\n');

test('every tool that is named to the agent exists', (t) => {
  t.deepEqual(
    missing('get_approval_batch, get_batch_approval; `list_nothing`'),
    ['get_approval_batch', 'list_nothing'],
    'it sees one that is not there'
  );
  for (const [name, { description }] of Object.entries(AGENT_TOOLS)) {
    const none = missing(description);
    if (none.length) t.fail(`${name}'s description: ${none.join(', ')}`);
  }
  t.ok(texts.size > 300, 'the files are read');
  for (const [file, text] of texts) {
    const none = missing(file.endsWith('.ts') ? code(text) : text).filter(
      // The registry answers for these what to do instead.
      (n) => !(n in RETIRED_TOOLS) && !(n in OWNER_ONLY_ACTIONS)
    );
    if (none.length) t.fail(`${file}: ${none.join(', ')}`);
  }
  t.end();
});
