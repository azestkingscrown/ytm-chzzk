const NOW_PLAYING_TTL_MS = 1000 * 60 * 15;

const DEFAULT_SETTINGS = {
  enabled: true,
  cooldownSec: 5,
  songCommand: "!노래",
  songTemplate: "🎵 현재 재생 중: {title} - {artist}",
  songEmptyMessage: "현재 재생 중인 유튜브 뮤직 곡이 없습니다.",
  replyPrefix: "",
  commands: {
    "!인사": { reply: "안녕하세요! 방송에 오신 걸 환영합니다 :)", enabled: true },
    "!방송시간": { reply: "방송 일정은 채널 공지를 확인해 주세요!", enabled: true }
  },
  selectors: {
    chatList: '[role="log"], [class*="live_chatting_list_wrapper"]',
    chatMessageText:
      '[class*="_chatting_message_"] > span[class*="_text_"], [class*="live_chatting_message_text"]',
    chatInput:
      '#aside-chatting [contenteditable="true"], [class*="_input_"][contenteditable="true"], #aside-chatting textarea, textarea[class*="_input_"], textarea[class*="live_chatting_input_input"], textarea[placeholder*="채팅"]',
    sendButton:
      '#send_chat_or_donate, button[class*="_send_button_"], button[class*="live_chatting_input_send_button"]'
  }
};

const LEGACY_DEFAULT_SELECTORS = {
  chatList: ['[class*="live_chatting_list_wrapper"]'],
  chatMessageText: ['[class*="live_chatting_message_text"]'],
  chatInput: [
    'textarea[class*="live_chatting_input_input"], textarea[placeholder*="채팅"]',
    '#aside-chatting textarea, textarea[class*="_input_"], textarea[class*="live_chatting_input_input"], textarea[placeholder*="채팅"]'
  ],
  sendButton: [
    'button[class*="live_chatting_input_send_button"]',
    'button[class*="_send_button_"], button[class*="live_chatting_input_send_button"]'
  ]
};

function sanitizeCooldownSec(value) {
  if (value === "" || value === null || value === undefined) return 5;
  const num = Number(value);
  if (!Number.isFinite(num)) return 5;
  return Math.max(1, Math.min(300, Math.round(num)));
}

function sanitizeSelectors(rawSelectors) {
  const out = {};
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS.selectors)) {
    const val = String(rawSelectors?.[key] || "").trim();
    if (!val || LEGACY_DEFAULT_SELECTORS[key].includes(val)) {
      out[key] = fallback;
    } else {
      out[key] = val;
    }
  }
  return out;
}

function normalizeCommandEntry(raw) {
  if (typeof raw === "string") {
    return { reply: raw, enabled: true };
  }
  if (raw && typeof raw === "object") {
    return {
      reply: String(raw.reply ?? raw.text ?? ""),
      enabled: raw.enabled !== false
    };
  }
  return null;
}

function normalizeCommandsMap(rawCommands) {
  const out = {};
  if (!rawCommands || typeof rawCommands !== "object") return out;
  for (const [rawKey, rawVal] of Object.entries(rawCommands)) {
    const key = String(rawKey || "").trim();
    if (!key || key === "!" || /\s/.test(key)) continue;
    const normalizedKey = key.startsWith("!") ? key : `!${key}`;
    const entry = normalizeCommandEntry(rawVal);
    if (!entry) continue;
    out[normalizedKey] = entry;
  }
  return out;
}

function normalizeSettings(raw) {
  const base = raw && typeof raw === "object" ? raw : {};
  let songCommand = String(base.songCommand || DEFAULT_SETTINGS.songCommand).trim();
  if (!songCommand || songCommand === "!" || /\s/.test(songCommand)) {
    songCommand = DEFAULT_SETTINGS.songCommand;
  } else if (!songCommand.startsWith("!")) {
    songCommand = `!${songCommand}`;
  }

  return {
    enabled: base.enabled !== undefined ? Boolean(base.enabled) : DEFAULT_SETTINGS.enabled,
    cooldownSec: sanitizeCooldownSec(base.cooldownSec),
    songCommand,
    songTemplate: String(base.songTemplate || DEFAULT_SETTINGS.songTemplate).trim() || DEFAULT_SETTINGS.songTemplate,
    songEmptyMessage:
      String(base.songEmptyMessage || DEFAULT_SETTINGS.songEmptyMessage).trim() ||
      DEFAULT_SETTINGS.songEmptyMessage,
    replyPrefix: String(base.replyPrefix || "").trim(),
    commands:
      base.commands && typeof base.commands === "object"
        ? normalizeCommandsMap(base.commands)
        : normalizeCommandsMap(DEFAULT_SETTINGS.commands),
    selectors: sanitizeSelectors(base.selectors)
  };
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(["settings"]);
  const nextSettings = normalizeSettings(existing.settings);
  await chrome.storage.local.set({ settings: nextSettings });
});

