#!/usr/bin/env node
/**
 * core r103 (brief 10, H1): scripts/test.sh's run in N shards.
 *
 * Each shard is its own tape process over a group of the spec files, so
 * no process holds the whole suite (the macOS legs died of "JavaScript heap
 * out of memory" with one). test.sh has already checked MIN_SPEC_FILES
 * and the count; it calls this only for more than one shard.
 *
 * - **Groups** are balanced by each file's measured time
 *   (tests/shardTimes.json; a file not in it counts as DEFAULT_SECONDS):
 *   the longest first, each into the shard with the least so far.
 * - **The shards run in parallel**, at most as many at once as
 *   `shardCount` says; the others start as one of them ends (`groupCount`).
 *   Each runs as test.sh runs one (`scripts/runner.sh tape -r tests/harness/isolate.ts <files>`), with
 *   its own PTY holder folder (`REALTIMEX_PTY_HOLDER_DIR`) and
 *   `PACIOLI_TEST_SHARD`. Ports are each spec's own (port 0) and temp
 *   folders the harness's own per process (pacioli-run-*), as before.
 * - **One summary:** the shards' TAP is joined into one stream, its tests
 *   numbered again, and given to tap-spec, so the `total:`, `passing:` and
 *   `failing:` lines and the failures' names read as with one process.
 * - **A shard that crashes or is killed** (a signal, or an exit without a
 *   failing test, or no closing plan) is a failing test of its own,
 *   `shard N crashed`, naming the file it was in and all of its files; the
 *   run exits non-zero.
 * - **A run that is stopped** (Ctrl-C, SIGTERM) says what it did until then:
 *   the results of every shard, and for one that hadn't ended a failing test,
 *   `shard N stopped`, naming the file it was in (`stopAll`).
 * - Each shard's time and peak memory (its process tree's resident memory,
 *   sampled every 2 s) are printed after the run, on stderr.
 *
 * `--part i/n` (task ci2) runs one part of the files, for a leg spread over
 * n machines (`partFiles`).
 *
 * `PACIOLI_TEST_RECORD_TIMES=1` writes each file's time to
 * tests/shardTimes.json after a run that passed (tests/harness/isolate.ts
 * measures it).
 */
'use strict';
const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DRAWS } = require('./noGallery.js');

const ROOT = process.cwd();
const TIMES_FILE = path.join(ROOT, 'tests', 'shardTimes.json');
const DEFAULT_SECONDS = 2;
const GB = 2 ** 30;
/** About what one shard takes at its peak (brief 10: 0.8–2.3 GB). */
const MEMORY_PER_SHARD = 2 * GB;
const MAX_DEFAULT_SHARDS = 4;
/**
 * The same for files that somebody named. Such a list can be all browsers and
 * servers, whose processes took 1.8 to 2.7 GB each with 31 files: two of them
 * were killed four times on a machine with 3.9 GB (29 December 2026).
 */
const MEMORY_PER_NAMED = 2.5 * GB;
/**
 * core r142: the most spec files one shard holds. One tape process keeps
 * what each file leaves behind, so its heap grows with the files: on the
 * macOS runner (3 cores, 3.9 GB available, so one shard by memory) 451
 * files in one process died of "JavaScript heap out of memory" at 2.64 GB.
 * imac-shard-plan: 160, not 250, so that runner (3 cores, 7 GB, about
 * 4.2 GB available) takes 3 shards, not 2. Since tests release what their
 * finished tests hold (item 21), a shard of about 160 files peaks at 0.8 to
 * 1.1 GB of heap, and the 479 files took 631 and 772 s there in 3 shards,
 * against 1,099 to 1,298 s in 2 (GitHub runs 48969525497, 48976436160).
 * The files outgrew that: 1,171 in 3 shards is 390 each, and a shard died at
 * its 1.5 GB (run 51584451480). So there can be more shards than run at once
 * (`groupCount`), and none holds more than this.
 */
