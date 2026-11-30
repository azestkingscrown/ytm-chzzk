const NOW_PLAYING_TTL_MS = 1000 * 60 * 15;

let currentSettings = null;
let currentNowPlaying = null;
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
    settings: document.getElementById("tab-settings")
  },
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
  songCommandInput: document.getElementById("songCommandInput"),
  cooldownInput: document.getElementById("cooldownInput"),
  songTemplateInput: document.getElementById("songTemplateInput"),
  songEmptyInput: document.getElementById("songEmptyInput"),
  replyPrefixInput: document.getElementById("replyPrefixInput"),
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

function sanitizeCooldown(raw) {
  if (raw === "" || raw === null || raw === undefined) return 5;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, Math.min(300, Math.round(n)));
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
  let songCommand = (el.songCommandInput.value || "!노래").trim();
  if (!songCommand || songCommand === "!" || /\s/.test(songCommand)) {
    songCommand = "!노래";
  } else if (!songCommand.startsWith("!")) {
    songCommand = `!${songCommand}`;
  }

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
    cooldownSec: sanitizeCooldown(el.cooldownInput.value),
    songTemplate: (el.songTemplateInput.value || "🎵 현재 재생 중: {title} - {artist}").trim(),
    songEmptyMessage: (
      el.songEmptyInput.value || "현재 재생 중인 유튜브 뮤직 곡이 없습니다."
    ).trim(),
    replyPrefix: (el.replyPrefixInput.value || "").trim(),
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

async function saveSettings(toastMessage = "설정을 저장했습니다.") {
  if (!currentSettings) return;
  currentSettings = collectDraftSettings();

  // 정제된 값을 UI 입력란에도 반영
  el.songCommandInput.value = currentSettings.songCommand;
  el.cooldownInput.value = currentSettings.cooldownSec;
  el.selChatList.value = currentSettings.selectors.chatList;
  el.selChatMessageText.value = currentSettings.selectors.chatMessageText;
  el.selChatInput.value = currentSettings.selectors.chatInput;
  el.selSendButton.value = currentSettings.selectors.sendButton;
  el.builtinSongLabel.textContent = currentSettings.songCommand;

  await chrome.storage.local.set({ settings: currentSettings });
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

  const activeSongCmd = (el.songCommandInput.value || currentSettings.songCommand || "!노래").trim();
  if (key === activeSongCmd) {
    showToast(`${key}는 노래 명령어와 겹칩니다. settings 탭에서 변경하세요.`, "err");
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
  if (area === "local" && changes.nowPlaying) {
    renderNowPlaying(changes.nowPlaying.newValue || null);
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

  el.selChatList.value = currentSettings.selectors?.chatList || "";
  el.selChatMessageText.value = currentSettings.selectors?.chatMessageText || "";
  el.selChatInput.value = currentSettings.selectors?.chatInput || "";
  el.selSendButton.value = currentSettings.selectors?.sendButton || "";

  renderNowPlaying(res.nowPlaying);
  renderCommands();
  updateCharCount();
});
