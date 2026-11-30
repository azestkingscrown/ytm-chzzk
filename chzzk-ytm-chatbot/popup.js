const NOW_PLAYING_TTL_MS = 1000 * 60 * 15;

let currentSettings = null;
let currentNowPlaying = null;
let currentQueueState = { dispatched: null, waiting: [] };
let currentHealth = null;
let currentRemoteSync = null;
let currentManifestVersion = chrome.runtime?.getManifest?.()?.version || "1.3.0";
let defaultSelectors = null;
let editingCommandKey = null;
let toastTimer = null;

const el = {
  versionCaption: document.getElementById("versionCaption"),
  enabledToggle: document.getElementById("enabledToggle"),
  enabledLabel: document.getElementById("enabledLabel"),
  ytmBadge: document.getElementById("ytmBadge"),
  nowPlayingText: document.getElementById("nowPlayingText"),
  chzzkHealthBadge: document.getElementById("chzzkHealthBadge"),
  ytmHealthBadge: document.getElementById("ytmHealthBadge"),
  healthSummaryText: document.getElementById("healthSummaryText"),
  recheckHealthBtn: document.getElementById("recheckHealthBtn"),
  updateBanner: document.getElementById("updateBanner"),
  updateBannerText: document.getElementById("updateBannerText"),
  openReleaseBtn: document.getElementById("openReleaseBtn"),
  dismissUpdateBtn: document.getElementById("dismissUpdateBtn"),
  testSongBtn: document.getElementById("testSongBtn"),
  tabs: Array.from(document.querySelectorAll(".tui-tab")),
  panels: {
    commands: document.getElementById("tab-commands"),
    queue: document.getElementById("tab-queue"),
    settings: document.getElementById("tab-settings")
  },
  queueTabCount: document.getElementById("queueTabCount"),
  composerModeLabel: document.getElementById("composerModeLabel"),
  cancelEditBtn: document.getElementById("cancelEditBtn"),
  newCmdKey: document.getElementById("newCmdKey"),
  newCmdVal: document.getElementById("newCmdVal"),
  cmdCharCount: document.getElementById("cmdCharCount"),
  addCmdBtn: document.getElementById("addCmdBtn"),
  cmdCount: document.getElementById("cmdCount"),
  cmdFilterInput: document.getElementById("cmdFilterInput"),
  commandList: document.getElementById("commandList"),
  builtinSongLabel: document.getElementById("builtinSongLabel"),
  builtinRequestLabel: document.getElementById("builtinRequestLabel"),
  manualRequestInput: document.getElementById("manualRequestInput"),
  manualRequestBtn: document.getElementById("manualRequestBtn"),
  queueCount: document.getElementById("queueCount"),
  clearQueueBtn: document.getElementById("clearQueueBtn"),
  songQueueList: document.getElementById("songQueueList"),
  queuePolicyFoot: document.getElementById("queuePolicyFoot"),
  songCommandInput: document.getElementById("songCommandInput"),
  cooldownInput: document.getElementById("cooldownInput"),
  songTemplateInput: document.getElementById("songTemplateInput"),
  songEmptyInput: document.getElementById("songEmptyInput"),
  replyPrefixInput: document.getElementById("replyPrefixInput"),
  srEnabledInput: document.getElementById("srEnabledInput"),
  srCommandInput: document.getElementById("srCommandInput"),
  srMaxQueueInput: document.getElementById("srMaxQueueInput"),
  srMaxDurInput: document.getElementById("srMaxDurInput"),
  srDupInput: document.getElementById("srDupInput"),
  selChatList: document.getElementById("selChatList"),
  selChatMessageText: document.getElementById("selChatMessageText"),
  selChatInput: document.getElementById("selChatInput"),
  selSendButton: document.getElementById("selSendButton"),
  syncSelectorsBtn: document.getElementById("syncSelectorsBtn"),
  resetSelectorsBtn: document.getElementById("resetSelectorsBtn"),
  diagVersionTag: document.getElementById("diagVersionTag"),
  diagChzzkStatus: document.getElementById("diagChzzkStatus"),
  diagChzzkItems: document.getElementById("diagChzzkItems"),
  diagYtmStatus: document.getElementById("diagYtmStatus"),
  diagYtmItems: document.getElementById("diagYtmItems"),
  diagReleaseStatus: document.getElementById("diagReleaseStatus"),
  diagSelectorSyncStatus: document.getElementById("diagSelectorSyncStatus"),
  autoCheckUpdatesInput: document.getElementById("autoCheckUpdatesInput"),
  autoSyncSelectorsInput: document.getElementById("autoSyncSelectorsInput"),
  runHealthTabBtn: document.getElementById("runHealthTabBtn"),
  syncRemoteTabBtn: document.getElementById("syncRemoteTabBtn"),
  checkUpdateTabBtn: document.getElementById("checkUpdateTabBtn"),
  saveBtn: document.getElementById("saveBtn"),
  statusToast: document.getElementById("statusToast")
};

function showToast(msg, tone = "ok") {
  if (toastTimer) clearTimeout(toastTimer);
  el.statusToast.textContent = msg;
  el.statusToast.className = `toast ${tone === "err" ? "is-err" : tone === "idle" ? "" : "is-ok"}`;
  toastTimer = setTimeout(() => {
    el.statusToast.textContent = "ready";
    el.statusToast.className = "toast";
  }, 2400);
}

