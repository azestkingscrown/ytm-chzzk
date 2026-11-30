#!/usr/bin/env python3
"""
Automated static and live DOM/API healthcheck for 뮤직치직 (ytm-chzzk).

Modes:
  --mode static : Validates manifest.json, selectors.json, JS syntax, and fixture selectors.
  --mode live   : Runs static checks + Playwright live probes against YouTube Music and Chzzk.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT_DIR / "chzzk-ytm-chatbot"
SELECTORS_PATH = ROOT_DIR / "selectors.json"
MANIFEST_PATH = EXT_DIR / "manifest.json"

CHROME_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
SONGS_FILTER_PARAMS = "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D"

CHZZK_FIXTURE_HTML = """<!doctype html>
<html lang="ko"><body>
  <aside id="aside-chatting">
    <div role="log" class="live_chatting_list_wrapper__test">
      <div class="_chatting_message_abc">
        <button class="_nickname_abc"><span class="_text_nick">시청자</span></button>
        <span class="_text_msg">!노래</span>
      </div>
    </div>
    <div>
      <textarea class="_input_abc" placeholder="채팅"></textarea>
      <button id="send_chat_or_donate" type="button">채팅</button>
    </div>
  </aside>
</body></html>"""


def record(results: list[dict[str, str]], name: str, status: str, detail: str) -> None:
    results.append({"name": name, "status": status, "detail": detail})
    print(f"[{status}] {name}: {detail}")


def run_static_checks(results: list[dict[str, str]]) -> dict[str, str]:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    if manifest.get("manifest_version") != 3:
        record(results, "manifest.mv3", "FAIL", f"Expected manifest_version 3, got {manifest.get('manifest_version')}")
    else:
        record(results, "manifest.mv3", "PASS", f"version={manifest.get('version')}")

    js_files = [
        "background.js",
        "content_ytm.js",
        "ytm_bridge.js",
        "content_chzzk.js",
        "keep_visible.js",
        "popup.js",
    ]
    for fname in js_files:
        fpath = EXT_DIR / fname
        if not fpath.exists():
            record(results, f"file.{fname}", "FAIL", "Missing script file")
            continue
        proc = subprocess.run(["node", "--check", str(fpath)], capture_output=True, text=True)
        if proc.returncode != 0:
            record(results, f"syntax.{fname}", "FAIL", proc.stderr.strip() or "node --check failed")
        else:
            record(results, f"syntax.{fname}", "PASS", "JS syntax OK")

    selectors_raw = json.loads(SELECTORS_PATH.read_text(encoding="utf-8"))
    chzzk_sel = selectors_raw.get("chzzk")
    required_keys = ["chatList", "chatMessageText", "chatInput", "sendButton"]
    if not isinstance(chzzk_sel, dict):
        record(results, "selectors.json", "FAIL", "Missing 'chzzk' object in selectors.json")
        return {}

    missing = [k for k in required_keys if not str(chzzk_sel.get(k, "")).strip()]
    if missing:
        record(results, "selectors.json", "FAIL", f"Missing/empty keys: {', '.join(missing)}")
    else:
        record(
            results,
            "selectors.json",
            "PASS",
            f"schemaVersion={selectors_raw.get('schemaVersion')}, updatedAt={selectors_raw.get('updatedAt')}",
        )

    # Check consistency with background.js defaults (informational warning if hotfixed ahead of release)
    bg_text = (EXT_DIR / "background.js").read_text(encoding="utf-8")
    m = re.search(r"DEFAULT_SETTINGS\s*=\s*\{.*?selectors:\s*\{(.*?)\n  \}", bg_text, re.S)
    if m:
        block = m.group(1)
        drifted = [k for k in required_keys if chzzk_sel.get(k) and chzzk_sel[k] not in block]
        if drifted:
            record(
                results,
                "selectors.sync_diff",
                "WARN",
                f"selectors.json differs from bundled background.js defaults on: {', '.join(drifted)}",
            )
        else:
            record(results, "selectors.sync_diff", "PASS", "selectors.json matches bundled defaults")

    return {k: str(chzzk_sel.get(k, "")).strip() for k in required_keys}


def launch_chromium(playwright):
    chrome_bin = (
        shutil.which("google-chrome")
        or shutil.which("chromium")
        or shutil.which("chromium-browser")
        or ("/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
    )
    try:
        return playwright.chromium.launch(headless=True, args=["--no-sandbox"])
    except Exception:
        if not chrome_bin:
            raise
        return playwright.chromium.launch(
            executable_path=chrome_bin,
            headless=True,
            args=["--headless=new", "--no-sandbox"],
        )


def validate_selectors_in_fixture(chzzk_sel: dict[str, str], results: list[dict[str, str]]) -> None:
    if not chzzk_sel:
        return
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        record(results, "fixture.playwright", "WARN", f"Playwright not installed ({exc})")
        return

    with sync_playwright() as p:
        browser = launch_chromium(p)
        page = browser.new_page()
        page.set_content(CHZZK_FIXTURE_HTML)
        eval_res = page.evaluate(
            """(sel) => {
                const out = {};
                const frag = document.createDocumentFragment();
                for (const [key, val] of Object.entries(sel)) {
                    try {
                        frag.querySelector(val);
                        out[key] = { validSyntax: true, count: document.querySelectorAll(val).length };
                    } catch (err) {
                        out[key] = { validSyntax: false, error: String(err) };
                    }
                }
                return out;
            }""",
            chzzk_sel,
        )
        browser.close()

    bad = [k for k, v in eval_res.items() if not v.get("validSyntax") or v.get("count", 0) < 1]
    if bad:
        record(results, "fixture.chzzk_selectors", "FAIL", f"Failed in fixture: {bad} -> {eval_res}")
    else:
        record(results, "fixture.chzzk_selectors", "PASS", "All Chzzk selectors valid CSS and match fixture")


def fetch_active_chzzk_channel() -> str | None:
    url = "https://api.chzzk.naver.com/service/v1/lives?size=5&sortType=POPULAR"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": CHROME_UA, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        rows = payload.get("content", {}).get("data") or []
        for row in rows:
            channel_id = (row.get("channel") or {}).get("channelId")
            if channel_id:
                return str(channel_id)
    except Exception:
        return None
    return None


def run_live_checks(chzzk_sel: dict[str, str], results: list[dict[str, str]]) -> None:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = launch_chromium(p)
        ctx = browser.new_context(
            user_agent=CHROME_UA,
            locale="ko-KR",
            viewport={"width": 1280, "height": 800},
        )

        # 1) Live YouTube Music DOM & Innertube Search check
        ytm_page = ctx.new_page()
        try:
            ytm_page.goto("https://music.youtube.com/", wait_until="domcontentloaded", timeout=25000)
            ytm_page.wait_for_timeout(4500)
            ytm_url = ytm_page.url
            if "consent.youtube.com" in ytm_url or "consent.google.com" in ytm_url:
                record(results, "live.ytm", "WARN", f"Redirected to consent page ({ytm_url})")
            else:
                ytm_probe = ytm_page.evaluate(
                    """async (params) => {
                        const app = document.querySelector("ytmusic-app");
                        const playerBar = document.querySelector("ytmusic-player-bar");
                        const apiKey = window.ytcfg?.get?.("INNERTUBE_API_KEY") || "";
                        const context = window.ytcfg?.get?.("INNERTUBE_CONTEXT") || null;
                        const proto = customElements?.get?.("ytmusic-menu-service-item-renderer")?.prototype;
                        const hasHandleCommand =
                            typeof proto?.handleCommand === "function" ||
                            typeof document.createElement("ytmusic-menu-service-item-renderer")?.handleCommand === "function";

                        let searchOk = false;
                        let searchDetail = "";
                        let sampleVideoId = "";
                        if (apiKey && context) {
                            try {
                                const resp = await fetch(`/youtubei/v1/search?key=${encodeURIComponent(apiKey)}`, {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ context, query: "Supernova aespa", params })
                                });
                                if (!resp.ok) {
                                    searchDetail = `HTTP ${resp.status}`;
                                } else {
                                    const data = await resp.json();
                                    const findTrack = (obj) => {
                                        if (!obj || typeof obj !== "object") return null;
                                        if (obj.musicResponsiveListItemRenderer) {
                                            const r = obj.musicResponsiveListItemRenderer;
                                            const vid = r?.playlistItemData?.videoId || r?.navigationEndpoint?.watchEndpoint?.videoId || "";
                                            const runs = r?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
                                            const title = runs.map(x => x.text || "").join("").trim();
                                            if (vid && title) return { vid, title };
                                        }
                                        if (Array.isArray(obj)) {
                                            for (const item of obj) {
                                                const hit = findTrack(item);
                                                if (hit) return hit;
                                            }
                                            return null;
                                        }
                                        for (const k of Object.keys(obj)) {
                                            const hit = findTrack(obj[k]);
                                            if (hit) return hit;
                                        }
                                        return null;
                                    };
                                    const track = findTrack(data);
                                    if (track) {
                                        searchOk = true;
                                        sampleVideoId = track.vid;
                                        searchDetail = `${track.title} (${track.vid})`;
                                    } else {
                                        searchDetail = "musicResponsiveListItemRenderer not matched in response";
                                    }
                                }
                            } catch (e) {
                                searchDetail = String(e);
                            }
                        } else {
                            searchDetail = "INNERTUBE_API_KEY/CONTEXT missing";
                        }

                        return {
                            hasApp: Boolean(app),
                            hasGetState: typeof app?.getState === "function",
                            hasPlayerBarEl: Boolean(playerBar),
                            hasPlayerBarDef: Boolean(customElements?.get?.("ytmusic-player-bar")),
                            hasApiKey: Boolean(apiKey),
                            hasContext: Boolean(context),
                            hasHandleCommand,
                            searchOk,
                            sampleVideoId,
                            searchDetail
                        };
                    }""",
                    SONGS_FILTER_PARAMS,
                )
                player_bar_watch_ok = ytm_probe["hasPlayerBarEl"]
                watch_detail = ""
                if ytm_probe.get("sampleVideoId"):
                    try:
                        ytm_page.goto(
                            f"https://music.youtube.com/watch?v={ytm_probe['sampleVideoId']}",
                            wait_until="domcontentloaded",
                            timeout=25000,
                        )
                        ytm_page.wait_for_selector("ytmusic-player-bar", state="attached", timeout=8000)
                        ytm_page.wait_for_timeout(1200)
                        watch_probe = ytm_page.evaluate(
                            """() => {
                                const bar = document.querySelector("ytmusic-player-bar");
                                const titleEl =
                                    bar?.querySelector(".title.style-scope.ytmusic-player-bar") ||
                                    bar?.querySelector("yt-formatted-string.title");
                                const bylineEl =
                                    bar?.querySelector(".byline.style-scope.ytmusic-player-bar") ||
                                    bar?.querySelector("yt-formatted-string.byline");
                                const playBtn = bar?.querySelector("#play-pause-button");
                                return {
                                    hasBar: Boolean(bar),
                                    hasTitleEl: Boolean(titleEl),
                                    hasBylineEl: Boolean(bylineEl),
                                    title: (titleEl?.textContent || "").trim(),
                                    hasPlayBtn: Boolean(playBtn)
                                };
                            }"""
                        )
                        player_bar_watch_ok = bool(
                            watch_probe.get("hasBar")
                            and watch_probe.get("hasTitleEl")
                            and watch_probe.get("hasPlayBtn")
                        )
                        watch_detail = (
                            f"watchBar={watch_probe.get('hasBar')}, "
                            f"titleEl={watch_probe.get('hasTitleEl')}, btn={watch_probe.get('hasPlayBtn')}"
                        )
                    except Exception as w_exc:
                        watch_detail = f"watch check={type(w_exc).__name__}"

                missing_ytm = [
                    name
                    for name, flag in [
                        ("ytmusic-app", ytm_probe["hasApp"]),
                        ("app.getState", ytm_probe["hasGetState"]),
                        ("ytmusic-player-bar", player_bar_watch_ok or ytm_probe["hasPlayerBarDef"]),
                        ("INNERTUBE_API_KEY", ytm_probe["hasApiKey"]),
                        ("INNERTUBE_CONTEXT", ytm_probe["hasContext"]),
                        ("handleCommand", ytm_probe["hasHandleCommand"]),
                        ("search.parser", ytm_probe["searchOk"]),
                    ]
                    if not flag
                ]
                if missing_ytm:
                    record(
                        results,
                        "live.ytm",
                        "FAIL",
                        f"Missing YTM hooks: {', '.join(missing_ytm)} | detail={ytm_probe.get('searchDetail')} | {watch_detail}",
                    )
                else:
                    record(
                        results,
                        "live.ytm",
                        "PASS",
                        f"YTM app/bridge/search/player-bar OK (sample={ytm_probe.get('searchDetail')}, {watch_detail})",
                    )
        except Exception as exc:
            record(results, "live.ytm", "FAIL", f"Navigation/evaluation error: {exc}")
        finally:
            ytm_page.close()

        # 2) Live Chzzk DOM check
        channel_id = fetch_active_chzzk_channel()
        chzzk_page = ctx.new_page()
        try:
            if not channel_id:
                chzzk_page.goto("https://chzzk.naver.com/lives", wait_until="domcontentloaded", timeout=20000)
                chzzk_page.wait_for_timeout(3000)
                channel_id = chzzk_page.evaluate(
                    """() => {
                        const a = document.querySelector('a[href^="/live/"]');
                        if (!a) return null;
                        const m = a.getAttribute("href").match(/^\\/live\\/([a-zA-Z0-9]+)/);
                        return m ? m[1] : null;
                    }"""
                )

            if not channel_id:
                record(results, "live.chzzk", "WARN", "Could not find an active Chzzk live channel ID")
            else:
                live_url = f"https://chzzk.naver.com/live/{channel_id}"
                chzzk_page.goto(live_url, wait_until="domcontentloaded", timeout=25000)
                try:
                    chzzk_page.wait_for_selector('#aside-chatting, [role="log"]', timeout=12000)
                except Exception:
                    pass
                chzzk_page.wait_for_timeout(4000)

                probe = chzzk_page.evaluate(
                    """(sel) => {
                        const q = (s) => {
                            try { return Array.from(document.querySelectorAll(s)); }
                            catch { return []; }
                        };
                        const aside = document.querySelector("#aside-chatting");
                        const lists = q(sel.chatList);
                        const msgs = q(sel.chatMessageText);
                        const inputs = q(sel.chatInput);
                        const sends = q(sel.sendButton);
                        const listChildCount = lists[0] ? lists[0].querySelectorAll("[class*='message'], [class*='item']").length : 0;

                        const asideSnippet = aside
                            ? Array.from(aside.querySelectorAll("[id], textarea, [contenteditable], button, [role]"))
                                .slice(0, 12)
                                .map((el) => `${el.tagName.toLowerCase()}#${el.id || ''}.${String(el.className || '').slice(0, 45)}`)
                            : [];

                        return {
                            hasAside: Boolean(aside),
                            chatListCount: lists.length,
                            chatMessageCount: msgs.length,
                            listChildCount,
                            chatInputCount: inputs.length,
                            sendButtonCount: sends.length,
                            asideSnippet,
                            bodyLen: (document.body?.innerText || "").trim().length
                        };
                    }""",
                    chzzk_sel,
                )

                if probe["chatListCount"] == 0:
                    if probe["bodyLen"] < 50:
                        record(results, "live.chzzk", "WARN", f"Page rendered almost empty ({live_url})")
                    else:
                        record(
                            results,
                            "live.chzzk",
                            "FAIL",
                            f"chatList not matched on {live_url}. aside={probe['hasAside']}, candidates={probe['asideSnippet']}",
                        )
                elif probe["listChildCount"] >= 3 and probe["chatMessageCount"] == 0:
                    record(
                        results,
                        "live.chzzk",
                        "FAIL",
                        f"chatList has {probe['listChildCount']} rows but chatMessageText matched 0 on {live_url}. candidates={probe['asideSnippet']}",
                    )
                else:
                    detail = (
                        f"channel={channel_id}, list={probe['chatListCount']}, "
                        f"msgs={probe['chatMessageCount']}, input={probe['chatInputCount']}, "
                        f"send={probe['sendButtonCount']}"
                    )
                    if probe["chatInputCount"] == 0 or probe["sendButtonCount"] == 0:
                        record(
                            results,
                            "live.chzzk",
                            "WARN",
                            f"{detail} (logged-out guest DOM may hide/disable input) | aside={probe['asideSnippet']}",
                        )
                    else:
                        record(results, "live.chzzk", "PASS", detail)
        except Exception as exc:
            record(results, "live.chzzk", "FAIL", f"Chzzk probe error: {exc}")
        finally:
            chzzk_page.close()

        browser.close()


def write_markdown_report(path: Path, mode: str, results: list[dict[str, str]]) -> None:
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    fails = sum(1 for r in results if r["status"] == "FAIL")
    warns = sum(1 for r in results if r["status"] == "WARN")
    overall = "FAIL" if fails else ("WARN" if warns else "PASS")

    lines = [
        f"# DOM Healthcheck Report (`{overall}`)",
        "",
        f"- **Mode**: `{mode}`",
        f"- **Checked at**: `{now_str}`",
        f"- **Summary**: {len(results) - fails - warns} passed, {warns} warnings, {fails} failed",
        "",
        "| Check | Status | Detail |",
        "| --- | --- | --- |",
    ]
    for r in results:
        safe_detail = r["detail"].replace("|", "\\|").replace("\n", " ")
        lines.append(f"| `{r['name']}` | **{r['status']}** | {safe_detail} |")

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="ytm-chzzk DOM/API healthcheck")
    parser.add_argument("--mode", choices=["static", "live"], default="static")
    parser.add_argument("--report", type=Path, default=None, help="Optional Markdown report output path")
    args = parser.parse_args()

    results: list[dict[str, str]] = []
    chzzk_sel = run_static_checks(results)
    validate_selectors_in_fixture(chzzk_sel, results)

    if args.mode == "live":
        run_live_checks(chzzk_sel, results)

    if args.report:
        write_markdown_report(args.report, args.mode, results)

    has_failures = any(r["status"] == "FAIL" for r in results)
    return 1 if has_failures else 0


if __name__ == "__main__":
    sys.exit(main())
