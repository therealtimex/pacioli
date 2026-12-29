/**
 * Task ci2: .github/workflows, read as text (no YAML reader is a dependency).
 * - .github/release-runs.json lists every run a v* tag starts, with its jobs'
 *   names as GitHub gives them.
 * - The test legs: Ubuntu and macOS run the same time zones, and in each of
 *   them the parts are one whole, with every spec file in exactly one.
 * - macos-small runs what Ubuntu runs in run-month's jobs and ui-build: a
 *   country added to one and not to the other fails here.
 * - A push to master starts one Mac job, and runs to its end on Ubuntu.
 * - A release commit is tested on its tag only.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { trackedSpecs } = require(path.join(
  ROOT,
  'scripts',
  'specFloor.js'
)) as { trackedSpecs: (root: string) => string[] };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { partFiles } = require(path.join(ROOT, 'scripts', 'testShards.js')) as {
  partFiles: (
    files: string[],
    part: string,
    times: Record<string, number>
  ) => string[];
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { FILES } = require(path.join(ROOT, 'scripts', 'dailyMacs.js')) as {
  FILES: string[];
};

const FOLDER = path.join(ROOT, '.github', 'workflows');
/** Each workflow file's text, without its comments. */
const workflows = new Map(
  fs
    .readdirSync(FOLDER)
    .sort()
    .map((file) => [
      file,
      fs
        .readFileSync(path.join(FOLDER, file), 'utf8')
        .split('\n')
        .filter((l) => !/^\s*#/.test(l))
        .join('\n'),
    ])
);
const list = JSON.parse(
  fs.readFileSync(path.join(ROOT, '.github', 'release-runs.json'), 'utf8')
) as {
  repository: string;
  runs: { workflow: string; beforePublishing: boolean; jobs: string[] }[];
};

const LEG = 'test-leg.yml';
const MACS = [
  'macos-small.yml',
  'macos-test-los-angeles.yml',
  'macos-test-utc.yml',
  'macos-test-vietnam.yml',
];
const DAILY = 'macos-daily.yml';
const ZONES = ['America/Los_Angeles', 'Asia/Ho_Chi_Minh', 'UTC'];

/** A file's jobs, each name with its lines. */
function jobsOf(file: string): [string, string][] {
  const text = workflows.get(file) ?? '';
  const jobs = text.slice(text.indexOf('\njobs:\n') + 7);
  return jobs
    .split(/^ {2}(?=[\w-]+:$)/m)
    .slice(1)
    .map((j) => [j.slice(0, j.indexOf(':')), j]);
}
const job = (file: string, name: string) =>
  jobsOf(file).find(([n]) => n === name)?.[1] ?? '';
/** What starts a file: its lines from `on:` to the next key. */
const startedBy = (file: string) =>
  /^on:\n((?: .*\n|\n)*)/m.exec(workflows.get(file) ?? '')?.[1] ?? '';
/** The `push:` part of it. */
const pushOf = (file: string) =>
  /^ {2}push:\n((?: {4}.*\n)*)/m.exec(startedBy(file))?.[1] ?? '';
/** A job's steps, each from its `- name:`. */
const stepsOf = (text: string) => text.split(/^ {6}(?=- )/m).slice(1);
const all = (text: string, re: RegExp) =>
  [...text.matchAll(re)].map((m) => m.slice(1).join(' | ')).sort();
const unquoted = (s: string) => s.trim().replace(/^'(.*)'$/, '$1');

/** A job's matrix: one row for each machine; one empty row without a matrix. */
function rowsOf(text: string): Record<string, string>[] {
  const matrix = /^ {6}matrix:\n((?: {8}.*\n?)*)/m.exec(text)?.[1] ?? '';
  let rows: Record<string, string>[] = [{}];
  for (const [, key, values] of matrix.matchAll(/^ {8}(\w+): \[(.*)\]$/gm))
    rows = rows.flatMap((row) =>
      values.split(',').map((v) => ({ ...row, [key]: unquoted(v) }))
    );
  if (Object.keys(rows[0]).length) return rows;
  const included = [...matrix.matchAll(/^ {10}- (\w+): (.*)$/gm)];
  return included.length
    ? included.map(([, key, value]) => ({ [key]: unquoted(value) }))
    : rows;
}
const filled = (text: string, row: Record<string, string>) =>
  text.replace(/\$\{\{ matrix\.(\w+) \}\}/g, (_, key: string) => row[key]);

/** The names GitHub gives a file's jobs. */
function jobNames(file: string): string[] {
  return jobsOf(file).flatMap(([id, text]) => {
    const name = /^ {4}name: (.*)$/m.exec(text)?.[1];
    const called = /^ {4}uses: \.\/\.github\/workflows\/(\S+)$/m.exec(text);
    return rowsOf(text).flatMap((row) => {
      const values = Object.values(row);
      const own = name
        ? filled(name, row)
        : id + (values.length ? ` (${values.join(', ')})` : '');
      return called
        ? jobNames(called[1]).map((inner) => `${own} / ${inner}`)
        : [own];
    });
  });
}

/** Every call of the test leg by the listed runs: system, time zone, part. */
const legs = list.runs.flatMap(({ workflow }) =>
  jobsOf(workflow)
    .filter(([, text]) => text.includes(`uses: ./.github/workflows/${LEG}`))
    .flatMap(([, text]) =>
      rowsOf(text).map((row) => {
        const given = (key: string) =>
          unquoted(
            filled(
              new RegExp(`^ {6}${key}: (.*)$`, 'm').exec(text)?.[1] ?? '',
              row
            )
          );
        return { os: given('os'), tz: given('tz'), part: given('part') };
      })
    )
);

test('ci: the list has every run a tag starts, and its jobs', (t) => {
  t.deepEqual(
    list.runs.map((r) => r.workflow).sort(),
    [...workflows.keys()].filter((f) => /tags: \['v\*'\]/.test(pushOf(f))),
    'the files a v* tag starts'
  );
  for (const { workflow, jobs } of list.runs) {
    t.ok(jobs.length, `${workflow}: ${jobs.length} jobs`);
    t.deepEqual([...jobs].sort(), jobNames(workflow).sort(), workflow);
  }
  t.deepEqual(
    list.runs.filter((r) => !r.beforePublishing).map((r) => r.workflow),
    [
      'macos-test-utc.yml',
      'macos-test-vietnam.yml',
      'macos-test-los-angeles.yml',
      'macos-small.yml',
    ],
    'only the macOS checks may end after a release is published'
  );
  t.equal(list.repository, 'therealtimex/pacioli');
  t.end();
});

// A job's own condition: 'a release commit is tested on its tag', below.
test('ci: no check of a release is left out, or hides a failure', (t) => {
  for (const { workflow } of list.runs) {
    const text = workflows.get(workflow) ?? '';
    t.notOk(/continue-on-error/.test(text), `${workflow}: no failure hidden`);
    t.notOk(/^ +exclude:/m.test(text), `${workflow}: nothing excluded`);
  }
  const steps = stepsOf(job(LEG, 'run'));
  t.deepEqual(
    steps
      // The gallery's `|| ''` hides nothing: it is inside an expression.
      .filter((s) =>
        /continue-on-error|\|\|/.test(s.replace(/\$\{\{.*?\}\}/g, ''))
      )
      .map((s) => s.split('\n')[0]),
    ['- name: Build the UI and the gallery once'],
    `${LEG}: only the build that the specs do again`
  );
  const tests = steps.filter((s) => s.includes('- name: Run tests\n'));
  t.equal(tests.length, 1);
  t.notOk(/^ +if:/m.test(tests[0]), 'the tests on no condition');
  t.ok(tests[0].includes('TZ: ${{ inputs.tz }}\n'), 'in the time zone given');
  t.ok(
    /run: yarn test --part \$\{\{ inputs\.part \}\} \$\{\{ inputs\.tz != 'Asia\/Ho_Chi_Minh' && '--no-gallery=HEAD' \|\| '' \}\}\n*$/.test(
      tests[0]
    ),
    'and the part given; the gallery is drawn in one zone'
  );
  t.deepEqual(
    [
      ...new Set(
        legs.filter((l) => l.tz === 'Asia/Ho_Chi_Minh').map((l) => l.os)
      ),
    ].sort(),
    ['macos-latest', 'ubuntu-latest'],
    'and that zone is run on both systems'
  );
  t.ok(job(LEG, 'run').includes('runs-on: ${{ inputs.os }}\n'));
  t.end();
});

/** A step as one line, without its name. */
const said = (step: string) => {
  const [name, ...rest] = step.trim().split('\n');
  return (name.startsWith('- name: ') ? rest : [name, ...rest])
    .map((l) => l.trim())
    .join(' ');
};
const SETUP = [
  'uses: actions/checkout@v4',
  "uses: actions/setup-node@v4 with: node-version: '24.22.2'",
];
const INSTALL = 'run: yarn install --frozen-lockfile';
const INSTALLED =
  "if: ${{ !cancelled() && steps.install.outcome == 'success' }}";
const MONTH = 'node tests/invariants/run-month.mjs';
/** Every step of the test runs: a check changed or taken out shows here. */
const STEPS: [file: string, job: string, steps: string[]][] = [
  [
    LEG,
    'run',
    [
      ...SETUP,
      "if: runner.os == 'Linux' run: sudo apt-get update && sudo apt-get install -y zsh",
      INSTALL,
      'continue-on-error: true run: ./scripts/runner.sh ui/tests/prebuilt.ts warm',
      "env: TZ: ${{ inputs.tz }} PACIOLI_TEST_TYPECHECK: '0' run: yarn test --part ${{ inputs.part }} ${{ inputs.tz != 'Asia/Ho_Chi_Minh' && '--no-gallery=HEAD' || '' }}",
    ],
  ],
  [
    'test.yml',
    'typecheck',
    [
      ...SETUP,
      INSTALL,
      'run: node ./node_modules/typescript/bin/tsc -p tsconfig.typecheck.json',
      'run: yarn ui:typecheck',
      'run: yarn gallery:typecheck',
    ],
  ],
  [
    'test.yml',
    'run-month',
    [
      ...SETUP,
      INSTALL,
      `env: TZ: \${{ matrix.tz }} run: >- ${MONTH} --country "\${{ matrix.country }}" --compare-tz "\${{ matrix.compare }}" --port 17439`,
    ],
  ],
  ['test.yml', 'ui-build', [...SETUP, INSTALL, 'run: yarn ui:build']],
  [
    'macos-small.yml',
    'macos-small',
    [
      ...SETUP,
      `id: install ${INSTALL}`,
      `${INSTALLED} env: TZ: UTC run: >- ${MONTH} --country "United States" --compare-tz "Asia/Ho_Chi_Minh" --port 17439`,
      `${INSTALLED} env: TZ: Asia/Ho_Chi_Minh run: >- ${MONTH} --country "Japan" --compare-tz "America/Los_Angeles" --port 17440`,
      `${INSTALLED} env: TZ: America/Los_Angeles run: >- ${MONTH} --country "India" --compare-tz "UTC" --port 17441`,
      `${INSTALLED} run: yarn ui:build`,
    ],
  ],
];

test('ci: every step of the test runs is as written here', (t) => {
  for (const [file, name, steps] of STEPS)
    t.deepEqual(stepsOf(job(file, name)).map(said), steps, `${file}, ${name}`);
  t.deepEqual(
    [LEG, ...list.runs.map((r) => r.workflow)]
      .filter((f) => f !== 'plugin.yml')
      .flatMap((f) =>
        jobsOf(f)
          .filter(([, j]) => /^ {4}steps:/m.test(j))
          .map(([name]) => `${f}, ${name}`)
      )
      .sort(),
    STEPS.map(([file, name]) => `${file}, ${name}`).sort(),
    'and no other job has steps'
  );
  // plugin.yml: by rules, since its steps make files and check nothing twice.
  const plugin = jobsOf('plugin.yml').flatMap(([, j]) => stepsOf(j));
  const one = (re: RegExp) =>
    plugin.filter((s) => re.test(s)).map((s) => s.split('\n')[0]);
  const TAG = ['- name: On a tag, the tag is v<pacioliVersion>'];
  t.deepEqual(one(/^ +if:/m), TAG, 'plugin.yml: one step on a condition');
  t.deepEqual(one(/\|\|/), TAG, 'which ends with an error of its own');
  t.ok(/\|\| \{ echo ".*"; exit 1; \}$/m.test(plugin.join('')));
  t.deepEqual(
    all(workflows.get('plugin.yml') ?? '', /node-version: (.*)$/gm),
    ["'24.22.2'", "'24.22.2'"],
    'the same Node'
  );
  t.end();
});

test('ci: what starts each run, and what cancels it', (t) => {
  const squeezed = (s: string) => s.trim().replace(/\s+/g, ' ');
  const DAY = "schedule: - cron: '0 11 * * *' workflow_dispatch:";
  const MASTER =
    "push: branches: [master] tags: ['v*'] paths-ignore: - '**.md' pull_request: paths-ignore: - '**.md'";
  for (const { workflow } of list.runs) {
    const text = workflows.get(workflow) ?? '';
    const own = /^concurrency:\n((?: .*\n)*)/m.exec(text)?.[1] ?? '';
    if (workflow === 'plugin.yml') {
      t.equal(
        squeezed(startedBy(workflow)),
        "workflow_dispatch: push: tags: ['v*']"
      );
      t.equal(own, '', 'nothing cancels it');
      continue;
    }
    const master = ['test.yml', 'macos-test-vietnam.yml'].includes(workflow);
    t.equal(
      squeezed(startedBy(workflow)),
      `${master ? MASTER : "push: tags: ['v*']"} ${
        workflow === 'test.yml' ? DAY : 'workflow_dispatch:'
      }`,
      `${workflow}: what starts it`
    );
    t.equal(
      squeezed(own),
      `group: ${workflow.replace('.yml', '')}-\${{ github.ref }}-\${{ (${
        workflow === 'test.yml' ? "github.event_name == 'schedule' || " : ''
      }github.event_name == 'workflow_dispatch' || github.ref_type == 'tag') && 'full' || ${
        workflow === 'test.yml'
          ? "github.event_name == 'push' && github.sha || "
          : ''
      }'push' }} cancel-in-progress: true`,
      `${workflow}: what cancels it`
    );
  }
  t.end();
});

test('ci: a release commit is tested on its tag, not on master too', (t) => {
  const UNLESS =
    "${{ github.event_name != 'push' || github.ref != 'refs/heads/master' || !startsWith(github.event.head_commit.message, 'Release v') }}";
  for (const { workflow } of list.runs) {
    const onMaster = /branches: \[master\]/.test(pushOf(workflow));
    for (const [name, text] of jobsOf(workflow))
      t.deepEqual(
        all(text, /^ {4}if: (.*)$/gm),
        onMaster ? [UNLESS] : [],
        `${workflow}, ${name}`
      );
  }
  // GitHub's `&&`, `||`, `!=` and startsWith work as JavaScript's do here.
  type Event = {
    event_name: string;
    ref: string;
    sha: string;
    subject: string;
  };
  const say = (expression: string, e: Event): unknown =>
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    new Function('github', 'startsWith', `return (${expression});`)(
      {
        ...e,
        ref_type: e.ref.startsWith('refs/tags/') ? 'tag' : 'branch',
        event: { head_commit: { message: e.subject } },
      },
      (text: string, start: string) => text.startsWith(start)
    );
  const RELEASE = 'Release v0.4.70 (preview)\n\nIts text';
  const MASTER = 'refs/heads/master';
  const on = (
    event_name: string,
    ref: string,
    subject: string,
    sha = 'a1'
  ) => ({
    event_name,
    ref,
    sha,
    subject,
  });
  const starts = (e: Event) => say(UNLESS.slice(4, -3), e);
  for (const [what, event, want] of [
    ['a release commit on master', on('push', MASTER, RELEASE), false],
    ['its tag', on('push', 'refs/tags/v0.4.70', RELEASE), true],
    ['another commit on master', on('push', MASTER, 'fix: a release'), true],
    ['the night after a release', on('schedule', MASTER, RELEASE), true],
    ['by hand', on('workflow_dispatch', MASTER, RELEASE), true],
    ['a pull request', on('pull_request', 'refs/pull/1/merge', RELEASE), true],
  ] as [string, Event, boolean][])
    t.equal(starts(event), want, what);

  const group = (e: Event) =>
    (
      /^ {2}group: (.*)$/m.exec(workflows.get('test.yml') ?? '')?.[1] ?? ''
    ).replace(/\$\{\{(.*?)\}\}/g, (_, x: string) => String(say(x, e)));
  const cancels = (a: Event, b: Event) => group(a) === group(b);
  const push = on('push', MASTER, 'x', 'a1');
  t.notOk(cancels(push, on('push', MASTER, 'y', 'b2')), 'pushes to master');
  t.notOk(cancels(push, on('push', 'refs/tags/v1', 'x', 'a1')), 'its tag');
  t.notOk(cancels(push, on('schedule', MASTER, 'x', 'a1')), 'the night');
  const pull = (sha: string) =>
    on('pull_request', 'refs/pull/1/merge', '', sha);
  t.ok(cancels(pull('a1'), pull('b2')), 'a newer push to a pull request does');
  t.ok(
    cancels(on('schedule', MASTER, '', 'a1'), on('schedule', MASTER, '', 'b2')),
    'and the next night'
  );
  t.end();
});

test('ci: in each time zone the test parts are one whole, each spec in one', (t) => {
  const times = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'tests', 'shardTimes.json'), 'utf8')
  ) as Record<string, number>;
  // One that has no time yet, as a file added later.
  const specs = [...trackedSpecs(ROOT), 'ui/tests/testAddedLater.spec.ts'];
  t.ok(specs.length > 1000, `${specs.length} spec files`);
  t.deepEqual(
    [...new Set(legs.map((l) => l.os))].sort(),
    ['macos-latest', 'ubuntu-latest'],
    'two systems'
  );
  for (const [os, count] of [
    ['ubuntu-latest', 3],
    ['macos-latest', 1],
  ] as [string, number][]) {
    const here = legs.filter((l) => l.os === os);
    t.deepEqual([...new Set(here.map((l) => l.tz))].sort(), ZONES, os);
    const whole = Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);
    for (const tz of ZONES)
      t.deepEqual(
        here
          .filter((l) => l.tz === tz)
          .map((l) => l.part)
          .sort(),
        whole,
        `${os}, ${tz}: every part, once`
      );
    const files = whole.map((p) => partFiles(specs, p, times));
    t.ok(
      files.every((f) => f.length),
      `${os}: ${files.map((f) => f.length).join(' + ')} files`
    );
    t.deepEqual(
      files.flat().sort(),
      [...specs].sort(),
      `${os}: each file once`
    );
  }
  t.end();
});

