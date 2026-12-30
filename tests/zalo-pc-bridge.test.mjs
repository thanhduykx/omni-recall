// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { OmniDatabase } = require('../dist-electron/main/db.js');
const { ZaloPcBridge } = require('../dist-electron/main/recall/zalo-pc-bridge.js');
const { serializeRecallsExport } = require('../dist-electron/main/recall/recall-utils.js');

test('ZaloPcBridge syncs live from mock Zalo Recall server and imports example data + .zcap.gz', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-bridge-'));
  const db = new OmniDatabase(':memory:');

  // Start mock Zalo Recall HTTP server
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
    if (req.url?.startsWith('/api/stats')) {
      res.end(JSON.stringify({ revision: 'inst1:5', messages: 1, recalls: 1 }));
    } else if (req.url?.startsWith('/api/search')) {
      res.end(
        JSON.stringify({
          results: [
            {
              msgId: 'pc-100',
              fromUid: '555',
              fromName: 'Zalo PC User',
              conversationId: 'conv-pc',
              convName: 'Nhóm Zalo PC',
              isGroup: true,
              ts: 1700000010000,
              text: 'Tin đồng bộ từ Zalo PC',
            },
          ],
        })
      );
    } else if (req.url?.startsWith('/api/recalled')) {
      res.end(
        JSON.stringify({
          recalls: [
            {
              at: 1700000020000,
              type: 'UNDO_RECALL',
              recallReason: 'undo',
              conversationId: 'conv-pc',
              convName: 'Nhóm Zalo PC',
              items: [
                {
                  msgId: 'pc-100',
                  from: '555',
                  fromName: 'Zalo PC User',
                  ts: 1700000010000,
                  recovered: true,
                  text: 'Tin đồng bộ từ Zalo PC',
                },
              ],
            },
          ],
        })
      );
    } else {
      res.end('{}');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    db.updateSettings({ zaloPcBridgeUrl: `http://127.0.0.1:${port}` });
    const bridge = new ZaloPcBridge({ db, mediaRootDir: tmpDir });

    const syncRes = await bridge.syncNow(true);
    assert.equal(syncRes.status.connected, true);
    assert.equal(syncRes.syncedMessages, 1);
    assert.equal(syncRes.syncedRecalls, 1);

    // Import from isolated fixture directory inside tests/fixtures
    const fixtureDir = path.resolve(process.cwd(), 'tests/fixtures');
    const dirImport = await bridge.importFromDirectory(fixtureDir);
    assert.ok(dirImport.messagesImported >= 3);
    assert.ok(dirImport.recallsImported >= 1);

    const namedArchive = path.join(tmpDir, 'named-archive');
    fs.mkdirSync(namedArchive);
    fs.writeFileSync(path.join(namedArchive, 'names.jsonl'), [
      JSON.stringify({ uid: '12345678', name: 'An Nguyen' }),
      '{corrupt line',
      JSON.stringify({ uid: 42, name: 'Invalid UID' }),
    ].join('\n'));
    fs.writeFileSync(path.join(namedArchive, 'messages.jsonl'), JSON.stringify({
      msgId: 'named-archive-message',
      fromUid: '12345678',
      content: 'Imported message without a display name',
    }));
    assert.equal((await bridge.importFromDirectory(namedArchive)).messagesImported, 1);
    assert.equal(db.resolveContactName('zalo-pc-bridge', '12345678'), 'An Nguyen');
    assert.equal(db.resolveContactName('zalo-pc-bridge', '42'), '42');

    // Create and import a .zcap.gz archive matching archive-backup.mjs format
    const imgBytes = Buffer.from('fake-png-content');
    const sha = createHash('sha256').update(imgBytes).digest('hex');
    const zcapLines = [
      JSON.stringify({ format: 'zcap-archive', version: 1 }),
      JSON.stringify({
        kind: 'message',
        value: {
          msgId: 'zcap-1',
          conversationId: 'c-zcap',
          convName: 'Backup Chat',
          fromUid: '99',
          dName: 'Người gửi Backup',
          content: 'Nội dung trong file zcap.gz',
          mediaLocal: 'media/sample.png',
          ts: 1700000050000,
        },
      }),
      JSON.stringify({
        kind: 'recall',
        value: {
          type: 'UNDO_RECALL',
          at: 1700000060000,
          conversationId: 'c-zcap',
          msgIds: ['zcap-1'],
          originals: [
            {
              msgId: 'zcap-1',
              fromUid: '99',
              dName: 'Người gửi Backup',
              content: 'Nội dung trong file zcap.gz',
              mediaLocal: 'media/sample.png',
              ts: 1700000050000,
            },
          ],
        },
      }),
      JSON.stringify({ kind: 'file', name: 'sample.png' }),
      JSON.stringify({ kind: 'chunk', bytes: imgBytes.toString('base64') }),
      JSON.stringify({ kind: 'endFile', sha256: sha }),
      JSON.stringify({ kind: 'complete' }),
    ];
    const zcapFile = path.join(tmpDir, 'test-backup.zcap.gz');
    fs.writeFileSync(zcapFile, gzipSync(Buffer.from(zcapLines.join('\n') + '\n')));

    const zcapImport = await bridge.importZcapBackupFile(zcapFile);
    assert.equal(zcapImport.messagesImported, 1);
    assert.equal(zcapImport.recallsImported, 1);
    assert.equal(zcapImport.mediaCopied, 1);

    // Export CSV formula injection protection check
    db.recordRecallEvent({
      accountId: 'zalo-pc-bridge',
      platform: 'zalo_pc',
      msgId: 'csv-formula-test',
      recallType: 'UNDO_RECALL',
      fallbackText: '=cmd|calc',
    });
    const recallList = db.queryRecalls({ limit: 50 }).items;
    const csv = serializeRecallsExport(recallList, 'csv');
    assert.ok(csv.includes("'=cmd|calc"));
  } finally {
    server.closeAllConnections?.();
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
