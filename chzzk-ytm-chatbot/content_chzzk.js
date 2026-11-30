(() => {
  const LOG_PREFIX = "[CHZZK-YTM-Bot]";
  const DEFAULT_SELECTORS = {
    chatList: '[role="log"], [class*="live_chatting_list_wrapper"]',
    chatMessageText:
      '[class*="_chatting_message_"] > span[class*="_text_"], [class*="live_chatting_message_text"]',
    chatInput:
      '#aside-chatting [contenteditable="true"], [class*="_input_"][contenteditable="true"], #aside-chatting textarea, textarea[class*="_input_"], textarea[class*="live_chatting_input_input"], textarea[placeholder*="채팅"]',
    sendButton:
      '#send_chat_or_donate, button[class*="_send_button_"], button[class*="live_chatting_input_send_button"]'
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

  const processedNodes = new WeakSet();
  const recentBotReplies = []; // { text, at }
  const commandCooldowns = new Map(); // command -> timestamp
  let lastGlobalSendAt = 0;
  let chatObserver = null;
  let observedContainer = null;
  let observerPollTimer = null;
  let sendChain = Promise.resolve();
  let stopped = false;
  let cachedSelectors = { ...DEFAULT_SELECTORS };

  function isValidSelector(sel) {
    if (!sel || typeof sel !== "string") return false;
    try {
      document.createDocumentFragment().querySelector(sel);
      return true;
    } catch {
      return false;
    }
  }

  function applySelectors(rawSelectors) {
    const next = { ...DEFAULT_SELECTORS };
    if (rawSelectors && typeof rawSelectors === "object") {
      for (const [key, fallback] of Object.entries(DEFAULT_SELECTORS)) {
        const candidate = String(rawSelectors[key] || "").trim();
        if (!candidate || LEGACY_DEFAULT_SELECTORS[key].includes(candidate)) {
          next[key] = fallback;
          continue;
        }
        // input/button은 쉼표로 구분된 다중 선택자를 허용하되 각 항목이 유효한지 확인
        if (key === "chatInput" || key === "sendButton") {
          const validParts = candidate
            .split(",")
            .map((s) => s.trim())
            .filter((s) => isValidSelector(s));
          next[key] = validParts.length > 0 ? validParts.join(", ") : fallback;
        } else {
          next[key] = isValidSelector(candidate) ? candidate : fallback;
        }
      }
    }
    cachedSelectors = next;
  }

  function safeQuerySelector(root, sel) {
    if (!root || !sel) return null;
    try {
      return root.querySelector(sel);
    } catch {
      return null;
    }
  }

  function safeQuerySelectorAll(root, sel) {
    if (!root || !sel) return [];
    try {
      return Array.from(root.querySelectorAll(sel));
    } catch {
      return [];
    }
  }

  function safeMatches(el, sel) {
    if (!(el instanceof HTMLElement) || !sel) return false;
    try {
      return el.matches(sel);
    } catch {
      return false;
    }
  }

  async function loadSelectors() {
    try {
      const res = await chrome.storage.local.get("settings");
      if (res.settings?.selectors) {
        applySelectors(res.settings.selectors);
      }
    } catch {
      // ignore
    }
  }

  function cleanup() {
    stopped = true;
    if (chatObserver) chatObserver.disconnect();
    if (observerPollTimer) clearInterval(observerPollTimer);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings?.newValue?.selectors) {
      applySelectors(changes.settings.newValue.selectors);
      attachChatObserver();
    }
  });

  function pruneRecentReplies() {
    const cutoff = Date.now() - 15000;
    while (recentBotReplies.length > 0 && recentBotReplies[0].at < cutoff) {
      recentBotReplies.shift();
    }
  }

  function isOwnRecentReply(text) {
    pruneRecentReplies();
    const normalized = text.replace(/\s+/g, " ").trim();
    return recentBotReplies.some((entry) => entry.text === normalized);
  }

  function findChatInput() {
    const candidates = cachedSelectors.chatInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sel of candidates) {
      const el = safeQuerySelector(document, sel);
      if (el) return el;
    }
    return (
      safeQuerySelector(document, 'pre[contenteditable="true"]') ||
      safeQuerySelector(document, 'div[contenteditable="true"][role="textbox"]') ||
      safeQuerySelector(document, 'div[contenteditable="true"][class*="chat"]') ||
      safeQuerySelector(document, 'textarea[placeholder*="채팅"]')
    );
  }

  function findSendButton(inputEl) {
    const scope = inputEl?.closest('#aside-chatting, aside, [class*="_area_"], form') || document;
    const candidates = cachedSelectors.sendButton
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sel of candidates) {
      const scopedEl = safeQuerySelector(scope, sel);
      if (scopedEl) return scopedEl;
      const docEl = safeQuerySelector(document, sel);
      if (docEl) return docEl;
    }
    if (scope !== document) {
      return safeQuerySelector(scope, '#send_chat_or_donate, button[class*="_send_button_"], button[type="submit"]');
    }
    return null;
  }

  function setReactInputValue(el, value) {
    if (el.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value"
      )?.set;
      if (setter) {
        setter.call(el, value);
      } else {
        el.value = value;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    if (el.tagName === "INPUT") {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      if (setter) {
        setter.call(el, value);
      } else {
        el.value = value;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }

    if (el.isContentEditable) {
      el.focus();
      el.textContent = value;
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: value
        })
      );
      return true;
    }

    return false;
  }

  function submitChatInput(activeInput) {
    const sendBtn = findSendButton(activeInput);
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
      return;
    }
    const keyOpts = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    };
    activeInput.dispatchEvent(new KeyboardEvent("keypress", keyOpts));
    activeInput.dispatchEvent(new KeyboardEvent("keydown", keyOpts));
  }

  function waitForEditableInput(initialInput, maxWaitMs = 120) {
    if (initialInput.isContentEditable) {
      return Promise.resolve(initialInput);
    }
    const container = initialInput.parentElement;
    if (!container) {
      return new Promise((resolve) => setTimeout(() => resolve(findChatInput() || initialInput), 80));
    }

    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const obs = new MutationObserver(() => {
        check();
      });

      const done = (el) => {
        if (settled) return;
        settled = true;
        obs.disconnect();
        if (timer) clearTimeout(timer);
        resolve(el);
      };

      const check = () => {
        const current = findChatInput();
        if (current && current.isContentEditable) {
          done(current);
          return true;
        }
        return false;
      };

      obs.observe(container, { childList: true, subtree: true });
      if (check()) return;

      timer = setTimeout(() => {
        done(findChatInput() || initialInput);
      }, maxWaitMs);
    });
  }

  function readInputText(el) {
    if (!el) return "";
    return String(el.isContentEditable ? el.textContent : el.value || "").trim();
  }

  /**
   * Serialize DOM writes and submit clicks so concurrent sends never overwrite each other.
   */
  function enqueueChatSend(text, { respectTyping = true } = {}) {
    const inputEl = findChatInput();
    if (!inputEl) {
      console.warn(LOG_PREFIX, "채팅 입력창을 찾지 못했습니다. 고급 설정에서 선택자를 확인해 주세요.");
      return false;
    }

    const normalized = String(text || "").replace(/\s+/g, " ").trim();
    if (!normalized) return false;

    sendChain = sendChain
      .then(async () => {
        let initialInput = findChatInput();
        if (!initialInput) return;

        // 스트리머가 직접 채팅을 입력 중이면 덮어쓰지 않고 잠시 대기 후 건너뜀
        if (respectTyping && readInputText(initialInput)) {
          await new Promise((r) => setTimeout(r, 1500));
          initialInput = findChatInput();
          if (!initialInput || readInputText(initialInput)) {
            console.info(LOG_PREFIX, "채팅 입력 중이라 자동 응답을 건너뛰었습니다.");
            return;
          }
        }

        recentBotReplies.push({ text: normalized, at: Date.now() });

        initialInput.focus();
        if (!initialInput.isContentEditable) {
          initialInput.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        }

        // 치지직 로그인 채팅창은 focus 시 dummy textarea를 <pre contenteditable>로 즉시/50ms 내 교체함
        const activeInput = await waitForEditableInput(initialInput, 120);
        activeInput.focus();
        setReactInputValue(activeInput, normalized);

        await new Promise((resolve) => {
          setTimeout(() => {
            submitChatInput(activeInput);
            setTimeout(resolve, 80);
          }, 40);
        });
      })
      .catch(() => {});

    return true;
  }

  function extractRequesterName(msgEl) {
    const row = msgEl?.closest(
      '[class*="_chatting_message_"], [class*="live_chatting_message_chatting_message"]'
    );
    const nickEl = row?.querySelector(
      '[class*="_nickname_"] [class*="_text_"], [class*="_nickname_"], [class*="live_chatting_username_nickname"]'
    );
    return (nickEl?.textContent || "").trim();
  }

  function handleMessageElement(msgEl) {
    if (stopped || !(msgEl instanceof HTMLElement)) return;
    if (processedNodes.has(msgEl)) return;

    const text = (msgEl.textContent || "").trim();
    // 텍스트가 아직 비어 있으면(지연 텍스트 노드 삽입) 처리 완료로 마킹하지 않고 대기
    if (!text) return;

    processedNodes.add(msgEl);
    if (!text.startsWith("!")) return;
    if (isOwnRecentReply(text)) return;

    const now = Date.now();
    if (now - lastGlobalSendAt < 1500) return;

    if (!chrome.runtime?.id) {
      cleanup();
      return;
    }

    const requester = extractRequesterName(msgEl);

    try {
      chrome.runtime.sendMessage({ type: "RESOLVE_COMMAND", text, requester }, (res) => {
        if (chrome.runtime.lastError || !res || !res.matched || !res.reply) return;

        const callbackNow = Date.now();
        if (callbackNow - lastGlobalSendAt < 1500) return;

        const cooldownMs = Math.max(1, Number(res.cooldownSec) || 5) * 1000;
        const lastUsed = commandCooldowns.get(res.command) || 0;
        if (callbackNow - lastUsed < cooldownMs) {
          return;
        }

        if (enqueueChatSend(res.reply)) {
          lastGlobalSendAt = callbackNow;
          commandCooldowns.set(res.command, callbackNow);
          console.info(LOG_PREFIX, `${res.command} -> ${res.reply}`);
        }
      });
    } catch {
      cleanup();
    }
  }

  function collectMessageElements(rootNode) {
    const sel = cachedSelectors.chatMessageText;
    const found = new Set();
    if (rootNode instanceof HTMLElement) {
      if (safeMatches(rootNode, sel)) {
        found.add(rootNode);
      }
      for (const child of safeQuerySelectorAll(rootNode, sel)) {
        found.add(child);
      }
    } else if (rootNode && rootNode.nodeType === Node.TEXT_NODE) {
      const parentEl = rootNode.parentElement;
      if (parentEl) {
        try {
          const msgEl = parentEl.closest(sel);
          if (msgEl) found.add(msgEl);
        } catch {
          // ignore
        }
      }
    }
    return found;
  }

  function markExistingMessages(container) {
    for (const msgEl of safeQuerySelectorAll(container, cachedSelectors.chatMessageText)) {
      if ((msgEl.textContent || "").trim()) {
        processedNodes.add(msgEl);
      }
    }
  }

  function attachChatObserver() {
    if (stopped) return;
    const container = safeQuerySelector(document, cachedSelectors.chatList);
    if (!container) {
      if (observedContainer && !observedContainer.isConnected) {
        chatObserver?.disconnect();
        observedContainer = null;
      }
      return;
    }
    if (observedContainer === container) return;

    if (chatObserver) {
      chatObserver.disconnect();
    }

    observedContainer = container;
    markExistingMessages(container);

    chatObserver = new MutationObserver((mutations) => {
      const batchElements = new Set();
      for (const mutation of mutations) {
        if (mutation.type === "characterData") {
          for (const el of collectMessageElements(mutation.target)) {
            batchElements.add(el);
          }
          continue;
        }
        for (const added of mutation.addedNodes) {
          for (const el of collectMessageElements(added)) {
            batchElements.add(el);
          }
        }
      }
      for (const msgEl of batchElements) {
        handleMessageElement(msgEl);
      }
    });

    chatObserver.observe(container, { childList: true, subtree: true, characterData: true });
    console.info(LOG_PREFIX, "치지직 채팅창 감시를 시작했습니다.");
  }

  function matchesAnySelector(root, selectorList) {
    if (!root || !selectorList) return false;
    const candidates = String(selectorList)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sel of candidates) {
      if (safeQuerySelector(root, sel)) return true;
    }
    return false;
  }

  function getDomHealth() {
    const listEl = safeQuerySelector(document, cachedSelectors.chatList);
    const inputEl = findChatInput();
    const sendBtnEl = findSendButton(inputEl);
    const scope = inputEl?.closest('#aside-chatting, aside, [class*="_area_"], form') || document;

    const chatListOk = Boolean(listEl);
    const chatInputOk = Boolean(inputEl) && matchesAnySelector(document, cachedSelectors.chatInput);
    const sendButtonOk =
      Boolean(sendBtnEl) &&
      (matchesAnySelector(scope, cachedSelectors.sendButton) ||
        matchesAnySelector(document, cachedSelectors.sendButton));
    const messageEls = safeQuerySelectorAll(listEl || document, cachedSelectors.chatMessageText);

    const pathLooksLikeChat =
      location.hostname === "studio.chzzk.naver.com" ||
      /^\/(?:live|chat)(?:\/|$)/.test(location.pathname) ||
      Boolean(document.querySelector("#aside-chatting"));
    const isChatPage =
      pathLooksLikeChat || chatListOk || chatInputOk || sendButtonOk || messageEls.length > 0;

    const missing = [];
    if (!chatListOk) missing.push("chatList");
    if (!chatInputOk) missing.push("chatInput");
    if (!sendButtonOk) missing.push("sendButton");

    const status = !isChatPage ? "idle" : missing.length === 0 ? "ok" : "err";
    return {
      ok: status === "ok",
      status,
      isChatPage,
      checks: {
        chatList: chatListOk,
        chatMessageTextValid: isValidSelector(cachedSelectors.chatMessageText),
        chatMessageCount: messageEls.length,
        chatInput: chatInputOk,
        sendButton: sendButtonOk,
        fallbackInputFound: Boolean(inputEl),
        fallbackSendFound: Boolean(sendBtnEl)
      },
      missing,
      url: `${location.origin}${location.pathname}`,
      checkedAt: Date.now()
    };
  }

  // 팝업에서 테스트 전송 및 DOM 헬스체크 요청 처리
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "TEST_SEND_CHAT") {
      const ok = Boolean(msg.text) && enqueueChatSend(msg.text, { respectTyping: false });
      sendResponse({ ok });
      return;
    }
    if (msg?.type === "CHZZK_HEALTH_CHECK") {
      sendResponse(getDomHealth());
    }
  });

  loadSelectors().then(() => {
    attachChatObserver();
    // SPA 페이지 이동 및 채팅창 지연 렌더링 대응
    observerPollTimer = setInterval(attachChatObserver, 2000);
  });
})();