async function getSettings() {
  const data = await chrome.storage.local.get("settings");
  const normalized = normalizeSettings(data.settings);
  if (!data.settings) {
    await chrome.storage.local.set({ settings: normalized });
  }
  return normalized;
}

function isNowPlayingFresh(nowPlaying) {
  return Boolean(
    nowPlaying &&
      nowPlaying.title &&
      Date.now() - (Number(nowPlaying.updatedAt) || 0) < NOW_PLAYING_TTL_MS
  );
}

/**
 * Truncate outgoing chat text by Unicode code points so surrogate pairs are never split.
 */
function truncateForChzzk(text, maxLen = 95) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const chars = Array.from(clean);
  if (chars.length <= maxLen) return clean;
  return chars.slice(0, Math.max(0, maxLen - 3)).join("") + "...";
}

function formatTemplate(template, nowPlaying, isFresh = true, argsText = "") {
  const active = Boolean(isFresh && nowPlaying && nowPlaying.title);
  const title = active ? nowPlaying.title : "알 수 없는 곡";
  const artist = active ? nowPlaying.artist || "알 수 없는 아티스트" : "알 수 없는 아티스트";
  const status = active ? (nowPlaying.isPlaying ? "재생 중" : "일시정지") : "대기 중";
  const args = String(argsText || "").trim();

  return String(template || "").replace(/\{(title|artist|status|args)\}/g, (_, token) => {
    if (token === "title") return title;
    if (token === "artist") return artist;
    if (token === "status") return status;
    if (token === "args") return args;
    return "";
  });
}

async function refreshNowPlayingFromYtmTabs(existingNowPlaying) {
  const ageMs = Date.now() - (Number(existingNowPlaying?.updatedAt) || 0);
  if (existingNowPlaying?.title && ageMs >= 0 && ageMs < 15000) {
    return existingNowPlaying;
  }
  if (typeof chrome.tabs?.query !== "function") {
    return existingNowPlaying || null;
  }

  try {
    const tabs = await chrome.tabs.query({ url: "https://music.youtube.com/*" });
    if (!tabs || tabs.length === 0) {
      if (existingNowPlaying?.title) {
        const emptyPayload = { title: "", artist: "", isPlaying: false, updatedAt: 0 };
        await chrome.storage.local.set({ nowPlaying: emptyPayload });
        return emptyPayload;
      }
      return existingNowPlaying || null;
    }

    const responses = await Promise.all(
      tabs.map(
        (tab) =>
          new Promise((resolve) => {
            if (!tab.id) {
              resolve(null);
              return;
            }
            let settled = false;
            const timer = setTimeout(() => {
              if (!settled) {
                settled = true;
                resolve(null);
              }
            }, 300);
            try {
              chrome.tabs.sendMessage(tab.id, { type: "GET_NOW_PLAYING" }, (res) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (chrome.runtime?.lastError || !res) {
                  resolve(null);
                } else {
                  resolve(res);
                }
              });
            } catch {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve(null);
              }
            }
          })
      )
    );

    const activeTrack =
      responses.find((r) => r && r.title && r.isPlaying) ||
      responses.find((r) => r && r.title);
    if (activeTrack) {
      const payload = {
        title: String(activeTrack.title).trim(),
        artist: String(activeTrack.artist || "").trim(),
        isPlaying: Boolean(activeTrack.isPlaying),
        updatedAt: Date.now()
      };
      await chrome.storage.local.set({ nowPlaying: payload });
      return payload;
    }

    // 열려 있는 모든 YTM 탭이 정상 응답했으나 재생 중인 곡이 비어 있는 경우
    if (responses.some((r) => r !== null)) {
      const emptyPayload = { title: "", artist: "", isPlaying: false, updatedAt: 0 };
      await chrome.storage.local.set({ nowPlaying: emptyPayload });
      return emptyPayload;
    }
  } catch {
    // ignore query failures
  }
  return existingNowPlaying || null;
}

