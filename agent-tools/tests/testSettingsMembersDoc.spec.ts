/**
 * Task usu1 (Refs #172): APPROVALS.md's table of the settings route's
 * members is the route's own list (settingsSpec in approverHttp.ts), and
 * each action it names is one the code records. A member added to the
 * route without a row fails here.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const dir = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(dir, p), 'utf8');
/** With another member only: in that member's row, not one of its own. */
const NOT_ALONE = ['organizationTypeFrom'];

/** Every .ts file under agent-tools, its specs left out. */
function sources(at = dir): string[] {
  return fs.readdirSync(at, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(at, e.name);
    if (e.isDirectory()) return e.name === 'tests' ? [] : sources(p);
    return e.name.endsWith('.ts') ? [fs.readFileSync(p, 'utf8')] : [];
  });
}

test("APPROVALS.md lists the settings route's members, each with its action", (t) => {
  const route = read('approverHttp.ts');
  const from = route.indexOf('const settingsSpec = s.object({');
  const spec = route.slice(from, route.indexOf('\n});', from));
  const members = [...spec.matchAll(/^ {2}(\w+): s\.optional\(/gm)].map(
    (m) => m[1]
  );
  t.ok(
    members.length > 35,
    `the route's members are found (${members.length})`
  );

  const doc = read('APPROVALS.md');
  const at = doc.indexOf("### The settings route's members");
  const part = doc.slice(at, doc.indexOf('\n## ', at));
  const rows = [...part.matchAll(/^\| `(\w+)` \| (.+) \| `(\w+)` \|$/gm)];
  t.deepEqual(
    rows.map((m) => m[1]).sort(),
    members.filter((m) => !NOT_ALONE.includes(m)).sort(),
    'one row per member'
  );
  for (const m of NOT_ALONE) t.ok(part.includes(`\`${m}\``), `${m} is named`);
  const code = sources().join('\n');
  t.deepEqual(
    rows.map((m) => m[3]).filter((a) => !code.includes(`'${a}'`)),
    [],
    'every action named is in the code'
  );
  t.end();
});
