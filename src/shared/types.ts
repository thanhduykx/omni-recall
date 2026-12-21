// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
export type AccountPlatformId = 'zalo' | 'messenger' | 'telegram' | 'whatsapp' | 'instagram';
export type PlatformId = AccountPlatformId | 'zalo_pc';

export interface PlatformMeta {
  id: PlatformId;
  name: string;
  shortName: string;
  defaultUrl: string;
  alternateUrls?: { label: string; url: string }[];
  color: string;
  softColor: string;
  recallCapability: string;
  allowedHosts: string[];
  selectableForAccount: boolean;
}

export interface Account {
  id: string;
  platform: AccountPlatformId;
  name: string;
  groupName: string;
  partition: string;
  customUrl: string | null;
  proxyRules: string | null;
  muted: boolean;
  hibernated: boolean;
  recallEnabled: boolean;
  zoomFactor: number;
  unreadCount: number;
  hookStatus: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateAccountInput {
  platform: AccountPlatformId;
  name: string;
  groupName?: string;
  customUrl?: string | null;
  proxyRules?: string | null;
  muted?: boolean;
  recallEnabled?: boolean;
}

export interface UpdateAccountPatch {
  name?: string;
  groupName?: string;
  customUrl?: string | null;
  proxyRules?: string | null;
  muted?: boolean;
  hibernated?: boolean;
  recallEnabled?: boolean;
  zoomFactor?: number;
  sortOrder?: number;
}

export interface MessageEditEntry {
  at: number;
  content: string;
}

export interface MessageQuoteSummary {
  msgId?: string;
  cliMsgId?: string;
  fromUid?: string;
  dName?: string;
  text?: string;
  ts?: number;
}

export interface CapturedMessage {
  accountId: string;
  platform: PlatformId;
  msgId: string;
  cliMsgId: string | null;
  conversationId: string;
  conversationName: string;
  isGroup: boolean;
  senderId: string;
  senderName: string;
  content: string;
  msgType: string;
  mediaKind: string | null;
  mediaUrl: string | null;
  mediaLocal: string | null;
  editHistory: MessageEditEntry[];
  quote: MessageQuoteSummary | null;
  sentAt: number;
  capturedAt: number;
  isRecalled: boolean;
}

export interface UpsertCapturedMessageInput {
  accountId: string;
  platform: PlatformId;
  msgId: string;
  cliMsgId?: string | null;
  conversationId?: string | null;
  conversationName?: string | null;
  isGroup?: boolean;
  senderId?: string | null;
  senderName?: string | null;
  content?: string | null;
  msgType?: string | number | null;
  mediaKind?: string | null;
  mediaUrl?: string | null;
  mediaUrls?: Record<string, string> | null;
  mediaLocal?: string | null;
  editHistory?: MessageEditEntry[] | null;
  quote?: MessageQuoteSummary | null;
  sentAt?: number | null;
  capturedAt?: number | null;
  fromQuote?: boolean;
}

export interface RecallEvent {
  id: number;
  recallKey: string;
  accountId: string;
  accountName: string;
  platform: PlatformId;
  msgId: string;
  cliMsgId: string | null;
  conversationId: string;
  conversationName: string;
  senderId: string;
  senderName: string;
  recallType: string;
  recallReason: string;
  originalText: string | null;
  mediaKind: string | null;
  mediaUrl: string | null;
  mediaLocal: string | null;
  editHistory: MessageEditEntry[];
  quote: MessageQuoteSummary | null;
  recovered: boolean;
  seen: boolean;
  sentAt: number | null;
  recalledAt: number;
}

export interface RecordRecallInput {
  accountId: string;
  platform: PlatformId;
  msgId?: string | null;
  cliMsgId?: string | null;
  conversationId?: string | null;
  conversationName?: string | null;
  senderId?: string | null;
  senderName?: string | null;
  recallType: string;
  recallReason?: string | null;
  fallbackText?: string | null;
  fallbackMediaKind?: string | null;
  fallbackMediaUrl?: string | null;
  fallbackMediaLocal?: string | null;
  sentAt?: number | null;
  recalledAt?: number | null;
}

export interface UnifiedNotification {
  id: number;
  accountId: string;
  accountName: string;
  platform: PlatformId;
  title: string;
  body: string;
  conversationName: string;
  tag: string | null;
  isRead: boolean;
  createdAt: number;
}

export interface CreateNotificationInput {
  accountId: string;
  platform: PlatformId;
  title: string;
  body?: string | null;
  conversationName?: string | null;
  tag?: string | null;
  createdAt?: number | null;
}

export interface RecallQueryFilter {
  q?: string;
  platform?: PlatformId | 'all';
  accountId?: string;
  onlyUnseen?: boolean;
  state?: 'all' | 'recovered' | 'missing';
  limit?: number;
  offset?: number;
}

export interface MessageQueryFilter {
  q?: string;
  platform?: PlatformId | 'all';
  accountId?: string;
  onlyEdited?: boolean;
  onlyWithMedia?: boolean;
  onlyRecalled?: boolean;
  limit?: number;
  offset?: number;
}

export interface NotificationQueryFilter {
  platform?: PlatformId | 'all';
  accountId?: string;
  onlyUnread?: boolean;
  limit?: number;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  globalMute: boolean;
  desktopToastOnRecall: boolean;
  desktopToastOnNotification: boolean;
  minimizeToTrayOnClose: boolean;
  zaloPcBridgeEnabled: boolean;
  zaloPcBridgeUrl: string;
  zaloPcBridgePollSec: number;
}

export interface ZaloPcBridgeStatus {
  enabled: boolean;
  url: string;
  connected: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  remoteMessages: number;
  remoteRecalls: number;
  remoteRevision: string | null;
  siblingDataDir: string | null;
}

export interface DashboardStats {
  totalAccounts: number;
  activeAccounts: number;
  totalUnreadBadge: number;
  unreadNotifications: number;
  unseenRecalls: number;
  totalRecalls: number;
  totalCapturedMessages: number;
  editedMessages: number;
}

export interface ImportSummary {
  messagesImported: number;
  recallsImported: number;
  mediaCopied: number;
  sourcePath: string;
}

export interface ZaloOverlaySeedEntry {
  content: string;
  hasMedia: boolean;
  mediaKind?: string;
  mediaUrl?: string;
  mediaFallbackUrl?: string;
  dName?: string;
  fromUid?: string;
}

export type RealtimeEvent =
  | { type: 'accounts-changed'; accounts: Account[]; stats: DashboardStats }
  | { type: 'recall-detected'; event: RecallEvent; stats: DashboardStats }
  | { type: 'notification-received'; notification: UnifiedNotification; stats: DashboardStats }
  | { type: 'stats-changed'; stats: DashboardStats }
  | { type: 'bridge-status'; status: ZaloPcBridgeStatus }
  | { type: 'navigate-account'; accountId: string }
  | { type: 'open-recall-center' };

export interface OmniIpcApi {
  listAccounts(): Promise<Account[]>;
  createAccount(input: CreateAccountInput): Promise<Account>;
  updateAccount(id: string, patch: UpdateAccountPatch): Promise<Account>;
  deleteAccount(id: string, keepArchive?: boolean): Promise<{ ok: boolean }>;
  clearAccountSession(id: string): Promise<{ ok: boolean }>;
  attachWebviewObserver(accountId: string, webContentsId: number): Promise<{ ok: boolean; status: string }>;