const MAX_FILES_PER_SHARD = 160;
const MB = 2 ** 20;
/**
 * core r142: each shard's V8 heap ceiling, from the memory budget: its
 * share of what's available, but never under MIN_HEAP. A ceiling, not a
 * reservation: a shard that needs less takes less.
 * imac-shard-plan: 1.5 GB, not 3 GB. On the macOS runner 3 GB a shard
 * promised more than its 4.2 GB, and the heaps grew into it, so the suite
 * ran slower: 2 shards took 1,099 to 1,298 s at 3 GB and 994 to 1,015 s at
 * 1.5 GB; 3 shards 891 s at 3 GB and 631 to 772 s at 1.5 GB. A shard of
 * MAX_FILES_PER_SHARD files stays well under it (0.8 to 1.1 GB).
 */
const MIN_HEAP = 1.5 * 2 ** 30;

const log = (m) => process.stderr.write(`scripts/test.sh: ${m}\n`);

/* ------------------------------------------------------------------ */
/* How many shards                                                     */
/* ------------------------------------------------------------------ */

/**
 * Memory a new process could have. Linux: Node's freemem is MemAvailable.
 * macOS: its freemem leaves out inactive and purgeable pages, which the
 * system gives back on demand, so vm_stat's are added.
 */
function availableMemory() {
  if (process.platform !== 'darwin') return os.freemem();
  try {
    const out = execFileSync('vm_stat', { encoding: 'utf8' });
    const page = Number(/page size of (\d+) bytes/.exec(out)?.[1] ?? 4096);
    const pages = (name) =>
      Number(new RegExp(`Pages ${name}:\\s+(\\d+)`).exec(out)?.[1] ?? 0);
    return (
      (pages('free') +
        pages('inactive') +
        pages('speculative') +
        pages('purgeable')) *
      page
    );
  } catch {
    return os.freemem();
  }
}

/**
 * `--shards N` / PACIOLI_TEST_SHARDS, else min(4, cores), lowered for
 * memory, but raised (core r142) so no shard holds more than
 * MAX_FILES_PER_SHARD files: with more files than one process holds, more
 * shards of fewer files each take less memory than one that dies.
 */
function shardCount(
  asked,
  fileCount = 0,
  cores = os.availableParallelism?.() ?? os.cpus().length,
  mem = availableMemory()
) {
  if (asked) return { n: asked, why: 'as asked' };
  const byMemory = Math.max(1, Math.floor(mem / MEMORY_PER_SHARD));
  const byFiles = Math.ceil(fileCount / MAX_FILES_PER_SHARD);
  const n = Math.max(
    1,
    Math.min(MAX_DEFAULT_SHARDS, cores, Math.max(byMemory, byFiles))
  );
  const why = `${cores} cores, ${(mem / GB).toFixed(1)} GB available (about ${
    MEMORY_PER_SHARD / GB
  } GB a shard), ${fileCount} files (at most ${MAX_FILES_PER_SHARD} a shard), at most ${MAX_DEFAULT_SHARDS}`;
  return { n, why };
}

/**
 * How many processes several named files run in: one for each core that Node
 * sees (two for each core asked of a farm machine), never more than files, and
 * fewer when memory is short. On a Mac, which somebody works at, at most as
 * many as the full run.
 */
function namedCount(
  fileCount,
  cores = os.availableParallelism?.() ?? os.cpus().length,
  mem = availableMemory(),
  platform = process.platform
) {
  const byMemory = Math.max(1, Math.floor(mem / MEMORY_PER_NAMED));
  const most = platform === 'linux' ? cores : MAX_DEFAULT_SHARDS;
  const n = Math.max(1, Math.min(fileCount, cores, byMemory, most));
  const why = `${fileCount} files named, ${cores} cores, ${(mem / GB).toFixed(
    1
  )} GB available (about ${MEMORY_PER_NAMED / GB} GB each)${
    most < cores ? `, at most ${most} here` : ''
  }; --shards=1 for one process`;
  return { n, why };
}

/**
 * How many shards the files are divided into when `n` run at once: so many
 * that none holds more than MAX_FILES_PER_SHARD files on average, and a
 * multiple of `n`, so that no slot is empty at the end. As asked, if asked.
 */
function groupCount(asked, n, fileCount) {
  if (asked) return n;
  return n * Math.max(1, Math.ceil(fileCount / MAX_FILES_PER_SHARD / n));
}

