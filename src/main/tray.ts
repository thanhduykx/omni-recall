// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron';
import { deflateSync } from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function createBrandPng(size = 32): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.45;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= r) {
        // Teal-blue gradient rounded badge + white chat bubble dot
        const t = x / size;
        const red = Math.round(11 * (1 - t) + 0 * t);
        const green = Math.round(143 * (1 - t) + 104 * t);
        const blue = Math.round(126 * (1 - t) + 255 * t);
        const inner = Math.abs(dx) < size * 0.19 && Math.abs(dy) < size * 0.16;
        if (inner) {
          raw[px] = 255;
          raw[px + 1] = 255;
          raw[px + 2] = 255;
          raw[px + 3] = 255;
        } else {
          raw[px] = red;
          raw[px + 1] = green;
          raw[px + 2] = blue;
          raw[px + 3] = 255;
        }
      } else {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export class OmniTray {
  private tray: Tray | null = null;

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly callbacks: {
      onShowWindow: () => void;
      onOpenRecallCenter: () => void;
      onToggleGlobalMute: () => boolean;
      onQuit: () => void;
    }
  ) {}

  public init(): void {
    if (this.tray) return;
    const icon = nativeImage.createFromBuffer(createBrandPng(32));
    this.tray = new Tray(icon);
    this.tray.setToolTip('OmniRecall · Đa tài khoản & Chống thu hồi');
    this.tray.on('click', () => this.callbacks.onShowWindow());
    this.updateMenu(0, 0, false);
  }

  public updateMenu(unreadBadge: number, unseenRecalls: number, globalMute: boolean): void {
    if (!this.tray) return;
    const parts = ['OmniRecall'];
    if (unreadBadge > 0) parts.push(`${unreadBadge} tin mới`);
    if (unseenRecalls > 0) parts.push(`${unseenRecalls} thu hồi`);
    this.tray.setToolTip(parts.join(' · '));

    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      const titleParts = ['OmniRecall'];
      if (unreadBadge > 0) titleParts.push(`(${unreadBadge})`);
      win.setTitle(titleParts.join(' '));
    }

    const menu = Menu.buildFromTemplate([
      {
        label: 'Mở OmniRecall',
        click: () => this.callbacks.onShowWindow(),
      },
      {
        label: unseenRecalls > 0 ? `Kho Thu hồi (${unseenRecalls} mới)` : 'Kho Thu hồi',
        click: () => {
          this.callbacks.onShowWindow();
          this.callbacks.onOpenRecallCenter();
        },
      },
      { type: 'separator' },
      {
        label: globalMute ? 'Bật lại âm báo toàn cục' : 'Tắt âm báo toàn cục',
        click: () => {
          const next = this.callbacks.onToggleGlobalMute();
          this.updateMenu(unreadBadge, unseenRecalls, next);
        },
      },
      { type: 'separator' },
      {
        label: 'Thoát hẳn OmniRecall',
        click: () => this.callbacks.onQuit(),
      },
    ]);
    this.tray.setContextMenu(menu);
  }

  public destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
