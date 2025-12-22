// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import fs from 'node:fs';
import { dialog, ipcMain, type BrowserWindow } from 'electron';
import type {
  AppSettings,
  CreateAccountInput,
  MessageQueryFilter,
  NotificationQueryFilter,
  RealtimeEvent,
  RecallQueryFilter,
  UpdateAccountPatch,
} from '../shared/types';
import type { OmniDatabase } from './db';
import type { WebviewObserverManager } from './webview-observer';
import type { ZaloPcBridge } from './recall/zalo-pc-bridge';
import { serializeMessagesExport, serializeRecallsExport } from './recall/recall-utils';

export function registerIpcHandlers(deps: {
  db: OmniDatabase;
  observer: WebviewObserverManager;
  bridge: ZaloPcBridge;
  getWindow: () => BrowserWindow | null;
  broadcast: (event: RealtimeEvent) => void;
  onSettingsChanged: (settings: AppSettings) => void;
}): void {
  const { db, observer, bridge, getWindow, broadcast, onSettingsChanged } = deps;

  const emitAccountsAndStats = () => {
    broadcast({
      type: 'accounts-changed',
      accounts: db.listAccounts(),
      stats: db.getDashboardStats(),
    });
  };

  ipcMain.handle('omni:accounts:list', () => db.listAccounts());

  ipcMain.handle('omni:accounts:create', async (_e, input: CreateAccountInput) => {
    const created = db.createAccount(input);
    await observer.configureAccountSession(created).catch(() => {});
    emitAccountsAndStats();
    return created;
  });

  ipcMain.handle('omni:accounts:update', async (_e, id: string, patch: UpdateAccountPatch) => {
    const updated = db.updateAccount(id, patch);
    if (patch.proxyRules !== undefined) {
      await observer.configureAccountSession(updated).catch(() => {});
    }
    if (patch.muted !== undefined) {
      observer.syncMuteState(updated.id, updated.muted);
    }
    emitAccountsAndStats();
    return updated;
  });

  ipcMain.handle('omni:accounts:delete', (_e, id: string, keepArchive = true) => {
    db.deleteAccount(id, keepArchive);
    emitAccountsAndStats();
    return { ok: true };
  });

  ipcMain.handle('omni:accounts:clearSession', async (_e, id: string) => {
    const acc = db.getAccount(id);
    if (!acc) return { ok: false };
    await observer.clearAccountSession(acc);
    return { ok: true };
  });

  ipcMain.handle('omni:webview:attach', async (_e, accountId: string, webContentsId: number) => {
    const status = await observer.attach(accountId, webContentsId);
    return { ok: true, status };
  });

  ipcMain.handle('omni:stats:get', () => db.getDashboardStats());

  ipcMain.handle('omni:recalls:query', (_e, filter?: RecallQueryFilter) => {
    return db.queryRecalls(filter || {});
  });

  ipcMain.handle('omni:recalls:markSeen', (_e, idsOrAll: number[] | 'all') => {
    const unseen = db.markRecallsSeen(idsOrAll);
    broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
    return { unseen };
  });

  ipcMain.handle(
    'omni:export',
    async (
      _e,
      kind: 'recalls' | 'messages',
      format: 'csv' | 'json',
      filter?: RecallQueryFilter & MessageQueryFilter
    ) => {
      const win = getWindow();
      const stamp = new Date().toISOString().slice(0, 10);
      const defaultName = `omni-recall-${kind}-${stamp}.${format}`;
      const dialogResult = await dialog.showSaveDialog(win!, {
        title: 'Xuất dữ liệu OmniRecall',
        defaultPath: defaultName,
        filters:
          format === 'csv'
            ? [{ name: 'CSV (UTF-8)', extensions: ['csv'] }]
            : [{ name: 'JSON', extensions: ['json'] }],
      });

      if (dialogResult.canceled || !dialogResult.filePath) {
        return { saved: false, count: 0 };
      }

      if (kind === 'recalls') {
        const res = db.queryRecalls({ ...filter, limit: 1000, offset: 0 });
        const content = serializeRecallsExport(res.items, format);
        await fs.promises.writeFile(dialogResult.filePath, content, 'utf8');
        return { saved: true, filePath: dialogResult.filePath, count: res.items.length };
      } else {
        const res = db.queryMessages({ ...filter, limit: 2000, offset: 0 });
        const content = serializeMessagesExport(res.items, format);
        await fs.promises.writeFile(dialogResult.filePath, content, 'utf8');
        return { saved: true, filePath: dialogResult.filePath, count: res.items.length };
      }
    }
  );

  ipcMain.handle('omni:messages:query', (_e, filter?: MessageQueryFilter) => {
    return db.queryMessages(filter || {});
  });

  ipcMain.handle('omni:notifications:list', (_e, filter?: NotificationQueryFilter) => {
    return db.listNotifications(filter || {});
  });

  ipcMain.handle('omni:notifications:markRead', (_e, idsOrAll: number[] | 'all') => {
    const unread = db.markNotificationsRead(idsOrAll);
    broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
    return { unread };
  });

  ipcMain.handle('omni:notifications:clear', () => {
    db.clearNotifications();
    broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
    return { ok: true };
  });

  ipcMain.handle('omni:settings:get', () => db.getSettings());

  ipcMain.handle('omni:settings:update', (_e, patch: Partial<AppSettings>) => {
    const updated = db.updateSettings(patch);
    onSettingsChanged(updated);
    return updated;
  });

  ipcMain.handle('omni:bridge:status', () => bridge.getStatus());

  ipcMain.handle('omni:bridge:sync', async () => {
    const res = await bridge.syncNow(true);
    broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
    return res;
  });

  ipcMain.handle('omni:bridge:importFolder', async (_e, customDir?: string) => {
    let targetDir = customDir?.trim();
    if (!targetDir) {
      const win = getWindow();
      const picked = await dialog.showOpenDialog(win!, {
        title: 'Chọn thư mục data/ của Zalo Recall',
        properties: ['openDirectory'],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;
      targetDir = picked.filePaths[0];
    }
    const summary = await bridge.importFromDirectory(targetDir);
    broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
    return summary;
  });

  ipcMain.handle('omni:bridge:importZcap', async (_e, customFile?: string) => {
    let targetFile = customFile?.trim();
    if (!targetFile) {
      const win = getWindow();
      const picked = await dialog.showOpenDialog(win!, {
        title: 'Chọn tệp sao lưu Zalo Recall (.zcap.gz)',
        properties: ['openFile'],
        filters: [{ name: 'Zalo Recall Backup', extensions: ['gz', 'zcap'] }],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;
      targetFile = picked.filePaths[0];
    }
    const summary = await bridge.importZcapBackupFile(targetFile);
    broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
    return summary;
  });
}
