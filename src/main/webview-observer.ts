// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import fs from 'node:fs';
import path from 'node:path';
import { app, session, webContents, type WebContents } from 'electron';
import type { Account, RecallEvent, UnifiedNotification } from '../shared/types';
import type { OmniDatabase } from './db';
import { ZaloWireObserver, type WireProjectedRecord } from './recall/zalo-wire';
import {
  downloadMediaToLocal,
  isPlaceholderOrEmptyText,
  isUsableContent,
  normalizeMessageText,
  normalizeTimestampMs,
  pickPrimaryMedia,
} from './recall/recall-utils';

export function buildCleanChromeUserAgent(rawUa: string): string {
  return rawUa
    .replace(/\s*Electron\/[\d.]+\s*/gi, ' ')
    .replace(/\s*omni-recall[^\s]*\/[\d.]+\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface WebviewObserverCallbacks {
  onAccountUpdated: (accountId: string) => void;
  onRecallDetected: (event: RecallEvent) => void;
  onNotificationReceived: (notification: UnifiedNotification) => void;
  onStatsChanged: () => void;
}

interface AttachedGuest {
  accountId: string;
  contents: WebContents;
  wire: ZaloWireObserver;
  socketIds: Set<string>;
  seedTimer: NodeJS.Timeout | null;
}

export class WebviewObserverManager {
  private readonly attached = new Map<number, AttachedGuest>();
  private readonly mediaQueue: Array<{ accountId: string; msgId: string; url: string }> = [];
  private readonly mediaQueuedIds = new Set<string>();
  private mediaWorkers = 0;

  private readonly zaloHookSource: string;
  private readonly platformObserverSource: string;

  constructor(
    private readonly db: OmniDatabase,
    private readonly mediaRootDir: string,
    hooksDir: string,
    private readonly callbacks: WebviewObserverCallbacks
  ) {
    this.zaloHookSource = fs.readFileSync(path.join(hooksDir, 'zalo-hook.js'), 'utf8');
    this.platformObserverSource = fs.readFileSync(
      path.join(hooksDir, 'platform-observer.js'),
      'utf8'
    );
  }

  public async configureAccountSession(account: Account): Promise<void> {
    const ses = session.fromPartition(account.partition);
    const cleanUa = buildCleanChromeUserAgent(app.userAgentFallback || ses.getUserAgent());
    ses.setUserAgent(cleanUa);

    if (account.proxyRules && account.proxyRules.trim()) {
      await ses.setProxy({ proxyRules: account.proxyRules.trim() });
    } else {
      await ses.setProxy({ mode: 'direct' });
    }

    ses.setPermissionRequestHandler((_wc, permission, callback) => {
      if (permission === 'notifications' || permission === 'media' || permission === 'clipboard-read') {
        callback(true);
        return;
      }
      callback(false);
    });
  }

  public async clearAccountSession(account: Account): Promise<void> {
    const ses = session.fromPartition(account.partition);
    await ses.clearStorageData();
    await ses.clearCache();
  }

  public syncMuteState(accountId: string, muted: boolean): void {
    const settings = this.db.getSettings();
    const effectiveMuted = muted || settings.globalMute;
    for (const guest of this.attached.values()) {
      if (guest.accountId === accountId && !guest.contents.isDestroyed()) {
        guest.contents.setAudioMuted(effectiveMuted);
        guest.contents.debugger
          .sendCommand('Runtime.evaluate', {
            expression: `window.__omniMuted = ${effectiveMuted ? 'true' : 'false'};`,
          })
          .catch(() => {});
      }
    }
  }

  public syncGlobalMute(globalMute: boolean): void {
    for (const guest of this.attached.values()) {
      const account = this.db.getAccount(guest.accountId);
      const effectiveMuted = Boolean(account?.muted) || globalMute;
      if (!guest.contents.isDestroyed()) {
        guest.contents.setAudioMuted(effectiveMuted);
        guest.contents.debugger
          .sendCommand('Runtime.evaluate', {
            expression: `window.__omniMuted = ${effectiveMuted ? 'true' : 'false'};`,
          })
          .catch(() => {});
      }
    }
  }

  public async attach(accountId: string, webContentsId: number): Promise<string> {
    const account = this.db.getAccount(accountId);
    if (!account) throw new Error('Không tìm thấy tài khoản.');

    const contents = webContents.fromId(webContentsId);
    if (!contents || contents.isDestroyed()) {
      throw new Error('Phiên webview chưa sẵn sàng.');
    }

    await this.configureAccountSession(account);
    const settings = this.db.getSettings();
    contents.setAudioMuted(account.muted || settings.globalMute);

    if (this.attached.has(webContentsId)) {
      await this.injectScripts(this.attached.get(webContentsId)!, account);
      return account.hookStatus;
    }

    const wire = new ZaloWireObserver((record) => {
      this.handleZaloRecord(accountId, record.kind, record.data, record.at);
    });

    const guest: AttachedGuest = {
      accountId,
      contents,
      wire,
      socketIds: new Set<string>(),
      seedTimer: null,
    };

    try {
      if (!contents.debugger.isAttached()) {
        contents.debugger.attach('1.3');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('Already attached')) {
        throw err;
      }
    }

    contents.debugger.on('message', (_event, method, params) => {
      this.onDebuggerMessage(guest, method, params as Record<string, unknown>);
    });

    contents.on('destroyed', () => {
      if (guest.seedTimer) clearTimeout(guest.seedTimer);
      guest.wire.clear();
      this.attached.delete(webContentsId);
    });

    this.attached.set(webContentsId, guest);

    await contents.debugger.sendCommand('Runtime.enable').catch(() => {});
    await contents.debugger.sendCommand('Page.enable').catch(() => {});
    await contents.debugger.sendCommand('Network.enable').catch(() => {});
    await contents.debugger.sendCommand('Runtime.addBinding', { name: '__omni' }).catch(() => {});

    if (account.platform === 'zalo' && account.recallEnabled) {
      await contents.debugger.sendCommand('Runtime.addBinding', { name: '__zcap' }).catch(() => {});
    }

    await this.injectScripts(guest, account);

    this.db.setAccountHookStatus(
      accountId,
      account.platform === 'zalo' && account.recallEnabled ? 'zalo-hook-ready' : 'observer-ready'
    );
    this.callbacks.onAccountUpdated(accountId);
    return 'attached';
  }

  private async injectScripts(guest: AttachedGuest, account: Account): Promise<void> {
    const settings = this.db.getSettings();
    const muted = account.muted || settings.globalMute;
    const muteScript = `window.__omniMuted = ${muted ? 'true' : 'false'};`;

    await guest.contents.debugger
      .sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: `${muteScript}\n${this.platformObserverSource}`,
      })
      .catch(() => {});
    await guest.contents.debugger
      .sendCommand('Runtime.evaluate', {
        expression: `${muteScript}\n${this.platformObserverSource}`,
        awaitPromise: false,
      })
      .catch(() => {});

    if (account.platform === 'zalo' && account.recallEnabled) {
      await guest.contents.debugger
        .sendCommand('Page.addScriptToEvaluateOnNewDocument', {
          source: this.zaloHookSource,
        })
        .catch(() => {});
      await guest.contents.debugger
        .sendCommand('Runtime.evaluate', {
          expression: this.zaloHookSource,
          awaitPromise: false,
        })
        .catch(() => {});
      this.scheduleZaloSeed(guest);
    }
  }

  private onDebuggerMessage(
    guest: AttachedGuest,
    method: string,
    params: Record<string, unknown>
  ): void {
    const account = this.db.getAccount(guest.accountId);
    if (!account) return;

    if (method === 'Runtime.bindingCalled') {
      const name = String(params.name || '');
      const payloadStr = String(params.payload || '');
      try {
        const parsed = JSON.parse(payloadStr) as {
          kind: string;
          data: Record<string, unknown>;
          at?: number;
        };
        if (name === '__omni') {
          this.handlePlatformEvent(account, parsed.kind, parsed.data, parsed.at || Date.now());
        } else if (name === '__zcap' && account.platform === 'zalo' && account.recallEnabled) {
          this.handleZaloRecord(account.id, parsed.kind, parsed.data, parsed.at || Date.now(), guest);
        }
      } catch {
        // Ignore malformed binding payloads
      }
      return;
    }

    if (method === 'Page.loadEventFired' && account.platform === 'zalo' && account.recallEnabled) {
      this.scheduleZaloSeed(guest, 1200);
      return;
    }

    if (account.platform !== 'zalo' || !account.recallEnabled) return;

    if (method === 'Network.webSocketCreated') {
      const url = String(params.url || '');
      if (/zalo\.me|zadn\.vn/i.test(url)) {
        guest.socketIds.add(String(params.requestId));
      }
    } else if (method === 'Network.webSocketClosed') {
      const rid = String(params.requestId);
      guest.socketIds.delete(rid);
      guest.wire.close(rid);
    } else if (method === 'Network.webSocketFrameReceived') {
      const rid = String(params.requestId);
      if (!guest.socketIds.has(rid)) return;
      const resp = params.response as { opcode?: number; payloadData?: string } | undefined;
      if (!resp || resp.opcode !== 2 || typeof resp.payloadData !== 'string') return;
      guest.wire.receive(rid, Buffer.from(resp.payloadData, 'base64'));
    }
  }

  private handlePlatformEvent(
    account: Account,
    kind: string,
    data: Record<string, unknown>,
    at: number
  ): void {
    if (kind === 'unread') {
      const count = Number(data?.count || 0);
      if (this.db.setAccountUnread(account.id, count)) {
        this.callbacks.onAccountUpdated(account.id);
        this.callbacks.onStatsChanged();
      }
      return;
    }

    if (kind === 'notification') {
      const notif = this.db.addNotification({
        accountId: account.id,
        platform: account.platform,
        title: String(data?.title || account.name),
        body: String(data?.body || ''),
        tag: data?.tag ? String(data.tag) : null,
        createdAt: at,
      });
      this.callbacks.onNotificationReceived(notif);
      this.callbacks.onStatsChanged();
      return;
    }

    if (!account.recallEnabled) return;

    if (kind === 'dom-msg') {
      const msgId = String(data?.msgId || '').trim();
      const content = String(data?.content || '').trim();
      if (!msgId || !content) return;
      this.db.upsertCapturedMessage({
        accountId: account.id,
        platform: account.platform,
        msgId,
        conversationName: data?.conversationName ? String(data.conversationName) : '',
        senderName: data?.senderName ? String(data.senderName) : '',
        content,
        sentAt: normalizeTimestampMs(data?.sentAt, at),
        capturedAt: at,
      });
      return;
    }

    if (kind === 'dom-recall') {
      const msgId = String(data?.msgId || '').trim();
      const originalText = String(data?.originalText || '').trim();
      if (!msgId && !originalText) return;
      const recorded = this.db.recordRecallEvent({
        accountId: account.id,
        platform: account.platform,
        msgId: msgId || null,
        conversationName: data?.conversationName ? String(data.conversationName) : '',
        senderName: data?.senderName ? String(data.senderName) : '',
        recallType: 'DOM_UNSEND',
        recallReason: 'unsend',
        fallbackText: originalText || null,
        sentAt: data?.sentAt ? normalizeTimestampMs(data.sentAt) : null,
        recalledAt: at,
      });
      if (recorded.inserted) {
        this.callbacks.onRecallDetected(recorded.event);
        this.callbacks.onStatsChanged();
      }
    }
  }

  private handleZaloRecord(
    accountId: string,
    kind: string,
    data: Record<string, unknown> | unknown,
    at: number,
    guest?: AttachedGuest
  ): void {
    if (kind === 'hook-status' && typeof data === 'string') {
      if (data.startsWith('msg-store-found') || data.startsWith('installed-')) {
        this.db.setAccountHookStatus(accountId, 'zalo-recall-v12');
        this.callbacks.onAccountUpdated(accountId);
        if (guest) this.scheduleZaloSeed(guest, 400);
      }
      return;
    }

    if (kind === 'names' && Array.isArray(data)) {
      for (const pair of data) {
        if (Array.isArray(pair) && pair[0] != null && pair[1]) {
          this.db.noteContactName(accountId, String(pair[0]), String(pair[1]));
        }
      }
      return;
    }

    if (!data || typeof data !== 'object') return;
    const obj = data as Record<string, unknown>;

    if (kind === 'conversation') {
      this.db.noteConversation(
        accountId,
        obj.conversationId ? String(obj.conversationId) : '',
        obj.convName ? String(obj.convName) : '',
        Boolean(obj.isGroup)
      );
      return;
    }

    if (kind === 'msg') {
      if (!obj.msgId) return;
      const msgId = String(obj.msgId);
      const mediaMap = (obj.media as Record<string, unknown>) || null;
      const picked = pickPrimaryMedia(mediaMap, obj.msgType);
      const saved = this.db.upsertCapturedMessage({
        accountId,
        platform: 'zalo',
        msgId,
        cliMsgId: obj.cliMsgId ? String(obj.cliMsgId) : null,
        conversationId: obj.conversationId ? String(obj.conversationId) : '',
        conversationName: obj.convName ? String(obj.convName) : '',
        isGroup: Boolean(obj.isGroup),
        senderId: obj.fromUid ? String(obj.fromUid) : '',
        senderName: obj.dName ? String(obj.dName) : '',
        content: normalizeMessageText(obj.content ?? (obj.full as Record<string, unknown>)?.message),
        msgType: (obj.msgType as string | number | undefined) ?? '',
        mediaUrls: mediaMap as Record<string, string> | null,
        mediaUrl: picked.mediaUrl,
        mediaKind: picked.mediaKind,
        quote: (obj.quote as never) || null,
        sentAt: normalizeTimestampMs(obj.ts, at),
        capturedAt: at,
        fromQuote: obj.fromQuote === true,
      });

      if (saved && saved.mediaUrl && !saved.mediaLocal) {
        this.enqueueMediaDownload(accountId, saved.msgId, saved.mediaUrl);
      }
      if (guest) this.scheduleZaloSeed(guest, 500);
      return;
    }

    if (kind === 'recall') {
      const rType = String(obj.type || 'UNDO_RECALL');
      const rReason = String(obj.recallReason || 'undo');
      const convId = obj.conversationId ? String(obj.conversationId) : '';
      const convName = obj.convName ? String(obj.convName) : '';

      if (rType === 'SIDEBAR_RECALL') {
        const preview = String(obj.originalText || '').trim();
        if (!preview || isPlaceholderOrEmptyText(preview)) return;
        if (/^(?:Bạn:\s*)?(?:Hình ảnh|Ảnh|Sticker|Nhãn dán|Video)$/i.test(preview)) return;
        const recorded = this.db.recordRecallEvent({
          accountId,
          platform: 'zalo',
          conversationId: convId,
          conversationName: convName,
          senderName: convName,
          recallType: 'SIDEBAR_RECALL',
          recallReason: rReason,
          fallbackText: preview,
          recalledAt: at,
        });
        if (recorded.inserted) {
          this.callbacks.onRecallDetected(recorded.event);
          this.callbacks.onStatsChanged();
        }
        return;
      }

      const msgIds = Array.isArray(obj.msgIds) ? obj.msgIds.map(String) : [];
      const cliMsgIds = Array.isArray(obj.cliMsgIds) ? obj.cliMsgIds.map(String) : [];
      const originals = Array.isArray(obj.originals)
        ? (obj.originals as Record<string, unknown>[])
        : [];

      const count = Math.max(msgIds.length, originals.length);
      for (let i = 0; i < count; i++) {
        const orig = originals[i] || {};
        const mid = String(orig.msgId || msgIds[i] || '');
        const cli = orig.cliMsgId ? String(orig.cliMsgId) : cliMsgIds[i] || null;
        if (!mid && !cli) continue;

        const origText = normalizeMessageText(orig.content);
        const origMedia = pickPrimaryMedia((orig.media as Record<string, unknown>) || null, orig.msgType);
        if (
          mid &&
          orig.missing !== true &&
          isUsableContent(origText, origMedia.mediaUrl, null)
        ) {
          this.db.upsertCapturedMessage({
            accountId,
            platform: 'zalo',
            msgId: mid,
            cliMsgId: cli,
            conversationId: convId,
            conversationName: convName,
            senderId: orig.fromUid ? String(orig.fromUid) : '',
            senderName: orig.dName ? String(orig.dName) : '',
            content: origText,
            mediaUrl: origMedia.mediaUrl,
            mediaKind: origMedia.mediaKind,
            sentAt: normalizeTimestampMs(orig.ts ?? obj.sentAt, at),
          });
        }

        const recorded = this.db.recordRecallEvent({
          accountId,
          platform: 'zalo',
          msgId: mid || null,
          cliMsgId: cli,
          conversationId: convId,
          conversationName: convName,
          senderId: orig.fromUid ? String(orig.fromUid) : obj.fromUid ? String(obj.fromUid) : '',
          senderName: orig.dName ? String(orig.dName) : obj.dName ? String(obj.dName) : '',
          recallType: rType,
          recallReason: rReason,
          fallbackText: !isPlaceholderOrEmptyText(origText) ? origText : null,
          fallbackMediaKind: origMedia.mediaKind,
          fallbackMediaUrl: origMedia.mediaUrl,
          sentAt: orig.ts ? normalizeTimestampMs(orig.ts) : obj.sentAt ? normalizeTimestampMs(obj.sentAt) : null,
          recalledAt: at,
        });
        if (recorded.inserted && rType !== 'HISTORY_RECALL') {
          this.callbacks.onRecallDetected(recorded.event);
          this.callbacks.onStatsChanged();
        }
      }

      if (guest) this.scheduleZaloSeed(guest, 250);
    }
  }

  private scheduleZaloSeed(guest: AttachedGuest, delayMs = 300): void {
    if (guest.seedTimer) return;
    guest.seedTimer = setTimeout(() => {
      guest.seedTimer = null;
      if (guest.contents.isDestroyed()) return;
      const seed = this.db.buildZaloOverlaySeed(guest.accountId, 3000);
      if (!Object.keys(seed).length) return;
      guest.contents.debugger
        .sendCommand('Runtime.evaluate', {
          expression: `window.__zcapSeed && window.__zcapSeed(${JSON.stringify(seed)})`,
          returnByValue: false,
        })
        .catch(() => {});
    }, delayMs);
  }

  private enqueueMediaDownload(accountId: string, msgId: string, url: string): void {
    const key = `${accountId}:${msgId}`;
    if (this.mediaQueuedIds.has(key)) return;
    this.mediaQueuedIds.add(key);
    this.mediaQueue.push({ accountId, msgId, url });
    this.drainMediaQueue();
  }

  private drainMediaQueue(): void {
    while (this.mediaWorkers < 3 && this.mediaQueue.length > 0) {
      const task = this.mediaQueue.shift()!;
      this.mediaWorkers++;
      downloadMediaToLocal(task.url, this.mediaRootDir, task.accountId, task.msgId)
        .then((relPath) => {
          if (relPath) {
            this.db.setMessageMediaLocal(task.accountId, task.msgId, relPath);
          }
        })
        .catch(() => {})
        .finally(() => {
          this.mediaWorkers--;
          this.drainMediaQueue();
        });
    }
  }
}

export type { WireProjectedRecord };
