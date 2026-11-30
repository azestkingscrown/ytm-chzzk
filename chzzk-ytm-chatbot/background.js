const NOW_PLAYING_TTL_MS = 1000 * 60 * 15;

const DEFAULT_SETTINGS = {
  enabled: true,
  cooldownSec: 5,
  songCommand: "!노래",
  songTemplate: "🎵 현재 재생 중: {title} - {artist}",
  songEmptyMessage: "현재 재생 중인 유튜브 뮤직 곡이 없습니다.",
  replyPrefix: "",
  songRequest: {
    enabled: true,
    command: "!신청곡",
    maxQueueSize: 20,
    maxDurationMin: 10,
    preventDuplicates: true
  },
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

let queueOpChain = Promise.resolve();

function withQueueLock(fn) {
  const run = queueOpChain.then(fn, fn);
  queueOpChain = run.catch(() => {});
  return run;
}

function sanitizeInt(value, fallback, min, max) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function sanitizeCooldownSec(value) {
  return sanitizeInt(value, 5, 1, 300);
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

function normalizeTrigger(raw, fallback) {
  let cmd = String(raw || fallback).trim();
  if (!cmd || cmd === "!" || /\s/.test(cmd)) {
    return fallback;
  }
  return cmd.startsWith("!") ? cmd : `!${cmd}`;
}

function normalizeSongRequestConfig(raw) {
  const sr = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: sr.enabled !== undefined ? Boolean(sr.enabled) : DEFAULT_SETTINGS.songRequest.enabled,
    command: normalizeTrigger(sr.command, DEFAULT_SETTINGS.songRequest.command),
    maxQueueSize: sanitizeInt(sr.maxQueueSize, DEFAULT_SETTINGS.songRequest.maxQueueSize, 1, 50),
    maxDurationMin: sanitizeInt(sr.maxDurationMin, DEFAULT_SETTINGS.songRequest.maxDurationMin, 0, 60),
    preventDuplicates:
      sr.preventDuplicates !== undefined
        ? Boolean(sr.preventDuplicates)
        : DEFAULT_SETTINGS.songRequest.preventDuplicates
  };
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
  return {
    enabled: base.enabled !== undefined ? Boolean(base.enabled) : DEFAULT_SETTINGS.enabled,
    cooldownSec: sanitizeCooldownSec(base.cooldownSec),
    songCommand: normalizeTrigger(base.songCommand, DEFAULT_SETTINGS.songCommand),
    songTemplate:
      String(base.songTemplate || DEFAULT_SETTINGS.songTemplate).trim() ||
      DEFAULT_SETTINGS.songTemplate,
    songEmptyMessage:
      String(base.songEmptyMessage || DEFAULT_SETTINGS.songEmptyMessage).trim() ||
      DEFAULT_SETTINGS.songEmptyMessage,
    replyPrefix: String(base.replyPrefix || "").trim(),
    songRequest: normalizeSongRequestConfig(base.songRequest),
    commands:
      base.commands && typeof base.commands === "object"
        ? normalizeCommandsMap(base.commands)
        : normalizeCommandsMap(DEFAULT_SETTINGS.commands),
    selectors: sanitizeSelectors(base.selectors)
  };
}

function normalizeQueueState(raw) {
  const state = raw && typeof raw === "object" ? raw : {};
  return {
    dispatched: state.dispatched && state.dispatched.videoId ? state.dispatched : null,
    waiting: Array.isArray(state.waiting) ? state.waiting.filter((x) => x && x.videoId) : []
  };
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(["settings", "songQueueState"]);
  const nextSettings = normalizeSettings(existing.settings);
  const nextQueue = normalizeQueueState(existing.songQueueState);
  await chrome.storage.local.set({
    settings: nextSettings,
    songQueueState: nextQueue
  });
});

async function getSettings() {
  const data = await chrome.storage.local.get("settings");
  const normalized = normalizeSettings(data.settings);
  if (!data.settings) {
    await chrome.storage.local.set({ settings: normalized });
  }
  return normalized;
}

async function getQueueState() {
  const data = await chrome.storage.local.get("songQueueState");
  return normalizeQueueState(data.songQueueState);
}

async function saveQueueState(state) {
  const normalized = normalizeQueueState(state);
  await chrome.storage.local.set({ songQueueState: normalized });
  return normalized;
}

