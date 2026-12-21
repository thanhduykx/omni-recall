// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  CreateAccountInput,
  OmniIpcApi,
  MessageQueryFilter,
  NotificationQueryFilter,
  RealtimeEvent,
  RecallQueryFilter,
  UpdateAccountPatch,
} from '../shared/types';

const api: OmniIpcApi = {
  listAccounts: () => ipcRenderer.invoke('omni:accounts:list'),
  createAccount: (input: CreateAccountInput) => ipcRenderer.invoke('omni:accounts:create', input),
  updateAccount: (id: string, patch: UpdateAccountPatch) =>
    ipcRenderer.invoke('omni:accounts:update', id, patch),
  deleteAccount: (id: string, keepArchive = true) =>
    ipcRenderer.invoke('omni:accounts:delete', id, keepArchive),
  clearAccountSession: (id: string) => ipcRenderer.invoke('omni:accounts:clearSession', id),
  attachWebviewObserver: (accountId: string, webContentsId: number) =>
    ipcRenderer.invoke('omni:webview:attach', accountId, webContentsId),

  getStats: () => ipcRenderer.invoke('omni:stats:get'),
  queryRecalls: (filter?: RecallQueryFilter) => ipcRenderer.invoke('omni:recalls:query', filter),
  markRecallsSeen: (idsOrAll: number[] | 'all') =>
    ipcRenderer.invoke('omni:recalls:markSeen', idsOrAll),
  exportRecords: (kind, format, filter) =>
    ipcRenderer.invoke('omni:export', kind, format, filter),

  queryMessages: (filter?: MessageQueryFilter) =>
    ipcRenderer.invoke('omni:messages:query', filter),

  listNotifications: (filter?: NotificationQueryFilter) =>
    ipcRenderer.invoke('omni:notifications:list', filter),
  markNotificationsRead: (idsOrAll: number[] | 'all') =>
    ipcRenderer.invoke('omni:notifications:markRead', idsOrAll),
  clearNotifications: () => ipcRenderer.invoke('omni:notifications:clear'),

  getSettings: () => ipcRenderer.invoke('omni:settings:get'),
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke('omni:settings:update', patch),

  getBridgeStatus: () => ipcRenderer.invoke('omni:bridge:status'),
  syncBridgeNow: () => ipcRenderer.invoke('omni:bridge:sync'),
  importZaloRecallFolder: (customDir?: string) =>
    ipcRenderer.invoke('omni:bridge:importFolder', customDir),
  importZcapBackup: (customFile?: string) =>
    ipcRenderer.invoke('omni:bridge:importZcap', customFile),

  onRealtimeEvent: (callback: (event: RealtimeEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: RealtimeEvent) => {
      callback(payload);
    };
    ipcRenderer.on('omni:event', listener);
    return () => {
      ipcRenderer.removeListener('omni:event', listener);
    };
  },
};

contextBridge.exposeInMainWorld('omniApi', api);
