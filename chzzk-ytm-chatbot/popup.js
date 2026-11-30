const NOW_PLAYING_TTL_MS = 1000 * 60 * 15;

let currentSettings = null;
let currentNowPlaying = null;
let currentQueueState = { dispatched: null, waiting: [] };
let defaultSelectors = null;
let editingCommandKey = null;
let toastTimer = null;

const el = {
  enabledToggle: document.getElementById("enabledToggle"),
  enabledLabel: document.getElementById("enabledLabel"),
  ytmBadge: document.getElementById("ytmBadge"),
  nowPlayingText: document.getElementById("nowPlayingText"),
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
  resetSelectorsBtn: document.getElementById("resetSelectorsBtn"),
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

async function saveSettings(toastMessage = "설정을 저장했습니다.") {
  if (!currentSettings) return;
  currentSettings = collectDraftSettings();

  // 정제된 값을 UI 입력란에도 반영
  el.songCommandInput.value = currentSettings.songCommand;
  el.cooldownInput.value = currentSettings.cooldownSec;
  el.srEnabledInput.checked = currentSettings.songRequest.enabled;
  el.srCommandInput.value = currentSettings.songRequest.command;
  el.srMaxQueueInput.value = currentSettings.songRequest.maxQueueSize;
  el.srMaxDurInput.value = currentSettings.songRequest.maxDurationMin;
  el.srDupInput.checked = currentSettings.songRequest.preventDuplicates;
  el.selChatList.value = currentSettings.selectors.chatList;
  el.selChatMessageText.value = currentSettings.selectors.chatMessageText;
  el.selChatInput.value = currentSettings.selectors.chatInput;
  el.selSendButton.value = currentSettings.selectors.sendButton;
  el.builtinSongLabel.textContent = currentSettings.songCommand;
  el.builtinRequestLabel.textContent = currentSettings.songRequest.enabled
    ? currentSettings.songRequest.command
    : `${currentSettings.songRequest.command}(off)`;

  await chrome.storage.local.set({ settings: currentSettings });
  renderSongQueue(currentQueueState);
  showToast(toastMessage);
}

// Tab switching
for (const tabBtn of el.tabs) {
  tabBtn.addEventListener("click", () => {
    const target = tabBtn.dataset.tab;
    for (const b of el.tabs) {
      const active = b.dataset.tab === target;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    }
    for (const [name, panel] of Object.entries(el.panels)) {
      panel.classList.toggle("active", name === target);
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
    if (res.songQueueState) renderSongQueue(res.songQueueState);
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

el.resetSelectorsBtn.addEventListener("click", async () => {
  if (!defaultSelectors) return;
  el.selChatList.value = defaultSelectors.chatList;
  el.selChatMessageText.value = defaultSelectors.chatMessageText;
  el.selChatInput.value = defaultSelectors.chatInput;
  el.selSendButton.value = defaultSelectors.sendButton;
  await saveSettings("DOM 선택자를 기본값으로 복원했습니다.");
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
});

chrome.runtime.sendMessage({ type: "GET_STATE" }, (res) => {
  if (chrome.runtime.lastError || !res || !res.settings) {
    showToast("상태를 불러오지 못했습니다.", "err");
    return;
  }
  currentSettings = res.settings;
  defaultSelectors = res.defaultSelectors || res.settings.selectors;

  updateEnabledBadge(currentSettings.enabled);
  el.songCommandInput.value = currentSettings.songCommand || "!노래";
  el.cooldownInput.value = currentSettings.cooldownSec ?? 5;
  el.songTemplateInput.value =
    currentSettings.songTemplate || "🎵 현재 재생 중: {title} - {artist}";
  el.songEmptyInput.value =
    currentSettings.songEmptyMessage || "현재 재생 중인 유튜브 뮤직 곡이 없습니다.";
  el.replyPrefixInput.value = currentSettings.replyPrefix || "";

  const sr = currentSettings.songRequest || {};
  el.srEnabledInput.checked = sr.enabled !== false;
  el.srCommandInput.value = sr.command || "!신청곡";
  el.srMaxQueueInput.value = sr.maxQueueSize ?? 20;
  el.srMaxDurInput.value = sr.maxDurationMin ?? 10;
  el.srDupInput.checked = sr.preventDuplicates !== false;

  el.selChatList.value = currentSettings.selectors?.chatList || "";
  el.selChatMessageText.value = currentSettings.selectors?.chatMessageText || "";
  el.selChatInput.value = currentSettings.selectors?.chatInput || "";
  el.selSendButton.value = currentSettings.selectors?.sendButton || "";

  renderNowPlaying(res.nowPlaying);
  renderCommands();
  renderSongQueue(res.songQueueState);
  updateCharCount();
});
