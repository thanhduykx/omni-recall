// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import { createDecipheriv, type DecipherGCM } from 'node:crypto';
import { gunzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import type { MessageQuoteSummary } from '../../shared/types';
import { normalizeTimestampMs } from './recall-utils';

const MAX_FRAME_LIMIT = 4 * 1024 * 1024;

export interface WireProjectedRecord {
  kind: 'msg' | 'recall' | 'reaction' | 'control';
  at: number;
  data: Record<string, unknown>;
}

const BIGINT_ID_KEYS = new Set([
  'msgId',
  'uidFrom',
  'idTo',
  'globalMsgId',
  'cliMsgId',
  'gMsgID',
  'cMsgID',
  'groupId',
  'destId',
  'sourceId',
]);

function parseSafeJson(bytes: Buffer | string): Record<string, unknown> {
  const str = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : bytes;
  // Use reviver with context (Node 22+) so 64-bit numeric IDs do not lose precision
  return JSON.parse(str, function (key, value, context?: { source?: string }) {
    if (BIGINT_ID_KEYS.has(key) && typeof value === 'number') {
      if (context?.source && /^\d+$/.test(context.source)) return context.source;
      if (!Number.isSafeInteger(value)) throw new Error('Unsafe numeric ID');
    }
    return value;
  }) as Record<string, unknown>;
}

function inflatePayload(raw: Buffer): Buffer {
  const options = { maxOutputLength: MAX_FRAME_LIMIT };
  if (raw[0] === 31 && raw[1] === 139) return gunzipSync(raw, options);
  if (raw.length > 1 && (raw[0] & 15) === 8 && raw.readUInt16BE(0) % 31 === 0) {
    return inflateSync(raw, options);
  }
  return inflateRawSync(raw, options);
}

function asId(value: unknown): string | null {
  if (typeof value === 'string' && /^\d{1,128}$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
}

function detectRecallReason(
  message: Record<string, unknown>,
  contentObj: Record<string, unknown> | null
): string | null {
  const type = message.msgType;
  const tl = type != null ? String(type).toLowerCase() : '';
  if (message.e2eeStatus === 3007 || message.e2eeStatus === '3007') return 'e2ee_undo';
  if (type === -27 || tl === '-27' || tl === 'chat.delete.everyone') return 'delete_everyone';
  if (type === -28 || tl === '-28' || tl === 'chat.vanish') return 'vanish';
  if (tl === 'chat.delete') return 'delete';
  if (type === 20 || tl === '20' || tl === 'chat.undo') return 'undo';
  if (contentObj && 'deleteMsg' in contentObj) return 'undo';
  return null;
}

function extractQuote(
  message: Record<string, unknown>,
  conversation: string,
  group: boolean,
  at: number
): { summary: MessageQuoteSummary | null; harvested: WireProjectedRecord | null } {
  const q = message.quote as Record<string, unknown> | undefined;
  if (!q || typeof q !== 'object') return { summary: null, harvested: null };
  const qMsgId = asId(q.globalMsgId ?? q.msgId);
  const qCliId = asId(q.cliMsgId);
  if (!qMsgId && !qCliId) return { summary: null, harvested: null };

  const qFrom = asId(q.ownerId ?? q.uidFrom) || '0';
  const rawDname = q.fromD ?? q.dName;
  const qDname = typeof rawDname === 'string' ? rawDname.trim().slice(0, 256) : '';
  const qTs = normalizeTimestampMs(q.ts, 0) || undefined;
  const rawQText = q.msg ?? q.text ?? q.content;
  let qText = (
    typeof rawQText === 'string'
      ? rawQText
      : rawQText && typeof rawQText === 'object'
        ? String(
            (rawQText as Record<string, unknown>).text ||
              (rawQText as Record<string, unknown>).title ||
              (rawQText as Record<string, unknown>).caption ||
              (rawQText as Record<string, unknown>).description ||
              ''
          )
        : ''
  )
    .trim()
    .slice(0, 4000);

  const qMedia: Record<string, string> = {};
  let att = q.attach as unknown;
  if (typeof att === 'string' && att.trim().startsWith('{')) {
    try {
      att = parseSafeJson(att);
    } catch {
      att = null;
    }
  }
  if (att && typeof att === 'object') {
    const attObj = att as Record<string, unknown>;
    for (const key of [
      'oriUrl',
      'hdUrl',
      'normalUrl',
      'url',
      'stickerUrl',
      'thumbUrl',
      'thumb',
      'href',
      'fileUrl',
      'downloadUrl',
    ]) {
      const v = attObj[key];
      if (typeof v === 'string' && v.length <= 8192 && v.startsWith('https://')) {
        qMedia[key] = v;
      }
    }
    if (!qText) qText = String(attObj.title || attObj.description || '').trim().slice(0, 4000);
  }

  const summary: MessageQuoteSummary = {};
  if (qMsgId) summary.msgId = qMsgId;
  if (qCliId) summary.cliMsgId = qCliId;
  if (qFrom) summary.fromUid = qFrom;
  if (qDname) summary.dName = qDname;
  if (qText) summary.text = qText.slice(0, 1000);
  if (qTs != null) summary.ts = qTs;

  let harvested: WireProjectedRecord | null = null;
  if (qMsgId && (qText || Object.keys(qMedia).length)) {
    const qType =
      typeof q.cliMsgType === 'string' || Number.isSafeInteger(q.cliMsgType)
        ? q.cliMsgType
        : 'webchat';
    const qTo = group || qFrom === '0' ? conversation : '0';
    harvested = {
      kind: 'msg',
      at,
      data: {
        msgId: qMsgId,
        cliMsgId: qCliId || undefined,
        fromUid: qFrom,
        toUid: qTo,
        conversationId: conversation,
        isGroup: group,
        msgType: qType,
        content: qText,
        media: Object.keys(qMedia).length ? qMedia : undefined,
        ts: qTs,
        dName: qDname,
        fromQuote: true,
      },
    };
  }
  return {
    summary: Object.keys(summary).length ? summary : null,
    harvested,
  };
}

export function projectZaloSocketMessages(
  payload: Record<string, unknown>,
  at = Date.now()
): WireProjectedRecord[] {
  const data = (payload?.data as Record<string, unknown>) || payload;
  const records: WireProjectedRecord[] = [];
  const collections: [string, boolean][] = [
    ['msgs', false],
    ['groupMsgs', true],
    ['pageMsgs', false],
  ];

  for (const [field, group] of collections) {
    const messages = data?.[field];
    if (!Array.isArray(messages) || messages.length > 20000) continue;

    for (const rawMsg of messages) {
      if (!rawMsg || typeof rawMsg !== 'object') continue;
      const message = rawMsg as Record<string, unknown>;
      const sender = asId(message.uidFrom);
      const recipient = asId(message.idTo);
      const msgId = asId(message.msgId ?? message.globalMsgId);
      const cliMsgId = asId(message.cliMsgId);
      const ts = normalizeTimestampMs(message.ts, 0) || undefined;
      const convId = group ? recipient : sender && sender !== '0' ? sender : recipient;
      const convName =
        typeof message.convName === 'string' && message.convName.trim()
          ? message.convName.trim().slice(0, 256)
          : undefined;
      const dName =
        typeof message.dName === 'string' && message.dName.trim()
          ? message.dName.trim().slice(0, 256)
          : undefined;

      if (!msgId || !convId) continue;

      let content = message.content;
      if (typeof content === 'string' && content.trim().startsWith('{')) {
        try {
          content = parseSafeJson(content);
        } catch {
          // keep string
        }
      }
      const contentObj =
        content && typeof content === 'object' ? (content as Record<string, unknown>) : null;

      const recallReason = detectRecallReason(message, contentObj);
      if (recallReason) {
        const deleteMsg = (contentObj?.deleteMsg as Record<string, unknown>) || {};
        const target = asId(
          deleteMsg.globalMsgId ?? deleteMsg.msgId ?? message.globalMsgId ?? msgId
        );
        const targetCli = asId(deleteMsg.cliMsgId ?? message.cliMsgId);
        records.push({
          kind: 'recall',
          at,
          data: {
            type: 'WIRE_RECALL',
            recallReason,
            msgIds: [target || targetCli || msgId],
            cliMsgIds: targetCli ? [targetCli] : undefined,
            conversationId: convId,
            convName,
            fromUid: sender || undefined,
            dName,
            sentAt: ts,
          },
        });
        continue;
      }

      if (String(message.msgType || '').toLowerCase() === 'chat.reaction' || contentObj?.rIcon) {
        const rMsg = (contentObj?.rMsg as Record<string, unknown>[])?.[0] || contentObj || {};
        const targetMsgId = asId(rMsg.gMsgID ?? rMsg.globalMsgId ?? rMsg.msgId);
        const targetCliMsgId = asId(rMsg.cMsgID ?? rMsg.cliMsgId);
        if (targetMsgId || targetCliMsgId) {
          records.push({
            kind: 'reaction',
            at,
            data: {
              targetMsgId: targetMsgId || '',
              targetCliMsgId: targetCliMsgId || '',
              conversationId: convId,
              isGroup: group,
              fromUid: sender || '0',
              rIcon: String(contentObj?.rIcon || ''),
              rType: Number(contentObj?.rType ?? 0),
              ts: ts || at,
            },
          });
        }
        continue;
      }

      const media: Record<string, string> = {};
      if (contentObj) {
        for (const key of [
          'oriUrl',
          'hdUrl',
          'normalUrl',
          'thumbUrl',
          'thumb',
          'href',
          'stickerUrl',
          'fileUrl',
          'downloadUrl',
        ]) {
          const val = contentObj[key];
          if (typeof val === 'string' && val.startsWith('https://')) {
            media[key] = val;
          }
        }
      }

      const { summary: quote, harvested } = extractQuote(message, convId, group, at);
      if (harvested) records.push(harvested);

      records.push({
        kind: 'msg',
        at,
        data: {
          msgId,
          cliMsgId: cliMsgId || undefined,
          fromUid: sender || '0',
          toUid: recipient || convId,
          conversationId: convId,
          convName,
          isGroup: group,
          msgType: message.msgType ?? 'webchat',
          content: typeof content === 'string' ? content : contentObj || '',
          media: Object.keys(media).length ? media : undefined,
          quote: quote || undefined,
          ts: ts || at,
          dName,
        },
      });
    }
  }

  // Also parse control / group events containing delete_everyone / undo
  const controls = data?.controls;
  if (Array.isArray(controls) && controls.length <= 5000) {
    for (const rawItem of controls) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const content = item.content as Record<string, unknown> | undefined;
      const act = typeof content?.act === 'string' ? content.act : '';
      const inner = (content?.data as Record<string, unknown>) || content || {};
      const groupId = asId(inner.groupId ?? inner.destId ?? item.idTo);
      const target = asId(inner.globalMsgId ?? inner.msgId);
      const targetCli = asId(inner.cliMsgId);
      if (act && /undo|recall|delete_everyone|vanish/i.test(act) && (target || targetCli) && groupId) {
        records.push({
          kind: 'recall',
          at,
          data: {
            type: 'WIRE_RECALL',
            recallReason: act.includes('delete_everyone')
              ? 'delete_everyone'
              : act.includes('vanish')
                ? 'vanish'
                : 'undo',
            msgIds: [target || targetCli],
            cliMsgIds: targetCli ? [targetCli] : undefined,
            conversationId: groupId,
            fromUid: asId(inner.sourceId ?? inner.uidFrom ?? item.uidFrom) || undefined,
          },
        });
      }
    }
  }

  return records;
}

export class ZaloWireObserver {
  private readonly keys = new Map<string, Buffer>();
  public readonly counts = { wireFrames: 0, wireDecoded: 0, wireSessionKeys: 0 };

  constructor(private readonly onRecord: (record: WireProjectedRecord) => void) {}

  public receive(requestId: string, bytes: Buffer): void {
    this.counts.wireFrames++;
    try {
      if (bytes.length < 4 || bytes.length > MAX_FRAME_LIMIT || bytes[0] !== 1) return;
      const command = bytes.readUInt16LE(1);
      const sub = bytes[3];
      if (command === 2 || command === 4 || bytes.length === 4) return;

      const envelope = parseSafeJson(bytes.subarray(4));
      if (command === 1 && sub === 1) {
        const key = Buffer.from(String(envelope.key || ''), 'base64');
        if (![16, 32].includes(key.length)) return;
        this.close(requestId);
        this.keys.set(requestId, key);
        this.counts.wireSessionKeys++;
        return;
      }

      const mode = envelope.encrypt;
      if (mode !== 0 && mode !== 1 && mode !== 2 && mode !== 3) return;

      let payload: Record<string, unknown>;
      if (mode === 0) {
        payload =
          typeof envelope.data === 'string'
            ? parseSafeJson(envelope.data)
            : (envelope.data as Record<string, unknown>);
      } else {
        if (typeof envelope.data !== 'string' || envelope.data.length > MAX_FRAME_LIMIT) return;
        let raw = Buffer.from(
          mode >= 2 ? decodeURIComponent(envelope.data) : envelope.data,
          'base64'
        );
        if (mode >= 2) {
          const key = this.keys.get(requestId);
          if (!key || raw.length < 48) return;
          const decipher = createDecipheriv(
            `aes-${key.length * 8}-gcm`,
            key,
            raw.subarray(0, 16)
          ) as DecipherGCM;
          decipher.setAAD(raw.subarray(16, 32));
          decipher.setAuthTag(raw.subarray(-16));
          raw = Buffer.concat([decipher.update(raw.subarray(32, -16)), decipher.final()]);
        }
        payload = parseSafeJson(mode === 3 ? raw : inflatePayload(raw));
      }

      this.counts.wireDecoded++;
      for (const record of projectZaloSocketMessages(payload)) {
        this.onRecord(record);
      }
    } catch {
      // Ignore control/malformed frames without throwing
    }
  }

  public close(requestId: string): void {
    this.keys.get(requestId)?.fill(0);
    this.keys.delete(requestId);
  }

  public clear(): void {
    for (const key of this.keys.values()) key.fill(0);
    this.keys.clear();
  }
}
