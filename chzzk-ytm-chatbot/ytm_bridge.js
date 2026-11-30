(() => {
  const REQ_EVENT = "YTM_BRIDGE_REQ";
  const RES_EVENT = "YTM_BRIDGE_RES";
  const SONGS_FILTER_PARAMS = "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D";
  const NON_ARTIST_TOKENS = new Set([
    "노래",
    "동영상",
    "곡",
    "에피소드",
    "팟캐스트",
    "앨범",
    "싱글",
    "ep",
    "song",
    "video",
    "album",
    "single",
    "episode",
    "podcast"
  ]);

  function extractItemVideoId(item) {
    if (!item || typeof item !== "object") return "";
    const renderer =
      item.playlistPanelVideoRenderer ||
      item.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    return renderer?.videoId || renderer?.navigationEndpoint?.watchEndpoint?.videoId || "";
  }

  function getQueueSnapshot() {
    const app = document.querySelector("ytmusic-app");
    const state = typeof app?.getState === "function" ? app.getState() : null;
    const items = Array.isArray(state?.queue?.items) ? state.queue.items : [];
    const selectedItemIndex = Number.isInteger(state?.queue?.selectedItemIndex)
      ? state.queue.selectedItemIndex
      : -1;

    let currentVideoId = "";
    if (selectedItemIndex >= 0 && selectedItemIndex < items.length) {
      currentVideoId = extractItemVideoId(items[selectedItemIndex]);
    }
    if (!currentVideoId) {
      try {
        currentVideoId = new URLSearchParams(location.search).get("v") || "";
      } catch {
        currentVideoId = "";
      }
    }

    const upcomingVideoIds =
      selectedItemIndex >= 0 && items.length > 0
        ? items
            .slice(selectedItemIndex + 1, selectedItemIndex + 30)
            .map(extractItemVideoId)
            .filter(Boolean)
        : null;

    return {
      ok: true,
      hasApp: Boolean(app),
      hasState: Boolean(state),
      currentVideoId,
      selectedItemIndex,
      queueLength: items.length,
      upcomingVideoIds
    };
  }

  function parseDurationSec(durationText) {
    if (!durationText) return 0;
    const parts = String(durationText)
      .trim()
      .split(":")
      .map((p) => Number(p));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  function parseTrackRenderer(r) {
    if (!r || typeof r !== "object") return null;
    const videoId =
      r?.playlistItemData?.videoId ||
      r?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
        ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      r?.navigationEndpoint?.watchEndpoint?.videoId ||
      "";
    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;

    const titleRuns = r?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    const title = titleRuns.map((x) => x.text || "").join("").trim();
    if (!title) return null;

    const subRuns = r?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    const subFull = subRuns.map((x) => x.text || "").join("").trim();
    const parts = subFull
      .split("•")
      .map((s) => s.trim())
      .filter(Boolean);

    let durationText = "";
    for (let i = parts.length - 1; i >= 0; i--) {
      if (/^\d+:\d{2}(?::\d{2})?$/.test(parts[i])) {
        durationText = parts[i];
        break;
      }
    }
    const durationSec = parseDurationSec(durationText);

    // 1) Browse ID(UC...)를 가진 아티스트 링크 우선 추출
    const artistRun = subRuns.find((run) =>
      run?.navigationEndpoint?.browseEndpoint?.browseId?.startsWith("UC")
    );
    let artist = (artistRun?.text || "").trim();

    // 2) 폴백: 구분자('•') 분할 토큰 중 타입/재생시간/조회수 제외
    if (!artist) {
      const candidate = parts.find((p) => {
        if (p === durationText) return false;
        if (NON_ARTIST_TOKENS.has(p.toLowerCase())) return false;
        if (/(조회|views?|plays?)$/i.test(p)) return false;
        return true;
      });
      artist = candidate || "";
    }

    return {
      videoId,
      title,
      artist,
      durationText,
      durationSec
    };
  }

  function findFirstTrack(obj) {
    if (!obj || typeof obj !== "object") return null;
    if (obj.musicResponsiveListItemRenderer) {
      const parsed = parseTrackRenderer(obj.musicResponsiveListItemRenderer);
      if (parsed) return parsed;
    }
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const hit = findFirstTrack(item);
        if (hit) return hit;
      }
      return null;
    }
    for (const key of Object.keys(obj)) {
      const hit = findFirstTrack(obj[key]);
      if (hit) return hit;
    }
    return null;
  }

  async function searchTrack(query) {
    const apiKey = window.ytcfg?.get?.("INNERTUBE_API_KEY");
    const context = window.ytcfg?.get?.("INNERTUBE_CONTEXT");
    if (!apiKey || !context) {
      return { ok: false, error: "YTM_NOT_READY" };
    }

    const runSearch = async (params) => {
      const body = params ? { context, query, params } : { context, query };
      const resp = await fetch(`/youtubei/v1/search?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const json = await resp.json();
      return findFirstTrack(json);
    };

    try {
      const songHit = await runSearch(SONGS_FILTER_PARAMS);
      if (songHit) {
        return { ok: true, track: songHit };
      }
      const fallbackHit = await runSearch(null);
      if (fallbackHit) {
        return { ok: true, track: fallbackHit };
      }
      return { ok: false, error: "NOT_FOUND" };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  function enqueueTrack(videoId, position = "INSERT_AFTER_CURRENT_VIDEO") {
    const app = document.querySelector("ytmusic-app");
    if (!app) {
      return { ok: false, error: "NO_YTM_APP" };
    }
    const endpoint = {
      queueAddEndpoint: {
        queueTarget: {
          videoId,
          onEmptyQueue: {
            watchEndpoint: { videoId }
          }
        },
        queueInsertPosition: position
      }
    };

    try {
      const dummy = document.createElement("ytmusic-menu-service-item-renderer");
      dummy.style.display = "none";
      app.appendChild(dummy);
      if (typeof dummy.handleCommand === "function") {
        dummy.handleCommand(endpoint);
      } else {
        dummy.remove();
        return { ok: false, error: "NO_HANDLE_COMMAND" };
      }
      setTimeout(() => dummy.remove(), 2000);
      return { ok: true, queue: getQueueSnapshot() };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  async function playNow(videoId) {
    const before = getQueueSnapshot();
    const res = enqueueTrack(videoId, "INSERT_AFTER_CURRENT_VIDEO");
    if (!res.ok) return res;

    // 기존 곡이 재생 중이었다면 큐 반영 완료를 확인한 뒤 다음 곡 버튼 클릭
    if (before.queueLength > 0) {
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const snap = getQueueSnapshot();
        if (snap.upcomingVideoIds && snap.upcomingVideoIds[0] === videoId) {
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      const nextBtn = document.querySelector(
        "ytmusic-player-bar .next-button, ytmusic-player-bar tp-yt-paper-icon-button.next-button"
      );
      if (nextBtn) {
        nextBtn.click();
      }
    }
    return { ok: true, queue: getQueueSnapshot() };
  }

  function getBridgeHealth() {
    const playerBar = Boolean(document.querySelector("ytmusic-player-bar"));
    const app = document.querySelector("ytmusic-app");
    const ytmApp = Boolean(app);
    const appState = typeof app?.getState === "function";
    const apiKey = Boolean(window.ytcfg?.get?.("INNERTUBE_API_KEY"));
    const innertubeContext = Boolean(window.ytcfg?.get?.("INNERTUBE_CONTEXT"));
    let handleCommand = false;
    try {
      const proto = customElements?.get?.("ytmusic-menu-service-item-renderer")?.prototype;
      if (typeof proto?.handleCommand === "function") {
        handleCommand = true;
      } else {
        const probe = document.createElement("ytmusic-menu-service-item-renderer");
        handleCommand = typeof probe?.handleCommand === "function";
      }
    } catch {
      handleCommand = false;
    }
    return {
      ok: true,
      playerBar,
      ytmApp,
      appState,
      apiKey,
      innertubeContext,
      handleCommand,
      checkedAt: Date.now()
    };
  }

  function reply(requestId, data) {
    window.dispatchEvent(
      new CustomEvent(RES_EVENT, {
        detail: { requestId, ...data }
      })
    );
  }

  window.addEventListener(REQ_EVENT, async (event) => {
    const detail = event?.detail;
    if (!detail || !detail.requestId) return;
    const { requestId, action, payload } = detail;

    try {
      if (action === "GET_HEALTH") {
        reply(requestId, getBridgeHealth());
        return;
      }
      if (action === "GET_QUEUE_STATE") {
        reply(requestId, getQueueSnapshot());
        return;
      }
      if (action === "SEARCH_TRACK") {
        const res = await searchTrack(String(payload?.query || "").trim());
        reply(requestId, res);
        return;
      }
      if (action === "ENQUEUE_TRACK") {
        const res = enqueueTrack(
          String(payload?.videoId || "").trim(),
          payload?.position || "INSERT_AFTER_CURRENT_VIDEO"
        );
        reply(requestId, res);
        return;
      }
      if (action === "PLAY_NOW") {
        const res = await playNow(String(payload?.videoId || "").trim());
        reply(requestId, res);
        return;
      }
      reply(requestId, { ok: false, error: "UNKNOWN_ACTION" });
    } catch (err) {
      reply(requestId, { ok: false, error: String(err) });
    }
  });
})();