/**
 * core r142: NODE_OPTIONS for a shard, with its heap ceiling (MB) from the
 * memory budget, unless the caller's NODE_OPTIONS already sets one.
 * `share`: the caller didn't ask for `n` processes, so a ceiling meant for one
 * (6,500 MB on the farm) is lowered to each one's share.
 */
function shardNodeOptions(
  n,
  mem = availableMemory(),
  given = '',
  share = false
) {
  const heap = Math.max(MIN_HEAP, Math.floor(mem / Math.max(1, n)));
  const ceiling = /--max-old-space-size[= ](\d+)/.exec(given);
  if (ceiling && share && n > 1 && Number(ceiling[1]) * MB > heap)
    return given.replace(
      ceiling[0],
      `--max-old-space-size=${Math.floor(heap / MB)}`
    );
  if (/--max-old-space-size/.test(given)) return given;
  return `${given ? `${given} ` : ''}--max-old-space-size=${Math.floor(
    heap / MB
  )}`.trim();
}

/* ------------------------------------------------------------------ */
/* The groups                                                          */
/* ------------------------------------------------------------------ */

function specFiles(args) {
  // As tape itself resolves a pattern, from its own folder (test.sh counts
  // with the same glob).
  const glob = require('module').createRequire(require.resolve('tape'))('glob');
  const files = [];
  const missing = [];
  for (const a of args)
    if (glob.hasMagic(a)) files.push(...glob.sync(a));
    else if (fs.existsSync(a)) files.push(a);
    else missing.push(a);
  // A named file that isn't there fails the run, as tape fails on it in one
  // process (verifier-2 r103 S2-1); test.sh refuses it first.
  if (missing.length) {
    process.stderr.write(
      `scripts/test.sh: no such spec file: ${missing.join(', ')}\n`
    );
    process.exit(1);
  }
  const norm = (f) => path.relative(ROOT, path.resolve(ROOT, f));
  return [...new Set(files.map(norm))].sort();
}

