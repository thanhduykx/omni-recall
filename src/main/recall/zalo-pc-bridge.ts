// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { createGunzip } from 'node:zlib';
import type {
  ImportSummary,
  RecallEvent,
  ZaloPcBridgeStatus,
} from '../../shared/types';
import { ZALO_PC_BRIDGE_ACCOUNT_ID } from '../../shared/platforms';
import type { OmniDatabase } from '../db';
import { isPlaceholderOrEmptyText, normalizeMessageText, normalizeTimestampMs } from './recall-utils';

const MAX_ZCAP_BYTES = 512 * 1024 * 1024;

export interface ZaloPcBridgeOptions {
  db: OmniDatabase;
  mediaRootDir: string;
  siblingDataDir?: string | null;
  onRecall?: (event: RecallEvent) => void;
  onStatusChange?: (status: ZaloPcBridgeStatus) => void;
}

export class ZaloPcBridge {
  private timer: NodeJS.Timeout | null = null;
  private syncing = false;
  private status: ZaloPcBridgeStatus;

  constructor(private readonly options: ZaloPcBridgeOptions) {
    const settings = options.db.getSettings();
    this.status = {
      enabled: settings.zaloPcBridgeEnabled,
      url: settings.zaloPcBridgeUrl,
      connected: false,
      lastSyncAt: null,
      lastError: null,
      remoteMessages: 0,
      remoteRecalls: 0,
      remoteRevision: null,
      siblingDataDir: options.siblingDataDir ?? null,
    };
  }

  public getStatus(): ZaloPcBridgeStatus {
    const settings = this.options.db.getSettings();
    this.status.enabled = settings.zaloPcBridgeEnabled;
    this.status.url = settings.zaloPcBridgeUrl;
    return { ...this.status };
  }