function isNowPlayingFresh(np) {
  return Boolean(np && np.title && Date.now() - (Number(np.updatedAt) || 0) < NOW_PLAYING_TTL_MS);
}

function sanitizeInt(raw, fallback, min, max) {
  if (raw === "" || raw === null || raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeTrigger(raw, fallback) {
  let cmd = String(raw || fallback).trim();
  if (!cmd || cmd === "!" || /\s/.test(cmd)) return fallback;
  return cmd.startsWith("!") ? cmd : `!${cmd}`;
}

function normalizeEntry(raw) {
  if (typeof raw === "string") {
    return { reply: raw, enabled: true };
  }
  if (raw && typeof raw === "object") {
    return {
      reply: String(raw.reply ?? raw.text ?? ""),
      enabled: raw.enabled !== false
    };
  }
  return { reply: "", enabled: false };
}

function updateEnabledBadge(enabled) {
  el.enabledToggle.checked = Boolean(enabled);
  el.enabledLabel.textContent = enabled ? "ACTIVE" : "PAUSED";
}

function updateCharCount() {
  const len = Array.from(el.newCmdVal.value.trim()).length;
  el.cmdCharCount.textContent = `${len} / 95`;
  el.cmdCharCount.className = len > 95 ? "char-count over" : "char-count";
}

function renderNowPlaying(np) {
  currentNowPlaying = np;
  if (!isNowPlayingFresh(np)) {
    el.ytmBadge.textContent = "[IDLE]";
    el.ytmBadge.className = "badge badge-idle";
    el.nowPlayingText.textContent = "유튜브 뮤직 탭을 열어 곡을 재생해 주세요.";
    return;
  }

  if (np.isPlaying) {
    el.ytmBadge.textContent = "[PLAYING]";
    el.ytmBadge.className = "badge badge-playing";
  } else {
    el.ytmBadge.textContent = "[PAUSED]";
    el.ytmBadge.className = "badge badge-paused";
  }

  el.nowPlayingText.textContent = np.artist ? `${np.title} — ${np.artist}` : np.title;
}

function setEditMode(key = null) {
  editingCommandKey = key;
  if (key && currentSettings?.commands?.[key]) {
    const entry = normalizeEntry(currentSettings.commands[key]);
    el.composerModeLabel.textContent = `~ edit ${key}`;
    el.cancelEditBtn.classList.remove("hidden");
    el.newCmdKey.value = key;
    el.newCmdVal.value = entry.reply;
    el.addCmdBtn.textContent = "수정 저장";
  } else {
    editingCommandKey = null;
    el.composerModeLabel.textContent = "+ new_command";
    el.cancelEditBtn.classList.add("hidden");
    el.newCmdKey.value = "";
    el.newCmdVal.value = "";
    el.addCmdBtn.textContent = "+ 추가";
  }
  updateCharCount();
}

function switchTab(target) {
  for (const b of el.tabs) {
    const active = b.dataset.tab === target;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  }
  for (const [name, panel] of Object.entries(el.panels)) {
    panel.classList.toggle("active", name === target);
  }
}

function formatTimeShort(ts) {
  if (!ts) return "";
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  } catch {
    return "";
  }
}

function statusToBadgeClass(status) {
  if (status === "ok") return "badge-playing";
  if (status === "warn") return "badge-paused";
  if (status === "err") return "badge-err";
  return "badge-idle";
}

function statusToLabel(status) {
  if (status === "ok") return "OK";
  if (status === "warn") return "WARN";
  if (status === "err") return "ERR";
  if (status === "idle") return "IDLE";
  return "--";
}

function statusToToneClass(status) {
  if (status === "ok") return "is-ok";
  if (status === "warn") return "is-warn";
  if (status === "err") return "is-err";
  return "";
}

const MISSING_ITEM_LABELS = {
  contentScript: "F5 필요",
  chatList: "채팅목록",
  chatInput: "입력창",
  sendButton: "전송버튼",
  playerBar: "플레이어바",
  bridge: "브리지",
  ytmusicApp: "YTM앱",
  innertubeConfig: "검색설정",
  handleCommand: "큐제어"
};

function formatMissingItems(missing) {
  return (missing || []).map((k) => MISSING_ITEM_LABELS[k] || k).join(",");
}

function isContentScriptMissing(sideHealth) {
  return sideHealth?.status === "err" && (sideHealth.missing || []).includes("contentScript");
}

function renderHealth(health) {
  currentHealth = health || null;
  const chzzk = health?.chzzk || { status: "no_tab", message: "치지직 탭 미열림" };
  const ytm = health?.ytm || { status: "no_tab", message: "유튜브 뮤직 탭 미열림" };

  el.chzzkHealthBadge.textContent = `CHZZK:${statusToLabel(chzzk.status)}`;
  el.chzzkHealthBadge.className = `badge badge-btn ${statusToBadgeClass(chzzk.status)}`;
  el.chzzkHealthBadge.title = `치지직: ${chzzk.message || "--"}`;

  el.ytmHealthBadge.textContent = `YTM:${statusToLabel(ytm.status)}`;
  el.ytmHealthBadge.className = `badge badge-btn ${statusToBadgeClass(ytm.status)}`;
  el.ytmHealthBadge.title = `YouTube Music: ${ytm.message || "--"}`;

  let summaryText = "탭 대기 중";
  let summaryClass = "health-summary";
  const chzzkDisconnected = isContentScriptMissing(chzzk);
  const ytmDisconnected = isContentScriptMissing(ytm);

  if (chzzkDisconnected && ytmDisconnected) {
    summaryText = "치지직·YTM 탭 F5 새로고침 필요";
    summaryClass = "health-summary is-err";
  } else if (chzzkDisconnected && ytm.status !== "err") {
    summaryText = "치지직 탭 F5 새로고침 필요";
    summaryClass = "health-summary is-err";
  } else if (ytmDisconnected && chzzk.status !== "err") {
    summaryText = "YTM 탭 F5 새로고침 필요";
    summaryClass = "health-summary is-err";
  } else if (chzzk.status === "err" || ytm.status === "err") {
    const parts = [];
    if (chzzk.status === "err") {
      parts.push(`CHZZK(${formatMissingItems(chzzk.missing) || "오류"})`);
    }
    if (ytm.status === "err") {
      parts.push(`YTM(${formatMissingItems(ytm.missing) || "오류"})`);
    }
    summaryText = `점검: ${parts.join(" / ")}`;
    summaryClass = "health-summary is-err";
  } else if (ytm.status === "warn") {
    summaryText = "YTM !노래 가능 · 브리지 일부 미준비";
    summaryClass = "health-summary is-warn";
  } else if (chzzk.status === "ok" && ytm.status === "ok") {
    summaryText = "DOM · 브리지 정상";
  } else if (chzzk.status === "ok" && ytm.status === "idle") {
    summaryText = "CHZZK 정상 · YTM 곡 재생 대기";
  } else if (chzzk.status === "ok") {
    summaryText = "CHZZK 정상 · YTM 탭 확인";
  } else if (ytm.status === "ok" || ytm.status === "idle") {
    summaryText = ytm.status === "ok" ? "YTM 정상 · 치지직 탭 확인" : "YTM 준비됨 · 치지직 탭 확인";
  } else if (chzzk.status === "idle") {
    summaryText = "치지직 방송/채팅창 탭 필요";
  }

  el.healthSummaryText.textContent = summaryText;
  el.healthSummaryText.className = summaryClass;
  el.healthSummaryText.title = `CHZZK: ${chzzk.message}\nYTM: ${ytm.message}`;

  // Tab 03 detailed diagnostics
  el.diagChzzkStatus.textContent = `${statusToLabel(chzzk.status)} · ${chzzk.message || ""}`;
  el.diagChzzkStatus.className = `diag-val ${statusToToneClass(chzzk.status)}`;
  if (chzzk.checks) {
    const c = chzzk.checks;
    el.diagChzzkItems.textContent =
      `list:${c.chatList ? "✓" : "✗"} · msg:${c.chatMessageCount ?? 0} · input:${c.chatInput ? "✓" : "✗"} · send:${c.sendButton ? "✓" : "✗"}`;
  } else {
    el.diagChzzkItems.textContent = chzzk.tabCount
      ? "업데이트·절전으로 연결 끊김 — 치지직 탭 F5 새로고침 후 ↻ 클릭"
      : "열린 치지직 탭 없음";
  }

  el.diagYtmStatus.textContent = `${statusToLabel(ytm.status)} · ${ytm.message || ""}`;
  el.diagYtmStatus.className = `diag-val ${statusToToneClass(ytm.status)}`;
  if (ytm.checks) {
    const y = ytm.checks;
    el.diagYtmItems.textContent =
      `bar:${y.playerBar ? "✓" : "✗"} · app:${y.ytmApp ? "✓" : "✗"} · api:${y.apiKey ? "✓" : "✗"} · queue:${y.handleCommand ? "✓" : "✗"}`;
  } else {
    el.diagYtmItems.textContent = ytm.tabCount
      ? "업데이트·절전으로 연결 끊김 — YTM 탭 F5 새로고침 후 ↻ 클릭"
      : "열린 YouTube Music 탭 없음";
  }
}

function renderRemoteSync(remoteSyncState, manifestVersion = currentManifestVersion) {
  currentRemoteSync = remoteSyncState || {};
  if (manifestVersion) {
    currentManifestVersion = manifestVersion;
    el.versionCaption.textContent = `v${manifestVersion} · streamer dom responder`;
    el.diagVersionTag.textContent = `v${manifestVersion}`;
  }

  const rel = currentRemoteSync.releaseCheck;
  const dismissed = currentRemoteSync.dismissedVersion;
  const showBanner = Boolean(
    rel && rel.hasUpdate && rel.latestVersion && dismissed !== rel.latestVersion
  );

  el.updateBanner.classList.toggle("hidden", !showBanner);
  if (showBanner) {
    el.updateBannerText.textContent = `v${rel.latestVersion} 업데이트 가능 (현재 v${currentManifestVersion})`;
  }

  if (!rel) {
    el.diagReleaseStatus.textContent = `현재 v${currentManifestVersion} (미확인)`;
    el.diagReleaseStatus.className = "diag-val";
  } else if (rel.error && !rel.latestVersion) {
    el.diagReleaseStatus.textContent = `확인 실패 (${rel.error})`;
    el.diagReleaseStatus.className = "diag-val is-warn";
  } else if (rel.hasUpdate) {
    el.diagReleaseStatus.textContent = `v${rel.latestVersion} 업데이트 있음`;
    el.diagReleaseStatus.className = "diag-val is-warn";
  } else {
    const timeLabel = formatTimeShort(rel.checkedAt);
    el.diagReleaseStatus.textContent = `최신 v${rel.latestVersion || currentManifestVersion}${timeLabel ? ` (${timeLabel})` : ""}`;
    el.diagReleaseStatus.className = "diag-val is-ok";
  }

  const selSync = currentRemoteSync.selectorSync;
  if (!selSync) {
    el.diagSelectorSyncStatus.textContent = "기본값 사용 중";
    el.diagSelectorSyncStatus.className = "diag-val";
  } else if (selSync.error) {
    el.diagSelectorSyncStatus.textContent = `실패 (${selSync.error})`;
    el.diagSelectorSyncStatus.className = "diag-val is-warn";
  } else if (selSync.skippedCustom) {
    el.diagSelectorSyncStatus.textContent = selSync.hasRemoteDiff
      ? "사용자 지정 유지 (원격 변경 있음)"
      : "사용자 지정 선택자 사용 중";
    el.diagSelectorSyncStatus.className = "diag-val is-warn";
  } else {
    const timeLabel = formatTimeShort(selSync.checkedAt);
    el.diagSelectorSyncStatus.textContent = `${selSync.changed ? "갱신됨" : "최신 일치"}${timeLabel ? ` (${timeLabel})` : ""}`;
    el.diagSelectorSyncStatus.className = "diag-val is-ok";
  }
}

function collectDraftSettings() {
  const songCommand = sanitizeTrigger(el.songCommandInput.value, "!노래");
  const srCommand = sanitizeTrigger(el.srCommandInput.value, "!신청곡");

  const fallbackSel = defaultSelectors || {};
  const selectors = {
    chatList:
      el.selChatList.value.trim() ||
      fallbackSel.chatList ||
      '[role="log"], [class*="live_chatting_list_wrapper"]',
    chatMessageText:
      el.selChatMessageText.value.trim() ||
      fallbackSel.chatMessageText ||
      '[class*="_chatting_message_"] > span[class*="_text_"], [class*="live_chatting_message_text"]',
    chatInput:
      el.selChatInput.value.trim() ||
      fallbackSel.chatInput ||
      '#aside-chatting [contenteditable="true"], [class*="_input_"][contenteditable="true"], #aside-chatting textarea, textarea[class*="_input_"], textarea[class*="live_chatting_input_input"], textarea[placeholder*="채팅"]',
    sendButton:
      el.selSendButton.value.trim() ||
      fallbackSel.sendButton ||
      '#send_chat_or_donate, button[class*="_send_button_"], button[class*="live_chatting_input_send_button"]'
  };

  return {
    ...currentSettings,
    enabled: el.enabledToggle.checked,
    songCommand,
    cooldownSec: sanitizeInt(el.cooldownInput.value, 5, 1, 300),
    songTemplate: (el.songTemplateInput.value || "🎵 현재 재생 중: {title} - {artist}").trim(),
    songEmptyMessage: (
      el.songEmptyInput.value || "현재 재생 중인 유튜브 뮤직 곡이 없습니다."
    ).trim(),
    replyPrefix: (el.replyPrefixInput.value || "").trim(),
    autoCheckUpdates: el.autoCheckUpdatesInput.checked,
    autoSyncSelectors: el.autoSyncSelectorsInput.checked,
    songRequest: {
      enabled: el.srEnabledInput.checked,
      command: srCommand,
      maxQueueSize: sanitizeInt(el.srMaxQueueInput.value, 20, 1, 50),
      maxDurationMin: sanitizeInt(el.srMaxDurInput.value, 10, 0, 60),
      preventDuplicates: el.srDupInput.checked
    },
    selectors
  };
}

async function sendToActiveChzzkTab(commandText, settingsOverride) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let isChzzkTab = false;
  if (tab?.url) {
    try {
      const host = new URL(tab.url).hostname;
      isChzzkTab = host === "chzzk.naver.com" || host === "studio.chzzk.naver.com";
    } catch {
      isChzzkTab = false;
    }
  }

  if (!tab || !tab.id || !isChzzkTab) {
    showToast("치지직 채팅창 탭을 활성화한 상태에서 눌러 주세요.", "err");
    return;
  }

  chrome.runtime.sendMessage(
    { type: "PREVIEW_COMMAND", text: commandText, settingsOverride },
    (preview) => {
      if (chrome.runtime.lastError || !preview?.matched || !preview.reply) {
        showToast("메시지 생성에 실패했습니다.", "err");
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: "TEST_SEND_CHAT", text: preview.reply }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) {
          showToast("전송 실패: 치지직 채팅창을 새로고침 후 다시 시도해 주세요.", "err");
        } else {
          showToast(`전송됨: ${commandText}`);
        }
      });
    }
  );
}

