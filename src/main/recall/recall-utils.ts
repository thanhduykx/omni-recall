// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { CapturedMessage, MessageEditEntry, RecallEvent } from '../../shared/types';

export const RECALL_PLACEHOLDER_RE =
  /^\s*[\[(]?(?:(?:(?:bạn |ai đó |.+ )?(?:vừa |đã )?(?:thu h[ồo]i|gỡ|x[oó]a(?:\s+bởi\s+[^.!]+)?)\s+(?:một\s+)?tin nhắn)|(?:tin nhắn(?:\s+này)?\s+(?:đã (?:được |bị )?)?|đã (?:được |bị )?)?(?:thu h[ồo]i|gỡ|x[oó]a(?:\s+bởi\s+[^.!]+)?|tự\s+x[oó]a)|(?:this |the )?message (?:was |has been )?(?:recalled|unsent|deleted(?:\s+by\s+[^.!]+)?)|you (?:unsent|deleted) (?:a|this) message|.+ unsent a message|unsent a message|message unsent|message deleted)[\])\s.!]*$/i;

const RECALL_MSG_TYPES = new Set([
  '20',
  '-27',
  '-28',
  'chat.undo',
  'chat.delete.everyone',
  'chat.delete',
  'chat.vanish',
]);

export function isRecallMsgType(msgType: unknown, content?: unknown, e2eeStatus?: unknown): boolean {
  if (e2eeStatus === 3007 || e2eeStatus === '3007') return true;
  if (content && typeof content === 'object' && 'deleteMsg' in (content as Record<string, unknown>)) {
    return true;
  }
  if (typeof content === 'string' && content.trim().startsWith('{') && content.includes('"deleteMsg"')) {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object' && 'deleteMsg' in parsed) return true;
    } catch {
      // Ignore malformed JSON
    }
  }
  if (msgType == null) return false;
  return RECALL_MSG_TYPES.has(String(msgType).trim().toLowerCase());
}

export function isPlaceholderOrEmptyText(text: unknown): boolean {
  if (text == null) return true;
  if (typeof text === 'string') {
    const trimmed = text.trim();
    if (!trimmed) return true;
    return RECALL_PLACEHOLDER_RE.test(trimmed);
  }
  if (typeof text === 'object') {
    const obj = text as Record<string, unknown>;
    const candidate = obj.title ?? obj.text ?? obj.caption ?? obj.description ?? '';
    return isPlaceholderOrEmptyText(String(candidate ?? ''));
  }
  return false;
}

export function normalizeMessageText(raw: unknown): string {
  if (raw == null) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if ('deleteMsg' in parsed) return '';
          for (const key of ['text', 'title', 'caption', 'description', 'msg']) {
            if (typeof parsed[key] === 'string' && (parsed[key] as string).trim()) {
              return (parsed[key] as string).trim().slice(0, 8000);
            }
          }
        }
      } catch {
        // Keep raw string
      }
    }
    return trimmed.slice(0, 8000);
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if ('deleteMsg' in obj) return '';
    for (const key of ['text', 'title', 'caption', 'description', 'msg', 'message', 'content']) {
      if (typeof obj[key] === 'string' && (obj[key] as string).trim()) {
        return (obj[key] as string).trim().slice(0, 8000);
      }
    }
    try {
      return JSON.stringify(obj).slice(0, 2000);
    } catch {
      return '';
    }
  }
  return String(raw).slice(0, 8000);
}

export function isUsableContent(
  text: string | null | undefined,
  mediaUrl?: string | null,
  mediaLocal?: string | null
): boolean {
  if (mediaLocal || mediaUrl) return true;
  if (!text) return false;
  return !isPlaceholderOrEmptyText(text);
}

const MEDIA_PRIORITY_KEYS = [
  'oriUrl',
  'hdUrl',
  'normalUrl',
  'stickerUrl',
  'fileUrl',
  'downloadUrl',
  'videoUrl',
  'voiceUrl',
  'audioUrl',
  'url',
  'href',
  'thumbUrl',
  'thumb',
  'src',
];

export function pickPrimaryMedia(
  mediaMap?: Record<string, unknown> | null,
  msgType?: unknown
): { mediaUrl: string | null; mediaKind: string | null } {
  const mt = msgType != null ? String(msgType).toLowerCase() : '';
  if (!mediaMap || typeof mediaMap !== 'object') {
    return { mediaUrl: null, mediaKind: null };
  }
  let chosenUrl: string | null = null;
  let chosenKey = '';
  for (const key of MEDIA_PRIORITY_KEYS) {
    const val = mediaMap[key];
    if (typeof val === 'string' && /^https?:\/\//i.test(val.trim())) {
      chosenUrl = val.trim();
      chosenKey = key;
      break;
    }
  }
  if (!chosenUrl) {
    for (const [k, val] of Object.entries(mediaMap)) {
      if (typeof val === 'string' && /^https?:\/\//i.test(val.trim())) {
        chosenUrl = val.trim();
        chosenKey = k;
        break;
      }
    }
  }
  if (!chosenUrl) return { mediaUrl: null, mediaKind: null };

  let kind = 'image';
  if (chosenKey.toLowerCase().includes('sticker') || mt.includes('sticker')) {
    kind = 'sticker';
  } else if (
    chosenKey.toLowerCase().includes('video') ||
    mt.includes('video') ||
    /\.(mp4|webm|mov|mkv)(?:$|\?)/i.test(chosenUrl)
  ) {
    kind = 'video';
  } else if (
    chosenKey.toLowerCase().includes('voice') ||
    chosenKey.toLowerCase().includes('audio') ||
    mt.includes('voice') ||
    /\.(mp3|m4a|aac|ogg|wav|amr)(?:$|\?)/i.test(chosenUrl)
  ) {
    kind = 'audio';
  } else if (
    chosenKey.toLowerCase().includes('file') ||
    mt.includes('file') ||
    /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z)(?:$|\?)/i.test(chosenUrl)
  ) {
    kind = 'file';
  }
  return { mediaUrl: chosenUrl, mediaKind: kind };
}

