#!/usr/bin/env node
/*
 * Pacioli (task ci2): how a release's runs on GitHub stand.
 *
 *   node scripts/releaseRuns.js <tag or commit>            every run
 *   node scripts/releaseRuns.js --publish <tag or commit>  those a release
 *                                                          waits for
 *
 * .github/release-runs.json lists the runs a release must have, with their
 * jobs; the list is read from the commit asked about. For each run it prints
 * one of:
 *
 *   green    GitHub ran every listed job, and all of them passed
 *   failed   a job failed; also when another run of the same file is green,
 *            so that no failure is hidden (start the failed one again)
 *   running  waiting or running, and nothing has failed so far; also when
 *            another run of the same file is green: this one may be a failed
 *            one started again
 *   dropped  a job was stopped before its end: GitHub does it when no
 *            machine came, or a person did
 *   missing  no run, or a run without one of the listed jobs
 *
 * Exit code: 0 when all of them are green, 1 when one isn't, 2 when it can't
 * be known (no such commit, no list there, no answer from GitHub).
 *
 * It only reads, through `gh`, and says how to start what has to be started.
 * A pull request's runs don't count: they test a merge, not the commit. Of a
 * commit with a version tag only the tag's runs count (also those started by
 * hand on the tag): on master its tests are left out.
 */
'use strict';
const { execFileSync } = require('child_process');

const LIST = '.github/release-runs.json';

/** How one run stands: `{state, why}`. `jobs`: its latest attempt's. */
function runState(run, jobs, listed) {
  const named = (list) => list.map((j) => j.name).join(', ');
  const done = jobs.filter((j) => j.status === 'completed');
  const bad = done.filter(
    (j) => !['success', 'cancelled', 'skipped'].includes(j.conclusion)
  );
  if (bad.length) return { state: 'failed', why: named(bad) };
  if (run.status !== 'completed' || done.length < jobs.length) {
    const left = jobs.filter((j) => j.status !== 'completed');
    return { state: 'running', why: named(left) || 'its jobs start' };
  }
  if (!['success', 'cancelled'].includes(run.conclusion) && !jobs.length)
    return { state: 'failed', why: `the run itself: ${run.conclusion}` };
  const stopped = done.filter((j) => j.conclusion === 'cancelled');
  if (stopped.length) {
    const why = stopped.map(
      (j) =>
        `${j.name} (${
          j.runner_name ? 'stopped while it ran' : 'no machine came'
        })`
    );
    return { state: 'dropped', why: why.join(', ') };
  }
  const passed = done.filter((j) => j.conclusion === 'success');
  const names = new Set(passed.map((j) => j.name));
  const absent = listed.filter((name) => !names.has(name));
  if (absent.length)
    return { state: 'missing', why: `not run: ${absent.join(', ')}` };
  // Every job passed, and GitHub says otherwise of the run.
  if (run.conclusion !== 'success')
    return { state: 'failed', why: `the run itself: ${run.conclusion}` };
  return { state: 'green', why: `${passed.length} jobs` };
}

/** Of several runs of one file, the one that counts is the first of these. */
const ORDER = ['failed', 'running', 'green', 'dropped', 'missing'];

/**
 * Each listed run's state. `runs`: GitHub's runs of the commit, each with its
 * `jobs`. `tags`: the commit's version tags; GitHub gives a tag's name as the
 * run's `head_branch`.
 */
function releaseState(list, runs, tags = []) {
  return list.map(({ workflow, jobs }) => {
    const states = runs
      .filter(
        (r) =>
          r.path.split('@')[0] === `.github/workflows/${workflow}` &&
          r.event !== 'pull_request' &&
          (!tags.length || tags.includes(r.head_branch))
      )
      .map((r) => ({ workflow, id: r.id, ...runState(r, r.jobs, jobs) }))
      .sort(
        (a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.id - a.id
      );
    return states[0] ?? { workflow, state: 'missing', why: 'no run' };
  });
}

/** What to type to get a run going that isn't. */
function remedy({ workflow, id, state }, repository, ref) {
  if (state === 'dropped' || state === 'failed')
    return `gh run rerun ${id} --failed --repo ${repository}`;
  // GitHub starts a workflow on a branch or a tag, not on a commit.
  const on = /^[0-9a-f]{7,40}$/.test(ref) ? '<its tag>' : ref;
  if (state === 'missing')
    // GitHub needs some seconds after a push; a run started by hand then
    // cancels the push's own.
    return `just pushed? Wait a minute and ask again. If it is still missing: gh workflow run ${workflow} --ref ${on} --repo ${repository}`;
  return '';
}

function fail(message) {
  process.stderr.write(`scripts/releaseRuns.js: ${message}\n`);
  process.exit(2);
}

function output(command, args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** Every item of a list GitHub gives in pages. */
function pages(url, key) {
  const items = [];
  for (let page = 1; ; page++) {
    const answer = JSON.parse(
      output('gh', ['api', `${url}&per_page=100&page=${page}`])
    );
    items.push(...answer[key]);
    if (items.length >= answer.total_count) return items;
    if (!answer[key].length)
      throw new Error(
        `GitHub gave ${items.length} of ${answer.total_count} ${key}`
      );
  }
}

function main() {
  const args = process.argv.slice(2);
  const publish = args.includes('--publish');
  const refs = args.filter((a) => a !== '--publish');
  if (refs.length !== 1 || refs[0].startsWith('-'))
    fail('usage: node scripts/releaseRuns.js [--publish] <tag or commit>');
  const [ref] = refs;
  let sha, list, tags;
  try {
    sha = output('git', ['rev-parse', '--verify', `${ref}^{commit}`]).trim();
  } catch {
    fail(`no commit ${ref} here (git fetch --tags?)`);
  }
  try {
    tags = output('git', ['tag', '--list', 'v*', '--points-at', sha])
      .split('\n')
      .filter(Boolean);
  } catch (e) {
    fail(`the tags of ${ref} can't be read: ${e.stderr || e.message}`);
  }
  try {
    list = JSON.parse(output('git', ['show', `${sha}:${LIST}`]));
  } catch {
    fail(`${ref} has no ${LIST}: it is from before the list`);
  }
  const wanted = list.runs.filter((r) => !publish || r.beforePublishing);
  if (!wanted.length) fail(`${LIST} lists no run`);
  let states;
  try {
    const api = `repos/${list.repository}/actions/runs`;
    const files = wanted.map((r) => `.github/workflows/${r.workflow}`);
    const runs = pages(`${api}?head_sha=${sha}`, 'workflow_runs')
      .filter((r) => files.includes(r.path.split('@')[0]))
      .map((r) => ({
        ...r,
        jobs: pages(`${api}/${r.id}/jobs?filter=latest`, 'jobs'),
      }));
    states = releaseState(wanted, runs, tags);
  } catch (e) {
    fail(`GitHub's answer can't be read: ${e.stderr || e.message}`);
  }
  console.log(`${ref} (${sha})`);
  for (const s of states) {
    console.log(
      `${s.state.padEnd(8)} ${s.workflow}${s.id ? ` ${s.id}` : ''}: ${s.why}`
    );
    const next = remedy(s, list.repository, ref);
    if (next) console.log(`         ${next}`);
  }
  const green = states.filter((s) => s.state === 'green').length;
  console.log(`${green} of ${states.length} green`);
  process.exitCode = green === states.length ? 0 : 1;
}

module.exports = { releaseState, remedy, runState };

if (require.main === module) main();