function readTimes() {
  try {
    return JSON.parse(fs.readFileSync(TIMES_FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** Longest first, each into the lightest shard; each shard's files sorted. */
function plan(files, n, times) {
  const weight = (f) =>
    typeof times[f] === 'number' ? times[f] : DEFAULT_SECONDS;
  const shards = Array.from({ length: n }, () => ({ files: [], seconds: 0 }));
  const byWeight = [...files].sort(
    // Not localeCompare: the parts must not depend on a machine's language.
    (a, b) => weight(b) - weight(a) || (a < b ? -1 : 1)
  );
  for (const f of byWeight) {
    const s = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    s.files.push(f);
    s.seconds += weight(f);
  }
  for (const s of shards) s.files.sort();
  return shards.filter((s) => s.files.length);
}

/**
 * Issue 77: a spec that draws the gallery keeps a browser open for minutes. By
 * name they stand near the end of every shard, so twelve shards had twelve
 * browsers at once: 31.0 of a machine's 32 GB. So each shard draws at a time
 * of its own: the first at its start, the last at its end, the others spread
 * between, by the files' measured times.
 */
function drawInTurn(shards, times) {
  const weight = (f) =>
    typeof times[f] === 'number' ? times[f] : DEFAULT_SECONDS;
  const drawing = shards.filter((s) => s.files.some((f) => DRAWS.test(f)));
  for (const [k, s] of drawing.entries()) {
    const draws = s.files.filter((f) => DRAWS.test(f));
    const others = s.files.filter((f) => !DRAWS.test(f));
    const all = others.reduce((sum, f) => sum + weight(f), 0);
    const from = drawing.length > 1 ? (all * k) / (drawing.length - 1) : all;
    let at = 0;
    for (let sum = 0; at < others.length && sum < from; at++)
      sum += weight(others[at]);
    s.files = [...others.slice(0, at), ...draws, ...others.slice(at)];
  }
  return shards;
}

/**
 * Task ci2: the files of part "i/n", for a leg spread over n machines: `plan`
 * again, with a machine for a shard, so each file is in exactly one part.
 * Every machine works it out for itself, from the same commit.
 */
function partFiles(files, part, times) {
  const [i, n] = part.split('/').map(Number);
  return plan(files, n, times)[i - 1]?.files ?? [];
}

/* ------------------------------------------------------------------ */
/* Running                                                             */
/* ------------------------------------------------------------------ */

/** The shards that run now, by index: what `stopAll` needs of them. */
const running = new Map();
/** The run, for `stopAll`: its shards, and the results of those that ended. */
const run = { shards: [], ended: [], joined: false };

/** The resident memory of a process and everything under it, in bytes. */
function treeRss(rootPid) {
  try {
    const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='], {
      encoding: 'utf8',
    });
    const rows = out
      .trim()
      .split('\n')
      .map((l) => l.trim().split(/\s+/).map(Number));
    const kids = new Map();
    for (const [pid, ppid] of rows) {
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(pid);
    }
    const rss = new Map(rows.map(([pid, , kb]) => [pid, kb * 1024]));
    let sum = 0;
    const stack = [rootPid];
    while (stack.length) {
      const p = stack.pop();
      sum += rss.get(p) ?? 0;
      stack.push(...(kids.get(p) ?? []));
    }
    return sum;
  } catch {
    return 0;
  }
}

/** The file a shard was in when it ended (tests/harness/isolate.ts). */
function readAt(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Where a shard crashed, in words. */
function whereOf({ at, shard }) {
  if (!at) return 'before finishing its files';
  const nth = shard.files.indexOf(at.file) + 1;
  return `while ${at.step} ${at.file}${
    nth ? ` (file ${nth} of ${shard.files.length})` : ''
  }`;
}

/** A shard of a stopped run, in words. */
function stoppedWords(r) {
  return r.began
    ? `shard ${r.index + 1} stopped (${r.stopped}) ${whereOf(r)}`
    : `shard ${r.index + 1} had not begun when the run was stopped (${
        r.stopped
      })`;
}

function runShard(index, shard, timesFile, nodeOptions) {
  return new Promise((resolve) => {
    const pty = fs.mkdtempSync(
      path.join(os.tmpdir(), `pacioli-shard${index + 1}-pty-`)
    );
    const env = {
      ...process.env,
      PACIOLI_TEST_SHARD: String(index + 1),
      REALTIMEX_PTY_HOLDER_DIR: pty,
      PACIOLI_TEST_TIMES: timesFile,
      PACIOLI_TEST_AT: path.join(pty, 'at.json'),
      NODE_OPTIONS: nodeOptions,
    };
    const started = Date.now();
    const child = spawn(
      './scripts/runner.sh',
      [
        './node_modules/.bin/tape',
        '-r',
        './tests/harness/isolate.ts',
        ...shard.files,
      ],
      { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true }
    );
    const out = [];
    const atFile = path.join(pty, 'at.json');
    running.set(index, { child, out, atFile });
    child.stdout.on('data', (b) => out.push(b));
    // stderr as it comes, each line named by its shard.
    let partial = '';
    child.stderr.on('data', (b) => {
      const text = partial + b.toString('utf8');
      const lines = text.split('\n');
      partial = lines.pop();
      for (const l of lines)
        process.stderr.write(`[shard ${index + 1}] ${l}\n`);
    });
    let peak = 0;
    const sampler = setInterval(() => {
      peak = Math.max(peak, treeRss(child.pid));
    }, 2000);
    child.on('close', (code, signal) => {
      clearInterval(sampler);
      running.delete(index);
      if (partial) process.stderr.write(`[shard ${index + 1}] ${partial}\n`);
      const at = readAt(atFile);
      fs.rmSync(pty, { recursive: true, force: true });
      const seconds = (Date.now() - started) / 1000;
      log(
        `shard ${index + 1} finished (${
          signal ? `signal ${signal}` : `exit ${code}`
        }) in ${seconds.toFixed(0)} s`
      );
      const result = {
        index,
        shard,
        code,
        signal,
        tap: Buffer.concat(out).toString('utf8'),
        seconds,
        peak,
        at,
      };
      run.ended.push(result);
      resolve(result);
    });
  });
}

/* ------------------------------------------------------------------ */
/* One TAP stream                                                      */
/* ------------------------------------------------------------------ */

const ASSERT = /^(not ok|ok)\s+\d+(.*)$/;
const PLAN = /^\d+\.\.\d+$/;
const FOOTER = /^# (tests|pass|fail) +\d+$|^# ok$/;

/** The shards' TAP as one stream, numbered again; and what it counted. */
function joinTap(results) {
  const lines = ['TAP version 13'];
  let n = 0;
  let failed = 0;
  let crashed = 0;
  for (const r of results) {
    let sawPlan = false;
    let sawFail = false;
    let inYaml = false;
    for (const line of r.tap.split('\n')) {
      if (line === '  ---') inYaml = true;
      else if (line === '  ...') inYaml = false;
      if (line === 'TAP version 13' || FOOTER.test(line)) continue;
      if (PLAN.test(line)) {
        sawPlan = true;
        continue;
      }
      const m = ASSERT.exec(line);
      if (m) {
        n += 1;
        if (m[1] === 'not ok') {
          failed += 1;
          sawFail = true;
        }
        lines.push(`${m[1]} ${n}${m[2]}`);
        continue;
      }
      if (line !== '') lines.push(line);
    }
    // A shard that died inside a failure's block: close it.
    if (inYaml) lines.push('  ...');
    // The run was stopped before this shard ended, or began.
    if (r.stopped) {
      n += 1;
      failed += 1;
      lines.push(`# shard ${r.index + 1} stopped`);
      lines.push(`not ok ${n} ${stoppedWords(r)}`);
      lines.push('  ---');
      lines.push('    operator: stop');
      lines.push('    expected: 0');
      lines.push(`    actual:   ${r.stopped}`);
      lines.push(`    at: shard ${r.index + 1} (${r.shard.files.join(', ')})`);
      lines.push('  ...');
      continue;
    }
    // A shard ended by a signal, or one that failed with no failing test
    // to show for it, or never closed its plan (tape prints it last), even
    // after a failing test (verifier-2 r103 S3-1): it crashed.
    const crash = r.signal !== null || (r.code !== 0 && !sawFail) || !sawPlan;
    if (crash) {
      n += 1;
      failed += 1;
      crashed += 1;
      const how = r.signal ? `signal ${r.signal}` : `exit code ${r.code}`;
      lines.push(`# shard ${r.index + 1} crashed`);
      lines.push(
        `not ok ${n} shard ${r.index + 1} crashed (${how}) ${whereOf(r)}`
      );
      // tap-spec prints a failure only from a block like tape's own.
      lines.push('  ---');
      lines.push('    operator: crash');
      lines.push('    expected: 0');
      lines.push(`    actual:   ${r.signal ?? r.code}`);
      lines.push(`    at: shard ${r.index + 1} (${r.shard.files.join(', ')})`);
      lines.push('  ...');
    }
  }
  lines.push(`1..${n}`, `# tests ${n}`, `# pass  ${n - failed}`);
  lines.push(failed ? `# fail  ${failed}` : '# ok');
  return { text: lines.join('\n') + '\n', failed, crashed };
}

function summarise(results, times) {
  for (const r of results) {
    log(
      `shard ${r.index + 1}: ${r.shard.files.length} files, ${r.seconds.toFixed(
        0
      )} s (planned ${r.shard.seconds.toFixed(0)} s), peak ${(
        r.peak / GB
      ).toFixed(2)} GB`
    );
  }
  if (process.env.PACIOLI_TEST_RECORD_TIMES === '1') {
    const old = readTimes();
    const merged = { ...old, ...times };
    const sorted = Object.fromEntries(
      Object.keys(merged)
        .sort()
        .map((k) => [k, merged[k]])
    );
    fs.writeFileSync(TIMES_FILE, JSON.stringify(sorted, null, 2) + '\n');
    log(
      `wrote ${Object.keys(times).length} files' times to tests/shardTimes.json`
    );
  }
}

function readRunTimes(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    try {
      const { file: f, seconds } = JSON.parse(line);
      // The repo's own spec files only (a spec may run test.sh on files
      // of its own, outside it).
      if (path.isAbsolute(f) || f.startsWith('..')) continue;
      out[f] = Math.round(seconds * 10) / 10;
    } catch {
      // a torn line: skip it
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */

/**
 * Every shard of a stopped run, in order: as it ended, or with what it wrote
 * until now and the file it was in.
 */
function resultsAtStop(signal) {
  const ended = new Map(run.ended.map((r) => [r.index, r]));
  return run.shards.map((shard, index) => {
    if (ended.has(index)) return ended.get(index);
    const now = running.get(index);
    return {
      index,
      shard,
      code: null,
      signal: null,
      stopped: signal,
      began: !!now,
      tap: now ? Buffer.concat(now.out).toString('utf8') : '',
      at: now ? readAt(now.atFile) : null,
    };
  });
}

/** Ctrl-C or a time limit: ends the shards, and says what they did. */
function stopAll(signal) {
  const results = run.joined ? [] : resultsAtStop(signal);
  for (const { child } of running.values()) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // gone already
    }
  }
  log(`stopped by ${signal}: the shards are killed`);
  // First in short, as whoever stops a run may not wait long.
  const stopped = results.filter((r) => r.stopped);
  for (const r of stopped) log(stoppedWords(r));
  if (stopped.length) {
    const { text } = joinTap(results);
    const spec = spawnSync('./node_modules/.bin/tap-spec', [], {
      cwd: ROOT,
      input: text,
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    if (spec.error) fs.writeSync(1, text);
  }
  process.exit(130);
}

/** `work` for each item, at most `n` at once, in order; the results in order. */
async function atMost(n, items, work) {
  const results = [];
  let next = 0;
  const slot = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: n }, slot));
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--how-many') {
    process.stdout.write(String(namedCount(Number(args[1])).n));
    return;
  }
  const asked = Number(process.env.PACIOLI_TEST_SHARDS_ASKED || 0);
  const named = !asked && !!process.env.PACIOLI_TEST_NAMED;
  const part = process.env.PACIOLI_TEST_PART;
  // Not for a spec that runs test.sh itself.
  delete process.env.PACIOLI_TEST_PART;
  delete process.env.PACIOLI_TEST_NAMED;
  const all = specFiles(args);
  const files = part ? partFiles(all, part, readTimes()) : all;
  if (part) {
    log(`part ${part}: ${files.length} of ${all.length} spec files`);
    if (!files.length) {
      log(`part ${part} has no spec file: the run fails`);
      process.exit(1);
    }
  }
  const { n, why } = named
    ? namedCount(files.length)
    : shardCount(asked, files.length);
  const groups = groupCount(asked, n, files.length);
  const known = readTimes();
  const shards = drawInTurn(
    plan(files, Math.min(groups, files.length), known),
    known
  );
  const atOnce = Math.min(n, shards.length);
  run.shards = shards;
  const nodeOptions = shardNodeOptions(
    atOnce,
    availableMemory(),
    process.env.NODE_OPTIONS ?? '',
    named
  );
  log(
    `${shards.length} shards (${why}), ${atOnce} at once, each with ${nodeOptions}:`
  );
  for (const [i, s] of shards.entries())
    log(
      `  shard ${i + 1}: ${s.files.length} files, about ${s.seconds.toFixed(
        0
      )} s`
    );
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(sig, () => stopAll(sig));

  const timesFile = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-shard-times-')),
    'times.jsonl'
  );
  const results = await atMost(atOnce, shards, (s, i) =>
    runShard(i, s, timesFile, nodeOptions)
  );
  run.joined = true;
  const joined = joinTap(results);
  // The files this run was given (a spec may run tape on fixtures of its own).
  const given = new Set(files);
  const times = Object.fromEntries(
    Object.entries(readRunTimes(timesFile)).filter(([f]) => given.has(f))
  );
  fs.rmSync(path.dirname(timesFile), { recursive: true, force: true });

  const spec = spawn('./node_modules/.bin/tap-spec', [], {
    cwd: ROOT,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  spec.stdin.end(joined.text);
  const specCode = await new Promise((r) => spec.on('close', (c) => r(c)));

  summarise(results, joined.failed === 0 ? times : {});
  if (joined.crashed) log(`${joined.crashed} shard(s) crashed: the run fails`);
  const shardFailed = results.some((r) => r.code !== 0 || r.signal);
  process.exit(joined.failed || shardFailed || specCode ? 1 : 0);
}

module.exports = {
  atMost,
  drawInTurn,
  groupCount,
  joinTap,
  namedCount,
  partFiles,
  plan,
  shardCount,
  shardNodeOptions,
};

if (require.main === module) {
  main().catch((e) => {
    log(String(e?.stack ?? e));
    process.exit(1);
  });
}
