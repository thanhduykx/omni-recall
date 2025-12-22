// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React from 'react';
import type { Account, DashboardStats, ZaloPcBridgeStatus } from '../../shared/types';
import { PLATFORMS } from '../../shared/platforms';
import { PlatformIcon } from './PlatformIcon';

interface SidebarDockProps {
  accounts: Account[];
  activeAccountId: string | null;
  splitAccountId: string | null;
  selectedGroup: string;
  stats: DashboardStats;
  bridgeStatus: ZaloPcBridgeStatus | null;
  activeView: 'stage' | 'recall' | 'settings';
  theme: 'light' | 'dark';
  onSelectGroup: (group: string) => void;
  onSelectAccount: (id: string) => void;
  onToggleSplit: (id: string) => void;
  onOpenAddAccount: () => void;
  onOpenRecallCenter: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}

export const SidebarDock: React.FC<SidebarDockProps> = ({
  accounts,
  activeAccountId,
  splitAccountId,
  selectedGroup,
  stats,
  bridgeStatus,
  activeView,
  theme,
  onSelectGroup,
  onSelectAccount,
  onToggleSplit,
  onOpenAddAccount,
  onOpenRecallCenter,
  onOpenNotifications,
  onOpenSettings,
  onToggleTheme,
}) => {
  const groups = ['Tất cả', ...Array.from(new Set(accounts.map((a) => a.groupName).filter(Boolean)))];
  const visibleAccounts =
    selectedGroup === 'Tất cả'
      ? accounts
      : accounts.filter((a) => a.groupName === selectedGroup);

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-title">
          <div className="brand-logo">O</div>
          <div className="brand-text">
            <strong>OmniRecall</strong>
            <small>Multi-Chat &amp; Recall Guard</small>
          </div>
        </div>
        <button
          type="button"
          title="Đổi giao diện Sáng / Tối"
          onClick={onToggleTheme}
          style={{ padding: '5px 9px', fontSize: 12 }}
        >
          {theme === 'dark' ? 'Sáng' : 'Tối'}
        </button>
      </div>

      <div className="sidebar-actions">
        <button type="button" className="primary add-btn" onClick={onOpenAddAccount}>
          <span>+ Thêm tài khoản</span>
        </button>
      </div>

      {groups.length > 1 && (
        <div className="group-pills">
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              className={`group-pill ${selectedGroup === g ? 'active' : ''}`}
              onClick={() => onSelectGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      <div className="account-list">
        {visibleAccounts.length === 0 ? (
          <div style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--faint)', fontSize: 12 }}>
            Chưa có tài khoản trong nhóm này.
          </div>
        ) : (
          visibleAccounts.map((acc) => {
            const isActive = activeView === 'stage' && activeAccountId === acc.id;
            const isSplit = activeView === 'stage' && splitAccountId === acc.id;
            const meta = PLATFORMS[acc.platform];
            return (
              <div
                key={acc.id}
                role="button"
                tabIndex={0}
                className={`account-item ${isActive ? 'active' : ''} ${isSplit ? 'split' : ''} ${acc.hibernated ? 'hibernated' : ''}`}
                onClick={() => onSelectAccount(acc.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectAccount(acc.id);
                }}
              >
                <PlatformIcon platform={acc.platform} size={26} />
                <div className="account-meta">
                  <div className="account-name-row">
                    <span className="account-name">{acc.name}</span>
                    {acc.muted && (
                      <span title="Đã tắt tiếng" style={{ fontSize: 11, color: 'var(--faint)' }}>
                        [Im]
                      </span>
                    )}
                  </div>
                  <div className="account-sub">
                    <span className={`status-dot ${acc.hibernated ? 'sleep' : ''}`} />
                    <span>{acc.hibernated ? 'Ngủ đông' : meta.shortName}</span>
                    {acc.platform === 'zalo' && acc.recallEnabled && !acc.hibernated && (
                      <span style={{ color: 'var(--accent)' }}>· Recall v12</span>
                    )}
                  </div>
                </div>
                {acc.unreadCount > 0 && <span className="unread-badge">{acc.unreadCount}</span>}
                {activeAccountId && activeAccountId !== acc.id && !acc.hibernated && (
                  <button
                    type="button"
                    title="Mở song song (Split View)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSplit(acc.id);
                    }}
                    style={{ padding: '3px 6px', fontSize: 11 }}
                  >
                    {isSplit ? 'Đóng' : 'Chia'}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="sidebar-footer">
        <button type="button" className="dock-nav-btn" onClick={onOpenNotifications}>
          <span>Hộp thông báo</span>
          <span className={`pill-count ${stats.unreadNotifications > 0 ? 'danger' : ''}`}>
            {stats.unreadNotifications}
          </span>
        </button>
        <button
          type="button"
          className={`dock-nav-btn ${activeView === 'recall' ? 'active' : ''}`}
          onClick={onOpenRecallCenter}
        >
          <span>Kho Zalo Recall</span>
          <span className={`pill-count ${stats.unseenRecalls > 0 ? 'danger' : ''}`}>
            {stats.unseenRecalls > 0 ? `${stats.unseenRecalls} mới` : stats.totalRecalls}
          </span>
        </button>
        <button
          type="button"
          className={`dock-nav-btn ${activeView === 'settings' ? 'active' : ''}`}
          onClick={onOpenSettings}
        >
          <span>Cài đặt & Bridge</span>
          <span className={`pill-count ${bridgeStatus?.connected ? 'ok' : ''}`}>
            {bridgeStatus?.connected ? 'PC Online' : 'Cấu hình'}
          </span>
        </button>
      </div>
    </aside>
  );
};