function isNowPlayingFresh(nowPlaying) {
  return Boolean(
    nowPlaying &&
      nowPlaying.title &&
      Date.now() - (Number(nowPlaying.updatedAt) || 0) < NOW_PLAYING_TTL_MS
  );
}

function isUrlLikeQuery(query) {
  const q = String(query || "").trim();
  if (!q) return false;
  if (/(https?:\/\/|www\.|(?:music\.)?youtube\.com|youtu\.be)/i.test(q)) {
    return true;
  }
  return /\b[a-z0-9-]+\.(com|net|org|kr|io|tv|me|gg)(\/|\?|$)/i.test(q);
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

async function getYtmTabs() {
  if (typeof chrome.tabs?.query !== "function") return [];
  try {
    const tabs = await chrome.tabs.query({ url: "https://music.youtube.com/*" });
    return Array.isArray(tabs) ? tabs.filter((t) => Boolean(t?.id)) : [];
  } catch {
    return [];
  }
}

function sendToTab(tabId, msg, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!tabId || typeof chrome.tabs?.sendMessage !== "function") {
      resolve(null);
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    try {
      chrome.tabs.sendMessage(tabId, msg, (res) => {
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
    const tabs = await getYtmTabs();
    if (tabs.length === 0) {
      if (existingNowPlaying?.title) {
        const emptyPayload = { title: "", artist: "", isPlaying: false, videoId: "", updatedAt: 0 };
        await chrome.storage.local.set({ nowPlaying: emptyPayload });
        return emptyPayload;
      }
      return existingNowPlaying || null;
    }

    const responses = await Promise.all(
      tabs.map((tab) => sendToTab(tab.id, { type: "GET_NOW_PLAYING" }, 400))
    );

    const activeTrack =
      responses.find((r) => r && r.title && r.isPlaying) ||
      responses.find((r) => r && r.title);
    if (activeTrack) {
      const payload = {
        title: String(activeTrack.title).trim(),
        artist: String(activeTrack.artist || "").trim(),
        isPlaying: Boolean(activeTrack.isPlaying),
        videoId: String(activeTrack.videoId || "").trim(),
        updatedAt: Date.now()
      };
      await chrome.storage.local.set({ nowPlaying: payload });
      return payload;
    }

    if (responses.some((r) => r !== null)) {
      const emptyPayload = { title: "", artist: "", isPlaying: false, videoId: "", updatedAt: 0 };
      await chrome.storage.local.set({ nowPlaying: emptyPayload });
      return emptyPayload;
    }
  } catch {
    // ignore
  }
  return existingNowPlaying || null;
}

async function findPrimaryYtmTab() {
  const tabs = await getYtmTabs();
  if (tabs.length === 0) return null;
  return tabs.find((t) => t.active) || tabs[0];
}

async function dispatchNextWaitingTrack(state, ytmTabId) {
  if (state.dispatched || state.waiting.length === 0 || !ytmTabId) {
    return state;
  }
  const next = state.waiting[0];
  const enqRes = await sendToTab(
    ytmTabId,
    {
      type: "YTM_ENQUEUE_TRACK",
      videoId: next.videoId,
      position: "INSERT_AFTER_CURRENT_VIDEO"
    },
    4000
  );
  if (enqRes?.ok) {
    state.waiting.shift();
    state.dispatched = { ...next, dispatchedAt: Date.now() };
  }
  return state;
}

async function syncQueueWithPlayback(nowPlayingPayload, upcomingVideoIds = null, ytmTabId = null) {
  return withQueueLock(async () => {
    const state = await getQueueState();
    if (!state.dispatched && state.waiting.length === 0) {
      return state;
    }

    const currentVideoId = String(nowPlayingPayload?.videoId || "").trim();
    const currentTitle = String(nowPlayingPayload?.title || "").trim().toLowerCase();

    if (state.dispatched) {
      const dispatchedVid = state.dispatched.videoId;
      const dispatchedTitle = String(state.dispatched.title || "").trim().toLowerCase();

      const startedByVid = Boolean(currentVideoId && currentVideoId === dispatchedVid);
      const startedByTitle = Boolean(
        !currentVideoId && currentTitle && dispatchedTitle && currentTitle === dispatchedTitle
      );
      const disappearedFromUpcoming = Boolean(
        Array.isArray(upcomingVideoIds) &&
          Date.now() - (Number(state.dispatched.dispatchedAt) || 0) > 3500 &&
          currentVideoId &&
          currentVideoId !== dispatchedVid &&
          !upcomingVideoIds.includes(dispatchedVid)
      );

      if (startedByVid || startedByTitle || disappearedFromUpcoming) {
        state.dispatched = null;
      }
    }

    if (!state.dispatched && state.waiting.length > 0 && currentTitle) {
      const targetTabId = ytmTabId || (await findPrimaryYtmTab())?.id;
      await dispatchNextWaitingTrack(state, targetTabId);
    }

    return saveQueueState(state);
  });
}

function formatTrackLabel(track) {
  const artistPart = track.artist ? ` - ${track.artist}` : "";
  const durPart = track.durationText ? ` [${track.durationText}]` : "";
  return `${track.title}${artistPart}${durPart}`;
}

async function handleSongRequest({ query, requester, settings, previewOnly = false }) {
  const cfg = settings.songRequest;
  const trimmedQuery = String(query || "").trim();

  if (previewOnly && !trimmedQuery) {
    return { ok: true, message: `사용법: ${cfg.command} <곡 제목>` };
  }

  if (!trimmedQuery) {
    return { ok: false, message: `사용법: ${cfg.command} <곡 제목 또는 가수 - 곡명>` };
  }

  if (isUrlLikeQuery(trimmedQuery)) {
    return {
      ok: false,
      message: "URL 링크 신청은 지원하지 않습니다. 곡 제목으로 신청해 주세요!"
    };
  }

  if (previewOnly) {
    return { ok: true, message: `🎵 신청곡 등록 (#1): ${trimmedQuery}` };
  }

  return withQueueLock(async () => {
    const state = await getQueueState();
    const totalCount = (state.dispatched ? 1 : 0) + state.waiting.length;
    if (totalCount >= cfg.maxQueueSize) {
      return {
        ok: false,
        message: `신청곡 대기열이 가득 찼습니다. (최대 ${cfg.maxQueueSize}곡)`
      };
    }

    const ytmTab = await findPrimaryYtmTab();
    if (!ytmTab?.id) {
      return {
        ok: false,
        message: "YouTube Music 탭이 열려 있지 않아 신청곡을 추가할 수 없습니다."
      };
    }

    const searchRes = await sendToTab(
      ytmTab.id,
      { type: "YTM_SEARCH_TRACK", query: trimmedQuery },
      7000
    );
    if (!searchRes?.ok || !searchRes.track) {
      const errMsg =
        searchRes?.error === "YTM_NOT_READY"
          ? "YouTube Music 페이지가 아직 준비되지 않았습니다. 잠시 후 다시 시도해 주세요."
          : `검색 결과를 찾지 못했습니다: ${trimmedQuery}`;
      return { ok: false, message: errMsg };
    }

    const track = searchRes.track;
    if (cfg.maxDurationMin > 0 && track.durationSec > cfg.maxDurationMin * 60) {
      return {
        ok: false,
        message: `${cfg.maxDurationMin}분을 초과하는 곡은 신청할 수 없습니다. (${formatTrackLabel(track)})`
      };
    }

    const [storedNow, liveQueue] = await Promise.all([
      chrome.storage.local.get("nowPlaying"),
      sendToTab(ytmTab.id, { type: "YTM_GET_QUEUE_STATE" }, 1500)
    ]);
    const nowPlaying = storedNow.nowPlaying || null;
    const currentVideoId = String(liveQueue?.currentVideoId || nowPlaying?.videoId || "").trim();
    const currentTitle = String(nowPlaying?.title || "").trim().toLowerCase();

    if (cfg.preventDuplicates) {
      const isCurrentPlaying =
        (currentVideoId && currentVideoId === track.videoId) ||
        (!currentVideoId && currentTitle && currentTitle === track.title.toLowerCase());
      const isAlreadyQueued =
        state.dispatched?.videoId === track.videoId ||
        state.waiting.some((item) => item.videoId === track.videoId);
      if (isCurrentPlaying || isAlreadyQueued) {
        return {
          ok: false,
          message: `이미 재생 중이거나 대기열에 있는 곡입니다: ${track.title}`
        };
      }
    }

    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      videoId: track.videoId,
      title: track.title,
      artist: track.artist || "",
      durationText: track.durationText || "",
      durationSec: Number(track.durationSec) || 0,
      requestedBy: String(requester || "").trim() || "시청자",
      requestedAt: Date.now()
    };

    const hasActivePlayback = Boolean(currentVideoId || (isNowPlayingFresh(nowPlaying) && nowPlaying?.title));

    // 1) 재생 중인 곡이 없으면 즉시 시작
    if (!hasActivePlayback && !state.dispatched) {
      const startRes = await sendToTab(
        ytmTab.id,
        {
          type: "YTM_ENQUEUE_TRACK",
          videoId: item.videoId,
          position: "INSERT_AFTER_CURRENT_VIDEO"
        },
        4000
      );
      if (!startRes?.ok) {
        return { ok: false, message: "YouTube Music 대기열 추가에 실패했습니다." };
      }
      return {
        ok: true,
        track: item,
        queueState: state,
        message: `🎵 신청곡 재생 시작: ${formatTrackLabel(item)}`
      };
    }

    // 2) 다음 곡 슬롯(dispatched)이 비어 있으면 즉시 '다음에 재생'으로 삽입
    if (!state.dispatched) {
      const enqRes = await sendToTab(
        ytmTab.id,
        {
          type: "YTM_ENQUEUE_TRACK",
          videoId: item.videoId,
          position: "INSERT_AFTER_CURRENT_VIDEO"
        },
        4000
      );
      if (!enqRes?.ok) {
        return { ok: false, message: "YouTube Music 대기열 추가에 실패했습니다." };
      }
      state.dispatched = { ...item, dispatchedAt: Date.now() };
      const saved = await saveQueueState(state);
      return {
        ok: true,
        track: item,
        queueState: saved,
        message: `🎵 신청곡 등록 (#1): ${formatTrackLabel(item)}`
      };
    }

    // 3) 슬롯이 이미 차 있으면 내부 FIFO waiting 배열 끝에 보관 (현재 곡 종료 시 순서대로 투입)
    state.waiting.push(item);
    const saved = await saveQueueState(state);
    const position = 1 + saved.waiting.length;
    return {
      ok: true,
      track: item,
      queueState: saved,
      message: `🎵 신청곡 등록 (#${position}): ${formatTrackLabel(item)}`
    };
  });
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

  const prefix = settings.replyPrefix ? `${settings.replyPrefix} ` : "";
  const cooldownSec = settings.cooldownSec;

  // 1) !노래 명령어 처리
  if (trigger === settings.songCommand) {
    const stored = await chrome.storage.local.get("nowPlaying");
    let nowPlaying = stored.nowPlaying || null;
    const ageMs = Date.now() - (Number(nowPlaying?.updatedAt) || 0);
    if (!nowPlaying?.title || ageMs < 0 || ageMs >= 15000) {
      nowPlaying = await refreshNowPlayingFromYtmTabs(nowPlaying);
    }

    const fresh = isNowPlayingFresh(nowPlaying);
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

  // 2) !신청곡 명령어 처리 (FIFO + 곡명 검색 전용)
  if (settings.songRequest.enabled && trigger === settings.songRequest.command) {
    const reqRes = await handleSongRequest({
      query: argsText,
      requester: options.requester || "",
      settings,
      previewOnly: Boolean(options.ignoreEnabled)
    });
    return {
      matched: true,
      command: trigger,
      reply: truncateForChzzk(prefix + reqRes.message),
      cooldownSec
    };
  }

  // 3) 커스텀 명령어 매칭
  const customEntry = Object.prototype.hasOwnProperty.call(settings.commands || {}, trigger)
    ? normalizeCommandEntry(settings.commands[trigger])
    : null;

  if (customEntry) {
    if ((!options.ignoreEnabled && !customEntry.enabled) || !customEntry.reply.trim()) {
      return { matched: false };
    }

    const stored = await chrome.storage.local.get("nowPlaying");
    let nowPlaying = stored.nowPlaying || null;
    const needsSongInfo = /\{(title|artist|status)\}/.test(customEntry.reply);
    const ageMs = Date.now() - (Number(nowPlaying?.updatedAt) || 0);
    if (needsSongInfo && (!nowPlaying?.title || ageMs < 0 || ageMs >= 15000)) {
      nowPlaying = await refreshNowPlayingFromYtmTabs(nowPlaying);
    }

    const fresh = isNowPlayingFresh(nowPlaying);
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

  // 4) !명령어 자동 목록 안내 (사용자가 별도 등록하지 않은 경우)
  if (trigger === "!명령어") {
    const commands = settings.commands || {};
    const enabledCustomKeys = Object.entries(commands)
      .filter(([, entry]) => entry && entry.enabled !== false && String(entry.reply || "").trim())
      .map(([k]) => k);
    const builtIns = [settings.songCommand];
    if (settings.songRequest.enabled) {
      builtIns.push(settings.songRequest.command);
    }
    const uniqueList = [...new Set([...builtIns, ...enabledCustomKeys])].filter(Boolean);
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

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === "YTM_NOW_PLAYING") {
    const title = String(msg.title || "").trim();
    const payload = {
      title,
      artist: title ? String(msg.artist || "").trim() : "",
      isPlaying: title ? Boolean(msg.isPlaying) : false,
      videoId: title ? String(msg.videoId || "").trim() : "",
      updatedAt: title ? Date.now() : 0
    };
    chrome.storage.local
      .set({ nowPlaying: payload })
      .then(() =>
        syncQueueWithPlayback(
          payload,
          Array.isArray(msg.upcomingVideoIds) ? msg.upcomingVideoIds : null,
          sender?.tab?.id || null
        )
      )
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "RESOLVE_COMMAND") {
    resolveCommand(msg.text, { requester: msg.requester || "" })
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

  if (msg.type === "QUEUE_ADD_MANUAL") {
    getSettings()
      .then((settings) =>
        handleSongRequest({
          query: msg.query,
          requester: "스트리머",
          settings,
          previewOnly: false
        })
      )
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, message: String(err) }));
    return true;
  }

  if (msg.type === "QUEUE_REMOVE_ITEM") {
    withQueueLock(async () => {
      const state = await getQueueState();
      if (state.dispatched?.id === msg.id) {
        state.dispatched = null;
        const ytmTab = await findPrimaryYtmTab();
        await dispatchNextWaitingTrack(state, ytmTab?.id || null);
      } else {
        state.waiting = state.waiting.filter((item) => item.id !== msg.id);
      }
      return saveQueueState(state);
    })
      .then((songQueueState) => sendResponse({ ok: true, songQueueState }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "QUEUE_PLAY_ITEM") {
    withQueueLock(async () => {
      const state = await getQueueState();
      let target = null;
      if (state.dispatched?.id === msg.id) {
        target = state.dispatched;
        state.dispatched = null;
      } else {
        target = state.waiting.find((item) => item.id === msg.id) || null;
        state.waiting = state.waiting.filter((item) => item.id !== msg.id);
      }

      const ytmTab = await findPrimaryYtmTab();
      if (!target || !ytmTab?.id) {
        return { ok: false, songQueueState: await saveQueueState(state) };
      }

      const playRes = await sendToTab(
        ytmTab.id,
        { type: "YTM_PLAY_NOW", videoId: target.videoId },
        4000
      );
      if (!state.dispatched && state.waiting.length > 0) {
        await dispatchNextWaitingTrack(state, ytmTab.id);
      }
      const saved = await saveQueueState(state);
      return { ok: Boolean(playRes?.ok), songQueueState: saved };
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "QUEUE_CLEAR") {
    withQueueLock(async () => saveQueueState({ dispatched: null, waiting: [] }))
      .then((songQueueState) => sendResponse({ ok: true, songQueueState }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "GET_STATE") {
    Promise.all([
      getSettings(),
      chrome.storage.local.get("nowPlaying"),
      getQueueState()
    ])
      .then(async ([settings, storage, songQueueState]) => {
        const refreshed = await refreshNowPlayingFromYtmTabs(storage.nowPlaying || null);
        sendResponse({
          settings,
          nowPlaying: refreshed,
          isNowPlayingFresh: isNowPlayingFresh(refreshed),
          songQueueState,
          defaultSelectors: DEFAULT_SETTINGS.selectors
        });
      })
      .catch((err) => sendResponse({ error: String(err) }));
    return true;
  }
});
