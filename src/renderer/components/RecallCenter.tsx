// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React, { useEffect, useState } from 'react';
import type {
  Account,
  CapturedMessage,
  ImportSummary,
  PlatformId,
  RecallEvent,
  ZaloPcBridgeStatus,
} from '../../shared/types';
import { ACCOUNT_PLATFORMS, PLATFORMS } from '../../shared/platforms';
import { PlatformIcon } from './PlatformIcon';

interface RecallCenterProps {
  accounts: Account[];
  bridgeStatus: ZaloPcBridgeStatus | null;
  onClose: () => void;
  onNavigateAccount: (accountId: string) => void;
  onBridgeUpdated: (status: ZaloPcBridgeStatus) => void;
}

function buildMediaUrl(mediaLocal: string | null, mediaUrl: string | null): string | null {
  if (mediaLocal) {
    const clean = mediaLocal.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = clean.split('/');
    if (parts.length === 2) {
      return `omni-media://local/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
    }
  }
  return mediaUrl || null;
}

function recordNames(record: RecallEvent | CapturedMessage) {
  const { conversationName, conversationId, senderName, senderId } = record;
  if (record.platform !== 'zalo_pc') return { conversationName, senderName };

  const unknownChat = !conversationName || conversationName === 'undefined' ||
    conversationName === conversationId || conversationName === `g${conversationId}` ||
    `g${conversationName}` === conversationId;
  const isGroup = ('isGroup' in record && record.isGroup) || /^g\d+$/.test(conversationId);
  return {
    conversationName: unknownChat
      ? conversationId && (isGroup ? 'Nhóm chưa rõ tên' : 'Hội thoại chưa rõ tên')
      : conversationName,
    senderName: !senderName || senderName === senderId || senderName === 'undefined'
      ? ''
      : senderName,
  };
}

export const RecallCenter: React.FC<RecallCenterProps> = ({
  accounts,
  bridgeStatus,
  onClose,
  onNavigateAccount,
  onBridgeUpdated,
}) => {
  const [tab, setTab] = useState<'recalls' | 'archive' | 'bridge'>('recalls');
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState<PlatformId | 'all'>('all');
  const [accountId, setAccountId] = useState<string>('');
  const [recallState, setRecallState] = useState<'all' | 'recovered' | 'missing'>('all');
  const [onlyUnseen, setOnlyUnseen] = useState(false);
  const [onlyEdited, setOnlyEdited] = useState(false);

  const [recalls, setRecalls] = useState<RecallEvent[]>([]);
  const [recallTotal, setRecallTotal] = useState(0);
  const [messages, setMessages] = useState<CapturedMessage[]>([]);
  const [messageTotal, setMessageTotal] = useState(0);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadRecalls = async () => {
    const res = await window.omniApi.queryRecalls({
      q,
      platform,
      accountId: accountId || undefined,
      state: recallState,
      onlyUnseen,
      limit: 200,
    });
    setRecalls(res.items);
    setRecallTotal(res.total);
  };

  const loadMessages = async () => {
    const res = await window.omniApi.queryMessages({
      q,
      platform,
      accountId: accountId || undefined,
      onlyEdited,
      limit: 200,
    });
    setMessages(res.items);
    setMessageTotal(res.total);
  };

  useEffect(() => {
    if (tab === 'recalls') loadRecalls().catch(() => {});
    else if (tab === 'archive') loadMessages().catch(() => {});
  }, [tab, q, platform, accountId, recallState, onlyUnseen, onlyEdited]);

  const handleImportSummary = (summary: ImportSummary | null) => {
    if (!summary) return;
    setImportNotice(
      `Đã nhập ${summary.messagesImported} tin nhắn, ${summary.recallsImported} tin thu hồi và ${summary.mediaCopied} tệp media từ ${summary.sourcePath}`
    );
    loadRecalls().catch(() => {});
    loadMessages().catch(() => {});
  };

  return (
    <div className="panel-overlay">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <strong style={{ fontSize: 16 }}>Trung tâm Zalo Recall & Kho tin nhắn</strong>
          <div className="panel-tabs">
            <button
              type="button"
              className={`panel-tab ${tab === 'recalls' ? 'active' : ''}`}
              onClick={() => setTab('recalls')}
            >
              Tin thu hồi ({recallTotal})
            </button>
            <button
              type="button"
              className={`panel-tab ${tab === 'archive' ? 'active' : ''}`}
              onClick={() => setTab('archive')}
            >
              Kho tin nhắn & Chỉnh sửa ({messageTotal})
            </button>
            <button
              type="button"
              className={`panel-tab ${tab === 'bridge' ? 'active' : ''}`}
              onClick={() => setTab('bridge')}
            >
              Zalo PC Bridge & Nhập sao lưu
            </button>
          </div>
        </div>
        <button type="button" onClick={onClose}>
          Quay lại Chat
        </button>
      </div>

      {tab !== 'bridge' && (
        <div className="filter-bar">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm nội dung, người gửi, hội thoại..."
          />
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as PlatformId | 'all')}
          >
            <option value="all">Mọi nền tảng</option>
            {ACCOUNT_PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.shortName}
              </option>
            ))}
            <option value="zalo_pc">Zalo PC Bridge</option>
          </select>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Mọi tài khoản</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          {tab === 'recalls' ? (
            <>
              <select
                value={recallState}
                onChange={(e) =>
                  setRecallState(e.target.value as 'all' | 'recovered' | 'missing')
                }
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="recovered">Đã khôi phục gốc</option>
                <option value="missing">Thiếu bản gốc</option>
              </select>
              <label className="form-row-check" style={{ fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={onlyUnseen}
                  onChange={(e) => setOnlyUnseen(e.target.checked)}
                />
                <span>Chưa xem</span>
              </label>
              <button
                type="button"
                onClick={async () => {
                  await window.omniApi.markRecallsSeen('all');
                  loadRecalls();
                }}
              >
                Đánh dấu đã xem tất cả
              </button>
              <button
                type="button"
                onClick={() =>
                  window.omniApi.exportRecords('recalls', 'csv', {
                    q,
                    platform,
                    accountId: accountId || undefined,
                  })
                }
              >
                Xuất CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  window.omniApi.exportRecords('recalls', 'json', {
                    q,
                    platform,
                    accountId: accountId || undefined,
                  })
                }
              >
                Xuất JSON
              </button>
            </>
          ) : (
            <>
              <label className="form-row-check" style={{ fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={onlyEdited}
                  onChange={(e) => setOnlyEdited(e.target.checked)}
                />
                <span>Chỉ tin đã chỉnh sửa</span>
              </label>
              <button
                type="button"
                onClick={() =>
                  window.omniApi.exportRecords('messages', 'csv', {
                    q,
                    platform,
                    accountId: accountId || undefined,
                  })
                }
              >
                Xuất CSV
              </button>
            </>
          )}
        </div>
      )}

      <div className="panel-body">
        {tab === 'recalls' &&
          (recalls.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 48, color: 'var(--faint)' }}>
              Chưa ghi nhận tin nhắn thu hồi nào phù hợp bộ lọc.
            </div>
          ) : (
            recalls.map((r) => {
              const { conversationName, senderName } = recordNames(r);
              const mediaSrc = buildMediaUrl(r.mediaLocal, r.mediaUrl);
              return (
                <div key={r.id} className={`recall-card ${r.seen ? '' : 'unseen'}`}>
                  <div className="recall-head">
                    <div className="recall-meta">
                      <PlatformIcon platform={r.platform} size={20} />
                      <strong>{r.accountName}</strong>
                      <span style={{ color: 'var(--muted)' }}>
                        · {conversationName || 'Hội thoại'}
                      </span>
                      {senderName && (
                        <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                          · {senderName}
                        </span>
                      )}
                      <span className={`badge ${r.recovered ? 'recovered' : 'missing'}`}>
                        {r.recovered ? 'Đã giữ bản gốc' : 'Thiếu bản gốc'}
                      </span>
                      <span className="badge">{r.recallType}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>
                        Thu hồi lúc {new Date(r.recalledAt).toLocaleString('vi-VN')}
                      </span>
                      {!r.seen && (
                        <button
                          type="button"
                          onClick={async () => {
                            await window.omniApi.markRecallsSeen([r.id]);
                            loadRecalls();
                          }}
                        >
                          Đã xem
                        </button>
                      )}
                      {r.platform !== 'zalo_pc' && (
                        <button
                          type="button"
                          onClick={() => {
                            onNavigateAccount(r.accountId);
                            onClose();
                          }}
                        >
                          Mở chat
                        </button>
                      )}
                    </div>
                  </div>

                  {r.originalText ? (
                    <div className="recall-content">{r.originalText}</div>
                  ) : (
                    <div className="recall-content" style={{ color: 'var(--faint)' }}>
                      (Không có nội dung văn bản gốc — chỉ ghi nhận sự kiện thu hồi)
                    </div>
                  )}

                  {mediaSrc && (
                    <div>
                      <img className="recall-media" src={mediaSrc} alt="Media đã thu hồi" />
                    </div>
                  )}

                  {r.editHistory.length > 0 && (
                    <div className="edit-history-list">
                      <strong>Lịch sử chỉnh sửa trước khi thu hồi:</strong>
                      {r.editHistory.map((e, idx) => (
                        <div key={idx}>
                          [{new Date(e.at).toLocaleTimeString('vi-VN')}] {e.content}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          ))}

        {tab === 'archive' &&
          (messages.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 48, color: 'var(--faint)' }}>
              Kho tin nhắn cục bộ chưa có dữ liệu khớp bộ lọc.
            </div>
          ) : (
            messages.map((m) => {
              const { conversationName, senderName } = recordNames(m);
              const mediaSrc = buildMediaUrl(m.mediaLocal, m.mediaUrl);
              return (
                <div key={`${m.accountId}:${m.msgId}`} className="recall-card">
                  <div className="recall-head">
                    <div className="recall-meta">
                      <PlatformIcon platform={m.platform} size={18} />
                      <strong>{PLATFORMS[m.platform]?.shortName}</strong>
                      <span>· {conversationName || (m.platform === 'zalo_pc' ? 'Hội thoại' : m.conversationId)}</span>
                      {senderName && <span style={{ color: 'var(--accent)' }}>· {senderName}</span>}
                      {m.isRecalled && <span className="badge danger">Đã thu hồi</span>}
                      {m.editHistory.length > 0 && (
                        <span className="badge missing">Đã sửa {m.editHistory.length} lần</span>
                      )}
                    </div>
                    <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>
                      {new Date(m.sentAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  {m.content && <div className="recall-content">{m.content}</div>}
                  {mediaSrc && <img className="recall-media" src={mediaSrc} alt="Media" />}
                  {m.editHistory.length > 0 && (
                    <div className="edit-history-list">
                      <strong>Bản cũ trước khi sửa:</strong>
                      {m.editHistory.map((e, idx) => (
                        <div key={idx}>
                          [{new Date(e.at).toLocaleTimeString('vi-VN')}] {e.content}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          ))}

        {tab === 'bridge' && (
          <div className="bridge-grid">
            <div className="bridge-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <PlatformIcon platform="zalo_pc" size={28} />
                <div>
                  <strong style={{ fontSize: 15 }}>Cầu nối Zalo PC Recall (Live)</strong>
                  <div style={{ fontSize: 12, color: 'var(--faint)' }}>
                    Kết nối {bridgeStatus?.url || 'http://127.0.0.1:9333'}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                Trạng thái:{' '}
                <strong style={{ color: bridgeStatus?.connected ? 'var(--accent)' : 'var(--warn)' }}>
                  {bridgeStatus?.connected ? 'Đang kết nối' : 'Chưa kết nối'}
                </strong>
                {bridgeStatus?.connected && (
                  <span>
                    {' '}
                    · {bridgeStatus.remoteMessages} tin, {bridgeStatus.remoteRecalls} thu hồi trên
                    Zalo PC
                  </span>
                )}
              </div>
              {bridgeStatus?.lastError && (
                <div style={{ fontSize: 12, color: 'var(--danger)' }}>
                  Chi tiết: {bridgeStatus.lastError}
                </div>
              )}
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await window.omniApi.syncBridgeNow();
                    onBridgeUpdated(res.status);
                    setImportNotice(
                      `Đồng bộ xong: +${res.syncedMessages} tin, +${res.syncedRecalls} sự kiện thu hồi.`
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Đồng bộ ngay từ Zalo PC
              </button>
            </div>

            <div className="bridge-card">
              <strong style={{ fontSize: 15 }}>Nhập dữ liệu từ Zalo Recall có sẵn</strong>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>
                Nhập trực tiếp thư mục <code>data/</code> chứa <code>messages.jsonl</code> /{' '}
                <code>recalls.jsonl</code> hoặc tệp sao lưu <code>.zcap.gz</code>.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {bridgeStatus?.siblingDataDir && (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        handleImportSummary(
                          await window.omniApi.importZaloRecallFolder(
                            bridgeStatus.siblingDataDir!
                          )
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Nhập nhanh từ thư mục data/ cạnh bên
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      handleImportSummary(await window.omniApi.importZaloRecallFolder());
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Chọn thư mục data/...
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      handleImportSummary(await window.omniApi.importZcapBackup());
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Nhập tệp .zcap.gz...
                </button>
              </div>
              {importNotice && (
                <div
                  style={{
                    fontSize: 12.5,
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  {importNotice}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