function renderCommands() {
  if (!currentSettings) return;
  el.commandList.innerHTML = "";
  const commands = currentSettings.commands || {};
  const allEntries = Object.entries(commands);
  el.cmdCount.textContent = `(${allEntries.length})`;
  el.builtinSongLabel.textContent = currentSettings.songCommand || "!노래";
  el.builtinRequestLabel.textContent = currentSettings.songRequest?.enabled
    ? currentSettings.songRequest.command || "!신청곡"
    : `${currentSettings.songRequest?.command || "!신청곡"}(off)`;

  const query = el.cmdFilterInput.value.trim().toLowerCase();
  const entries = query
    ? allEntries.filter(([k, raw]) => {
        const entry = normalizeEntry(raw);
        return k.toLowerCase().includes(query) || entry.reply.toLowerCase().includes(query);
      })
    : allEntries;

  if (entries.length === 0) {
    const empty = document.createElement("li");
    empty.className = "hint";
    empty.textContent = query
      ? `"${query}"와 일치하는 명령어가 없습니다.`
      : "등록된 커스텀 명령어가 없습니다.";
    el.commandList.appendChild(empty);
    return;
  }

  for (const [key, raw] of entries) {
    const entry = normalizeEntry(raw);

    const li = document.createElement("li");
    li.className = `command-item${entry.enabled ? "" : " is-disabled"}`;

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = `cmd-toggle-btn${entry.enabled ? "" : " off"}`;
    toggleBtn.title = entry.enabled ? "명령어 끄기" : "명령어 켜기";
    toggleBtn.textContent = entry.enabled ? "●" : "○";
    toggleBtn.addEventListener("click", async () => {
      if (!currentSettings) return;
      currentSettings.commands[key] = { ...entry, enabled: !entry.enabled };
      await saveSettings(`${key} ${!entry.enabled ? "활성화" : "비활성화"}`);
      renderCommands();
    });

    const span = document.createElement("span");
    span.className = "command-text";
    span.title = `${key} -> ${entry.reply}`;

    const keySpan = document.createElement("span");
    keySpan.className = "command-key";
    keySpan.textContent = key;

    const valSpan = document.createElement("span");
    valSpan.className = "command-val";
    valSpan.textContent = entry.reply;

    span.appendChild(keySpan);
    span.appendChild(valSpan);

    const actions = document.createElement("div");
    actions.className = "command-actions";

    const testBtn = document.createElement("button");
    testBtn.className = "btn-mini";
    testBtn.type = "button";
    testBtn.textContent = "test";
    testBtn.title = `${key} 테스트 전송`;
    testBtn.addEventListener("click", () => {
      sendToActiveChzzkTab(key, collectDraftSettings());
    });

    const editBtn = document.createElement("button");
    editBtn.className = "btn-mini";
    editBtn.type = "button";
    editBtn.textContent = "edit";
    editBtn.title = `${key} 수정`;
    editBtn.addEventListener("click", () => {
      setEditMode(key);
      el.newCmdVal.focus();
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn-mini btn-delete";
    delBtn.type = "button";
    delBtn.textContent = "del";
    delBtn.title = `${key} 삭제`;
    delBtn.addEventListener("click", async () => {
      if (!currentSettings) return;
      delete currentSettings.commands[key];
      if (editingCommandKey === key) setEditMode(null);
      await saveSettings(`${key} 삭제됨`);
      renderCommands();
    });

    actions.appendChild(testBtn);
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    li.appendChild(toggleBtn);
    li.appendChild(span);
    li.appendChild(actions);
    el.commandList.appendChild(li);
  }
}

function renderSongQueue(queueState) {
  currentQueueState = queueState || { dispatched: null, waiting: [] };
  const ordered = [];
  if (currentQueueState.dispatched) {
    ordered.push({ ...currentQueueState.dispatched, isNext: true });
  }
  for (const item of currentQueueState.waiting || []) {
    ordered.push({ ...item, isNext: false });
  }

  el.queueCount.textContent = `(${ordered.length})`;
  el.queueTabCount.textContent = ordered.length > 0 ? `(${ordered.length})` : "";
  const maxQ = currentSettings?.songRequest?.maxQueueSize ?? 20;
  const maxDur = currentSettings?.songRequest?.maxDurationMin ?? 10;
  el.queuePolicyFoot.textContent = `FIFO · 곡명 검색 전용 · 최대 ${maxQ}곡 · ${
    maxDur > 0 ? `${maxDur}분 이하` : "길이 무제한"
  }`;

  el.songQueueList.innerHTML = "";
  if (ordered.length === 0) {
    const empty = document.createElement("li");
    empty.className = "hint";
    empty.textContent = "대기 중인 신청곡이 없습니다. (!신청곡 곡명)";
    el.songQueueList.appendChild(empty);
    return;
  }

  ordered.forEach((item, idx) => {
    const li = document.createElement("li");
    li.className = `command-item${item.isNext ? " is-next" : ""}`;

    const pos = document.createElement("span");
    pos.className = `queue-pos${item.isNext ? " is-next" : ""}`;
    pos.textContent = item.isNext ? "NEXT" : `#${idx + 1}`;
    pos.title = item.isNext ? "YouTube Music 다음 곡으로 예약됨" : "FIFO 대기열 순서";

    const info = document.createElement("div");
    info.className = "queue-info";

    const titleLine = document.createElement("span");
    titleLine.className = "queue-title-line";
    titleLine.textContent = item.artist ? `${item.title} — ${item.artist}` : item.title;
    titleLine.title = titleLine.textContent;

    const metaLine = document.createElement("span");
    metaLine.className = "queue-meta";
    const dur = item.durationText || "--:--";
    const req = item.requestedBy || "시청자";
    metaLine.textContent = `${dur} · req: ${req}`;

    info.appendChild(titleLine);
    info.appendChild(metaLine);

    const actions = document.createElement("div");
    actions.className = "command-actions";

    const playBtn = document.createElement("button");
    playBtn.className = "btn-mini";
    playBtn.type = "button";
    playBtn.textContent = "play";
    playBtn.title = "지금 바로 재생";
    playBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "QUEUE_PLAY_ITEM", id: item.id }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) {
          showToast("즉시 재생에 실패했습니다.", "err");
          return;
        }
        renderSongQueue(res.songQueueState);
        showToast(`재생 시작: ${item.title}`);
      });
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn-mini btn-delete";
    delBtn.type = "button";
    delBtn.textContent = "del";
    delBtn.title = "대기열에서 제거";
    delBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "QUEUE_REMOVE_ITEM", id: item.id }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) {
          showToast("삭제에 실패했습니다.", "err");
          return;
        }
        renderSongQueue(res.songQueueState);
        showToast(`제거됨: ${item.title}`);
      });
    });

    actions.appendChild(playBtn);
    actions.appendChild(delBtn);

    li.appendChild(pos);
    li.appendChild(info);
    li.appendChild(actions);
    el.songQueueList.appendChild(li);
  });
}

