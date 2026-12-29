#!/usr/bin/env node
/*
 * Pacioli: starts the day's test runs on macOS (.github/workflows/macos-daily.yml).
 *
 * GitHub has few Macs for us. A release's tag starts the four files in FILES,
 * and the day's runs of the same commit stood beside them, before the release's
 * own archive. So each file is started on master only if no version tag of
 * the commit has a run of it that is
 *   - waiting or running, or
 *   - green and began in the last 20 hours. An older one doesn't count: some
 *     tests depend on the day, and are to run each day without a new commit.
 * One that failed or was cancelled doesn't count. If GitHub doesn't answer,
 * the file is started: better tested twice than not at all.
 *
 * It looks at GITHUB_SHA and starts on master as it is a moment later: a newer
 * commit is then tested, or one is tested twice.
 *
 * Reads GITHUB_REPOSITORY and GITHUB_SHA, and calls `gh` without a shell.
 * Exit code 1 if a file could not be started.
 */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');

const FILES = [
  'macos-small.yml',
  'macos-test-los-angeles.yml',
  'macos-test-utc.yml',
  'macos-test-vietnam.yml',
];
const HOURS = 20;

/** The tag's run that makes another one needless, or undefined. */
function tagsRun(runs, now) {
  return runs.find((r) => {
    // GitHub gives a tag's name as the run's `head_branch`, and a pull
    // request's own branch, which anybody can name like a version.
    if (!['push', 'workflow_dispatch'].includes(r.event)) return false;
    if (!/^v\d+\.\d+\.\d+$/.test(r.head_branch ?? '')) return false;
    if (r.status !== 'completed') return true;
    const age = now - Date.parse(r.run_started_at ?? r.created_at);
    return r.conclusion === 'success' && age < HOURS * 3600 * 1000;
  });
}

function gh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 60 * 1000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
const why = (e) => String(e.stderr || e.message).trim();

function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha } = process.env;
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '') ||
    !/^[0-9a-f]{40}$/.test(sha ?? '')
  )
    throw new Error('GITHUB_REPOSITORY and GITHUB_SHA are needed');
  const lines = [`Commit ${sha}`];
  for (const file of FILES) {
    const api = `repos/${repo}/actions/workflows/${file}`;
    let run;
    let note = 'no run of a version tag';
    try {
      const answer = gh(['api', `${api}/runs?head_sha=${sha}&per_page=100`]);
      run = tagsRun(JSON.parse(answer).workflow_runs, Date.now());
    } catch (e) {
      note = `GitHub didn't say what runs there are: ${why(e)}`;
    }
    if (run) {
      const state = run.status === 'completed' ? 'green' : run.status;
      lines.push(
        `${file}: left out, ${run.head_branch} has run ${run.id} (${state})`
      );
      continue;
    }
    try {
      gh(['api', '--method', 'POST', `${api}/dispatches`, '-f', 'ref=master']);
      lines.push(`${file}: started on master, ${note}`);
    } catch (e) {
      lines.push(`${file}: NOT STARTED: ${why(e)}`);
      process.exitCode = 1;
    }
  }
  // eslint-disable-next-line no-console
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      lines.map((l) => `- ${l}\n`).join('')
    );
}

module.exports = { FILES, HOURS, tagsRun };

if (require.main === module) main();
