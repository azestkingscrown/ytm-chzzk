(() => {
  const REQ_EVENT = "YTM_BRIDGE_REQ";
  const RES_EVENT = "YTM_BRIDGE_RES";
  const pendingBridge = new Map();

  let lastSignature = "";
  let observedTarget = null;
  let pollTimer = null;
  let heartbeatTimer = null;
  let stopped = false;

  window.addEventListener(RES_EVENT, (event) => {
    const detail = event?.detail;
    if (!detail || !detail.requestId) return;
    const resolver = pendingBridge.get(detail.requestId);
    if (resolver) {
      pendingBridge.delete(detail.requestId);
      resolver(detail);
    }
  });

  function callBridge(action, payload = {}, timeoutMs = 6000) {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingBridge.delete(requestId);
        resolve({ ok: false, error: "BRIDGE_TIMEOUT" });
      }, timeoutMs);

      pendingBridge.set(requestId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });

      window.dispatchEvent(
        new CustomEvent(REQ_EVENT, {
          detail: { requestId, action, payload }
        })
      );
    });
  }

  function cleanArtist(raw) {
    if (!raw) return "";
    // YouTube Music 하단 바의 "가수명 • 앨범명 • 연도" 형식에서 가수명만 추출
    const parts = raw.split("•").map((s) => s.trim()).filter(Boolean);
    return parts[0] || raw.trim();
  }

  function readPlayStateFromDom(playerBar) {
    const video = document.querySelector("video");
    if (video && (video.currentSrc || video.readyState > 0)) {
      return !video.paused && !video.ended;
    }
    const bar = playerBar || document.querySelector("ytmusic-player-bar");
    const playPauseBtn = bar?.querySelector("#play-pause-button");
    const label = (
      playPauseBtn?.getAttribute("title") ||
      playPauseBtn?.getAttribute("aria-label") ||
      ""
    ).toLowerCase();
    return label.includes("일시중지") || label.includes("pause");
  }

  function readFromDom() {
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (!playerBar) return null;

    const titleEl =
      playerBar.querySelector(".title.style-scope.ytmusic-player-bar") ||
      playerBar.querySelector("yt-formatted-string.title");
    const bylineEl =
      playerBar.querySelector(".byline.style-scope.ytmusic-player-bar") ||
      playerBar.querySelector("yt-formatted-string.byline");

    const title = (titleEl?.textContent || "").trim();
    const artist = cleanArtist(bylineEl?.textContent || "");
    if (!title) return null;

    return {
      title,
      artist,
      isPlaying: readPlayStateFromDom(playerBar)
    };
  }

  function readFromMediaSession() {
    const ms = navigator.mediaSession;
    if (!ms || !ms.metadata || !ms.metadata.title) return null;

    const domInfo = readFromDom();
    const title = (ms.metadata.title || "").trim();
    const artist = (ms.metadata.artist || "").trim() || domInfo?.artist || "";
    let isPlaying;
    if (ms.playbackState === "playing") {
      isPlaying = true;
    } else if (ms.playbackState === "paused") {
      isPlaying = false;
    } else {
      isPlaying = readPlayStateFromDom(null);
    }

    return { title, artist, isPlaying };
  }

  function cleanup() {
    stopped = true;
    if (pollTimer) clearInterval(pollTimer);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    observer.disconnect();
  }

  async function sendNowPlaying(payload) {
    if (stopped || !chrome.runtime?.id) {
      cleanup();
      return;
    }
    let queueState = null;
    if (payload.title) {
      const q = await callBridge("GET_QUEUE_STATE", {}, 600);
      if (q && q.ok) queueState = q;
    }

    if (stopped || !chrome.runtime?.id) {
      cleanup();
      return;
    }
    try {
      chrome.runtime.sendMessage(
        {
          type: "YTM_NOW_PLAYING",
          title: payload.title,
          artist: payload.artist,
          isPlaying: payload.isPlaying,
          videoId: queueState?.currentVideoId || "",
          upcomingVideoIds: queueState?.upcomingVideoIds || null
        },
        () => {
          // 확장프로그램 리로드 직후 발생할 수 있는 일시적 오류 무시
          void chrome.runtime.lastError;
        }
      );
    } catch {
      cleanup();
    }
  }

  function syncNowPlaying(force = false) {
    if (stopped) return;
    const info = readFromMediaSession() || readFromDom();

    if (!info || !info.title) {
      if (lastSignature !== "") {
        lastSignature = "";
        sendNowPlaying({ title: "", artist: "", isPlaying: false });
      }
      return;
    }

    const signature = `${info.title}|||${info.artist}|||${info.isPlaying}`;
    if (!force && signature === lastSignature) return;
    lastSignature = signature;

    sendNowPlaying(info);
  }

  const observer = new MutationObserver(() => {
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (playerBar && observedTarget !== playerBar) {
      attachObserver();
      return;
    }
    syncNowPlaying(false);
  });

  function attachObserver() {
    if (stopped) return;
    const playerBar = document.querySelector("ytmusic-player-bar");
    const target = playerBar || document.body;
    if (!target) return;

    if (observedTarget !== target) {
      observer.disconnect();
      observedTarget = target;
      observer.observe(target, { childList: true, subtree: true, characterData: true });
      syncNowPlaying(true);
    }
  }

  pollTimer = setInterval(() => {
    attachObserver();
    syncNowPlaying(false);
  }, 2000);
  // 1분마다 heartbeat 갱신 (곡이 길어도 최신 상태 유지)
  heartbeatTimer = setInterval(() => syncNowPlaying(true), 60000);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;

    if (msg.type === "GET_NOW_PLAYING") {
      const info = readFromMediaSession() || readFromDom();
      const base =
        info && info.title
          ? { title: info.title, artist: info.artist || "", isPlaying: Boolean(info.isPlaying) }
          : { title: "", artist: "", isPlaying: false };
      lastSignature = base.title ? `${base.title}|||${base.artist}|||${base.isPlaying}` : "";

      if (!base.title) {
        sendResponse({ ...base, videoId: "", upcomingVideoIds: null });
        return;
      }
      callBridge("GET_QUEUE_STATE", {}, 600).then((q) => {
        sendResponse({
          ...base,
          videoId: q?.ok ? q.currentVideoId || "" : "",
          upcomingVideoIds: q?.ok ? q.upcomingVideoIds || null : null
        });
      });
      return true;
    }

    if (msg.type === "YTM_SEARCH_TRACK") {
      callBridge("SEARCH_TRACK", { query: msg.query }, 7000).then(sendResponse);
      return true;
    }

    if (msg.type === "YTM_ENQUEUE_TRACK") {
      callBridge("ENQUEUE_TRACK", { videoId: msg.videoId, position: msg.position }, 4000).then(
        sendResponse
      );
      return true;
    }

    if (msg.type === "YTM_PLAY_NOW") {
      callBridge("PLAY_NOW", { videoId: msg.videoId }, 4000).then(sendResponse);
      return true;
    }

    if (msg.type === "YTM_GET_QUEUE_STATE") {
      callBridge("GET_QUEUE_STATE", {}, 2000).then(sendResponse);
      return true;
    }

    if (msg.type === "YTM_HEALTH_CHECK") {
      const playerBar = Boolean(document.querySelector("ytmusic-player-bar"));
      const domInfo = readFromDom();
      const msInfo = readFromMediaSession();
      const mediaSession = Boolean(msInfo?.title);

      callBridge("GET_HEALTH", {}, 900).then((bridge) => {
        const bridgeConnected = Boolean(bridge && bridge.ok);
        const ytmApp = Boolean(bridge?.ytmApp);
        const appState = Boolean(bridge?.appState);
        const apiKey = Boolean(bridge?.apiKey);
        const innertubeContext = Boolean(bridge?.innertubeContext);
        const handleCommand = Boolean(bridge?.handleCommand);

        const playbackReady = Boolean(playerBar || mediaSession || domInfo?.title);
        const requestReady = Boolean(
          bridgeConnected && ytmApp && apiKey && innertubeContext && handleCommand
        );
        const onWatchPage = location.pathname.startsWith("/watch");

        const missing = [];
        if (!playerBar && !mediaSession && onWatchPage) missing.push("playerBar");
        if (!bridgeConnected) {
          missing.push("bridge");
        } else {
          if (!ytmApp) missing.push("ytmusicApp");
          if (!apiKey || !innertubeContext) missing.push("innertubeConfig");
          if (!handleCommand) missing.push("handleCommand");
        }

        let status;
        if (playbackReady && requestReady) {
          status = "ok";
        } else if (!playbackReady && requestReady && !onWatchPage) {
          status = "idle";
        } else if (playbackReady) {
          status = "warn";
        } else {
          status = "err";
        }

        sendResponse({
          ok: status === "ok",
          status,
          playbackReady,
          requestReady,
          checks: {
            playerBar,
            mediaSession,
            domTrack: Boolean(domInfo?.title),
            bridgeConnected,
            ytmApp,
            appState,
            apiKey,
            innertubeContext,
            handleCommand
          },
          missing,
          checkedAt: Date.now()
        });
      });
      return true;
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attachObserver);
  } else {
    attachObserver();
  }
})();