function hydrateSettingsInputs(settings) {
  if (!settings) return;
  updateEnabledBadge(settings.enabled);
  el.songCommandInput.value = settings.songCommand || "!노래";
  el.cooldownInput.value = settings.cooldownSec ?? 5;
  el.songTemplateInput.value =
    settings.songTemplate || "🎵 현재 재생 중: {title} - {artist}";
  el.songEmptyInput.value =
    settings.songEmptyMessage || "현재 재생 중인 유튜브 뮤직 곡이 없습니다.";
  el.replyPrefixInput.value = settings.replyPrefix || "";

  const sr = settings.songRequest || {};
  el.srEnabledInput.checked = sr.enabled !== false;
  el.srCommandInput.value = sr.command || "!신청곡";
  el.srMaxQueueInput.value = sr.maxQueueSize ?? 20;
  el.srMaxDurInput.value = sr.maxDurationMin ?? 10;
  el.srDupInput.checked = sr.preventDuplicates !== false;

  el.autoCheckUpdatesInput.checked = settings.autoCheckUpdates !== false;
  el.autoSyncSelectorsInput.checked = settings.autoSyncSelectors !== false;

  el.selChatList.value = settings.selectors?.chatList || "";
  el.selChatMessageText.value = settings.selectors?.chatMessageText || "";
  el.selChatInput.value = settings.selectors?.chatInput || "";
  el.selSendButton.value = settings.selectors?.sendButton || "";
  el.builtinSongLabel.textContent = settings.songCommand || "!노래";
  el.builtinRequestLabel.textContent =
    sr.enabled !== false ? sr.command || "!신청곡" : `${sr.command || "!신청곡"}(off)`;
}

