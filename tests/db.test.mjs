// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { OmniDatabase } = require('../dist-electron/main/db.js');

test('OmniDatabase: CRUD accounts across all 5 platforms with isolated partitions', () => {
  const db = new OmniDatabase(':memory:');
  try {
    const platforms = ['zalo', 'messenger', 'telegram', 'whatsapp', 'instagram'];
    const created = platforms.map((p, idx) =>
      db.createAccount({ platform: p, name: `${p}-acc-${idx}`, groupName: idx % 2 === 0 ? 'Cá nhân' : 'CSKH' })
    );
    assert.equal(created.length, 5);
    const partitions = new Set(created.map((a) => a.partition));
    assert.equal(partitions.size, 5);
    for (const acc of created) {
      assert.match(acc.partition, /^persist:omni-acct-[a-z0-9-]+$/);
    }

    const updated = db.updateAccount(created[0].id, {
      name: 'Zalo VIP',
      muted: true,
      hibernated: true,
      zoomFactor: 1.25,
    });
    assert.equal(updated.name, 'Zalo VIP');
    assert.equal(updated.muted, true);
    assert.equal(updated.hibernated, true);
    assert.equal(updated.zoomFactor, 1.25);

    db.deleteAccount(created[4].id, false);
    assert.equal(db.listAccounts().length, 4);
  } finally {
    db.close();
  }
});

test('OmniDatabase: preserves original content on recall placeholder and tracks editHistory', () => {
  const db = new OmniDatabase(':memory:');
  try {
    const zaloA = db.createAccount({ platform: 'zalo', name: 'Zalo A' });
    const zaloB = db.createAccount({ platform: 'zalo', name: 'Zalo B' });

    // Original message in account A
    db.upsertCapturedMessage({
      accountId: zaloA.id,
      platform: 'zalo',
      msgId: '9001001',
      cliMsgId: 'cli-9001',
      conversationId: 'conv-1',
      conversationName: 'Khách hàng A',
      senderId: 'u-10',
      senderName: 'Minh',
      content: 'Báo giá đợt 1 là 10 triệu',
      sentAt: 1700000001000,
    });

    // Edited message -> should keep old text in editHistory
    db.upsertCapturedMessage({
      accountId: zaloA.id,
      platform: 'zalo',
      msgId: '9001001',
      content: 'Báo giá đợt 1 là 12 triệu',
      sentAt: 1700000001000,
    });

    // Placeholder overwrite attempt -> must NOT erase original
    db.upsertCapturedMessage({
      accountId: zaloA.id,
      platform: 'zalo',
      msgId: '9001001',
      msgType: 'chat.undo',
      content: 'Tin nhắn đã được thu hồi',
    });

    const stored = db.getCapturedMessage(zaloA.id, '9001001');
    assert.ok(stored);
    assert.equal(stored.content, 'Báo giá đợt 1 là 12 triệu');
    assert.equal(stored.editHistory.length, 1);
    assert.equal(stored.editHistory[0].content, 'Báo giá đợt 1 là 10 triệu');

    // Recall by cliMsgId resolves original from account A, isolated from account B
    const rec = db.recordRecallEvent({
      accountId: zaloA.id,
      platform: 'zalo',
      cliMsgId: 'cli-9001',
      recallType: 'UNDO_RECALL',
      recalledAt: 1700000020000,
    });
    assert.equal(rec.inserted, true);
    assert.equal(rec.event.recovered, true);
    assert.equal(rec.event.originalText, 'Báo giá đợt 1 là 12 triệu');
    assert.equal(rec.event.editHistory.length, 1);

    // Duplicate recall event must not insert twice
    const dup = db.recordRecallEvent({
      accountId: zaloA.id,
      platform: 'zalo',
      msgId: '9001001',
      recallType: 'WIRE_RECALL',
      recalledAt: 1700000021000,
    });
    assert.equal(dup.inserted, false);

    // Account B has no seed from Account A
    const seedA = db.buildZaloOverlaySeed(zaloA.id);
    const seedB = db.buildZaloOverlaySeed(zaloB.id);
    assert.ok(seedA['9001001']);
    assert.ok(seedA['cli-9001']);
    assert.equal(seedA['9001001'].content, 'Báo giá đợt 1 là 12 triệu');
    assert.equal(Object.keys(seedB).length, 0);
  } finally {
    db.close();
  }
});

test('OmniDatabase: unified notifications and dashboard stats', () => {
  const db = new OmniDatabase(':memory:');
  try {
    const acc = db.createAccount({ platform: 'messenger', name: 'FB Shop' });
    db.setAccountUnread(acc.id, 4);
    const n1 = db.addNotification({
      accountId: acc.id,
      platform: 'messenger',
      title: 'Khách mới',
      body: 'Shop ơi còn size M không?',
    });
    assert.equal(n1.isRead, false);

    const stats = db.getDashboardStats();
    assert.equal(stats.totalAccounts, 1);
    assert.equal(stats.totalUnreadBadge, 4);
    assert.equal(stats.unreadNotifications, 1);

    const unreadLeft = db.markNotificationsRead([n1.id]);
    assert.equal(unreadLeft, 0);
  } finally {
    db.close();
  }
});