test('ci: the macOS job runs every month that Ubuntu runs', (t) => {
  const months = job('test.yml', 'run-month');
  const ubuntu = all(
    months,
    /- country: '([^']+)'\n +tz: '([^']+)'\n +compare: '([^']+)'/g
  );
  const listed = /country: \[([^\]]+)\]/.exec(months)?.[1] ?? '';
  t.deepEqual(
    ubuntu.map((m) => m.split(' | ')[0]),
    all(listed, /'([^']+)'/g),
    'each country has its two time zones'
  );
  const small = job('macos-small.yml', 'macos-small');
  const macos = all(
    small,
    /TZ: (\S+)\n +run: >-\n +node tests\/invariants\/run-month\.mjs\n +--country "([^"]+)"\n +--compare-tz "([^"]+)"/g
  ).map((m) => {
    const [tz, country, compare] = m.split(' | ');
    return [country, tz, compare].join(' | ');
  });
  t.deepEqual(macos.sort(), ubuntu, 'the same countries and time zones');
  t.ok(macos.length >= 3, `${macos.length} months`);
  const ports = all(small, /--port (\d+)/g);
  t.equal(new Set(ports).size, macos.length, 'each on a port of its own');
  t.end();
});

test('ci: a step of the macOS job runs also when an earlier one failed', (t) => {
  const steps = stepsOf(job('macos-small.yml', 'macos-small'));
  const checks = steps.filter((s) => /^ +run: /m.test(s) && !/id: /.test(s));
  t.equal(checks.length, 4, 'three months and the build');
  for (const s of checks)
    t.ok(
      s.includes(
        "if: ${{ !cancelled() && steps.install.outcome == 'success' }}"
      ),
      s.split('\n')[0]
    );
  t.ok(checks.some((s) => s.includes('run: yarn ui:build')));
  t.ok(job('test.yml', 'ui-build').includes('run: yarn ui:build'));
  t.end();
});