async function saveSettings(toastMessage = "설정을 저장했습니다.") {
  if (!currentSettings) return;
  currentSettings = collectDraftSettings();
  hydrateSettingsInputs(currentSettings);

  await chrome.storage.local.set({ settings: currentSettings });
  renderSongQueue(currentQueueState);
  showToast(toastMessage);
}

// Tab switching
for (const tabBtn of el.tabs) {
  tabBtn.addEventListener("click", () => {
    switchTab(tabBtn.dataset.tab);
  });
}

function triggerHealthRecheck(tryHeal = false) {
  el.recheckHealthBtn.disabled = true;
  el.runHealthTabBtn.disabled = true;
  chrome.runtime.sendMessage({ type: "RUN_HEALTH_CHECK", tryHeal }, (res) => {
    el.recheckHealthBtn.disabled = false;
    el.runHealthTabBtn.disabled = false;
    if (chrome.runtime.lastError || !res?.ok) {
      showToast("DOM 점검에 실패했습니다.", "err");
      return;
    }
    renderHealth(res.health);
    if (res.remoteSyncState) renderRemoteSync(res.remoteSyncState);
    if (res.healResult?.changed) {
      showToast("원격 선택자를 자동 동기화했습니다.");
    } else {
      showToast("DOM/브리지 점검 완료");
    }
  });
}