  getStats(): Promise<DashboardStats>;
  queryRecalls(filter?: RecallQueryFilter): Promise<{ items: RecallEvent[]; total: number; unseen: number }>;
  markRecallsSeen(idsOrAll: number[] | 'all'): Promise<{ unseen: number }>;
  exportRecords(
    kind: 'recalls' | 'messages',
    format: 'csv' | 'json',
    filter?: RecallQueryFilter & MessageQueryFilter
  ): Promise<{ saved: boolean; filePath?: string; count: number }>;

  queryMessages(filter?: MessageQueryFilter): Promise<{ items: CapturedMessage[]; total: number }>;

  listNotifications(filter?: NotificationQueryFilter): Promise<{ items: UnifiedNotification[]; unread: number }>;
  markNotificationsRead(idsOrAll: number[] | 'all'): Promise<{ unread: number }>;
  clearNotifications(): Promise<{ ok: boolean }>;

  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;

  getBridgeStatus(): Promise<ZaloPcBridgeStatus>;
  syncBridgeNow(): Promise<{ status: ZaloPcBridgeStatus; syncedMessages: number; syncedRecalls: number }>;
  importZaloRecallFolder(customDir?: string): Promise<ImportSummary | null>;
  importZcapBackup(customFile?: string): Promise<ImportSummary | null>;

  onRealtimeEvent(callback: (event: RealtimeEvent) => void): () => void;
}
