// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import type { AccountPlatformId, PlatformId, PlatformMeta } from './types';

export const PLATFORMS: Record<PlatformId, PlatformMeta> = {
  zalo: {
    id: 'zalo',
    name: 'Zalo',
    shortName: 'Zalo',
    defaultUrl: 'https://chat.zalo.me/',
    color: '#0068FF',
    softColor: 'rgba(0, 104, 255, 0.13)',
    recallCapability: 'Zalo Recall v12 (Wire + Redux + Inline Overlay)',
    allowedHosts: ['chat.zalo.me', 'id.zalo.me', 'zalo.me', 'zadn.vn'],
    selectableForAccount: true,
  },
  messenger: {
    id: 'messenger',
    name: 'Facebook Messenger',
    shortName: 'Messenger',
    defaultUrl: 'https://www.messenger.com/',
    alternateUrls: [
      { label: 'Messenger chuẩn (messenger.com)', url: 'https://www.messenger.com/' },
      { label: 'Facebook Messages (facebook.com/messages)', url: 'https://www.facebook.com/messages/' },
    ],
    color: '#0084FF',
    softColor: 'rgba(0, 132, 255, 0.13)',
    recallCapability: 'Thông báo + DOM Unsend & Edit Guard',
    allowedHosts: ['messenger.com', 'facebook.com', 'fbcdn.net'],
    selectableForAccount: true,
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    shortName: 'Telegram',
    defaultUrl: 'https://web.telegram.org/k/',
    alternateUrls: [
      { label: 'Telegram Web K (web.telegram.org/k)', url: 'https://web.telegram.org/k/' },
      { label: 'Telegram Web A (web.telegram.org/a)', url: 'https://web.telegram.org/a/' },
    ],
    color: '#2AABEE',
    softColor: 'rgba(42, 171, 238, 0.14)',
    recallCapability: 'Thông báo + DOM Delete & Edit Guard',
    allowedHosts: ['web.telegram.org', 'telegram.org', 't.me'],
    selectableForAccount: true,
  },
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    shortName: 'WhatsApp',
    defaultUrl: 'https://web.whatsapp.com/',
    color: '#25D366',
    softColor: 'rgba(37, 211, 102, 0.14)',
    recallCapability: 'Thông báo + DOM Revoke Guard',
    allowedHosts: ['web.whatsapp.com', 'whatsapp.com', 'whatsapp.net'],
    selectableForAccount: true,
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram Direct',
    shortName: 'Instagram',
    defaultUrl: 'https://www.instagram.com/direct/inbox/',
    color: '#E1306C',
    softColor: 'rgba(225, 48, 108, 0.14)',
    recallCapability: 'Thông báo + DOM Unsend Guard',
    allowedHosts: ['instagram.com', 'cdninstagram.com', 'facebook.com'],
    selectableForAccount: true,
  },
  zalo_pc: {
    id: 'zalo_pc',
    name: 'Zalo PC (Recall Bridge)',
    shortName: 'Zalo PC',
    defaultUrl: 'http://127.0.0.1:9333/',
    color: '#0B8F7E',
    softColor: 'rgba(11, 143, 126, 0.14)',
    recallCapability: 'Đồng bộ trực tiếp Zalo PC Recall & .zcap.gz',
    allowedHosts: ['127.0.0.1', 'localhost'],
    selectableForAccount: false,
  },
};

export const ACCOUNT_PLATFORMS: PlatformMeta[] = (
  ['zalo', 'messenger', 'telegram', 'whatsapp', 'instagram'] as AccountPlatformId[]
).map((id) => PLATFORMS[id]);

export const DEFAULT_ACCOUNT_GROUPS = ['Cá nhân', 'Công việc', 'CSKH', 'Bán hàng', 'Marketing'];

export const ZALO_PC_BRIDGE_ACCOUNT_ID = 'zalo-pc-bridge';

export function resolveAccountUrl(platform: AccountPlatformId, customUrl?: string | null): string {
  const trimmed = typeof customUrl === 'string' ? customUrl.trim() : '';
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') return parsed.toString();
    } catch {
      // Fallback to default platform URL when invalid
    }
  }
  return PLATFORMS[platform].defaultUrl;
}

export function isValidPartitionName(partition: string): boolean {
  return /^persist:omni-acct-[a-z0-9-]{4,64}$/.test(partition);
}
