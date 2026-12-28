/**
 * #46 (agent-dev r85 note 2, lead tools-task r49 item 2a): which code
 * posts, held to the code rather than to a list of names.
 *
 * Posting goes through the approval core, which since #46 P3 verifies a
 * decision with its own company's approver token (core-dev-2's e171843e).
 * A new tool that posts as a side effect would still be a new way in to
 * that core, so it should be looked at, not found later. This spec reads
 * the code with the TypeScript checker and follows calls from each tool's
 * `run`, through the project's own functions and methods, to the postings:
 * - `submit` / `cancel` on a document (Doc's, or a model's override);
 * - postApprovedBatch, postUiApproval, postUiBatch;
 * - signing: decideApproval, decideBatch (agent-dev r89 note 2). No tool
 *   may reach these: agents never approve.
 * The tools that reach one must be exactly POSTING_TOOLS below. Outside the
 * tools, the functions that post directly are a known list (the approver's
 * routes and the dev-only import trace); a new one fails here so that it is
 * looked at.
 *
 * The walk itself is postingWalk.ts, in a process of its own.
 *
 * (Until P3 the list was also the posting block's: invokeAgentTool refused
 * these tools for any company but main.)
 *
 * A reference counts as a call (verifier-2 r47 note 1): `d.submit` taken
 * as a value or bound, `d['submit']`, a posting function passed along.
 * What it can't follow: a value typed `any`, a computed property name, or
 * a table of functions. The tools call the core directly, and the three
 * posting tools are found, which shows the walk works.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { AGENT_TOOLS } from '../registry';
import type { PostingWalk } from './postingWalk';

/** The tools that post (or reverse) a document. */
const POSTING_TOOLS = ['submit_document', 'submit_batch', 'cancel_document'];

let walk: PostingWalk;

test('#46: every registered tool is read here', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-posting-'));
  const answer = path.join(dir, 'walk.json');
  const run = spawnSync(
    './scripts/runner.sh',
    ['agent-tools/tests/postingWalk.ts', answer],
    { cwd: path.resolve(__dirname, '..', '..'), encoding: 'utf8' }
  );
  t.equal(run.status, 0, `the walk ends well ${run.stderr.slice(-2000)}`);
  walk = JSON.parse(fs.readFileSync(answer, 'utf8')) as PostingWalk;
  fs.rmSync(dir, { recursive: true, force: true });
  const unnamed = walk.tools.filter((d) => !d.names).map((d) => d.where);
  t.deepEqual(unnamed, [], "each tool definition's name is known");
  const found = new Set(walk.tools.flatMap((d) => d.names ?? []));
  const missing = Object.keys(AGENT_TOOLS).filter((name) => !found.has(name));
  t.deepEqual(
    missing,
    [],
    'each tool in the registry has its definition found in the code'
  );
  t.end();
});

test('#46 (agent-dev r85 note 2): the tools that reach a posting are exactly POSTING_TOOLS', (t) => {
  const registered = new Set(Object.keys(AGENT_TOOLS));
  const posting: Record<string, string[]> = {};
  for (const { names, reaches } of walk.tools)
    if (reaches.length)
      for (const name of names ?? [])
        if (registered.has(name)) posting[name] = reaches;
  t.deepEqual(
    Object.keys(posting).sort(),
    [...POSTING_TOOLS].sort(),
    `posting tools found: ${JSON.stringify(posting)}`
  );
  t.ok(
    ['submit_document', 'cancel_document', 'submit_batch'].every(
      (n) => posting[n]
    ),
    'the walk finds the three known posting tools'
  );
  const signing = Object.entries(posting).filter(([, sinks]) =>
    sinks.some((x) => x === 'decideApproval' || x === 'decideBatch')
  );
  t.deepEqual(
    signing,
    [],
    'no tool reaches decideApproval or decideBatch: agents never approve'
  );
  t.end();
});

test('#46: outside the tools, the functions that post directly are the known ones', (t) => {
  t.deepEqual(
    walk.direct,
    [
      // The approver's routes: `post` only (approverHttp's
      // handleApprovalsRequest), for the request's own company.
      'agent-tools/approverHttp.ts:handleApprovalsRequest -> decideApproval',
      'agent-tools/approverHttp.ts:handleApprovalsRequest -> postUiApproval',
      'agent-tools/approverHttp.ts:handleBatch -> decideBatch',
      'agent-tools/approverHttp.ts:handleBatch -> postUiBatch',
      'agent-tools/approverPost.ts:postUiBatch -> postApprovedBatch',
      // Approving on a person's own device: the same decision, and it needs
      // the passkey's signature first (issue 360). It posts nothing itself.
      'agent-tools/passkeyDecisions.ts:finishDecision -> decideApproval',
      'agent-tools/passkeyDecisions.ts:finishDecision -> decideBatch',
      // Trying what is being approved, then undoing it (issue 259).
      'agent-tools/postingTrial.ts:post -> postApprovedBatch',
      // cancel_document's one way to cancel, which approving also tries (issue 328).
      'agent-tools/tools/invoices.ts:cancelChecked -> fyo/model/doc.ts:cancel',
      'agent-tools/tools/invoices.ts:submitChecked -> fyo/model/doc.ts:submit',
      // Customs papers (issue 403) post nothing. A person's approval makes them
      // stand, or cancels them, in its own transaction; no tool reaches it.
      'agent-tools/vat/customsApproval.ts:carryOut -> fyo/model/doc.ts:cancel',
      'agent-tools/vat/customsApproval.ts:carryOut -> fyo/model/doc.ts:submit',
      // `yarn server:trace`, a dev check on a temp company; no route.
      'server/tools/importTrace.ts:exercise -> decideApproval',
      'server/tools/importTrace.ts:exercise -> models/Transactional/Transactional.ts:submit',
    ],
    'a new function that posts is looked at before it is added here'
  );
  t.end();
});

test("#46 (verifier-2 r127 S4-3): each function in a cycle keeps the cycle's union", (t) => {
  t.ok(walk.cycles > 0, `the walk closes ${walk.cycles} cycles`);
  t.deepEqual(walk.lost, [], 'no member of a cycle keeps less than the union');
  // Today (agent r203) the walk closes 33 cycles, and in each the members
  // already reach the same postings on their own, so a walk keeping only
  // a member's own set gives the same answers: the guard is for the first
  // cycle where that stops being true.
  t.end();
});
