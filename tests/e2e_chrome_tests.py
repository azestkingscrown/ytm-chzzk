import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

EXT_DIR = str(Path(__file__).resolve().parent.parent / "chzzk-ytm-chatbot")
SHOT_DIR = tempfile.gettempdir()

CHZZK_2026_HTML = """<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Chzzk 2026 Logged-in Mock</title></head>
<body>
  <header>
    <form><button type="submit" id="headerSearchBtn">검색</button></form>
  </header>
  <aside id="aside-chatting" class="_container_nu1j9_2">
    <div class="_container_1li40_1" role="log">
      <div class="_wrapper_1li40_25">
        <div class="_item_1li40_7">
          <div class="_container_jbnq0_1">
            <div class="_chatting_message_jbnq0_21">
              <button type="button" class="_nickname_jbnq0_33"><span class="_text_1pcsq_2">기존유저</span></button>
              <span class="_text_jbnq0_1">!인사</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="_area_nu1j9_49">
      <div class="_container_19u4u_2" id="inputContainer">
        <!-- Dummy unfocused textarea (no onChange, swaps to pre[contenteditable] on focus/focusin after 50ms) -->
        <textarea class="_input_19u4u_59 _default_19u4u_77" placeholder=""></textarea>
      </div>
      <div class="_tools_19u4u_125">
        <button id="send_chat_or_donate" class="_container_vgt54_2 _send_button_19u4u_176" type="button" disabled>채팅</button>
      </div>
    </div>
  </aside>
  <script>
    window.__sentMessages = [];
    window.__searchClicks = 0;
    window.__workingChat = "";
    document.getElementById("headerSearchBtn").addEventListener("click", (e) => {
      e.preventDefault();
      window.__searchClicks++;
    });

    const inputContainer = document.getElementById("inputContainer");
    const btn = document.getElementById("send_chat_or_donate");

    function mountDummyTextarea() {
      inputContainer.innerHTML = "";
      const ta = document.createElement("textarea");
      ta.className = "_input_19u4u_59 _default_19u4u_77";
      ta.placeholder = "";
      // Chzzk N component ONLY listens to focus/focusin, never reads ta.value
      const activate = () => {
        if (inputContainer.querySelector("pre")) return;
        setTimeout(() => {
          mountPreEditor();
        }, 50);
      };
      ta.addEventListener("focus", activate);
      ta.addEventListener("focusin", activate);
      inputContainer.appendChild(ta);
    }

    function mountPreEditor() {
      inputContainer.innerHTML = "";
      const pre = document.createElement("pre");
      pre.className = "_input_19u4u_59";
      pre.setAttribute("contenteditable", "true");
      pre.addEventListener("input", () => {
        window.__workingChat = (pre.textContent || "").trim();
        btn.disabled = window.__workingChat.length === 0;
      });
      pre.addEventListener("keypress", (e) => {
        if (e.key === "Enter" && window.__workingChat.length > 0) {
          btn.click();
        }
      });
      inputContainer.appendChild(pre);
      pre.focus();
    }

    mountDummyTextarea();

    btn.addEventListener("click", () => {
      if (window.__workingChat.length > 0) {
        window.__sentMessages.push({ method: "click", text: window.__workingChat, at: Date.now() });
        window.__workingChat = "";
        btn.disabled = true;
        mountDummyTextarea();
      }
    });

    window.pushChat2026 = (nick, text) => {
      const listWrap = document.querySelector('[role="log"] > div');
      const item = document.createElement("div");
      item.className = "_item_1li40_7";
      const cont = document.createElement("div");
      cont.className = "_container_jbnq0_1";
      const msg = document.createElement("div");
      msg.className = "_chatting_message_jbnq0_21";
      const btnNick = document.createElement("button");
      btnNick.type = "button";
      btnNick.className = "_nickname_jbnq0_33";
      const nickSpan = document.createElement("span");
      nickSpan.className = "_text_1pcsq_2";
      nickSpan.textContent = nick;
      btnNick.appendChild(nickSpan);
      const txtSpan = document.createElement("span");
      txtSpan.className = "_text_jbnq0_1";
      txtSpan.textContent = text;
      msg.appendChild(btnNick);
      msg.appendChild(txtSpan);
      cont.appendChild(msg);
      item.appendChild(cont);
      listWrap.appendChild(item);
    };
  </script>
</body>
</html>"""

