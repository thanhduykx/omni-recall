// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React, { useEffect, useState } from 'react';
import type { PlatformId, UnifiedNotification } from '../../shared/types';
import { ACCOUNT_PLATFORMS } from '../../shared/platforms';
import { PlatformIcon } from './PlatformIcon';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  onNavigateAccount: (accountId: string) => void;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  open,
  onClose,
  onNavigateAccount,
}) => {
  const [items, setItems] = useState<UnifiedNotification[]>([]);
  const [platform, setPlatform] = useState<PlatformId | 'all'>('all');
  const [onlyUnread, setOnlyUnread] = useState(false);

  const load = async () => {
    const res = await window.omniApi.listNotifications({ platform, onlyUnread, limit: 150 });
    setItems(res.items);
  };

  useEffect(() => {
    if (open) {
      load().catch(() => {});
    }
  }, [open, platform, onlyUnread]);

  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header" style={{ padding: '14px 16px' }}>
          <div>
            <strong style={{ fontSize: 15 }}>Thông báo hợp nhất</strong>
            <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>
              Gom thông báo từ mọi tài khoản đang mở
            </div>
          </div>
          <button type="button" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div className="filter-bar" style={{ padding: '10px 14px' }}>
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as PlatformId | 'all')}
          >
            <option value="all">Tất cả nền tảng</option>
            {ACCOUNT_PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.shortName}
              </option>
            ))}
          </select>
          <label className="form-row-check" style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={onlyUnread}
              onChange={(e) => setOnlyUnread(e.target.checked)}
            />
            <span>Chưa đọc</span>
          </label>
          <button
            type="button"
            onClick={async () => {
              await window.omniApi.markNotificationsRead('all');
              load();
            }}
          >
            Đọc tất cả
          </button>
          <button
            type="button"
            onClick={async () => {
              await window.omniApi.clearNotifications();
              load();
            }}
          >
            Xóa
          </button>
        </div>

        <div className="panel-body" style={{ padding: 12 }}>
          {items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 30, color: 'var(--faint)' }}>
              Chưa có thông báo nào.
            </div>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                className={`recall-card ${n.isRead ? '' : 'unseen'}`}
                style={{ cursor: 'pointer', padding: '10px 12px' }}
                onClick={async () => {
                  await window.omniApi.markNotificationsRead([n.id]);
                  onNavigateAccount(n.accountId);
                  onClose();
                }}
              >
                <div className="recall-head">
                  <div className="recall-meta">
                    <PlatformIcon platform={n.platform} size={18} />
                    <strong>{n.accountName}</strong>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--faint)' }}>
                    {new Date(n.createdAt).toLocaleTimeString('vi-VN')}
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{n.title}</div>
                {n.body && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{n.body}</div>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