export function mergeEditHistory(
  existingHistory: MessageEditEntry[],
  previousContent: string,
  incomingContent: string,
  at: number
): MessageEditEntry[] {
  const prevTrimmed = previousContent.trim();
  const nextTrimmed = incomingContent.trim();
  if (
    !prevTrimmed ||
    !nextTrimmed ||
    prevTrimmed === nextTrimmed ||
    isPlaceholderOrEmptyText(prevTrimmed) ||
    isPlaceholderOrEmptyText(nextTrimmed)
  ) {
    return existingHistory;
  }
  const next = [...existingHistory];
  if (!next.length || next[next.length - 1].content !== prevTrimmed) {
    next.push({ at, content: prevTrimmed.slice(0, 4000) });
    if (next.length > 20) next.shift();
  }
  return next;
}

export function normalizeTimestampMs(raw: unknown, fallback = Date.now()): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 10_000_000_000 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw.trim());
    if (Number.isFinite(num) && num > 0) {
      return num < 10_000_000_000 ? Math.round(num * 1000) : Math.round(num);
    }
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

const SAFE_MEDIA_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/jxl': '.jxl',
  'image/bmp': '.bmp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'application/pdf': '.pdf',
};

export async function downloadMediaToLocal(
  url: string,
  mediaRootDir: string,
  accountId: string,
  msgId: string,
  maxBytes = 64 * 1024 * 1024
): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;

  const safeAccount = accountId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const accountDir = path.join(mediaRootDir, safeAccount);
  await fs.promises.mkdir(accountDir, { recursive: true });

  const hashSuffix = createHash('sha256').update(`${msgId}:${url}`).digest('hex').slice(0, 14);
  const safeBase = msgId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'msg';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok || !res.body) return null;

    const ctype = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const urlExtMatch = parsed.pathname.match(
      /\.(png|jpe?g|gif|webp|jxl|bmp|mp4|webm|mov|mp3|m4a|aac|ogg|wav|pdf)$/i
    );
    const ext = urlExtMatch
      ? `.${urlExtMatch[1].toLowerCase().replace('jpeg', 'jpg')}`
      : SAFE_MEDIA_EXT[ctype] || '.bin';

    const fileName = `${safeBase}-${hashSuffix}${ext}`;
    const targetPath = path.join(accountDir, fileName);
    const tempPath = `${targetPath}.part`;

    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        return null;
      }
      chunks.push(Buffer.from(chunk));
    }
    if (total === 0) return null;
    await fs.promises.writeFile(tempPath, Buffer.concat(chunks));
    await fs.promises.rename(tempPath, targetPath);
    return `${safeAccount}/${fileName}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function buildOmniMediaProtocolUrl(relativePath: string | null | undefined): string | undefined {
  if (!relativePath) return undefined;
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = clean.split('/');
  if (parts.length !== 2 || parts.some((p) => !p || p === '..' || p === '.')) return undefined;
  return `omni-media://local/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const formulaSafe = /^[\s]*[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function serializeRecallsExport(items: RecallEvent[], format: 'csv' | 'json'): string {
  if (format === 'json') {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        kind: 'recalls',
        count: items.length,
        items,
      },
      null,
      2
    );
  }
  const columns: (keyof RecallEvent)[] = [
    'recalledAt',
    'sentAt',
    'platform',
    'accountName',
    'conversationName',
    'senderName',
    'recallType',
    'recallReason',
    'recovered',
    'originalText',
    'mediaKind',
    'mediaLocal',
    'msgId',
  ];
  const header = columns.join(',');
  const rows = items.map((item) => columns.map((col) => escapeCsvCell(item[col])).join(','));
  return `\uFEFF${header}\r\n${rows.join('\r\n')}`;
}

export function serializeMessagesExport(items: CapturedMessage[], format: 'csv' | 'json'): string {
  if (format === 'json') {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        kind: 'messages',
        count: items.length,
        items,
      },
      null,
      2
    );
  }
  const columns = [
    'sentAt',
    'platform',
    'accountId',
    'conversationName',
    'senderName',
    'isRecalled',
    'content',
    'mediaKind',
    'mediaLocal',
    'editCount',
    'msgId',
  ];
  const header = columns.join(',');
  const rows = items.map((item) =>
    [
      item.sentAt,
      item.platform,
      item.accountId,
      item.conversationName,
      item.senderName,
      item.isRecalled,
      item.content,
      item.mediaKind ?? '',
      item.mediaLocal ?? '',
      item.editHistory.length,
      item.msgId,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return `\uFEFF${header}\r\n${rows.join('\r\n')}`;
}
