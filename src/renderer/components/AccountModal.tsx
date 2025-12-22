// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React, { useState } from 'react';
import type { Account, AccountPlatformId, CreateAccountInput, UpdateAccountPatch } from '../../shared/types';
import { ACCOUNT_PLATFORMS, DEFAULT_ACCOUNT_GROUPS, PLATFORMS } from '../../shared/platforms';
import { PlatformIcon } from './PlatformIcon';

interface AccountModalProps {
  account?: Account | null;
  onClose: () => void;
  onCreate: (input: CreateAccountInput) => Promise<void>;
  onUpdate: (id: string, patch: UpdateAccountPatch) => Promise<void>;
  onDelete?: (id: string, keepArchive: boolean) => Promise<void>;
  onClearSession?: (id: string) => Promise<void>;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  account,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onClearSession,
}) => {
  const isEdit = Boolean(account);
  const [platform, setPlatform] = useState<AccountPlatformId>(account?.platform || 'zalo');
  const [name, setName] = useState(account?.name || '');
  const [groupName, setGroupName] = useState(account?.groupName || 'Cá nhân');
  const [customUrl, setCustomUrl] = useState(account?.customUrl || '');
  const [proxyRules, setProxyRules] = useState(account?.proxyRules || '');
  const [muted, setMuted] = useState(account?.muted || false);
  const [recallEnabled, setRecallEnabled] = useState(account ? account.recallEnabled : true);
  const [saving, setSaving] = useState(false);

  const selectedMeta = PLATFORMS[platform];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (isEdit && account) {
        await onUpdate(account.id, {
          name: name.trim() || account.name,
          groupName: groupName.trim() || 'Cá nhân',
          customUrl: customUrl.trim() || null,
          proxyRules: proxyRules.trim() || null,
          muted,
          recallEnabled,
        });
      } else {
        await onCreate({
          platform,
          name: name.trim() || `${selectedMeta.shortName} mới`,
          groupName: groupName.trim() || 'Cá nhân',
          customUrl: customUrl.trim() || null,
          proxyRules: proxyRules.trim() || null,
          muted,
          recallEnabled,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>{isEdit ? 'Cấu hình tài khoản' : 'Thêm tài khoản mới'}</h3>
          <button type="button" onClick={onClose}>
            Đóng
          </button>
        </div>

        {!isEdit && (
          <div className="form-field">
            <label>Nền tảng</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {ACCOUNT_PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPlatform(p.id as AccountPlatformId);
                    setCustomUrl('');
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 5,
                    padding: '9px 4px',
                    borderColor: platform === p.id ? p.color : 'var(--line)',
                    background: platform === p.id ? p.softColor : 'var(--surface-2)',
                  }}
                >
                  <PlatformIcon platform={p.id} size={22} />
                  <span style={{ fontSize: 11 }}>{p.shortName}</span>
                </button>
              ))}
            </div>
            <small style={{ color: 'var(--faint)', fontSize: 11 }}>
              Bảo vệ: {selectedMeta.recallCapability}
            </small>
          </div>
        )}

        <div className="form-field">
          <label>Tên gợi nhớ tài khoản</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`Ví dụ: ${selectedMeta.shortName} Kinh doanh`}
            autoFocus
          />
        </div>

        <div className="form-field">
          <label>Nhóm làm việc</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              style={{ flex: 1 }}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Cá nhân, Công việc, CSKH..."
            />
            <select
              value={DEFAULT_ACCOUNT_GROUPS.includes(groupName) ? groupName : ''}
              onChange={(e) => e.target.value && setGroupName(e.target.value)}
            >
              <option value="">Chọn nhanh</option>
              {DEFAULT_ACCOUNT_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedMeta.alternateUrls && (
          <div className="form-field">
            <label>Phiên bản Web URL</label>
            <select
              value={customUrl || selectedMeta.defaultUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
            >
              {selectedMeta.alternateUrls.map((opt) => (
                <option key={opt.url} value={opt.url}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-field">
          <label>Proxy riêng cho tài khoản (tùy chọn)</label>
          <input
            value={proxyRules}
            onChange={(e) => setProxyRules(e.target.value)}
            placeholder="Ví dụ: http=127.0.0.1:8080 hoặc socks5=127.0.0.1:1080"
          />
        </div>

        <label className="form-row-check">
          <input
            type="checkbox"
            checked={recallEnabled}
            onChange={(e) => setRecallEnabled(e.target.checked)}
          />
          <span>
            {platform === 'zalo'
              ? 'Bật Zalo Recall v12 (lưu tin nhắn & hiện tin thu hồi ngay trong chat)'
              : 'Bật DOM Unsend & Edit Guard (lưu tin đang xem & bắt thu hồi)'}
          </span>
        </label>

        <label className="form-row-check">
          <input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} />
          <span>Tắt âm thanh & thông báo đẩy của riêng tài khoản này</span>
        </label>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {isEdit && account && onClearSession && (
              <button
                type="button"
                onClick={async () => {
                  await onClearSession(account.id);
                  onClose();
                }}
              >
                Xóa cookie/phiên
              </button>
            )}
            {isEdit && account && onDelete && (
              <button
                type="button"
                className="danger"
                onClick={async () => {
                  await onDelete(account.id, true);
                  onClose();
                }}
              >
                Xóa tài khoản
              </button>
            )}
          </div>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi' : 'Tạo tài khoản'}
          </button>
        </div>
      </form>
    </div>
  );
};
