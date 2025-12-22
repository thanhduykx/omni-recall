// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React, { useEffect, useState } from 'react';
import type { Account } from '../../shared/types';
import { PLATFORMS } from '../../shared/platforms';
import { PlatformIcon } from './PlatformIcon';

interface CommandPaletteProps {
  open: boolean;
  accounts: Account[];
  onClose: () => void;
  onSelectAccount: (id: string) => void;
  onOpenRecallCenter: () => void;
  onOpenAddAccount: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  accounts,
  onClose,
  onSelectAccount,
  onOpenRecallCenter,
  onOpenAddAccount,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedAccounts = accounts.filter(
    (a) =>
      !q ||
      a.name.toLowerCase().includes(q) ||
      a.groupName.toLowerCase().includes(q) ||
      PLATFORMS[a.platform].name.toLowerCase().includes(q)
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="palette-card" onClick={(e) => e.stopPropagation()}>
        <input
          className="palette-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Chuyển nhanh tài khoản, mở Kho Zalo Recall..."
          autoFocus
        />
        <div className="palette-list">
          <button
            type="button"
            className="palette-item"
            onClick={() => {
              onOpenRecallCenter();
              onClose();
            }}
          >
            <span>Mở Kho Zalo Recall & Tin thu hồi</span>
            <span className="badge">Ctrl+Shift+R</span>
          </button>
          <button
            type="button"
            className="palette-item"
            onClick={() => {
              onOpenAddAccount();
              onClose();
            }}
          >
            <span>+ Thêm tài khoản mới</span>
            <span className="badge">Ctrl+N</span>
          </button>
          {matchedAccounts.map((acc, index) => (
            <button
              key={acc.id}
              type="button"
              className="palette-item"
              onClick={() => {
                onSelectAccount(acc.id);
                onClose();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <PlatformIcon platform={acc.platform} size={18} />
                <span>{acc.name}</span>
                <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>· {acc.groupName}</span>
              </span>
              {index < 9 && <span className="badge">Ctrl+{index + 1}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
