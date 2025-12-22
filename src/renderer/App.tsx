// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React, { useCallback, useEffect, useState } from 'react';
import type {
  Account,
  AccountPlatformId,
  AppSettings,
  DashboardStats,
  ZaloPcBridgeStatus,
} from '../shared/types';
import { PLATFORMS } from '../shared/platforms';
import { SidebarDock } from './components/SidebarDock';
import { SessionStage } from './components/SessionStage';
import { AccountModal } from './components/AccountModal';
import { NotificationDrawer } from './components/NotificationDrawer';
import { RecallCenter } from './components/RecallCenter';
import { CommandPalette } from './components/CommandPalette';

const EMPTY_STATS: DashboardStats = {
  totalAccounts: 0,
  activeAccounts: 0,
  totalUnreadBadge: 0,
  unreadNotifications: 0,
  unseenRecalls: 0,
  totalRecalls: 0,
  totalCapturedMessages: 0,
  editedMessages: 0,
};

export const App: React.FC = () => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<ZaloPcBridgeStatus | null>(null);

  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [splitAccountId, setSplitAccountId] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState('Tất cả');
  const [activeView, setActiveView] = useState<'stage' | 'recall' | 'settings'>('stage');

  const [modalAccount, setModalAccount] = useState<Account | null | undefined>(undefined);
  const [notifOpen, setNotifOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const refreshAll = useCallback(async () => {
    const [accList, st, cfg, br] = await Promise.all([
      window.omniApi.listAccounts(),
      window.omniApi.getStats(),
      window.omniApi.getSettings(),
      window.omniApi.getBridgeStatus(),
    ]);
    setAccounts(accList);
    setStats(st);
    setSettings(cfg);
    setBridgeStatus(br);
    document.documentElement.setAttribute('data-theme', cfg.theme);
    setActiveAccountId((prev) =>
      prev && accList.some((a) => a.id === prev) ? prev : accList[0]?.id || null
    );
  }, []);

  useEffect(() => {
    refreshAll().catch(() => {});
    const unsub = window.omniApi.onRealtimeEvent((ev) => {
      if (ev.type === 'accounts-changed') {
        setAccounts(ev.accounts);
        setStats(ev.stats);
      } else if (ev.type === 'stats-changed') {
        setStats(ev.stats);
      } else if (ev.type === 'recall-detected' || ev.type === 'notification-received') {
        setStats(ev.stats);
      } else if (ev.type === 'bridge-status') {
        setBridgeStatus(ev.status);
      } else if (ev.type === 'navigate-account') {
        setActiveAccountId(ev.accountId);
        setActiveView('stage');
      } else if (ev.type === 'open-recall-center') {
        setActiveView('recall');
      }
    });
    return unsub;
  }, [refreshAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setActiveView((v) => (v === 'recall' ? 'stage' : 'recall'));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setModalAccount(null);
      } else if ((e.ctrlKey || e.metaKey) && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (accounts[idx]) {
          e.preventDefault();
          setActiveAccountId(accounts[idx].id);
          setActiveView('stage');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [accounts]);

  const handleQuickCreatePlatform = async (platform: AccountPlatformId) => {
    const countSame = accounts.filter((a) => a.platform === platform).length + 1;
    const created = await window.omniApi.createAccount({
      platform,
      name: `${PLATFORMS[platform].shortName} ${countSame}`,
      groupName: 'Cá nhân',
      recallEnabled: true,
    });
    setActiveAccountId(created.id);
    setActiveView('stage');
  };

  const handleToggleTheme = async () => {
    const nextTheme = settings?.theme === 'dark' ? 'light' : 'dark';
    const updated = await window.omniApi.updateSettings({ theme: nextTheme });
    setSettings(updated);
    document.documentElement.setAttribute('data-theme', updated.theme);
  };

  return (
    <div className="app-shell">
      <SidebarDock
        accounts={accounts}
        activeAccountId={activeAccountId}
        splitAccountId={splitAccountId}
        selectedGroup={selectedGroup}
        stats={stats}
        bridgeStatus={bridgeStatus}
        activeView={activeView}
        theme={settings?.theme || 'dark'}
        onSelectGroup={setSelectedGroup}
        onSelectAccount={(id) => {
          setActiveAccountId(id);
          setActiveView('stage');
        }}
        onToggleSplit={(id) => {
          setSplitAccountId((prev) => (prev === id ? null : id));
          setActiveView('stage');
        }}
        onOpenAddAccount={() => setModalAccount(null)}
        onOpenRecallCenter={() => setActiveView((v) => (v === 'recall' ? 'stage' : 'recall'))}
        onOpenNotifications={() => setNotifOpen(true)}
        onOpenSettings={() => setActiveView((v) => (v === 'settings' ? 'stage' : 'settings'))}
        onToggleTheme={handleToggleTheme}
      />

      <main className="main-area">
        <SessionStage
          accounts={accounts}
          activeAccountId={activeAccountId}
          splitAccountId={splitAccountId}
          onQuickCreatePlatform={handleQuickCreatePlatform}
          onUpdateAccount={async (id, patch) => {
            await window.omniApi.updateAccount(id, patch);
          }}
          onEditAccount={(acc) => setModalAccount(acc)}
          onCloseSplit={() => setSplitAccountId(null)}
        />

        {activeView === 'recall' && (
          <RecallCenter
            accounts={accounts}
            bridgeStatus={bridgeStatus}
            onClose={() => setActiveView('stage')}
            onNavigateAccount={(id) => {
              setActiveAccountId(id);
              setActiveView('stage');
            }}
            onBridgeUpdated={(st) => setBridgeStatus(st)}
          />
        )}

        {activeView === 'settings' && settings && (
          <div className="panel-overlay">
            <div className="panel-header">
              <strong style={{ fontSize: 16 }}>Cài đặt ứng dụng & Zalo PC Bridge</strong>
              <button type="button" onClick={() => setActiveView('stage')}>
                Quay lại Chat
              </button>
            </div>
            <div className="panel-body">
              <div className="bridge-card" style={{ maxWidth: 640 }}>
                <label className="form-row-check">
                  <input
                    type="checkbox"
                    checked={settings.globalMute}
                    onChange={async (e) =>
                      setSettings(
                        await window.omniApi.updateSettings({ globalMute: e.target.checked })
                      )
                    }
                  />
                  <span>Tắt âm báo toàn cục (Mute tất cả tài khoản)</span>
                </label>

                <label className="form-row-check">
                  <input
                    type="checkbox"
                    checked={settings.desktopToastOnRecall}
                    onChange={async (e) =>
                      setSettings(
                        await window.omniApi.updateSettings({
                          desktopToastOnRecall: e.target.checked,
                        })
                      )
                    }
                  />
                  <span>Hiện thông báo Windows khi phát hiện tin nhắn bị thu hồi</span>
                </label>

                <label className="form-row-check">
                  <input
                    type="checkbox"
                    checked={settings.desktopToastOnNotification}
                    onChange={async (e) =>
                      setSettings(
                        await window.omniApi.updateSettings({
                          desktopToastOnNotification: e.target.checked,
                        })
                      )
                    }
                  />
                  <span>Hiện thông báo Windows khi có tin nhắn mới lúc cửa sổ đang ẩn</span>
                </label>

                <label className="form-row-check">
                  <input
                    type="checkbox"
                    checked={settings.minimizeToTrayOnClose}
                    onChange={async (e) =>
                      setSettings(
                        await window.omniApi.updateSettings({
                          minimizeToTrayOnClose: e.target.checked,
                        })
                      )
                    }
                  />
                  <span>Thu nhỏ xuống khay hệ thống khi bấm đóng cửa sổ (giữ chạy nền)</span>
                </label>

                <hr style={{ border: 'none', borderTop: '1px solid var(--line)', width: '100%' }} />

                <label className="form-row-check">
                  <input
                    type="checkbox"
                    checked={settings.zaloPcBridgeEnabled}
                    onChange={async (e) =>
                      setSettings(
                        await window.omniApi.updateSettings({
                          zaloPcBridgeEnabled: e.target.checked,
                        })
                      )
                    }
                  />
                  <span>Tự động đồng bộ từ Zalo PC Recall (localhost:9333)</span>
                </label>

                <div className="form-field">
                  <label>Địa chỉ Zalo PC Recall Server</label>
                  <input
                    value={settings.zaloPcBridgeUrl}
                    onChange={async (e) =>
                      setSettings(
                        await window.omniApi.updateSettings({ zaloPcBridgeUrl: e.target.value })
                      )
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {modalAccount !== undefined && (
        <AccountModal
          account={modalAccount}
          onClose={() => setModalAccount(undefined)}
          onCreate={async (input) => {
            const created = await window.omniApi.createAccount(input);
            setActiveAccountId(created.id);
            setActiveView('stage');
          }}
          onUpdate={async (id, patch) => {
            await window.omniApi.updateAccount(id, patch);
          }}
          onDelete={async (id, keepArchive) => {
            await window.omniApi.deleteAccount(id, keepArchive);
            if (splitAccountId === id) setSplitAccountId(null);
          }}
          onClearSession={async (id) => {
            await window.omniApi.clearAccountSession(id);
          }}
        />
      )}

      <NotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        onNavigateAccount={(id) => {
          setActiveAccountId(id);
          setActiveView('stage');
        }}
      />

      <CommandPalette
        open={paletteOpen}
        accounts={accounts}
        onClose={() => setPaletteOpen(false)}
        onSelectAccount={(id) => {
          setActiveAccountId(id);
          setActiveView('stage');
        }}
        onOpenRecallCenter={() => setActiveView('recall')}
        onOpenAddAccount={() => setModalAccount(null)}
      />
    </div>
  );
};
