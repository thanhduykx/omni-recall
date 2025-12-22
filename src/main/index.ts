// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  Notification as ElectronNotification,
  net,
  protocol,
  shell,
} from 'electron';
import { pathToFileURL } from 'node:url';
import type { RealtimeEvent } from '../shared/types';
import { isValidPartitionName } from '../shared/platforms';
import { OmniDatabase } from './db';
import { WebviewObserverManager } from './webview-observer';
import { ZaloPcBridge } from './recall/zalo-pc-bridge';
import { registerIpcHandlers } from './ipc';
import { OmniTray } from './tray';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'omni-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;

function findSiblingZaloRecallDataDir(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../../data'),
    path.resolve(process.cwd(), '../data'),
    path.resolve(process.cwd(), 'data'),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, 'messages.jsonl')) ||
      fs.existsSync(path.join(dir, 'messages.example.jsonl'))
    ) {
      return dir;
    }
  }
  return null;
}

function broadcast(event: RealtimeEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('omni:event', event);
  }
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'omni-recall.sqlite');
  const mediaRootDir = path.join(userDataDir, 'media');
  fs.mkdirSync(mediaRootDir, { recursive: true });

  const hooksDir = path.resolve(__dirname, '../../assets/hooks');
  const db = new OmniDatabase(dbPath);

  protocol.handle('omni-media', (request) => {
    try {
      const parsed = new URL(request.url);
      const segments = parsed.pathname.replace(/^\/+/, '').split('/');
      if (segments.length !== 2) return new Response('Not found', { status: 404 });
      const accountSeg = decodeURIComponent(segments[0]);
      const fileSeg = decodeURIComponent(segments[1]);
      if (accountSeg.includes('..') || fileSeg.includes('..')) {
        return new Response('Forbidden', { status: 403 });
      }
      const fullPath = path.resolve(mediaRootDir, accountSeg, fileSeg);
      const rootResolved = path.resolve(mediaRootDir) + path.sep;
      if (!fullPath.startsWith(rootResolved) || !fs.existsSync(fullPath)) {
        return new Response('Not found', { status: 404 });
      }
      return net.fetch(pathToFileURL(fullPath).toString());
    } catch {
      return new Response('Bad request', { status: 400 });
    }
  });

  const tray = new OmniTray(() => mainWindow, {
    onShowWindow: () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    },
    onOpenRecallCenter: () => {
      broadcast({ type: 'open-recall-center' });
    },
    onToggleGlobalMute: () => {
      const cur = db.getSettings();
      const next = db.updateSettings({ globalMute: !cur.globalMute });
      observer.syncGlobalMute(next.globalMute);
      return next.globalMute;
    },
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
  });
  tray.init();

  const refreshTray = () => {
    const stats = db.getDashboardStats();
    const settings = db.getSettings();
    tray.updateMenu(stats.totalUnreadBadge, stats.unseenRecalls, settings.globalMute);
  };

  const showRecallToast = (
    title: string,
    body: string,
    onClick: () => void
  ): void => {
    const settings = db.getSettings();
    if (settings.globalMute || !ElectronNotification.isSupported()) return;
    const notif = new ElectronNotification({ title, body });
    notif.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      onClick();
    });
    notif.show();
  };

  const observer = new WebviewObserverManager(db, mediaRootDir, hooksDir, {
    onAccountUpdated: () => {
      broadcast({
        type: 'accounts-changed',
        accounts: db.listAccounts(),
        stats: db.getDashboardStats(),
      });
      refreshTray();
    },
    onRecallDetected: (event) => {
      broadcast({
        type: 'recall-detected',
        event,
        stats: db.getDashboardStats(),
      });
      refreshTray();
      if (db.getSettings().desktopToastOnRecall) {
        const who = event.senderName || event.conversationName || 'Ai đó';
        const body = event.originalText
          ? event.originalText.slice(0, 160)
          : event.mediaKind
            ? `[${event.mediaKind}]`
            : '(Chưa lưu kịp bản gốc)';
        showRecallToast(
          `Thu hồi tin nhắn · ${event.accountName}`,
          `${who}: ${body}`,
          () => broadcast({ type: 'open-recall-center' })
        );
      }
    },
    onNotificationReceived: (notification) => {
      broadcast({
        type: 'notification-received',
        notification,
        stats: db.getDashboardStats(),
      });
      refreshTray();
      const account = db.getAccount(notification.accountId);
      const settings = db.getSettings();
      if (settings.desktopToastOnNotification && !account?.muted && !settings.globalMute) {
        if (mainWindow && !mainWindow.isFocused()) {
          showRecallToast(
            `${notification.accountName} · ${notification.title}`,
            notification.body.slice(0, 160),
            () => broadcast({ type: 'navigate-account', accountId: notification.accountId })
          );
        }
      }
    },
    onStatsChanged: () => {
      broadcast({ type: 'stats-changed', stats: db.getDashboardStats() });
      refreshTray();
    },
  });

  const bridge = new ZaloPcBridge({
    db,
    mediaRootDir,
    siblingDataDir: findSiblingZaloRecallDataDir(),
    onRecall: (event) => {
      broadcast({
        type: 'recall-detected',
        event,
        stats: db.getDashboardStats(),
      });
      refreshTray();
    },
    onStatusChange: (status) => {
      broadcast({ type: 'bridge-status', status });
    },
  });

  registerIpcHandlers({
    db,
    observer,
    bridge,
    getWindow: () => mainWindow,
    broadcast,
    onSettingsChanged: (settings) => {
      observer.syncGlobalMute(settings.globalMute);
      bridge.refreshSchedule();
      refreshTray();
    },
  });

  // Pre-configure sessions for existing accounts
  for (const acc of db.listAccounts()) {
    await observer.configureAccountSession(acc).catch(() => {});
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'OmniRecall',
    backgroundColor: '#0d151b',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });

  // Strict security gate for guest <webview> instances
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;

    if (!isValidPartitionName(params.partition || '')) {
      event.preventDefault();
      return;
    }
    try {
      const targetUrl = new URL(params.src || '');
      if (targetUrl.protocol !== 'https:') {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('did-attach-webview', (_event, guestContents) => {
    guestContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url);
        if (
          /accounts\.google\.com|facebook\.com\/.*oauth|id\.zalo\.me|oauth\.telegram\.org/i.test(
            url
          )
        ) {
          return { action: 'allow' };
        }
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          shell.openExternal(url).catch(() => {});
        }
      } catch {
        // ignore invalid URL
      }
      return { action: 'deny' };
    });
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && db.getSettings().minimizeToTrayOnClose) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  const devUrl = process.env.OMNI_DEV_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.resolve(__dirname, '../../dist-renderer/index.html'));
  }

  bridge.start();
  refreshTray();

  app.on('before-quit', () => {
    isQuitting = true;
    bridge.stop();
    tray.destroy();
    db.close();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
