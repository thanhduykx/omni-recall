// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React, { useEffect, useRef } from 'react';
import type { Account, AccountPlatformId } from '../../shared/types';
import { ACCOUNT_PLATFORMS, PLATFORMS, resolveAccountUrl } from '../../shared/platforms';
import { PlatformIcon } from './PlatformIcon';

interface WebviewElement extends HTMLElement {
  getWebContentsId?: () => number;
  reload?: () => void;
  goBack?: () => void;
  setZoomFactor?: (factor: number) => void;
  openDevTools?: () => void;
  loadURL?: (url: string) => void;
}

interface SessionStageProps {
  accounts: Account[];
  activeAccountId: string | null;
  splitAccountId: string | null;
  onQuickCreatePlatform: (platform: AccountPlatformId) => void;
  onUpdateAccount: (id: string, patch: Partial<Account>) => Promise<void>;
  onEditAccount: (account: Account) => void;
  onCloseSplit: () => void;
}

export const SessionStage: React.FC<SessionStageProps> = ({
  accounts,
  activeAccountId,
  splitAccountId,
  onQuickCreatePlatform,
  onUpdateAccount,
  onEditAccount,
  onCloseSplit,
}) => {
  const webviewRefs = useRef<Map<string, WebviewElement>>(new Map());
  const attachedIds = useRef<Set<string>>(new Set());

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || null;
  const splitAccount =
    splitAccountId && splitAccountId !== activeAccountId
      ? accounts.find((a) => a.id === splitAccountId && !a.hibernated) || null
      : null;

  useEffect(() => {
    for (const acc of accounts) {
      if (acc.hibernated) {
        attachedIds.current.delete(acc.id);
        continue;
      }
      const el = webviewRefs.current.get(acc.id);
      if (!el) continue;

      const handleDomReady = () => {
        try {
          const wcId = el.getWebContentsId?.();
          if (wcId && !attachedIds.current.has(`${acc.id}:${wcId}`)) {
            attachedIds.current.add(`${acc.id}:${wcId}`);
            window.omniApi.attachWebviewObserver(acc.id, wcId).catch(() => {});
          }
          el.setZoomFactor?.(acc.zoomFactor || 1);
        } catch {
          // ignore if not ready yet
        }
      };

      el.addEventListener('dom-ready', handleDomReady);
      // Try immediately if already mounted
      handleDomReady();

      return () => {
        el.removeEventListener('dom-ready', handleDomReady);
      };
    }
  }, [accounts]);

  if (accounts.length === 0 || !activeAccount) {
    return (
      <div className="empty-stage">
        <div className="welcome-card">
          <h1>Chào mừng đến với OmniRecall</h1>
          <p>
            Gom không giới hạn tài khoản Zalo, Facebook Messenger, Telegram, WhatsApp và Instagram
            vào một không gian duy nhất — tích hợp sẵn <strong>Zalo Recall v12</strong> (bắt & hiển
            thị tin thu hồi ngay trong khung chat) và cầu nối đồng bộ Zalo PC.
          </p>
          <div className="quick-platform-grid">
            {ACCOUNT_PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="quick-platform-btn"
                onClick={() => onQuickCreatePlatform(p.id as AccountPlatformId)}
              >
                <PlatformIcon platform={p.id} size={28} />
                <strong>+ {p.shortName}</strong>
                <span style={{ fontSize: 11, color: 'var(--faint)' }}>{p.recallCapability}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const activeEl = webviewRefs.current.get(activeAccount.id);
  const meta = PLATFORMS[activeAccount.platform];

  return (
    <>
      <div className="stage-toolbar">
        <div className="toolbar-left">
          <PlatformIcon platform={activeAccount.platform} size={22} />
          <strong>{activeAccount.name}</strong>
          <span className="badge">{activeAccount.groupName}</span>
          <span className="cap-chip">{meta.recallCapability}</span>
          {splitAccount && (
            <span className="badge" style={{ color: 'var(--accent)' }}>
              Song song: {splitAccount.name}
            </span>
          )}
        </div>
        <div className="toolbar-right">
          {splitAccount && (
            <button type="button" onClick={onCloseSplit}>
              Đóng Split View
            </button>
          )}
          <button
            type="button"
            title="Quay lại"
            onClick={() => activeEl?.goBack?.()}
            disabled={activeAccount.hibernated}
          >
            Lùi
          </button>
          <button
            type="button"
            title="Tải lại phiên"
            onClick={() => activeEl?.reload?.()}
            disabled={activeAccount.hibernated}
          >
            Tải lại
          </button>
          <button
            type="button"
            title="Thu nhỏ"
            onClick={() => {
              const next = Math.max(0.6, Number((activeAccount.zoomFactor - 0.1).toFixed(2)));
              activeEl?.setZoomFactor?.(next);
              onUpdateAccount(activeAccount.id, { zoomFactor: next });
            }}
            disabled={activeAccount.hibernated}
          >
            -
          </button>
          <span style={{ fontSize: 11.5, color: 'var(--muted)', minWidth: 38, textAlign: 'center' }}>
            {Math.round((activeAccount.zoomFactor || 1) * 100)}%
          </span>
          <button
            type="button"
            title="Phóng to"
            onClick={() => {
              const next = Math.min(1.8, Number((activeAccount.zoomFactor + 0.1).toFixed(2)));
              activeEl?.setZoomFactor?.(next);
              onUpdateAccount(activeAccount.id, { zoomFactor: next });
            }}
            disabled={activeAccount.hibernated}
          >
            +
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateAccount(activeAccount.id, { hibernated: !activeAccount.hibernated })
            }
          >
            {activeAccount.hibernated ? 'Đánh thức' : 'Ngủ đông'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateAccount(activeAccount.id, { muted: !activeAccount.muted })}
          >
            {activeAccount.muted ? 'Bật tiếng' : 'Tắt tiếng'}
          </button>
          <button type="button" onClick={() => activeEl?.openDevTools?.()}>
            DevTools
          </button>
          <button type="button" onClick={() => onEditAccount(activeAccount)}>
            Cấu hình
          </button>
        </div>
      </div>

      <div className="webview-stage">
        {activeAccount.hibernated ? (
          <div className="empty-stage">
            <div className="welcome-card" style={{ maxWidth: 460, textAlign: 'center' }}>
              <PlatformIcon platform={activeAccount.platform} size={40} />
              <h2 style={{ margin: '12px 0 8px' }}>{activeAccount.name} đang ngủ đông</h2>
              <p>Phiên web đang tạm giải phóng RAM. Bấm đánh thức để kết nối lại.</p>
              <button
                type="button"
                className="primary"
                onClick={() => onUpdateAccount(activeAccount.id, { hibernated: false })}
              >
                Đánh thức tài khoản
              </button>
            </div>
          </div>
        ) : (
          accounts
            .filter((a) => !a.hibernated)
            .map((acc) => {
              const isPrimary = acc.id === activeAccount.id;
              const isSplit = splitAccount?.id === acc.id;
              const slotClass = isPrimary
                ? 'webview-slot visible-primary'
                : isSplit
                  ? 'webview-slot visible-split'
                  : 'webview-slot';
              const targetUrl = resolveAccountUrl(acc.platform, acc.customUrl);

              return (
                <div key={acc.id} className={slotClass}>
                  <webview
                    ref={(node) => {
                      if (node) webviewRefs.current.set(acc.id, node as WebviewElement);
                      else webviewRefs.current.delete(acc.id);
                    }}
                    src={targetUrl}
                    partition={acc.partition}
                    allowpopups={true}
                  />
                </div>
              );
            })
        )}
      </div>
    </>
  );
};