CHZZK_HTML = """<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Chzzk Mock</title></head>
<body>
  <div class="live_chatting_list_wrapper__abc">
    <div class="live_chatting_list_item__1">
      <span class="live_chatting_message_text__1">!인사</span>
    </div>
    <div class="live_chatting_list_item__2">
      <span class="live_chatting_message_text__1">기존 일반 채팅</span>
    </div>
  </div>
  <textarea class="live_chatting_input_input__abc" placeholder="채팅을 입력해 주세요"></textarea>
  <button class="live_chatting_input_send_button__abc" type="button">전송</button>
  <script>
    window.__sentMessages = [];
    window.__inputEvents = 0;

    const ta = document.querySelector("textarea");
    const btn = document.querySelector("button");

    const protoDesc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
    let internalTracker = ta.value;
    Object.defineProperty(ta, "value", {
      configurable: true,
      get() { return protoDesc.get.call(this); },
      set(v) {
        internalTracker = String(v);
        protoDesc.set.call(this, v);
      }
    });

    ta.addEventListener("input", () => {
      if (protoDesc.get.call(ta) !== internalTracker) {
        internalTracker = protoDesc.get.call(ta);
        window.__inputEvents++;
      }
    });

    btn.addEventListener("click", () => {
      const val = protoDesc.get.call(ta).trim();
      if (val) {
        window.__sentMessages.push({ method: "click", text: val, at: Date.now() });
        ta.value = "";
      }
    });

    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const val = protoDesc.get.call(ta).trim();
        if (val && btn.disabled) {
          window.__sentMessages.push({ method: "enter", text: val, at: Date.now() });
          ta.value = "";
        }
      }
    });

    window.pushChat = (text) => {
      const wrap = document.querySelector('[class*="live_chatting_list_wrapper"]');
      const item = document.createElement("div");
      item.className = "live_chatting_list_item__new";
      const span = document.createElement("span");
      span.className = "live_chatting_message_text__1";
      span.textContent = text;
      item.appendChild(span);
      wrap.appendChild(item);
    };

    window.pushChatBatch = (texts) => {
      const wrap = document.querySelector('[class*="live_chatting_list_wrapper"]');
      const batch = document.createElement("div");
      batch.className = "batch_wrapper";
      for (const t of texts) {
        const item = document.createElement("div");
        item.className = "live_chatting_list_item__new";
        const span = document.createElement("span");
        span.className = "live_chatting_message_text__1";
        span.textContent = t;
        item.appendChild(span);
        batch.appendChild(item);
      }
      wrap.appendChild(batch);
    };
  </script>
</body>
</html>"""


def make_ytm_html(title="Supernova", byline="aespa • Armageddon • 2024", btn_title="일시중지", late_mount=False):
    if late_mount:
        return """<!doctype html><html><head><meta charset="utf-8"></head><body>
        <script>
          setTimeout(() => {
            const bar = document.createElement("ytmusic-player-bar");
            bar.innerHTML = '<yt-formatted-string class="title style-scope ytmusic-player-bar">Late Track</yt-formatted-string><yt-formatted-string class="byline style-scope ytmusic-player-bar">Late Artist • Album</yt-formatted-string><button id="play-pause-button" title="일시중지"></button>';
            document.body.appendChild(bar);
          }, 250);
        </script>
        </body></html>"""
    return f"""<!doctype html><html><head><meta charset="utf-8"></head><body>
      <ytmusic-player-bar>
        <yt-formatted-string class="title style-scope ytmusic-player-bar">{title}</yt-formatted-string>
        <yt-formatted-string class="byline style-scope ytmusic-player-bar">{byline}</yt-formatted-string>
        <button id="play-pause-button" title="{btn_title}"></button>
      </ytmusic-player-bar>
    </body></html>"""