  public start(): void {
    this.stop();
    const settings = this.options.db.getSettings();
    if (!settings.zaloPcBridgeEnabled) return;
    this.syncNow().catch(() => {});
    const intervalMs = Math.max(3000, settings.zaloPcBridgePollSec * 1000);
    this.timer = setInterval(() => {
      this.syncNow().catch(() => {});
    }, intervalMs);
    this.timer.unref?.();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public refreshSchedule(): void {
    const settings = this.options.db.getSettings();
    this.status.enabled = settings.zaloPcBridgeEnabled;
    this.status.url = settings.zaloPcBridgeUrl;
    if (settings.zaloPcBridgeEnabled) {
      this.start();
    } else {
      this.stop();
      this.status.connected = false;
      this.options.onStatusChange?.(this.getStatus());
    }
  }

  private emitStatus(): void {
    this.options.onStatusChange?.(this.getStatus());
  }

  public async syncNow(force = false): Promise<{
    status: ZaloPcBridgeStatus;
    syncedMessages: number;
    syncedRecalls: number;
  }> {
    if (this.syncing) {
      return { status: this.getStatus(), syncedMessages: 0, syncedRecalls: 0 };
    }
    const settings = this.options.db.getSettings();
    if (!settings.zaloPcBridgeEnabled && !force) {
      return { status: this.getStatus(), syncedMessages: 0, syncedRecalls: 0 };
    }

    this.syncing = true;
    const baseUrl = settings.zaloPcBridgeUrl.replace(/\/+$/, '');
    let syncedMessages = 0;
    let syncedRecalls = 0;

    try {
      const statsRes = await fetch(`${baseUrl}/api/stats`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!statsRes.ok) {
        throw new Error(`HTTP ${statsRes.status}`);
      }
      const stats = (await statsRes.json()) as {
        revision?: string;
        messages?: number;
        recalls?: number;
      };

      const prevRevision = this.status.remoteRevision;
      this.status.connected = true;
      this.status.lastError = null;
      this.status.remoteMessages = Number(stats.messages || 0);
      this.status.remoteRecalls = Number(stats.recalls || 0);
      this.status.lastSyncAt = Date.now();

      if (!force && prevRevision && stats.revision && prevRevision === stats.revision) {
        this.emitStatus();
        return { status: this.getStatus(), syncedMessages: 0, syncedRecalls: 0 };
      }

      this.status.remoteRevision = stats.revision ? String(stats.revision) : null;

      // Sync recent messages
      const searchRes = await fetch(`${baseUrl}/api/search?limit=500`, {
        signal: AbortSignal.timeout(6000),
      });
      if (searchRes.ok) {
        const searchData = (await searchRes.json()) as {
          results?: Array<{
            msgId: string;
            fromUid?: string;
            fromName?: string;
            conversationId?: string;
            convName?: string;
            isGroup?: boolean;
            ts?: number;
            text?: string;
            media?: string;
            mediaKind?: string;
            editHistory?: { at: number; content: string }[];
            quote?: Record<string, unknown>;
          }>;
        };
        for (const item of searchData.results || []) {
          if (!item?.msgId) continue;
          const upserted = this.options.db.upsertCapturedMessage({
            accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
            platform: 'zalo_pc',
            msgId: String(item.msgId),
            conversationId: item.conversationId || '',
            conversationName: item.convName || '',
            isGroup: Boolean(item.isGroup),
            senderId: item.fromUid || '',
            senderName: item.fromName || '',
            content: item.text || '',
            mediaUrl: item.media || null,
            mediaKind: item.mediaKind || null,
            editHistory: Array.isArray(item.editHistory) ? item.editHistory : undefined,
            quote: item.quote as never,
            sentAt: item.ts || Date.now(),
          });
          if (upserted) syncedMessages++;
        }
      }

      // Sync recall events
      const recallsRes = await fetch(`${baseUrl}/api/recalled?limit=300`, {
        signal: AbortSignal.timeout(6000),
      });
      if (recallsRes.ok) {
        const recallData = (await recallsRes.json()) as {
          recalls?: Array<{
            at?: number;
            sentAt?: number;
            type?: string;
            recallReason?: string;
            conversationId?: string;
            convName?: string;
            items?: Array<{
              msgId?: string;
              from?: string;
              fromName?: string;
              dName?: string;
              ts?: number;
              recovered?: boolean;
              text?: string | null;
              media?: string;
              mediaKind?: string;
            }>;
          }>;
        };
        for (const ev of recallData.recalls || []) {
          for (const item of ev.items || []) {
            if (item.msgId && item.recovered && item.text) {
              this.options.db.upsertCapturedMessage({
                accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
                platform: 'zalo_pc',
                msgId: String(item.msgId),
                conversationId: ev.conversationId || '',
                conversationName: ev.convName || '',
                senderId: item.from || '',
                senderName: item.fromName || item.dName || '',
                content: item.text,
                mediaUrl: item.media || null,
                mediaKind: item.mediaKind || null,
                sentAt: item.ts || ev.sentAt || ev.at || Date.now(),
              });
            }
            const recorded = this.options.db.recordRecallEvent({
              accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
              platform: 'zalo_pc',
              msgId: item.msgId || undefined,
              conversationId: ev.conversationId || '',
              conversationName: ev.convName || '',
              senderId: item.from || '',
              senderName: item.fromName || item.dName || '',
              recallType: ev.type || 'ZALO_PC_BRIDGE',
              recallReason: ev.recallReason || 'undo',
              fallbackText: item.text || null,
              fallbackMediaKind: item.mediaKind || null,
              fallbackMediaUrl: item.media || null,
              sentAt: item.ts || ev.sentAt || null,
              recalledAt: ev.at || Date.now(),
            });
            if (recorded.inserted) {
              syncedRecalls++;
              if (recorded.event.recallType !== 'HISTORY_RECALL') {
                this.options.onRecall?.(recorded.event);
              }
            }
          }
        }
      }

      this.emitStatus();
      return { status: this.getStatus(), syncedMessages, syncedRecalls };
    } catch (error) {
      this.status.connected = false;
      this.status.lastError =
        error instanceof Error ? error.message : 'Không kết nối được Zalo PC Recall';
      this.emitStatus();
      return { status: this.getStatus(), syncedMessages: 0, syncedRecalls: 0 };
    } finally {
      this.syncing = false;
    }
  }

  public async importFromDirectory(dirPath: string): Promise<ImportSummary> {
    const resolvedDir = path.resolve(dirPath);
    let messagesImported = 0;
    let recallsImported = 0;
    let mediaCopied = 0;

    await readJsonlSafe(path.join(resolvedDir, 'names.jsonl'), (row) => {
      if (typeof row.uid !== 'string' || typeof row.name !== 'string') return;
      this.options.db.noteContactName(ZALO_PC_BRIDGE_ACCOUNT_ID, row.uid, row.name);
    });

    const convFile = path.join(resolvedDir, 'conversations.jsonl');
    await readJsonlSafe(convFile, (row) => {
      if (typeof row.conversationId === 'string') {
        this.options.db.noteConversation(
          ZALO_PC_BRIDGE_ACCOUNT_ID,
          row.conversationId,
          typeof row.convName === 'string' ? row.convName : '',
          Boolean(row.isGroup)
        );
      }
    });

    const mediaSrcDir = path.join(resolvedDir, 'media');
    const copyMediaIfPresent = async (mediaLocalRaw: unknown): Promise<string | null> => {
      if (typeof mediaLocalRaw !== 'string' || !mediaLocalRaw.trim()) return null;
      const base = path.basename(mediaLocalRaw);
      if (!/^[\w.-]+$/.test(base)) return null;
      const src = path.join(mediaSrcDir, base);
      if (!fs.existsSync(src)) return null;
      const destDir = path.join(this.options.mediaRootDir, ZALO_PC_BRIDGE_ACCOUNT_ID);
      await fs.promises.mkdir(destDir, { recursive: true });
      const dest = path.join(destDir, base);
      if (!fs.existsSync(dest)) {
        await fs.promises.copyFile(src, dest);
        mediaCopied++;
      }
      return `${ZALO_PC_BRIDGE_ACCOUNT_ID}/${base}`;
    };

    const messagesFiles = ['messages.jsonl', 'messages.example.jsonl'].filter((f) =>
      fs.existsSync(path.join(resolvedDir, f))
    );
    const chosenMsgFile = messagesFiles.includes('messages.jsonl')
      ? path.join(resolvedDir, 'messages.jsonl')
      : messagesFiles[0]
        ? path.join(resolvedDir, messagesFiles[0])
        : null;

    if (chosenMsgFile) {
      await readJsonlSafe(chosenMsgFile, async (row) => {
        if (!row.msgId) return;
        const localMedia = await copyMediaIfPresent(row.mediaLocal);
        const res = this.options.db.upsertCapturedMessage({
          accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
          platform: 'zalo_pc',
          msgId: String(row.msgId),
          cliMsgId: row.cliMsgId ? String(row.cliMsgId) : null,
          conversationId: row.conversationId ? String(row.conversationId) : '',
          conversationName: row.convName ? String(row.convName) : '',
          isGroup: Boolean(row.isGroup),
          senderId: row.fromUid ? String(row.fromUid) : '',
          senderName: row.dName ? String(row.dName) : '',
          content: normalizeMessageText(row.content ?? (row.full as Record<string, unknown>)?.message),
          msgType: (row.msgType as string | number | undefined) ?? '',
          mediaUrls: (row.media as Record<string, string>) || null,
          mediaLocal: localMedia,
          editHistory: Array.isArray(row.editHistory)
            ? (row.editHistory as { at: number; content: string }[])
            : null,
          quote: (row.quote as never) || null,
          sentAt: normalizeTimestampMs(row.ts, Date.now()),
          capturedAt: normalizeTimestampMs(row.capturedAt, Date.now()),
        });
        if (res) messagesImported++;
      });
    }

    const recallFiles = ['recalls.jsonl', 'recalls.example.jsonl'].filter((f) =>
      fs.existsSync(path.join(resolvedDir, f))
    );
    const chosenRecallFile = recallFiles.includes('recalls.jsonl')
      ? path.join(resolvedDir, 'recalls.jsonl')
      : recallFiles[0]
        ? path.join(resolvedDir, recallFiles[0])
        : null;

    if (chosenRecallFile) {
      await readJsonlSafe(chosenRecallFile, async (row) => {
        if (typeof row.type !== 'string' || !Array.isArray(row.originals)) return;
        for (const rawOrig of row.originals) {
          if (!rawOrig || typeof rawOrig !== 'object') continue;
          const orig = rawOrig as Record<string, unknown>;
          const localMedia = await copyMediaIfPresent(orig.mediaLocal);
          const text = normalizeMessageText(orig.content);
          const msgId = orig.msgId ? String(orig.msgId) : null;
          if (msgId && !isPlaceholderOrEmptyText(text)) {
            this.options.db.upsertCapturedMessage({
              accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
              platform: 'zalo_pc',
              msgId,
              cliMsgId: orig.cliMsgId ? String(orig.cliMsgId) : null,
              conversationId: row.conversationId ? String(row.conversationId) : '',
              conversationName: row.convName ? String(row.convName) : '',
              senderId: orig.fromUid ? String(orig.fromUid) : '',
              senderName: String(orig.fromName || orig.dName || ''),
              content: text,
              mediaUrls: (orig.media as Record<string, string>) || null,
              mediaLocal: localMedia,
              sentAt: normalizeTimestampMs(orig.ts ?? row.sentAt, Date.now()),
            });
          }
          const rec = this.options.db.recordRecallEvent({
            accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
            platform: 'zalo_pc',
            msgId,
            cliMsgId: orig.cliMsgId ? String(orig.cliMsgId) : null,
            conversationId: row.conversationId ? String(row.conversationId) : '',
            conversationName: row.convName ? String(row.convName) : '',
            senderId: orig.fromUid ? String(orig.fromUid) : '',
            senderName: String(orig.fromName || orig.dName || ''),
            recallType: row.type,
            recallReason: typeof row.recallReason === 'string' ? row.recallReason : 'undo',
            fallbackText: !isPlaceholderOrEmptyText(text) ? text : null,
            fallbackMediaLocal: localMedia,
            sentAt: orig.ts ? normalizeTimestampMs(orig.ts) : null,
            recalledAt: normalizeTimestampMs(row.at, Date.now()),
          });
          if (rec.inserted) recallsImported++;
        }
      });
    }

    return {
      messagesImported,
      recallsImported,
      mediaCopied,
      sourcePath: resolvedDir,
    };
  }

  // Exact decoder for Zalo Recall's zcap-archive v1 (.zcap.gz) format from archive-backup.mjs
  public async importZcapBackupFile(filePath: string): Promise<ImportSummary> {
    const resolvedFile = path.resolve(filePath);
    const source = fs.createReadStream(resolvedFile);
    const gunzip = createGunzip();

    let headerSeen = false;
    let completeSeen = false;
    let totalBytes = 0;
    let pending = Buffer.alloc(0);

    let messagesImported = 0;
    let recallsImported = 0;
    let mediaCopied = 0;

    let currentFile: {
      name: string;
      hash: ReturnType<typeof createHash>;
      chunks: Buffer[];
    } | null = null;

    const destMediaDir = path.join(this.options.mediaRootDir, ZALO_PC_BRIDGE_ACCOUNT_ID);
    await fs.promises.mkdir(destMediaDir, { recursive: true });

    const handleLine = async (line: string): Promise<void> => {
      if (!line.trim()) return;
      if (completeSeen) throw new Error('Dữ liệu thừa sau bản sao lưu.');
      const row = JSON.parse(line) as Record<string, unknown>;
      if (!headerSeen) {
        if (row.format !== 'zcap-archive' || row.version !== 1) {
          throw new Error('Định dạng sao lưu .zcap.gz không hợp lệ.');
        }
        headerSeen = true;
        return;
      }

      if (row.kind === 'file') {
        const name = String(row.name || '');
        if (currentFile || !/^[\w-][\w.-]{0,179}$/.test(name) || name.includes('..')) {
          throw new Error('Tên tệp trong bản sao lưu không hợp lệ.');
        }
        currentFile = { name, hash: createHash('sha256'), chunks: [] };
        return;
      }

      if (row.kind === 'chunk') {
        if (!currentFile || typeof row.bytes !== 'string') {
          throw new Error('Khối dữ liệu tệp không hợp lệ.');
        }
        const buf = Buffer.from(row.bytes, 'base64');
        currentFile.hash.update(buf);
        currentFile.chunks.push(buf);
        return;
      }

      if (row.kind === 'endFile') {
        if (!currentFile || currentFile.hash.digest('hex') !== row.sha256) {
          throw new Error('Tệp trong bản sao lưu bị hỏng (sai SHA-256).');
        }
        const dest = path.join(destMediaDir, currentFile.name);
        if (!fs.existsSync(dest)) {
          await fs.promises.writeFile(dest, Buffer.concat(currentFile.chunks));
          mediaCopied++;
        }
        currentFile = null;
        return;
      }

      if (row.kind === 'complete') {
        if (currentFile) throw new Error('Tệp đính kèm chưa hoàn tất.');
        completeSeen = true;
        return;
      }

      const value = row.value as Record<string, unknown> | undefined;
      if (!value || typeof value !== 'object') return;

      if (row.kind === 'conversation' && typeof value.conversationId === 'string') {
        this.options.db.noteConversation(
          ZALO_PC_BRIDGE_ACCOUNT_ID,
          value.conversationId,
          typeof value.convName === 'string' ? value.convName : '',
          Boolean(value.isGroup)
        );
      } else if (row.kind === 'message' && value.msgId) {
        const base =
          typeof value.mediaLocal === 'string' ? path.basename(value.mediaLocal) : '';
        const localMedia = base ? `${ZALO_PC_BRIDGE_ACCOUNT_ID}/${base}` : null;
        const msg = this.options.db.upsertCapturedMessage({
          accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
          platform: 'zalo_pc',
          msgId: String(value.msgId),
          cliMsgId: value.cliMsgId ? String(value.cliMsgId) : null,
          conversationId: value.conversationId ? String(value.conversationId) : '',
          conversationName: value.convName ? String(value.convName) : '',
          isGroup: Boolean(value.isGroup),
          senderId: value.fromUid ? String(value.fromUid) : '',
          senderName: value.dName ? String(value.dName) : '',
          content: normalizeMessageText(value.content),
          msgType: (value.msgType as string | number | undefined) ?? '',
          mediaUrls: (value.media as Record<string, string>) || null,
          mediaLocal: localMedia,
          editHistory: Array.isArray(value.editHistory)
            ? (value.editHistory as { at: number; content: string }[])
            : null,
          sentAt: normalizeTimestampMs(value.ts, Date.now()),
        });
        if (msg) messagesImported++;
      } else if (row.kind === 'recall' && Array.isArray(value.originals)) {
        for (const rawOrig of value.originals) {
          if (!rawOrig || typeof rawOrig !== 'object') continue;
          const orig = rawOrig as Record<string, unknown>;
          const base =
            typeof orig.mediaLocal === 'string' ? path.basename(orig.mediaLocal) : '';
          const localMedia = base ? `${ZALO_PC_BRIDGE_ACCOUNT_ID}/${base}` : null;
          const text = normalizeMessageText(orig.content);
          const rec = this.options.db.recordRecallEvent({
            accountId: ZALO_PC_BRIDGE_ACCOUNT_ID,
            platform: 'zalo_pc',
            msgId: orig.msgId ? String(orig.msgId) : null,
            cliMsgId: orig.cliMsgId ? String(orig.cliMsgId) : null,
            conversationId: value.conversationId ? String(value.conversationId) : '',
            conversationName: value.convName ? String(value.convName) : '',
            senderId: orig.fromUid ? String(orig.fromUid) : '',
            senderName: String(orig.fromName || orig.dName || ''),
            recallType: typeof value.type === 'string' ? value.type : 'ZCAP_BACKUP',
            recallReason: typeof value.recallReason === 'string' ? value.recallReason : 'undo',
            fallbackText: !isPlaceholderOrEmptyText(text) ? text : null,
            fallbackMediaLocal: localMedia,
            sentAt: orig.ts ? normalizeTimestampMs(orig.ts) : null,
            recalledAt: normalizeTimestampMs(value.at, Date.now()),
          });
          if (rec.inserted) recallsImported++;
        }
      }
    };

    source.on('error', (err) => gunzip.destroy(err));
    source.pipe(gunzip);
    try {
      for await (const chunk of gunzip) {
        totalBytes += (chunk as Buffer).length;
        if (totalBytes > MAX_ZCAP_BYTES) throw new Error('Bản sao lưu vượt giới hạn giải nén.');
        pending = Buffer.concat([pending, chunk as Buffer]);
        let nl = pending.indexOf(10);
        while (nl !== -1) {
          const line = pending.subarray(0, nl).toString('utf8');
          pending = pending.subarray(nl + 1);
          await handleLine(line);
          nl = pending.indexOf(10);
        }
      }
      if (pending.length) {
        await handleLine(pending.toString('utf8'));
      }
      if (!headerSeen || !completeSeen) {
        throw new Error('Bản sao lưu .zcap.gz chưa hoàn tất.');
      }
    } finally {
      source.unpipe(gunzip);
      gunzip.destroy();
    }

    return {
      messagesImported,
      recallsImported,
      mediaCopied,
      sourcePath: resolvedFile,
    };
  }
}

async function readJsonlSafe(
  filename: string,
  onRow: (row: Record<string, unknown>) => void | Promise<void>
): Promise<void> {
  if (!fs.existsSync(filename)) return;
  const rl = createInterface({
    input: fs.createReadStream(filename, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        await onRow(parsed);
      }
    } catch {
      // Skip damaged JSONL lines without aborting import
    }
  }
}