test('ci: which runs take a Mac, and when', (t) => {
  const onMac = [...workflows.keys()].filter((f) =>
    /macos-latest/.test(workflows.get(f) ?? '')
  );
  t.deepEqual(onMac, MACS);
  for (const file of MACS) {
    t.equal(jobNames(file).length, 1, `${file}: one job, so one Mac`);
    t.ok(/^ {2}workflow_dispatch:$/m.test(startedBy(file)), 'by hand');
    t.notOk(/schedule/.test(workflows.get(file) ?? ''), 'by no clock itself');
  }
  t.deepEqual(
    MACS.filter((f) => /branches:|pull_request:/.test(startedBy(f))),
    ['macos-test-vietnam.yml'],
    'a push to master or a pull request starts one of them'
  );
  t.deepEqual(
    [...workflows.keys()].filter((f) => /schedule:/.test(startedBy(f))),
    [DAILY, 'test.yml'],
    'what the clock starts'
  );
  // A newer run cancels an older one of its own file only.
  const groups = list.runs
    .map((r) => /^ {2}group: (.*)$/m.exec(workflows.get(r.workflow) ?? '')?.[1])
    .filter(Boolean);
  t.equal(new Set(groups).size, groups.length, 'each its own group');
  t.equal(groups.length, MACS.length + 1);
  t.end();
});