def launch_with_extension(p, user_data):
    ctx = p.chromium.launch_persistent_context(
        user_data,
        executable_path="/usr/bin/google-chrome",
        headless=True,
        ignore_default_args=["--disable-extensions"],
        args=[
            "--headless=new",
            "--enable-unsafe-extension-debugging",
            "--no-sandbox",
        ],
    )
    bcdp = ctx.browser.new_browser_cdp_session()
    res = bcdp.send("Extensions.loadUnpacked", {"path": EXT_DIR})
    ext_id = res["id"]
    init_page = ctx.new_page()
    init_page.goto(f"chrome-extension://{ext_id}/popup.html")
    init_page.wait_for_timeout(300)
    init_page.close()
    return ctx, ext_id


def run_tests():
    results = []

    def check(name, fn):
        try:
            fn()
            results.append((name, True, ""))
            print(f"PASS: {name}")
        except Exception as e:
            results.append((name, False, str(e)))
            print(f"FAIL: {name}\n  {e}")

    with sync_playwright() as p:
        # --- Scenario 1: Full End-to-End Flow + Custom Command Studio + opencode UI ---
        with tempfile.TemporaryDirectory() as user_data:
            ctx, ext_id = launch_with_extension(p, user_data)

            ctx.route("https://music.youtube.com/**", lambda r: r.fulfill(
                status=200, content_type="text/html; charset=utf-8", body=make_ytm_html()
            ))
            ctx.route("https://chzzk.naver.com/**", lambda r: r.fulfill(
                status=200, content_type="text/html; charset=utf-8", body=CHZZK_HTML
            ))
            ctx.route("https://studio.chzzk.naver.com/**", lambda r: r.fulfill(
                status=200, content_type="text/html; charset=utf-8", body=CHZZK_HTML
            ))

            ytm = ctx.new_page()
            ytm.goto("https://music.youtube.com/")
            ytm.wait_for_timeout(300)

            def t1():
                popup = ctx.new_page()
                popup.set_viewport_size({"width": 400, "height": 576})
                popup.goto(f"chrome-extension://{ext_id}/popup.html")
                popup.wait_for_timeout(250)
                assert popup.locator("#ytmBadge").inner_text() == "[PLAYING]"
                assert popup.locator("#nowPlayingText").inner_text() == "Supernova — aespa"
                assert "ytm-chzzk" in popup.locator(".brand-title").inner_text()

                # Add 3rd command to match user's screenshot & verify zero outer popup overflow/clipping
                popup.fill("#newCmdKey", "!song")
                popup.fill("#newCmdVal", "{title}-{artist}")
                popup.click("#addCmdBtn")
                popup.wait_for_timeout(200)
                layout = popup.evaluate("""() => {
                    const saveRect = document.getElementById("saveBtn").getBoundingClientRect();
                    return {
                        scrollH: document.documentElement.scrollHeight,
                        clientH: document.documentElement.clientHeight,
                        saveBottom: saveRect.bottom
                    };
                }""")
                assert layout["scrollH"] <= 576 and layout["saveBottom"] <= 576, layout

                # Capture screenshot of commands tab for visual review
                popup.screenshot(path=f"{SHOT_DIR}/popup_commands.png")
                # Also verify live storage.onChanged updates popup while open
                ytm.evaluate("""() => {
                    document.querySelector(".title").textContent = "Hype Boy";
                    document.querySelector(".byline").textContent = "NewJeans • 1st EP";
                    document.querySelector("#play-pause-button").setAttribute("title", "재생");
                }""")
                popup.wait_for_timeout(300)
                assert popup.locator("#ytmBadge").inner_text() == "[PAUSED]"
                assert popup.locator("#nowPlayingText").inner_text() == "Hype Boy — NewJeans"
                popup.close()

            check("E2E-1: YTM DOM scraping, OpenCode popup UI, and live storage.onChanged update", t1)

            chzzk = ctx.new_page()
            chzzk.goto("https://chzzk.naver.com/live/test")
            chzzk.wait_for_timeout(400)

            def t2():
                sent = chzzk.evaluate("() => window.__sentMessages")
                assert len(sent) == 0, f"Pre-existing message triggered: {sent}"
                chzzk.evaluate("() => window.pushChat('!노래')")
                chzzk.wait_for_timeout(300)
                sent = chzzk.evaluate("() => window.__sentMessages")
                assert len(sent) == 1
                assert sent[0]["text"] == "🎵 현재 재생 중: Hype Boy - NewJeans (일시정지)", sent[0]
                assert chzzk.evaluate("() => window.__inputEvents") >= 1

            check("E2E-2: Chzzk ignores pre-existing messages & replies to !노래 via React textarea", t2)

            def t3():
                studio = ctx.new_page()
                studio.goto("https://studio.chzzk.naver.com/live/studio")
                studio.wait_for_timeout(400)
                studio.evaluate("() => { document.querySelector('button').disabled = true; }")
                studio.evaluate("() => window.pushChat('!방송시간')")
                studio.wait_for_timeout(300)
                sent = studio.evaluate("() => window.__sentMessages")
                assert len(sent) == 1 and sent[0]["method"] == "enter"
                assert sent[0]["text"] == "방송 일정은 채널 공지를 확인해 주세요!"
                studio.close()

            check("E2E-3: studio.chzzk.naver.com injects & falls back to Enter when send button disabled", t3)

            def t4():
                popup = ctx.new_page()
                popup.set_viewport_size({"width": 400, "height": 576})
                popup.goto(f"chrome-extension://{ext_id}/popup.html")
                popup.wait_for_timeout(250)

                # Validation checks: space in command key, ! alone, collision with !노래
                popup.fill("#newCmdKey", "!공백 명령")
                popup.fill("#newCmdVal", "테스트")
                popup.click("#addCmdBtn")
                popup.wait_for_timeout(100)
                assert "공백" in popup.locator("#statusToast").inner_text()

                popup.fill("#newCmdKey", "!노래")
                popup.fill("#newCmdVal", "충돌")
                popup.click("#addCmdBtn")
                popup.wait_for_timeout(100)
                assert "겹칩니다" in popup.locator("#statusToast").inner_text()

                # Add custom command using variable chips ({status}, {title}, {args})
                popup.fill("#newCmdKey", "신청곡")  # without leading ! -> auto-prepends !
                popup.fill("#newCmdVal", "신청: ")
                popup.click('.var-chip[data-target="newCmdVal"][data-var="{args}"]')
                popup.type("#newCmdVal", " | ")
                popup.click('.var-chip[data-target="newCmdVal"][data-var="{title}"]')
                popup.click("#addCmdBtn")
                popup.wait_for_timeout(200)

                assert "!신청곡" in popup.locator("#commandList").inner_text()

                # Edit !인사 command in-place
                items = popup.locator(".command-item")
                for i in range(items.count()):
                    if "!인사" in items.nth(i).inner_text():
                        items.nth(i).locator("button", has_text="edit").click()
                        break
                assert popup.locator("#newCmdKey").input_value() == "!인사"
                popup.fill("#newCmdKey", "!반가워")
                popup.fill("#newCmdVal", "어서오세요! ({status})")
                popup.click("#addCmdBtn")
                popup.wait_for_timeout(200)
                list_text = popup.locator("#commandList").inner_text()
                assert "!반가워" in list_text and "!인사" not in list_text

                # Toggle !방송시간 OFF
                items = popup.locator(".command-item")
                for i in range(items.count()):
                    if "!방송시간" in items.nth(i).inner_text():
                        items.nth(i).locator(".cmd-toggle-btn").click()
                        break
                popup.wait_for_timeout(200)

                # Test filter
                popup.fill("#cmdFilterInput", "신청")
                assert popup.locator(".command-item").count() == 1
                popup.fill("#cmdFilterInput", "")

                # Switch to settings tab, set cooldown=0 (must clamp to 1), prefix=[봇], test reset_defaults
                popup.click('.tui-tab[data-tab="settings"]')
                popup.wait_for_timeout(100)
                settings_layout = popup.evaluate("""() => ({
                    scrollH: document.documentElement.scrollHeight,
                    saveBottom: document.getElementById("saveBtn").getBoundingClientRect().bottom
                })""")
                assert settings_layout["scrollH"] <= 576 and settings_layout["saveBottom"] <= 576, settings_layout
                popup.fill("#cooldownInput", "0")
                popup.fill("#replyPrefixInput", "[봇]")
                popup.click("details.advanced summary")
                popup.fill("#selChatMessageText", "")
                popup.screenshot(path=f"{SHOT_DIR}/popup_settings.png")
                popup.click("#saveBtn")
                popup.wait_for_timeout(200)

                # Verify cooldown clamped to 1 and empty selector restored to default
                assert popup.locator("#cooldownInput").input_value() == "1"
                assert "live_chatting_message_text" in popup.locator("#selChatMessageText").input_value()

                # Verify Chzzk executes !신청곡 with args, !반가워 with {status}, ignores disabled !방송시간
                chzzk.wait_for_timeout(1600)
                chzzk.evaluate("() => window.pushChat('!신청곡 밤양갱')")
                chzzk.wait_for_timeout(300)
                assert chzzk.evaluate("() => window.__sentMessages")[-1]["text"] == "[봇] 신청: 밤양갱 | Hype Boy"

                chzzk.wait_for_timeout(1600)
                chzzk.evaluate("() => window.pushChat('!반가워')")
                chzzk.wait_for_timeout(300)
                assert chzzk.evaluate("() => window.__sentMessages")[-1]["text"] == "[봇] 어서오세요! (일시정지)"

                before_disabled = len(chzzk.evaluate("() => window.__sentMessages"))
                chzzk.wait_for_timeout(1600)
                chzzk.evaluate("() => window.pushChat('!방송시간')")
                chzzk.wait_for_timeout(300)
                assert len(chzzk.evaluate("() => window.__sentMessages")) == before_disabled

                # Verify !명령어 excludes disabled !방송시간
                chzzk.evaluate("() => window.pushChat('!명령어')")
                chzzk.wait_for_timeout(300)
                cmd_list_reply = chzzk.evaluate("() => window.__sentMessages")[-1]["text"]
                assert "!신청곡" in cmd_list_reply and "!반가워" in cmd_list_reply and "!방송시간" not in cmd_list_reply

                popup.close()

            check("E2E-4: Custom command studio (add/edit/toggle/filter/validation) & settings tab work end-to-end", t4)

            def t5_2026_dom():
                ctx.unroute("https://chzzk.naver.com/**")
                ctx.route("https://chzzk.naver.com/**", lambda r: r.fulfill(
                    status=200, content_type="text/html; charset=utf-8", body=CHZZK_2026_HTML
                ))
                c26 = ctx.new_page()
                c26.goto("https://chzzk.naver.com/live/2026test")
                c26.wait_for_timeout(400)
                # Verify keep_visible.js keeps Chzzk MAIN world visible & blocks visibilitychange propagation
                vis_guard = c26.evaluate("""() => {
                    let leaked = 0;
                    window.addEventListener("visibilitychange", () => { leaked++; });
                    document.dispatchEvent(new Event("visibilitychange"));
                    window.dispatchEvent(new Event("visibilitychange"));
                    return {
                        hidden: document.hidden,
                        visibilityState: document.visibilityState,
                        leaked
                    };
                }""")
                assert vis_guard == {"hidden": False, "visibilityState": "visible", "leaked": 0}, vis_guard

                # Ensure a nickname starting with '!' does NOT trigger, while message '!노래' DOES trigger
                c26.evaluate("() => window.pushChat2026('!인사', '그냥 채팅')")
                c26.wait_for_timeout(200)
                assert len(c26.evaluate("() => window.__sentMessages")) == 0
                c26.evaluate("() => window.pushChat2026('아제스트', '!노래')")
                c26.wait_for_timeout(350)
                sent = c26.evaluate("() => window.__sentMessages")
                assert len(sent) == 1, sent
                assert sent[0]["text"] == "[봇] 🎵 현재 재생 중: Hype Boy - NewJeans (일시정지)", sent[0]
                assert c26.evaluate("() => window.__searchClicks") == 0
                c26.close()

            check("E2E-5: 2026 Chzzk DOM + keep_visible.js visibility guard work without hitting search btn", t5_2026_dom)

            ctx.close()

        # --- Scenario 2: Verify ALL Previously Reported Bugs Are Fixed in Real Chrome ---
        with tempfile.TemporaryDirectory() as user_data:
            ctx, ext_id = launch_with_extension(p, user_data)
            ctx.route("https://music.youtube.com/**", lambda r: r.fulfill(
                status=200, content_type="text/html; charset=utf-8", body=make_ytm_html(late_mount=True)
            ))
            ctx.route("https://chzzk.naver.com/**", lambda r: r.fulfill(
                status=200, content_type="text/html; charset=utf-8", body=CHZZK_HTML
            ))

            ytm = ctx.new_page()
            ytm.goto("https://music.youtube.com/")
            ytm.wait_for_timeout(600)

            chzzk = ctx.new_page()
            chzzk_cdp = ctx.new_cdp_session(chzzk)
            chzzk_cdp.send("Runtime.enable")
            chzzk_exceptions = []
            chzzk_cdp.on("Runtime.exceptionThrown", lambda ev: chzzk_exceptions.append(str(ev)))
            chzzk.goto("https://chzzk.naver.com/live/fix")
            chzzk.wait_for_timeout(400)

            sw = ctx.service_workers[0]
            sw.evaluate("""() => {
                globalThis.__resolveCalls = 0;
                chrome.runtime.onMessage.addListener((msg) => {
                    if (msg?.type === "RESOLVE_COMMAND") globalThis.__resolveCalls++;
                });
            }""")

            def fix1():
                chzzk.evaluate("() => window.pushChat('!인사')")
                chzzk.wait_for_timeout(300)
                calls = sw.evaluate("() => globalThis.__resolveCalls")
                assert calls == 1, f"Expected 1 IPC call, got {calls}"

            check("E2E-FIX-1: Single chat message sends exactly 1 RESOLVE_COMMAND IPC", fix1)

            def fix2():
                chzzk.wait_for_timeout(1600)
                before = len(chzzk.evaluate("() => window.__sentMessages"))
                chzzk.evaluate("() => window.pushChatBatch(['!노래', '!방송시간'])")
                chzzk.wait_for_timeout(350)
                sent = chzzk.evaluate("() => window.__sentMessages")[before:]
                assert len(sent) == 1
                assert sent[0]["text"] == "🎵 현재 재생 중: Late Track - Late Artist", sent

            check("E2E-FIX-2: Batch mutation preserves first command reply without textarea overwrite", fix2)

            def fix3():
                chzzk.wait_for_timeout(1600)
                before = len(chzzk.evaluate("() => window.__sentMessages"))
                chzzk.evaluate("""() => {
                    const wrap = document.querySelector('[class*="live_chatting_list_wrapper"]');
                    const item = document.createElement("div");
                    const span = document.createElement("span");
                    span.className = "live_chatting_message_text__1";
                    item.appendChild(span);
                    wrap.appendChild(item);
                    setTimeout(() => {
                        span.appendChild(document.createTextNode("!방송시간"));
                    }, 50);
                }""")
                chzzk.wait_for_timeout(350)
                sent = chzzk.evaluate("() => window.__sentMessages")[before:]
                assert len(sent) == 1 and sent[0]["text"] == "방송 일정은 채널 공지를 확인해 주세요!", sent

            check("E2E-FIX-3: Late Text node inserted into empty message span triggers reply", fix3)

            def fix4():
                # Sequential TEST_SEND_CHAT calls serialize via sendChain without dropping first message
                popup = ctx.new_page()
                popup.goto(f"chrome-extension://{ext_id}/popup.html")
                popup.wait_for_timeout(200)
                before = len(chzzk.evaluate("() => window.__sentMessages"))
                popup.evaluate("""async () => {
                    const tabs = await chrome.tabs.query({ url: "https://chzzk.naver.com/*" });
                    await Promise.all([
                        new Promise(r => chrome.tabs.sendMessage(tabs[0].id, { type: "TEST_SEND_CHAT", text: "첫번째" }, r)),
                        new Promise(r => chrome.tabs.sendMessage(tabs[0].id, { type: "TEST_SEND_CHAT", text: "두번째" }, r))
                    ]);
                }""")
                chzzk.wait_for_timeout(650)
                sent = [m["text"] for m in chzzk.evaluate("() => window.__sentMessages")[before:]]
                assert sent == ["첫번째", "두번째"], sent
                popup.close()

            check("E2E-FIX-4: Rapid TEST_SEND_CHAT calls queue sequentially without losing messages", fix4)

            def fix5():
                # YTM clearing title resets nowPlaying, and on-demand GET_NOW_PLAYING refreshes stale storage
                popup = ctx.new_page()
                popup.goto(f"chrome-extension://{ext_id}/popup.html")
                popup.wait_for_timeout(200)
                # Stale 20m timestamp in storage gets refreshed on-demand from open YTM tab ("Late Track")
                popup.evaluate("""async () => {
                    await chrome.storage.local.set({
                        nowPlaying: { title: "Expired", artist: "Old", isPlaying: true, updatedAt: Date.now() - 1000 * 60 * 20 }
                    });
                }""")
                res_refresh = popup.evaluate("""() => new Promise(r =>
                    chrome.runtime.sendMessage({ type: "RESOLVE_COMMAND", text: "!노래" }, r)
                )""")
                assert "Late Track" in res_refresh["reply"], res_refresh

                # Now clear YTM title -> both storage and popup show [IDLE]
                ytm.evaluate("""() => {
                    document.querySelector(".title").textContent = "";
                    document.querySelector(".byline").textContent = "";
                }""")
                ytm.wait_for_timeout(300)
                popup.reload()
                popup.wait_for_timeout(200)
                assert popup.locator("#ytmBadge").inner_text() == "[IDLE]"
                assert "재생해 주세요" in popup.locator("#nowPlayingText").inner_text()

                # Close YTM tab and verify stale storage directly shows [IDLE] without any YTM tab
                ytm.close()
                popup.evaluate("""async () => {
                    await chrome.storage.local.set({
                        nowPlaying: { title: "Expired", artist: "Old", isPlaying: true, updatedAt: Date.now() - 1000 * 60 * 20 }
                    });
                }""")
                popup.reload()
                popup.wait_for_timeout(200)
                assert popup.locator("#ytmBadge").inner_text() == "[IDLE]"
                popup.close()

            check("E2E-FIX-5: On-demand YTM refresh works, YTM clear/close resets nowPlaying & stale shows [IDLE]", fix5)

            assert len(chzzk_exceptions) == 0, f"Uncaught Chzzk exceptions: {chzzk_exceptions}"
            ctx.close()

    failed = [r for r in results if not r[1]]
    print(f"\nE2E Results: {len(results) - len(failed)} passed, {len(failed)} failed")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    run_tests()
