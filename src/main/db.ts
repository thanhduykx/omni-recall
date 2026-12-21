// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  Account,
  AccountPlatformId,
  AppSettings,
  CapturedMessage,
  CreateAccountInput,
  CreateNotificationInput,
  DashboardStats,
  MessageEditEntry,
  MessageQueryFilter,
  MessageQuoteSummary,
  NotificationQueryFilter,
  PlatformId,
  RecallEvent,
  RecallQueryFilter,
  RecordRecallInput,
  UnifiedNotification,
  UpdateAccountPatch,
  UpsertCapturedMessageInput,
  ZaloOverlaySeedEntry,
} from '../shared/types';
import { PLATFORMS, ZALO_PC_BRIDGE_ACCOUNT_ID } from '../shared/platforms';
import {
  buildOmniMediaProtocolUrl,
  isPlaceholderOrEmptyText,
  isRecallMsgType,
  isUsableContent,
  mergeEditHistory,
  normalizeMessageText,
  normalizeTimestampMs,
  pickPrimaryMedia,
} from './recall/recall-utils';

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  globalMute: false,
  desktopToastOnRecall: true,
  desktopToastOnNotification: true,
  minimizeToTrayOnClose: true,
  zaloPcBridgeEnabled: true,
  zaloPcBridgeUrl: 'http://127.0.0.1:9333',
  zaloPcBridgePollSec: 8,
};

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class OmniDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        platform TEXT NOT NULL,
        name TEXT NOT NULL,
        group_name TEXT NOT NULL DEFAULT 'Cá nhân',
        partition TEXT NOT NULL UNIQUE,
        custom_url TEXT,
        proxy_rules TEXT,
        muted INTEGER NOT NULL DEFAULT 0,
        hibernated INTEGER NOT NULL DEFAULT 0,
        recall_enabled INTEGER NOT NULL DEFAULT 1,
        zoom_factor REAL NOT NULL DEFAULT 1.0,
        unread_count INTEGER NOT NULL DEFAULT 0,
        hook_status TEXT NOT NULL DEFAULT 'idle',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS contact_names (
        account_id TEXT NOT NULL,
        uid TEXT NOT NULL,
        display_name TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, uid)
      );

      CREATE TABLE IF NOT EXISTS conversation_names (
        account_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        conversation_name TEXT NOT NULL,
        is_group INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, conversation_id)
      );

      CREATE TABLE IF NOT EXISTS captured_messages (
        account_id TEXT NOT NULL,
        platform TEXT NOT NULL,
        msg_id TEXT NOT NULL,
        cli_msg_id TEXT,
        conversation_id TEXT NOT NULL DEFAULT '',
        conversation_name TEXT NOT NULL DEFAULT '',
        is_group INTEGER NOT NULL DEFAULT 0,
        sender_id TEXT NOT NULL DEFAULT '',
        sender_name TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        msg_type TEXT NOT NULL DEFAULT '',
        media_kind TEXT,
        media_url TEXT,
        media_local TEXT,
        edit_history_json TEXT NOT NULL DEFAULT '[]',
        quote_json TEXT,
        sent_at INTEGER NOT NULL,
        captured_at INTEGER NOT NULL,
        is_recalled INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (account_id, msg_id)
      );

      CREATE INDEX IF NOT EXISTS idx_messages_cli
        ON captured_messages(account_id, cli_msg_id)
        WHERE cli_msg_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_messages_sent
        ON captured_messages(sent_at DESC);

      CREATE TABLE IF NOT EXISTS recall_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recall_key TEXT NOT NULL UNIQUE,
        account_id TEXT NOT NULL,
        platform TEXT NOT NULL,
        msg_id TEXT NOT NULL DEFAULT '',
        cli_msg_id TEXT,
        conversation_id TEXT NOT NULL DEFAULT '',
        conversation_name TEXT NOT NULL DEFAULT '',
        sender_id TEXT NOT NULL DEFAULT '',
        sender_name TEXT NOT NULL DEFAULT '',
        recall_type TEXT NOT NULL,
        recall_reason TEXT NOT NULL DEFAULT 'undo',
        original_text TEXT,
        media_kind TEXT,
        media_url TEXT,
        media_local TEXT,
        edit_history_json TEXT NOT NULL DEFAULT '[]',
        quote_json TEXT,
        recovered INTEGER NOT NULL DEFAULT 0,
        seen INTEGER NOT NULL DEFAULT 0,
        sent_at INTEGER,
        recalled_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recalls_time
        ON recall_events(recalled_at DESC);

      CREATE INDEX IF NOT EXISTS idx_recalls_seen
        ON recall_events(seen, recalled_at DESC);

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT NOT NULL,
        platform TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        conversation_name TEXT NOT NULL DEFAULT '',
        tag TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notifications_time
        ON notifications(created_at DESC);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);
  }

  public close(): void {
    this.db.close();
  }

  private mapAccountRow(row: Record<string, unknown>): Account {
    return {
      id: String(row.id),
      platform: row.platform as AccountPlatformId,
      name: String(row.name),
      groupName: String(row.group_name || 'Cá nhân'),
      partition: String(row.partition),
      customUrl: row.custom_url ? String(row.custom_url) : null,
      proxyRules: row.proxy_rules ? String(row.proxy_rules) : null,
      muted: Boolean(row.muted),
      hibernated: Boolean(row.hibernated),
      recallEnabled: Boolean(row.recall_enabled),
      zoomFactor: Number(row.zoom_factor || 1),
      unreadCount: Number(row.unread_count || 0),
      hookStatus: String(row.hook_status || 'idle'),
      sortOrder: Number(row.sort_order || 0),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  public listAccounts(): Account[] {
    const rows = this.db
      .prepare('SELECT * FROM accounts ORDER BY sort_order ASC, created_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapAccountRow(r));
  }

  public getAccount(id: string): Account | null {
    const row = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAccountRow(row) : null;
  }

  public getAccountDisplayName(accountId: string): string {
    if (accountId === ZALO_PC_BRIDGE_ACCOUNT_ID) return PLATFORMS.zalo_pc.name;
    const acc = this.getAccount(accountId);
    return acc ? acc.name : accountId;
  }

  public createAccount(input: CreateAccountInput): Account {
    if (!PLATFORMS[input.platform]?.selectableForAccount) {
      throw new Error(`Nền tảng không hợp lệ: ${input.platform}`);
    }
    const id = randomUUID().replace(/[^a-z0-9-]/gi, '').toLowerCase();
    const partition = `persist:omni-acct-${id}`;
    const now = Date.now();
    const maxOrderRow = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM accounts')
      .get() as { max_order: number };
    const sortOrder = Number(maxOrderRow?.max_order ?? -1) + 1;
    const cleanName = (input.name || '').trim() || `${PLATFORMS[input.platform].shortName} #${sortOrder + 1}`;
    const groupName = (input.groupName || '').trim() || 'Cá nhân';
    const customUrl = input.customUrl?.trim() ? input.customUrl.trim() : null;
    const proxyRules = input.proxyRules?.trim() ? input.proxyRules.trim() : null;
    const muted = input.muted ? 1 : 0;
    const recallEnabled = input.recallEnabled === false ? 0 : 1;

    this.db
      .prepare(
        `INSERT INTO accounts (
          id, platform, name, group_name, partition, custom_url, proxy_rules,
          muted, hibernated, recall_enabled, zoom_factor, unread_count, hook_status,
          sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1.0, 0, 'idle', ?, ?, ?)`
      )
      .run(
        id,
        input.platform,
        cleanName.slice(0, 120),
        groupName.slice(0, 60),
        partition,
        customUrl,
        proxyRules,
        muted,
        recallEnabled,
        sortOrder,
        now,
        now
      );

    return this.getAccount(id)!;
  }

  public updateAccount(id: string, patch: UpdateAccountPatch): Account {
    const existing = this.getAccount(id);
    if (!existing) throw new Error('Không tìm thấy tài khoản.');
    const nextName = patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
    const nextGroup =
      patch.groupName !== undefined ? patch.groupName.trim() || 'Cá nhân' : existing.groupName;
    const nextCustomUrl =
      patch.customUrl !== undefined ? (patch.customUrl?.trim() ? patch.customUrl.trim() : null) : existing.customUrl;
    const nextProxy =
      patch.proxyRules !== undefined ? (patch.proxyRules?.trim() ? patch.proxyRules.trim() : null) : existing.proxyRules;
    const nextMuted = patch.muted !== undefined ? (patch.muted ? 1 : 0) : existing.muted ? 1 : 0;
    const nextHibernated =
      patch.hibernated !== undefined ? (patch.hibernated ? 1 : 0) : existing.hibernated ? 1 : 0;
    const nextRecall =
      patch.recallEnabled !== undefined
        ? patch.recallEnabled
          ? 1
          : 0
        : existing.recallEnabled
          ? 1
          : 0;
    const nextZoom =
      patch.zoomFactor !== undefined
        ? Math.min(2.5, Math.max(0.5, Number(patch.zoomFactor) || 1))
        : existing.zoomFactor;
    const nextOrder =
      patch.sortOrder !== undefined ? Math.max(0, Math.trunc(patch.sortOrder)) : existing.sortOrder;
    const now = Date.now();

    this.db
      .prepare(
        `UPDATE accounts
         SET name = ?, group_name = ?, custom_url = ?, proxy_rules = ?,
             muted = ?, hibernated = ?, recall_enabled = ?, zoom_factor = ?,
             sort_order = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        nextName.slice(0, 120),
        nextGroup.slice(0, 60),
        nextCustomUrl,
        nextProxy,
        nextMuted,
        nextHibernated,
        nextRecall,
        nextZoom,
        nextOrder,
        now,
        id
      );

    return this.getAccount(id)!;
  }

  public setAccountUnread(id: string, unreadCount: number): boolean {
    const safe = Math.max(0, Math.min(99999, Math.trunc(unreadCount || 0)));
    const cur = this.getAccount(id);
    if (!cur || cur.unreadCount === safe) return false;
    this.db
      .prepare('UPDATE accounts SET unread_count = ?, updated_at = ? WHERE id = ?')
      .run(safe, Date.now(), id);
    return true;
  }

  public setAccountHookStatus(id: string, status: string): boolean {
    const safe = String(status || 'idle').slice(0, 80);
    const cur = this.getAccount(id);
    if (!cur || cur.hookStatus === safe) return false;
    this.db
      .prepare('UPDATE accounts SET hook_status = ?, updated_at = ? WHERE id = ?')
      .run(safe, Date.now(), id);
    return true;
  }

  public deleteAccount(id: string, keepArchive = true): void {
    this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    if (!keepArchive) {
      this.db.prepare('DELETE FROM captured_messages WHERE account_id = ?').run(id);
      this.db.prepare('DELETE FROM recall_events WHERE account_id = ?').run(id);
      this.db.prepare('DELETE FROM notifications WHERE account_id = ?').run(id);
      this.db.prepare('DELETE FROM contact_names WHERE account_id = ?').run(id);
      this.db.prepare('DELETE FROM conversation_names WHERE account_id = ?').run(id);
    }
  }

  public noteContactName(accountId: string, uid?: string | null, displayName?: string | null): void {
    const u = typeof uid === 'string' ? uid.trim() : '';
    const n = typeof displayName === 'string' ? displayName.trim() : '';
    if (!u || !n || n === 'undefined' || n === u) return;
    this.db
      .prepare(
        `INSERT INTO contact_names (account_id, uid, display_name, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(account_id, uid) DO UPDATE SET display_name = excluded.display_name, updated_at = excluded.updated_at`
      )
      .run(accountId, u.slice(0, 128), n.slice(0, 256), Date.now());
  }

  public resolveContactName(accountId: string, uid?: string | null, fallback?: string | null): string {
    const fb = typeof fallback === 'string' ? fallback.trim() : '';
    if (fb && fb !== 'undefined' && fb !== uid) return fb;
    const u = typeof uid === 'string' ? uid.trim() : '';
    if (!u) return '';
    if (u === '0') return 'Bạn';
    const row = this.db
      .prepare('SELECT display_name FROM contact_names WHERE account_id = ? AND uid = ?')
      .get(accountId, u) as { display_name: string } | undefined;
    return row?.display_name || fb || u;
  }

  public noteConversation(
    accountId: string,
    conversationId?: string | null,
    conversationName?: string | null,
    isGroup?: boolean
  ): void {
    const cid = typeof conversationId === 'string' ? conversationId.trim() : '';
    const cname = typeof conversationName === 'string' ? conversationName.trim() : '';
    if (!cid || !cname || cname === cid || cname === `g${cid}` || `g${cname}` === cid) return;
    this.db
      .prepare(
        `INSERT INTO conversation_names (account_id, conversation_id, conversation_name, is_group, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(account_id, conversation_id) DO UPDATE SET
           conversation_name = excluded.conversation_name,
           is_group = CASE WHEN excluded.is_group = 1 THEN 1 ELSE conversation_names.is_group END,
           updated_at = excluded.updated_at`
      )
      .run(accountId, cid.slice(0, 128), cname.slice(0, 256), isGroup ? 1 : 0, Date.now());
  }

  public resolveConversationName(
    accountId: string,
    conversationId?: string | null,
    fallback?: string | null
  ): string {
    const cid = typeof conversationId === 'string' ? conversationId.trim() : '';
    const fb = typeof fallback === 'string' ? fallback.trim() : '';
    if (fb && fb !== cid && fb !== `g${cid}`) return fb;
    if (!cid) return fb;
    const row = this.db
      .prepare(
        'SELECT conversation_name FROM conversation_names WHERE account_id = ? AND conversation_id = ?'
      )
      .get(accountId, cid) as { conversation_name: string } | undefined;
    if (row?.conversation_name) return row.conversation_name;
    return this.resolveContactName(accountId, cid, '') || fb;
  }

  private mapMessageRow(row: Record<string, unknown>): CapturedMessage {
    const accountId = String(row.account_id);
    const senderId = String(row.sender_id || '');
    const conversationId = String(row.conversation_id || '');
    return {
      accountId,
      platform: row.platform as PlatformId,
      msgId: String(row.msg_id),
      cliMsgId: row.cli_msg_id ? String(row.cli_msg_id) : null,
      conversationId,
      conversationName:
        this.resolveConversationName(accountId, conversationId, String(row.conversation_name || '')) ||
        conversationId,
      isGroup: Boolean(row.is_group),
      senderId,
      senderName: this.resolveContactName(accountId, senderId, String(row.sender_name || '')),
      content: String(row.content || ''),
      msgType: String(row.msg_type || ''),
      mediaKind: row.media_kind ? String(row.media_kind) : null,
      mediaUrl: row.media_url ? String(row.media_url) : null,
      mediaLocal: row.media_local ? String(row.media_local) : null,
      editHistory: parseJsonSafe<MessageEditEntry[]>(row.edit_history_json, []),
      quote: parseJsonSafe<MessageQuoteSummary | null>(row.quote_json, null),
      sentAt: Number(row.sent_at),
      capturedAt: Number(row.captured_at),
      isRecalled: Boolean(row.is_recalled),
    };
  }

  public getCapturedMessage(accountId: string, msgIdOrCliId: string): CapturedMessage | null {
    const id = String(msgIdOrCliId || '').trim();
    if (!id) return null;
    const direct = this.db
      .prepare('SELECT * FROM captured_messages WHERE account_id = ? AND msg_id = ?')
      .get(accountId, id) as Record<string, unknown> | undefined;
    if (direct) return this.mapMessageRow(direct);
    const byCli = this.db
      .prepare('SELECT * FROM captured_messages WHERE account_id = ? AND cli_msg_id = ? LIMIT 1')
      .get(accountId, id) as Record<string, unknown> | undefined;
    return byCli ? this.mapMessageRow(byCli) : null;
  }

  public upsertCapturedMessage(input: UpsertCapturedMessageInput): CapturedMessage | null {
    const msgId = String(input.msgId || '').trim();
    if (!msgId) return null;

    const now = normalizeTimestampMs(input.capturedAt, Date.now());
    const sentAt = normalizeTimestampMs(input.sentAt, now);
    const senderId = String(input.senderId || '').trim();
    const senderNameRaw = String(input.senderName || '').trim();
    if (senderId && senderNameRaw) {
      this.noteContactName(input.accountId, senderId, senderNameRaw);
    }
    const conversationId = String(input.conversationId || '').trim();
    const conversationNameRaw = String(input.conversationName || '').trim();
    if (conversationId && conversationNameRaw) {
      this.noteConversation(input.accountId, conversationId, conversationNameRaw, input.isGroup);
    }

    const existingRow = this.db
      .prepare('SELECT * FROM captured_messages WHERE account_id = ? AND msg_id = ?')
      .get(input.accountId, msgId) as Record<string, unknown> | undefined;
    const existing = existingRow ? this.mapMessageRow(existingRow) : null;

    if (
      input.fromQuote &&
      existing &&
      isUsableContent(existing.content, existing.mediaUrl, existing.mediaLocal)
    ) {
      if (!existing.cliMsgId && input.cliMsgId) {
        this.db
          .prepare('UPDATE captured_messages SET cli_msg_id = ? WHERE account_id = ? AND msg_id = ?')
          .run(String(input.cliMsgId), input.accountId, msgId);
      }
      return this.getCapturedMessage(input.accountId, msgId);
    }

    const incomingRecallType = isRecallMsgType(input.msgType, input.content);
    const normalizedText = incomingRecallType ? '' : normalizeMessageText(input.content);
    const incomingTextUsable = !incomingRecallType && !isPlaceholderOrEmptyText(normalizedText);

    const pickedMedia = pickPrimaryMedia(input.mediaUrls ?? null, input.msgType);
    const incomingMediaUrl = input.mediaUrl?.trim() || pickedMedia.mediaUrl || null;
    const incomingMediaKind = input.mediaKind?.trim() || pickedMedia.mediaKind || null;
    const incomingMediaLocal = input.mediaLocal?.trim() || null;

    if (!existing) {
      const storedContent = incomingTextUsable ? normalizedText : '';
      const editHistory = Array.isArray(input.editHistory) ? input.editHistory : [];
      this.db
        .prepare(
          `INSERT INTO captured_messages (
            account_id, platform, msg_id, cli_msg_id, conversation_id, conversation_name,
            is_group, sender_id, sender_name, content, msg_type,
            media_kind, media_url, media_local, edit_history_json, quote_json,
            sent_at, captured_at, is_recalled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.accountId,
          input.platform,
          msgId,
          input.cliMsgId ? String(input.cliMsgId) : null,
          conversationId,
          this.resolveConversationName(input.accountId, conversationId, conversationNameRaw),
          input.isGroup ? 1 : 0,
          senderId,
          this.resolveContactName(input.accountId, senderId, senderNameRaw),
          storedContent,
          String(input.msgType ?? ''),
          incomingMediaKind,
          incomingMediaUrl,
          incomingMediaLocal,
          JSON.stringify(editHistory),
          input.quote ? JSON.stringify(input.quote) : null,
          sentAt,
          now,
          incomingRecallType ? 1 : 0
        );
      return this.getCapturedMessage(input.accountId, msgId);
    }

    const existingHasValidText = !isPlaceholderOrEmptyText(existing.content);
    const finalContent = incomingTextUsable
      ? normalizedText
      : existingHasValidText
        ? existing.content
        : '';

    let mergedHistory = existing.editHistory;
    if (existingHasValidText && incomingTextUsable && existing.content !== normalizedText) {
      mergedHistory = mergeEditHistory(existing.editHistory, existing.content, normalizedText, now);
    }
    if (Array.isArray(input.editHistory) && input.editHistory.length > mergedHistory.length) {
      mergedHistory = input.editHistory;
    }

    const finalCliId = existing.cliMsgId || (input.cliMsgId ? String(input.cliMsgId) : null);
    const finalConvId = conversationId || existing.conversationId;
    const finalConvName =
      this.resolveConversationName(
        input.accountId,
        finalConvId,
        conversationNameRaw || existing.conversationName
      ) || existing.conversationName;
    const finalSenderId = senderId || existing.senderId;
    const finalSenderName =
      this.resolveContactName(input.accountId, finalSenderId, senderNameRaw || existing.senderName) ||
      existing.senderName;
    const finalMsgType = incomingRecallType
      ? existing.msgType
      : String(input.msgType ?? existing.msgType);
    const finalMediaKind = existing.mediaKind || incomingMediaKind;
    const finalMediaUrl = existing.mediaUrl || incomingMediaUrl;
    const finalMediaLocal = existing.mediaLocal || incomingMediaLocal;
    const finalQuote = existing.quote || input.quote || null;
    const finalRecalled = existing.isRecalled || incomingRecallType ? 1 : 0;

    this.db
      .prepare(
        `UPDATE captured_messages
         SET cli_msg_id = ?, conversation_id = ?, conversation_name = ?, is_group = ?,
             sender_id = ?, sender_name = ?, content = ?, msg_type = ?,
             media_kind = ?, media_url = ?, media_local = ?,
             edit_history_json = ?, quote_json = ?, is_recalled = ?
         WHERE account_id = ? AND msg_id = ?`
      )
      .run(
        finalCliId,
        finalConvId,
        finalConvName,
        existing.isGroup || input.isGroup ? 1 : 0,
        finalSenderId,
        finalSenderName,
        finalContent,
        finalMsgType,
        finalMediaKind,
        finalMediaUrl,
        finalMediaLocal,
        JSON.stringify(mergedHistory),
        finalQuote ? JSON.stringify(finalQuote) : null,
        finalRecalled,
        input.accountId,
        msgId
      );

    if (isUsableContent(finalContent, finalMediaUrl, finalMediaLocal)) {
      this.db
        .prepare(
          `UPDATE recall_events
           SET original_text = COALESCE(NULLIF(original_text, ''), ?),
               media_kind = COALESCE(media_kind, ?),
               media_url = COALESCE(media_url, ?),
               media_local = COALESCE(media_local, ?),
               sender_name = CASE WHEN sender_name = '' THEN ? ELSE sender_name END,
               conversation_name = CASE WHEN conversation_name = '' THEN ? ELSE conversation_name END,
               recovered = 1
           WHERE account_id = ? AND (msg_id = ? OR (cli_msg_id IS NOT NULL AND cli_msg_id = ?))`
        )
        .run(
          finalContent || null,
          finalMediaKind,
          finalMediaUrl,
          finalMediaLocal,
          finalSenderName,
          finalConvName,
          input.accountId,
          msgId,
          finalCliId || msgId
        );
    }

    return this.getCapturedMessage(input.accountId, msgId);
  }

  public setMessageMediaLocal(accountId: string, msgId: string, mediaLocal: string): void {
    this.db
      .prepare('UPDATE captured_messages SET media_local = ? WHERE account_id = ? AND msg_id = ?')
      .run(mediaLocal, accountId, msgId);
    this.db
      .prepare('UPDATE recall_events SET media_local = ?, recovered = 1 WHERE account_id = ? AND msg_id = ?')
      .run(mediaLocal, accountId, msgId);
  }

  private mapRecallRow(row: Record<string, unknown>): RecallEvent {
    const accountId = String(row.account_id);
    const senderId = String(row.sender_id || '');
    const conversationId = String(row.conversation_id || '');
    return {
      id: Number(row.id),
      recallKey: String(row.recall_key),
      accountId,
      accountName: this.getAccountDisplayName(accountId),
      platform: row.platform as PlatformId,
      msgId: String(row.msg_id || ''),
      cliMsgId: row.cli_msg_id ? String(row.cli_msg_id) : null,
      conversationId,
      conversationName:
        this.resolveConversationName(accountId, conversationId, String(row.conversation_name || '')) ||
        conversationId,
      senderId,
      senderName: this.resolveContactName(accountId, senderId, String(row.sender_name || '')),
      recallType: String(row.recall_type),
      recallReason: String(row.recall_reason || 'undo'),
      originalText: row.original_text != null ? String(row.original_text) : null,
      mediaKind: row.media_kind ? String(row.media_kind) : null,
      mediaUrl: row.media_url ? String(row.media_url) : null,
      mediaLocal: row.media_local ? String(row.media_local) : null,
      editHistory: parseJsonSafe<MessageEditEntry[]>(row.edit_history_json, []),
      quote: parseJsonSafe<MessageQuoteSummary | null>(row.quote_json, null),
      recovered: Boolean(row.recovered),
      seen: Boolean(row.seen),
      sentAt: row.sent_at != null ? Number(row.sent_at) : null,
      recalledAt: Number(row.recalled_at),
    };
  }

  public recordRecallEvent(input: RecordRecallInput): { inserted: boolean; event: RecallEvent } {
    const rawMsgId = String(input.msgId || '').trim();
    const rawCliId = String(input.cliMsgId || '').trim();
    const recalledAt = normalizeTimestampMs(input.recalledAt, Date.now());

    let archived: CapturedMessage | null = null;
    if (rawMsgId) archived = this.getCapturedMessage(input.accountId, rawMsgId);
    if (!archived && rawCliId) archived = this.getCapturedMessage(input.accountId, rawCliId);

    const canonicalMsgId = archived?.msgId || rawMsgId || rawCliId;
    const canonicalCliId = archived?.cliMsgId || rawCliId || null;

    if (canonicalMsgId) {
      this.db
        .prepare('UPDATE captured_messages SET is_recalled = 1 WHERE account_id = ? AND msg_id = ?')
        .run(input.accountId, canonicalMsgId);
    }

    const recallKey = canonicalMsgId
      ? `${input.accountId}:msg:${canonicalMsgId}`
      : `${input.accountId}:sidebar:${input.conversationId || ''}:${recalledAt}:${(input.fallbackText || '').slice(0, 64)}`;

    const existingRow = this.db
      .prepare('SELECT * FROM recall_events WHERE recall_key = ?')
      .get(recallKey) as Record<string, unknown> | undefined;

    const fallbackTextClean =
      input.fallbackText && !isPlaceholderOrEmptyText(input.fallbackText)
        ? normalizeMessageText(input.fallbackText)
        : null;

    const originalText =
      (archived && !isPlaceholderOrEmptyText(archived.content) ? archived.content : null) ||
      fallbackTextClean;
    const mediaKind = archived?.mediaKind || input.fallbackMediaKind || null;
    const mediaUrl = archived?.mediaUrl || input.fallbackMediaUrl || null;
    const mediaLocal = archived?.mediaLocal || input.fallbackMediaLocal || null;
    const recovered = isUsableContent(originalText, mediaUrl, mediaLocal);

    const conversationId = archived?.conversationId || String(input.conversationId || '').trim();
    const conversationName = this.resolveConversationName(
      input.accountId,
      conversationId,
      input.conversationName || archived?.conversationName || ''
    );
    const senderId = archived?.senderId || String(input.senderId || '').trim();
    const senderName = this.resolveContactName(
      input.accountId,
      senderId,
      input.senderName || archived?.senderName || ''
    );
    const sentAt = archived?.sentAt ?? (input.sentAt ? normalizeTimestampMs(input.sentAt) : null);

    if (existingRow) {
      const prev = this.mapRecallRow(existingRow);
      if (!prev.recovered && recovered) {
        this.db
          .prepare(
            `UPDATE recall_events
             SET original_text = ?, media_kind = ?, media_url = ?, media_local = ?,
                 recovered = 1, sender_name = COALESCE(NULLIF(sender_name, ''), ?),
                 conversation_name = COALESCE(NULLIF(conversation_name, ''), ?)
             WHERE id = ?`
          )
          .run(originalText, mediaKind, mediaUrl, mediaLocal, senderName, conversationName, prev.id);
      }
      const updated = this.db
        .prepare('SELECT * FROM recall_events WHERE id = ?')
        .get(prev.id) as Record<string, unknown>;
      return { inserted: false, event: this.mapRecallRow(updated) };
    }

    const result = this.db
      .prepare(
        `INSERT INTO recall_events (
          recall_key, account_id, platform, msg_id, cli_msg_id,
          conversation_id, conversation_name, sender_id, sender_name,
          recall_type, recall_reason, original_text,
          media_kind, media_url, media_local, edit_history_json, quote_json,
          recovered, seen, sent_at, recalled_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        recallKey,
        input.accountId,
        input.platform,
        canonicalMsgId,
        canonicalCliId,
        conversationId,
        conversationName,
        senderId,
        senderName,
        input.recallType,
        String(input.recallReason || 'undo'),
        originalText,
        mediaKind,
        mediaUrl,
        mediaLocal,
        JSON.stringify(archived?.editHistory || []),
        archived?.quote ? JSON.stringify(archived.quote) : null,
        recovered ? 1 : 0,
        input.recallType === 'HISTORY_RECALL' ? 1 : 0,
        sentAt,
        recalledAt
      );

    const insertedRow = this.db
      .prepare('SELECT * FROM recall_events WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    return { inserted: true, event: this.mapRecallRow(insertedRow) };
  }

  public buildZaloOverlaySeed(accountId: string, limit = 3000): Record<string, ZaloOverlaySeedEntry> {
    const rows = this.db
      .prepare(
        `SELECT * FROM captured_messages
         WHERE account_id = ?
         ORDER BY is_recalled DESC, sent_at DESC
         LIMIT ?`
      )
      .all(accountId, limit) as Record<string, unknown>[];

    const seed: Record<string, ZaloOverlaySeedEntry> = {};
    for (const row of rows) {
      const msg = this.mapMessageRow(row);
      const cleanText = !isPlaceholderOrEmptyText(msg.content) ? msg.content : '';
      const localProtoUrl = buildOmniMediaProtocolUrl(msg.mediaLocal);
      const primaryMediaUrl = localProtoUrl || msg.mediaUrl || undefined;
      if (!cleanText && !primaryMediaUrl) continue;

      const entry: ZaloOverlaySeedEntry = {
        content: cleanText,
        hasMedia: Boolean(primaryMediaUrl),
        mediaKind: msg.mediaKind || undefined,
        mediaUrl: primaryMediaUrl,
        mediaFallbackUrl: localProtoUrl && msg.mediaUrl ? msg.mediaUrl : undefined,
        dName: msg.senderName || undefined,
        fromUid: msg.senderId || undefined,
      };
      seed[msg.msgId] = entry;
      if (msg.cliMsgId && msg.cliMsgId !== msg.msgId && !seed[msg.cliMsgId]) {
        seed[msg.cliMsgId] = entry;
      }
    }
    return seed;
  }

  public queryRecalls(filter: RecallQueryFilter = {}): {
    items: RecallEvent[];
    total: number;
    unseen: number;
  } {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filter.platform && filter.platform !== 'all') {
      clauses.push('platform = ?');
      params.push(filter.platform);
    }
    if (filter.accountId) {
      clauses.push('account_id = ?');
      params.push(filter.accountId);
    }
    if (filter.onlyUnseen) {
      clauses.push('seen = 0');
    }
    if (filter.state === 'recovered') {
      clauses.push('recovered = 1');
    } else if (filter.state === 'missing') {
      clauses.push('recovered = 0');
    }
    if (filter.q && filter.q.trim()) {
      const like = `%${filter.q.trim()}%`;
      clauses.push(
        '(original_text LIKE ? OR sender_name LIKE ? OR conversation_name LIKE ? OR msg_id LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(1000, Math.max(1, Math.trunc(filter.limit || 100)));
    const offset = Math.max(0, Math.trunc(filter.offset || 0));

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM recall_events ${whereSql}`)
      .get(...params) as { cnt: number };

    const rows = this.db
      .prepare(
        `SELECT * FROM recall_events ${whereSql} ORDER BY recalled_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Record<string, unknown>[];

    const unseenRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM recall_events WHERE seen = 0')
      .get() as { cnt: number };

    return {
      items: rows.map((r) => this.mapRecallRow(r)),
      total: Number(totalRow?.cnt || 0),
      unseen: Number(unseenRow?.cnt || 0),
    };
  }

  public markRecallsSeen(idsOrAll: number[] | 'all'): number {
    if (idsOrAll === 'all') {
      this.db.prepare('UPDATE recall_events SET seen = 1 WHERE seen = 0').run();
    } else if (Array.isArray(idsOrAll) && idsOrAll.length > 0) {
      const stmt = this.db.prepare('UPDATE recall_events SET seen = 1 WHERE id = ?');
      for (const id of idsOrAll.slice(0, 2000)) {
        stmt.run(Number(id));
      }
    }
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM recall_events WHERE seen = 0')
      .get() as { cnt: number };
    return Number(row?.cnt || 0);
  }

  public queryMessages(filter: MessageQueryFilter = {}): {
    items: CapturedMessage[];
    total: number;
  } {
    const clauses: string[] = ["(content != '' OR media_url IS NOT NULL OR media_local IS NOT NULL)"];
    const params: (string | number)[] = [];

    if (filter.platform && filter.platform !== 'all') {
      clauses.push('platform = ?');
      params.push(filter.platform);
    }
    if (filter.accountId) {
      clauses.push('account_id = ?');
      params.push(filter.accountId);
    }
    if (filter.onlyEdited) {
      clauses.push("edit_history_json != '[]'");
    }
    if (filter.onlyWithMedia) {
      clauses.push('(media_url IS NOT NULL OR media_local IS NOT NULL)');
    }
    if (filter.onlyRecalled) {
      clauses.push('is_recalled = 1');
    }
    if (filter.q && filter.q.trim()) {
      const like = `%${filter.q.trim()}%`;
      clauses.push(
        '(content LIKE ? OR sender_name LIKE ? OR conversation_name LIKE ? OR edit_history_json LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    const whereSql = `WHERE ${clauses.join(' AND ')}`;
    const limit = Math.min(2000, Math.max(1, Math.trunc(filter.limit || 150)));
    const offset = Math.max(0, Math.trunc(filter.offset || 0));

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM captured_messages ${whereSql}`)
      .get(...params) as { cnt: number };

    const rows = this.db
      .prepare(`SELECT * FROM captured_messages ${whereSql} ORDER BY sent_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Record<string, unknown>[];

    return {
      items: rows.map((r) => this.mapMessageRow(r)),
      total: Number(totalRow?.cnt || 0),
    };
  }

  private mapNotificationRow(row: Record<string, unknown>): UnifiedNotification {
    const accountId = String(row.account_id);
    return {
      id: Number(row.id),
      accountId,
      accountName: this.getAccountDisplayName(accountId),
      platform: row.platform as PlatformId,
      title: String(row.title),
      body: String(row.body || ''),
      conversationName: String(row.conversation_name || ''),
      tag: row.tag ? String(row.tag) : null,
      isRead: Boolean(row.is_read),
      createdAt: Number(row.created_at),
    };
  }

  public addNotification(input: CreateNotificationInput): UnifiedNotification {
    const title = String(input.title || '').trim().slice(0, 240) || 'Thông báo mới';
    const body = String(input.body || '').trim().slice(0, 1000);
    const conv = String(input.conversationName || '').trim().slice(0, 240);
    const tag = input.tag ? String(input.tag).slice(0, 120) : null;
    const createdAt = normalizeTimestampMs(input.createdAt, Date.now());

    const res = this.db
      .prepare(
        `INSERT INTO notifications (account_id, platform, title, body, conversation_name, tag, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(input.accountId, input.platform, title, body, conv, tag, createdAt);

    this.db
      .prepare(
        `DELETE FROM notifications
         WHERE id NOT IN (SELECT id FROM notifications ORDER BY created_at DESC, id DESC LIMIT 2000)`
      )
      .run();

    const row = this.db
      .prepare('SELECT * FROM notifications WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return this.mapNotificationRow(row);
  }

  public listNotifications(filter: NotificationQueryFilter = {}): {
    items: UnifiedNotification[];
    unread: number;
  } {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filter.platform && filter.platform !== 'all') {
      clauses.push('platform = ?');
      params.push(filter.platform);
    }
    if (filter.accountId) {
      clauses.push('account_id = ?');
      params.push(filter.accountId);
    }
    if (filter.onlyUnread) {
      clauses.push('is_read = 0');
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, Math.trunc(filter.limit || 150)));
    const rows = this.db
      .prepare(`SELECT * FROM notifications ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ?`)
      .all(...params, limit) as Record<string, unknown>[];

    const unreadRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0')
      .get() as { cnt: number };

    return {
      items: rows.map((r) => this.mapNotificationRow(r)),
      unread: Number(unreadRow?.cnt || 0),
    };
  }

  public markNotificationsRead(idsOrAll: number[] | 'all'): number {
    if (idsOrAll === 'all') {
      this.db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
    } else if (Array.isArray(idsOrAll) && idsOrAll.length > 0) {
      const stmt = this.db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?');
      for (const id of idsOrAll.slice(0, 2000)) {
        stmt.run(Number(id));
      }
    }
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0')
      .get() as { cnt: number };
    return Number(row?.cnt || 0);
  }

  public clearNotifications(): void {
    this.db.prepare('DELETE FROM notifications').run();
  }

  public getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value_json FROM app_settings').all() as {
      key: string;
      value_json: string;
    }[];
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (row.key in DEFAULT_SETTINGS) {
        merged[row.key] = parseJsonSafe(row.value_json, merged[row.key]);
      }
    }
    return merged as unknown as AppSettings;
  }

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = {
      theme: patch.theme === 'light' || patch.theme === 'dark' ? patch.theme : current.theme,
      globalMute:
        typeof patch.globalMute === 'boolean' ? patch.globalMute : current.globalMute,
      desktopToastOnRecall:
        typeof patch.desktopToastOnRecall === 'boolean'
          ? patch.desktopToastOnRecall
          : current.desktopToastOnRecall,
      desktopToastOnNotification:
        typeof patch.desktopToastOnNotification === 'boolean'
          ? patch.desktopToastOnNotification
          : current.desktopToastOnNotification,
      minimizeToTrayOnClose:
        typeof patch.minimizeToTrayOnClose === 'boolean'
          ? patch.minimizeToTrayOnClose
          : current.minimizeToTrayOnClose,
      zaloPcBridgeEnabled:
        typeof patch.zaloPcBridgeEnabled === 'boolean'
          ? patch.zaloPcBridgeEnabled
          : current.zaloPcBridgeEnabled,
      zaloPcBridgeUrl:
        typeof patch.zaloPcBridgeUrl === 'string' && patch.zaloPcBridgeUrl.trim()
          ? patch.zaloPcBridgeUrl.trim()
          : current.zaloPcBridgeUrl,
      zaloPcBridgePollSec:
        typeof patch.zaloPcBridgePollSec === 'number' && patch.zaloPcBridgePollSec >= 3
          ? Math.min(300, Math.trunc(patch.zaloPcBridgePollSec))
          : current.zaloPcBridgePollSec,
    };

    const stmt = this.db.prepare(
      `INSERT INTO app_settings (key, value_json) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
    );
    for (const [k, v] of Object.entries(next)) {
      stmt.run(k, JSON.stringify(v));
    }
    return next;
  }

  public getDashboardStats(): DashboardStats {
    const accRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN hibernated = 0 THEN 1 ELSE 0 END) AS active,
                COALESCE(SUM(unread_count), 0) AS unread_badge
         FROM accounts`
      )
      .get() as { total: number; active: number | null; unread_badge: number };

    const notifRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0')
      .get() as { cnt: number };

    const recallRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN seen = 0 THEN 1 ELSE 0 END), 0) AS unseen
         FROM recall_events`
      )
      .get() as { total: number; unseen: number };

    const msgRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN edit_history_json != '[]' THEN 1 ELSE 0 END), 0) AS edited
         FROM captured_messages`
      )
      .get() as { total: number; edited: number };

    return {
      totalAccounts: Number(accRow?.total || 0),
      activeAccounts: Number(accRow?.active || 0),
      totalUnreadBadge: Number(accRow?.unread_badge || 0),
      unreadNotifications: Number(notifRow?.cnt || 0),
      unseenRecalls: Number(recallRow?.unseen || 0),
      totalRecalls: Number(recallRow?.total || 0),
      totalCapturedMessages: Number(msgRow?.total || 0),
      editedMessages: Number(msgRow?.edited || 0),
    };
  }
}
