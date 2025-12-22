// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  parseUnreadCountFromTitle,
  isRecallPlaceholderText,
} = require('../assets/hooks/platform-observer.js');
const { buildCleanChromeUserAgent } = require('../dist-electron/main/webview-observer.js');

test('platform-observer parses unread badge counts for all 5 platforms', () => {
  assert.equal(parseUnreadCountFromTitle('(3) Zalo'), 3);
  assert.equal(parseUnreadCountFromTitle('(12) Messenger'), 12);
  assert.equal(parseUnreadCountFromTitle('Telegram (5)'), 5);
  assert.equal(parseUnreadCountFromTitle('(1) WhatsApp'), 1);
  assert.equal(parseUnreadCountFromTitle('(7) Instagram • Direct'), 7);
  assert.equal(parseUnreadCountFromTitle('Zalo Web'), 0);
});

test('platform-observer detects multi-language unsend/delete placeholders', () => {
  assert.equal(isRecallPlaceholderText('Bạn đã thu hồi một tin nhắn'), true);
  assert.equal(isRecallPlaceholderText('You unsent a message'), true);
  assert.equal(isRecallPlaceholderText('This message was deleted'), true);
  assert.equal(isRecallPlaceholderText('Tin nhắn đã được thu hồi'), true);
  assert.equal(isRecallPlaceholderText('Hẹn mai 9h họp nhé'), false);
});

test('buildCleanChromeUserAgent strips Electron token for WhatsApp/Messenger compatibility', () => {
  const raw =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) omni-recall/1.0.0 Chrome/134.0.0.0 Electron/36.2.0 Safari/537.36';
  const clean = buildCleanChromeUserAgent(raw);
  assert.equal(clean.includes('Electron/'), false);
  assert.equal(clean.includes('omni-recall/'), false);
  assert.equal(clean.includes('Chrome/134.0.0.0'), true);
});