function triggerRemoteSelectorSync() {
  el.syncSelectorsBtn.disabled = true;
  el.syncRemoteTabBtn.disabled = true;
  chrome.runtime.sendMessage({ type: "SYNC_REMOTE_SELECTORS", overwriteCustom: true }, (res) => {
    el.syncSelectorsBtn.disabled = false;
    el.syncRemoteTabBtn.disabled = false;
    if (chrome.runtime.lastError || !res) {
      showToast("원격 선택자 동기화에 실패했습니다.", "err");
      return;
    }
    if (res.remoteSyncState) renderRemoteSync(res.remoteSyncState);
    if (res.health) renderHealth(res.health);
    if (!res.ok) {
      showToast(`동기화 실패: ${res.error || "네트워크 오류"}`, "err");
      return;
    }
    if (res.selectors && currentSettings) {
      currentSettings = { ...currentSettings, selectors: res.selectors };
      hydrateSettingsInputs(currentSettings);
    }
    showToast(res.changed ? "최신 selectors.json 적용 완료" : "이미 최신 선택자입니다.");
  });
}

function triggerUpdateCheck() {
  el.checkUpdateTabBtn.disabled = true;
  chrome.runtime.sendMessage({ type: "CHECK_GITHUB_UPDATE" }, (res) => {
    el.checkUpdateTabBtn.disabled = false;
    if (chrome.runtime.lastError || !res) {
      showToast("업데이트 확인에 실패했습니다.", "err");
      return;
    }
    if (res.remoteSyncState) {
      renderRemoteSync(res.remoteSyncState);
    } else if (res.releaseCheck) {
      renderRemoteSync({ ...(currentRemoteSync || {}), releaseCheck: res.releaseCheck });
    }
    if (!res.ok) {
      showToast(`릴리스 확인 실패 (${res.releaseCheck?.error || "오류"})`, "err");
      return;
    }
    if (res.releaseCheck?.hasUpdate) {
      showToast(`새 버전 v${res.releaseCheck.latestVersion} 확인됨`);
    } else {
      showToast("현재 최신 버전입니다.");
    }
  });
}