test('ci: the day starts the Macs from one job, which takes nothing from outside', (t) => {
  t.deepEqual(FILES, MACS, 'all four files, and no other');
  const text = workflows.get(DAILY) ?? '';
  t.equal(
    startedBy(DAILY).trim().replace(/\s+/g, ' '),
    "schedule: - cron: '0 11 * * *' workflow_dispatch:",
    'the clock and a person start it, without inputs'
  );
  t.deepEqual(
    jobsOf(DAILY).map(([name]) => name),
    ['start']
  );
  const start = job(DAILY, 'start');
  t.ok(/^permissions: \{\}$/m.test(text), 'the file has no rights');
  t.ok(
    /^ {4}permissions:\n {6}contents: read\n {6}actions: write\n {4}\w/m.test(
      start
    ),
    'its job may read, and start runs'
  );
  t.deepEqual(
    [...workflows.keys()].filter((f) =>
      /actions: write|write-all/.test(workflows.get(f) ?? '')
    ),
    [DAILY],
    'no other file may'
  );
  t.ok(start.includes("if: ${{ github.ref == 'refs/heads/master' }}\n"));
  t.ok(start.includes('runs-on: ubuntu-latest\n'), 'not on a Mac');
  t.deepEqual(
    stepsOf(start).map(said),
    [
      'uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4 with: persist-credentials: false',
      'env: GH_TOKEN: ${{ github.token }} run: node scripts/dailyMacs.js',
    ],
    'its steps: the one action held at a commit, since it gets the token'
  );
  t.notOk(/secrets\.|inputs\.|github\.event\b/.test(text), 'nothing given');
  t.end();
});