async function resolveCommand(rawMessage, options = {}) {
  const settings = options.settingsOverride
    ? normalizeSettings(options.settingsOverride)
    : await getSettings();

  if (!options.ignoreEnabled && !settings.enabled) {
    return { matched: false };
  }

  const trimmed = String(rawMessage || "").trim();
  if (!trimmed.startsWith("!")) {
    return { matched: false };
  }

  const firstSpace = trimmed.search(/\s/);
  const trigger = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
  const argsText = firstSpace === -1 ? "" : trimmed.slice(firstSpace + 1).trim();

  const stored = await chrome.storage.local.get("nowPlaying");
  let nowPlaying = stored.nowPlaying || null;

  const customEntry = Object.prototype.hasOwnProperty.call(settings.commands || {}, trigger)
    ? normalizeCommandEntry(settings.commands[trigger])
    : null;
  const needsSongInfo =
    trigger === settings.songCommand ||
    Boolean(customEntry?.reply && /\{(title|artist|status)\}/.test(customEntry.reply));

  const ageMs = Date.now() - (Number(nowPlaying?.updatedAt) || 0);
  if (needsSongInfo && (!nowPlaying?.title || ageMs < 0 || ageMs >= 15000)) {
    nowPlaying = await refreshNowPlayingFromYtmTabs(nowPlaying);
  }

  const fresh = isNowPlayingFresh(nowPlaying);
  const prefix = settings.replyPrefix ? `${settings.replyPrefix} ` : "";
  const cooldownSec = settings.cooldownSec;

  // 1) !노래 명령어 처리
  if (trigger === settings.songCommand) {
    let reply = settings.songEmptyMessage;
    if (fresh) {
      const base = formatTemplate(settings.songTemplate, nowPlaying, true, argsText);
      reply = nowPlaying.isPlaying ? base : `${base} (일시정지)`;
    }

    return {
      matched: true,
      command: trigger,
      reply: truncateForChzzk(prefix + reply),
      cooldownSec
    };
  }

  // 2) 커스텀 명령어 매칭
  if (customEntry) {
    if ((!options.ignoreEnabled && !customEntry.enabled) || !customEntry.reply.trim()) {
      return { matched: false };
    }
    const rawReply = formatTemplate(customEntry.reply, nowPlaying, fresh, argsText);
    const finalReply = truncateForChzzk(prefix + rawReply);
    if (!finalReply) {
      return { matched: false };
    }
    return {
      matched: true,
      command: trigger,
      reply: finalReply,
      cooldownSec
    };
  }

  // 3) !명령어 자동 목록 안내 (사용자가 별도 등록하지 않은 경우)
  if (trigger === "!명령어") {
    const commands = settings.commands || {};
    const enabledCustomKeys = Object.entries(commands)
      .filter(([, entry]) => entry && entry.enabled !== false && String(entry.reply || "").trim())
      .map(([k]) => k);
    const uniqueList = [...new Set([settings.songCommand, ...enabledCustomKeys])].filter(Boolean);
    const reply = `사용 가능한 명령어: ${uniqueList.join(", ")}`;
    return {
      matched: true,
      command: trigger,
      reply: truncateForChzzk(prefix + reply),
      cooldownSec
    };
  }

  return { matched: false };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === "YTM_NOW_PLAYING") {
    const title = String(msg.title || "").trim();
    const payload = {
      title,
      artist: title ? String(msg.artist || "").trim() : "",
      isPlaying: title ? Boolean(msg.isPlaying) : false,
      updatedAt: title ? Date.now() : 0
    };
    chrome.storage.local
      .set({ nowPlaying: payload })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "RESOLVE_COMMAND") {
    resolveCommand(msg.text)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ matched: false, error: String(err) }));
    return true;
  }

  if (msg.type === "PREVIEW_COMMAND") {
    resolveCommand(msg.text, {
      ignoreEnabled: true,
      settingsOverride: msg.settingsOverride
    })
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ matched: false, error: String(err) }));
    return true;
  }

  if (msg.type === "GET_STATE") {
    Promise.all([getSettings(), chrome.storage.local.get("nowPlaying")])
      .then(async ([settings, storage]) => {
        const refreshed = await refreshNowPlayingFromYtmTabs(storage.nowPlaying || null);
        sendResponse({
          settings,
          nowPlaying: refreshed,
          isNowPlayingFresh: isNowPlayingFresh(refreshed),
          defaultSelectors: DEFAULT_SETTINGS.selectors
        });
      })
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }
});