// Variable chip insertion at cursor
document.querySelectorAll(".var-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const input = document.getElementById(chip.dataset.target);
    const token = chip.dataset.var;
    if (!input || !token) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    input.focus();
    const pos = start + token.length;
    input.setSelectionRange(pos, pos);
    if (input === el.newCmdVal) updateCharCount();
  });
});

el.newCmdVal.addEventListener("input", updateCharCount);
el.cmdFilterInput.addEventListener("input", renderCommands);
el.cancelEditBtn.addEventListener("click", () => setEditMode(null));

el.addCmdBtn.addEventListener("click", async () => {
  if (!currentSettings) return;
  let key = el.newCmdKey.value.trim();
  const val = el.newCmdVal.value.trim();

  if (!key || !val) {
    showToast("명령어와 응답 내용을 모두 입력해 주세요.", "err");
    return;
  }
  if (/\s/.test(key)) {
    showToast("명령어 이름에는 공백을 넣을 수 없습니다.", "err");
    el.newCmdKey.focus();
    return;
  }
  if (!key.startsWith("!")) {
    key = `!${key}`;
  }
  if (key === "!") {
    showToast("올바른 명령어 이름을 입력해 주세요.", "err");
    el.newCmdKey.focus();
    return;
  }

  const activeSongCmd = sanitizeTrigger(el.songCommandInput.value, currentSettings.songCommand || "!노래");
  if (key === activeSongCmd) {
    showToast(`${key}는 노래 명령어와 겹칩니다. settings 탭에서 변경하세요.`, "err");
    return;
  }

  const srActive = el.srEnabledInput.checked;
  const srCmd = sanitizeTrigger(el.srCommandInput.value, currentSettings.songRequest?.command || "!신청곡");
  if (srActive && key === srCmd) {
    showToast(`${key}는 신청곡 명령어와 겹칩니다. settings 탭에서 변경하세요.`, "err");
    return;
  }

  if (!currentSettings.commands) {
    currentSettings.commands = {};
  }

  const wasEditing = editingCommandKey;
  const prevEnabled = wasEditing
    ? normalizeEntry(currentSettings.commands[wasEditing]).enabled
    : true;

  if (wasEditing && wasEditing !== key) {
    delete currentSettings.commands[wasEditing];
  }

  currentSettings.commands[key] = { reply: val, enabled: prevEnabled };
  setEditMode(null);
  await saveSettings(wasEditing ? `${key} 수정 완료` : `${key} 추가 완료`);
  renderCommands();
});

function submitManualRequest() {
  const query = el.manualRequestInput.value.trim();
  if (!query) {
    showToast("신청할 곡 제목을 입력해 주세요.", "err");
    return;
  }
  el.manualRequestBtn.disabled = true;
  chrome.runtime.sendMessage({ type: "QUEUE_ADD_MANUAL", query }, (res) => {
    el.manualRequestBtn.disabled = false;
    if (chrome.runtime.lastError || !res) {
      showToast("신청곡 처리에 실패했습니다.", "err");
      return;
    }
    if (!res.ok) {
      showToast(res.message || "신청곡 추가 실패", "err");
      return;
    }
    el.manualRequestInput.value = "";
    const nextQueue = res.songQueueState || res.queueState;
    if (nextQueue) renderSongQueue(nextQueue);
    showToast(res.message || "신청곡을 추가했습니다.");
  });
}

