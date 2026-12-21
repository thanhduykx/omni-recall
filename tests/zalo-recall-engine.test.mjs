// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ZaloWireObserver } = require('../dist-electron/main/recall/zalo-wire.js');

function buildFrame(command, sub, obj) {
  const header = Buffer.alloc(4);
  header[0] = 1;
  header.writeUInt16LE(command, 1);
  header[3] = sub;
  return Buffer.concat([header, Buffer.from(JSON.stringify(obj), 'utf8')]);
}

test('ZaloWireObserver decodes plain (encrypt=0), deflate (encrypt=1), and AES-GCM (encrypt=2) frames', () => {
  const records = [];
  const wire = new ZaloWireObserver((rec) => records.push(rec));

  // 1. Plain frame (encrypt=0) with large numeric msgId in raw JSON preserved as string
  const plainJson =
    '{"encrypt":0,"data":{"data":{"msgs":[{"msgId":9007199254740995,"cliMsgId":"777001","uidFrom":"123456","idTo":"0","dName":"Nguyễn Văn A","ts":1700000000000,"content":"Tin nhắn plain qua WebSocket","msgType":"webchat"}]}}}';
  const h = Buffer.alloc(4);
  h[0] = 1;
  h.writeUInt16LE(501, 1);
  h[3] = 0;
  wire.receive('req-1', Buffer.concat([h, Buffer.from(plainJson, 'utf8')]));

  // 2. Deflate frame (encrypt=1)
  const deflated = deflateSync(
    Buffer.from(
      JSON.stringify({
        data: {
          groupMsgs: [
            {
              msgId: '888002',
              cliMsgId: '888002',
              uidFrom: '222',
              idTo: '999888777',
              dName: 'Trần B',
              ts: 1700000005000,
              content: 'Tin nhắn nhóm nén deflate',
              msgType: 'webchat',
            },
          ],
        },
      })
    )
  ).toString('base64');
  wire.receive('req-1', buildFrame(501, 0, { encrypt: 1, data: deflated }));

  // 3. Key exchange + AES-256-GCM encrypted WIRE_RECALL frame (encrypt=2)
  const sessionKey = randomBytes(32);
  wire.receive('req-1', buildFrame(1, 1, { key: sessionKey.toString('base64') }));

  const recallPlain = deflateSync(
    Buffer.from(
      JSON.stringify({
        data: {
          msgs: [
            {
              msgId: '999003',
              cliMsgId: '777001',
              uidFrom: '123456',
              idTo: '0',
              msgType: 'chat.undo',
              content: JSON.stringify({
                deleteMsg: {
                  globalMsgId: '9007199254740995',
                  cliMsgId: '777001',
                },
              }),
            },
          ],
        },
      })
    )
  );
  const iv = randomBytes(16);
  const aad = randomBytes(16);
  const cipher = createCipheriv('aes-256-gcm', sessionKey, iv);
  cipher.setAAD(aad);
  const enc = Buffer.concat([cipher.update(recallPlain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const sealed = Buffer.concat([iv, aad, enc, tag]).toString('base64');

  wire.receive('req-1', buildFrame(501, 0, { encrypt: 2, data: encodeURIComponent(sealed) }));

  assert.equal(records.length, 3);
  assert.equal(records[0].kind, 'msg');
  assert.equal(records[0].data.msgId, '9007199254740995');
  assert.equal(records[1].kind, 'msg');
  assert.equal(records[1].data.isGroup, true);
  assert.equal(records[2].kind, 'recall');
  assert.equal(records[2].data.type, 'WIRE_RECALL');
  assert.deepEqual(records[2].data.msgIds, ['9007199254740995']);
});
