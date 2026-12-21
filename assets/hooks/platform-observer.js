// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
/*
 * platform-observer.js
 * Injected into Messenger, Telegram, WhatsApp, Instagram, and Zalo webviews via CDP.
 * Captures:
 *  1) Unread badge count from document.title / DOM
 *  2) Web Notifications & ServiceWorker showNotification
 *  3) Passive DOM message snapshots + Unsend/Edit detection for non-Zalo platforms
 */
(function (globalScope) {
  function parseUnreadCountFromTitle(title) {
    if (typeof title !== 'string' || !title) return 0;
    // Matches "(3) Zalo", "(12) Messenger", "Telegram (5)", "[4] WhatsApp"
    var leading = title.match(/^\s*[\(\[]\s*(\d{1,5})\s*[\)\]]/);
    if (leading) return Number(leading[1]) || 0;
    var trailing = title.match(/[\(\[]\s*(\d{1,5})\s*[\)\]]\s*$/);
    if (trailing) return Number(trailing[1]) || 0;
    var word = title.match(/(\d{1,5})\s+(?:unread|tin nhắn mới|new messages?)/i);
    if (word) return Number(word[1]) || 0;
    return 0;
  }

  var DOM_RECALL_PLACEHOLDER_RE =
    /^\s*[\[(]?(?:(?:(?:bạn |ai đó |.+ )?(?:vừa |đã )?(?:thu h[ồo]i|gỡ|x[oó]a(?:\s+bởi\s+[^.!]+)?)\s+(?:một\s+)?tin nhắn)|(?:tin nhắn(?:\s+này)?\s+(?:đã (?:được |bị )?)?|đã (?:được |bị )?)?(?:thu h[ồo]i|gỡ|x[oó]a(?:\s+bởi\s+[^.!]+)?|tự\s+x[oó]a)|(?:this |the )?message (?:was |has been )?(?:recalled|unsent|deleted(?:\s+by\s+[^.!]+)?)|you (?:unsent|deleted) (?:a|this) message|.+ unsent a message|unsent a message|message unsent|message deleted)[\])\s.!]*$/i;

  function isRecallPlaceholderText(text) {
    if (typeof text !== 'string') return false;
    var trimmed = text.trim();
    if (!trimmed || trimmed.length > 160) return false;
    return DOM_RECALL_PLACEHOLDER_RE.test(trimmed);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseUnreadCountFromTitle: parseUnreadCountFromTitle,
      isRecallPlaceholderText: isRecallPlaceholderText,
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__omniObserverInstalled) return;
  window.__omniObserverInstalled = true;

  var BINDING = '__omni';
  function emit(kind, data) {
    try {
      if (typeof window[BINDING] === 'function') {
        window[BINDING](JSON.stringify({ kind: kind, data: data, at: Date.now() }));
      }
    } catch (_) {}
  }

  var host = (location.hostname || '').toLowerCase();
  var platform = host.includes('zalo.me')
    ? 'zalo'
    : host.includes('messenger.com') || host.includes('facebook.com')
      ? 'messenger'
      : host.includes('telegram.org')
        ? 'telegram'
        : host.includes('whatsapp.com')
          ? 'whatsapp'
          : host.includes('instagram.com')
            ? 'instagram'
            : 'unknown';

  // ---- 1. Unread badge watcher ---------------------------------------------
  var lastUnread = -1;
  function checkUnread() {
    var count = parseUnreadCountFromTitle(document.title || '');
    if (count !== lastUnread) {
      lastUnread = count;
      emit('unread', { count: count, title: document.title || '' });
    }
  }
  checkUnread();
  setInterval(checkUnread, 1500);
  var titleEl = document.querySelector('title');
  if (titleEl && typeof MutationObserver !== 'undefined') {
    new MutationObserver(checkUnread).observe(titleEl, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  // ---- 2. Notification interceptor -----------------------------------------
  var OrigNotification = window.Notification;
  if (typeof OrigNotification === 'function') {
    var WrappedNotification = function (title, options) {
      var opts = options && typeof options === 'object' ? options : {};
      emit('notification', {
        title: String(title || ''),
        body: String(opts.body || ''),
        tag: opts.tag ? String(opts.tag) : undefined,
        icon: opts.icon ? String(opts.icon) : undefined,
      });
      if (window.__omniMuted) {
        return {
          title: String(title || ''),
          body: String(opts.body || ''),
          close: function () {},
          addEventListener: function () {},
          removeEventListener: function () {},
        };
      }
      return new OrigNotification(title, opts);
    };
    WrappedNotification.prototype = OrigNotification.prototype;
    try {
      Object.defineProperty(WrappedNotification, 'permission', {
        get: function () {
          return OrigNotification.permission || 'granted';
        },
      });
      WrappedNotification.requestPermission = function (cb) {
        if (typeof cb === 'function') cb('granted');
        return Promise.resolve('granted');
      };
      window.Notification = WrappedNotification;
    } catch (_) {}
  }

  if (typeof ServiceWorkerRegistration !== 'undefined' && ServiceWorkerRegistration.prototype) {
    var origShow = ServiceWorkerRegistration.prototype.showNotification;
    if (typeof origShow === 'function') {
      ServiceWorkerRegistration.prototype.showNotification = function (title, options) {
        var opts = options && typeof options === 'object' ? options : {};
        emit('notification', {
          title: String(title || ''),
          body: String(opts.body || ''),
          tag: opts.tag ? String(opts.tag) : undefined,
          icon: opts.icon ? String(opts.icon) : undefined,
        });
        if (window.__omniMuted) return Promise.resolve();
        return origShow.apply(this, arguments);
      };
    }
  }

  // ---- 3. Passive DOM Unsend & Edit Guard (Messenger/WA/TG/IG) -------------
  // Zalo already has full Redux + Wire + Inline Overlay via zalo-hook.js (v12)
  if (platform === 'zalo') return;

  var domCache = new Map();
  function detectConversationName() {
    var h =
      document.querySelector('header h1, header h2, [role="main"] header span[dir="auto"], .chat-info .peer-title');
    if (h && h.textContent) {
      var t = h.textContent.trim();
      if (t && t.length <= 120) return t;
    }
    return (document.title || '').replace(/^\(\d+\)\s*/, '').slice(0, 120);
  }

  function extractDomMessageId(el, idx) {
    var id =
      el.getAttribute('data-id') ||
      el.getAttribute('data-mid') ||
      el.getAttribute('data-message-id') ||
      el.getAttribute('id');
    if (id) return id;
    var parentWithId = el.closest('[data-id], [data-mid], [data-message-id]');
    if (parentWithId) {
      return (
        parentWithId.getAttribute('data-id') ||
        parentWithId.getAttribute('data-mid') ||
        parentWithId.getAttribute('data-message-id')
      );
    }
    if (!el.__omniDomId) {
      el.__omniDomId = 'dom-' + platform + '-' + Date.now().toString(36) + '-' + idx;
    }
    return el.__omniDomId;
  }

  function scanDomMessages() {
    if (!document.body) return;
    var convName = detectConversationName();
    var nodes = document.querySelectorAll(
      '[data-id], [data-mid], [data-message-id], [role="row"], .message-list-item'
    );
    var limit = Math.min(nodes.length, 250);
    for (var i = Math.max(0, nodes.length - limit); i < nodes.length; i++) {
      var el = nodes[i];
      var text = (el.innerText || el.textContent || '').trim();
      if (!text || text.length > 4000) continue;
      var key = extractDomMessageId(el, i);
      if (!key) continue;

      var prev = domCache.get(key);
      if (isRecallPlaceholderText(text)) {
        if (prev && !prev.recalled && prev.text && !isRecallPlaceholderText(prev.text)) {
          prev.recalled = true;
          emit('dom-recall', {
            msgId: key,
            originalText: prev.text,
            conversationName: prev.conversationName || convName,
            senderName: prev.senderName || '',
            sentAt: prev.at,
          });
        }
        continue;
      }

      if (!prev) {
        domCache.set(key, {
          text: text,
          conversationName: convName,
          senderName: '',
          at: Date.now(),
          recalled: false,
        });
        if (domCache.size > 2500) {
          var firstKey = domCache.keys().next().value;
          domCache.delete(firstKey);
        }
        emit('dom-msg', {
          msgId: key,
          content: text,
          conversationName: convName,
          sentAt: Date.now(),
        });
      } else if (!prev.recalled && prev.text !== text && text.length >= 2) {
        prev.text = text;
        emit('dom-msg', {
          msgId: key,
          content: text,
          conversationName: prev.conversationName || convName,
          sentAt: prev.at,
        });
      }
    }
  }

  var scanTimer = null;
  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      try {
        scanDomMessages();
      } catch (_) {}
    }, 350);
  }

  if (document.body && typeof MutationObserver !== 'undefined') {
    new MutationObserver(scheduleScan).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
  setInterval(scanDomMessages, 3000);
})(typeof globalThis !== 'undefined' ? globalThis : this);