el.manualRequestBtn.addEventListener("click", submitManualRequest);
el.manualRequestInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    submitManualRequest();
  }
});

el.clearQueueBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "QUEUE_CLEAR" }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      showToast("대기열 초기화에 실패했습니다.", "err");
      return;
    }
    renderSongQueue(res.songQueueState);
    showToast("신청곡 대기열을 비웠습니다.");
  });
});

el.saveBtn.addEventListener("click", () => saveSettings("설정을 저장했습니다."));
el.enabledToggle.addEventListener("change", () => {
  updateEnabledBadge(el.enabledToggle.checked);
  saveSettings(el.enabledToggle.checked ? "봇 활성화됨" : "봇 일시정지됨");
});
el.autoCheckUpdatesInput.addEventListener("change", () => {
  saveSettings(
    el.autoCheckUpdatesInput.checked ? "업데이트 자동 확인 켜짐" : "업데이트 자동 확인 꺼짐"
  );
});
el.autoSyncSelectorsInput.addEventListener("change", () => {
  saveSettings(
    el.autoSyncSelectorsInput.checked ? "선택자 자동 동기화 켜짐" : "선택자 자동 동기화 꺼짐"
  );
});

el.resetSelectorsBtn.addEventListener("click", async () => {
  if (!defaultSelectors) return;
  el.selChatList.value = defaultSelectors.chatList;
  el.selChatMessageText.value = defaultSelectors.chatMessageText;
  el.selChatInput.value = defaultSelectors.chatInput;
  el.selSendButton.value = defaultSelectors.sendButton;
  await saveSettings("DOM 선택자를 기본값으로 복원했습니다.");
});

el.chzzkHealthBadge.addEventListener("click", () => switchTab("settings"));
el.ytmHealthBadge.addEventListener("click", () => switchTab("settings"));
el.recheckHealthBtn.addEventListener("click", () => triggerHealthRecheck(true));
el.runHealthTabBtn.addEventListener("click", () => triggerHealthRecheck(true));
el.syncSelectorsBtn.addEventListener("click", triggerRemoteSelectorSync);
el.syncRemoteTabBtn.addEventListener("click", triggerRemoteSelectorSync);
el.checkUpdateTabBtn.addEventListener("click", triggerUpdateCheck);

el.openReleaseBtn.addEventListener("click", () => {
  const rel = currentRemoteSync?.releaseCheck;
  const targetUrl = rel?.releaseUrl || rel?.downloadUrl || "https://github.com/azestkingscrown/ytm-chzzk/releases";
  if (typeof chrome.tabs?.create === "function") {
    chrome.tabs.create({ url: targetUrl });
  } else {
    window.open(targetUrl, "_blank", "noopener");
  }
});

el.dismissUpdateBtn.addEventListener("click", () => {
  const version = currentRemoteSync?.releaseCheck?.latestVersion || "";
  el.updateBanner.classList.add("hidden");
  chrome.runtime.sendMessage({ type: "DISMISS_UPDATE_BANNER", version }, (res) => {
    if (!chrome.runtime.lastError && res?.remoteSyncState) {
      renderRemoteSync(res.remoteSyncState);
    }
  });
});

el.testSongBtn.addEventListener("click", () => {
  const draft = collectDraftSettings();
  sendToActiveChzzkTab(draft.songCommand, draft);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.nowPlaying) {
    renderNowPlaying(changes.nowPlaying.newValue || null);
  }
  if (changes.songQueueState) {
    renderSongQueue(changes.songQueueState.newValue || { dispatched: null, waiting: [] });
  }
  if (changes.remoteSyncState) {
    renderRemoteSync(changes.remoteSyncState.newValue || null);
  }
  if (changes.settings?.newValue) {
    const nextSettings = changes.settings.newValue;
    const prevSettings = changes.settings.oldValue;
    const selectorsOnlyChanged =
      prevSettings &&
      JSON.stringify({ ...prevSettings, selectors: null }) ===
        JSON.stringify({ ...nextSettings, selectors: null });

    currentSettings = nextSettings;
    if (selectorsOnlyChanged) {
      el.selChatList.value = nextSettings.selectors?.chatList || "";
      el.selChatMessageText.value = nextSettings.selectors?.chatMessageText || "";
      el.selChatInput.value = nextSettings.selectors?.chatInput || "";
      el.selSendButton.value = nextSettings.selectors?.sendButton || "";
    } else {
      hydrateSettingsInputs(currentSettings);
      renderCommands();
    }
  }
});

chrome.runtime.sendMessage({ type: "GET_STATE" }, (res) => {
  if (chrome.runtime.lastError || !res || !res.settings) {
    showToast("상태를 불러오지 못했습니다.", "err");
    return;
  }
  currentSettings = res.settings;
  defaultSelectors = res.defaultSelectors || res.settings.selectors;

  hydrateSettingsInputs(currentSettings);
  renderNowPlaying(res.nowPlaying);
  renderCommands();
  renderSongQueue(res.songQueueState);
  renderHealth(res.health);
  renderRemoteSync(res.remoteSyncState, res.manifestVersion);
  updateCharCount();
});
