/** Real signed synthetic fixtures made BEFORE in2a at bb61d5606. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { initializeInstance } from 'setup/initialization';
import { registerPostingGate } from 'models/posting/gate';
import {
  postingContent,
  contentHashOf,
  canonicalJSON,
} from 'models/posting/postingContent';
import { approvalsPostingGate } from '../postingGate';
import { invokeAgentTool } from '../invoke';
const fixtures = path.join(
  __dirname,
  '../../tests/fixtures/approval-content-in2a'
);
for (const code of ['vn', 'us'])
  test(`${code}: approval made before InvoiceNow remains byte-identical and posts after upgrade`, async (t) => {
    const oldToken = process.env.PACIOLI_APPROVER_TOKEN;
    const oldAgentToken = process.env.PACIOLI_AGENT_TOOL_TOKEN;
    process.env.PACIOLI_APPROVER_TOKEN =
      'synthetic-in2a-approver-token-0123456789';
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-in2a-upgrade-'));
    const dbPath = path.join(dir, 'synthetic.books.db');
    fs.copyFileSync(path.join(fixtures, `${code}.books.db`), dbPath);
    const pinned = JSON.parse(
      fs.readFileSync(path.join(fixtures, `${code}.json`), 'utf8')
    );
    const fyo = new Fyo({
      DatabaseDemux: DatabaseManager,
      AuthDemux: DummyAuthDemux,
      isTest: true,
      isElectron: false,
    });
    try {
      fyo.store.appVersion = '0.37.0';
      registerPostingGate(fyo, approvalsPostingGate);
      await initializeInstance(dbPath, false, '', fyo);
      const doc = await fyo.doc.getDoc('SalesInvoice', pinned.name);
      await doc.sync();
      t.equal(
        canonicalJSON(postingContent(doc)),
        canonicalJSON(pinned.content),
        'canonical content byte-identical'
      );
      t.equal(
        contentHashOf(postingContent(doc)),
        pinned.hash,
        'exact original hash'
      );
      t.notOk(postingContent(doc).invoiceNow, 'no Singapore block');
      const approval = (
        await invokeAgentTool(fyo, 'get_approval', { id: pinned.approval })
      ).result as { effectiveStatus: string; current: boolean };
      t.equal(
        approval.effectiveStatus,
        'approved',
        'original signature still approved'
      );
      t.equal(approval.current, true, 'original signature current');
      await invokeAgentTool(fyo, 'submit_document', {
        schemaName: 'SalesInvoice',
        name: pinned.name,
        agentId: 'fixture-agent',
        reason: 'Post upgrade compatibility',
        idempotencyKey: `in2a-post-${code}`,
      });
      const posted = (await fyo.db.get('SalesInvoice', pinned.name)) as Record<
        string,
        unknown
      >;
      t.ok(posted.submitted, 'old approval posts through the real gate');
      t.ok(posted.documentUuid, 'posted UUID assigned');
    } finally {
      await fyo.close();
      if (oldToken === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
      else process.env.PACIOLI_APPROVER_TOKEN = oldToken;
      if (oldAgentToken === undefined)
        delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
      else process.env.PACIOLI_AGENT_TOOL_TOKEN = oldAgentToken;
    }
    t.end();
  });
