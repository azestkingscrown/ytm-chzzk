import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, "../chzzk-ytm-chatbot");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    const res = fn();
    if (res && typeof res.then === "function") {
      return res.then(
        () => {
          passed++;
          console.log(`PASS: ${name}`);
        },
        (err) => {
          failed++;
          console.error(`FAIL: ${name}\n  ${err.stack || err.message}`);
        }
      );
    }
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}\n  ${err.stack || err.message}`);
  }
  return Promise.resolve();
}

function createBackgroundHarness(initialStorage = {}) {
  const storageData = structuredClone(initialStorage);
  let onInstalledCb = null;
  let onMessageCb = null;

  const chromeMock = {
    runtime: {
      onInstalled: {
        addListener(cb) {
          onInstalledCb = cb;
        }
      },
      onMessage: {
        addListener(cb) {
          onMessageCb = cb;
        }
      }
    },
    storage: {
      local: {
        async get(keys) {
          if (keys == null) return structuredClone(storageData);
          if (typeof keys === "string") {
            return keys in storageData ? { [keys]: structuredClone(storageData[keys]) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) {
              if (k in storageData) out[k] = structuredClone(storageData[k]);
            }
            return out;
          }
          return {};
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) {
            storageData[k] = structuredClone(v);
          }
        }
      }
    }
  };

  const context = {
    chrome: chromeMock,
    Date,
    Promise,
    Set,
    Map,
    Object,
    String,
    Number,
    Boolean,
    Array,
    Math,
    console
  };
  const code = fs.readFileSync(path.join(EXT_DIR, "background.js"), "utf8");
  vm.runInNewContext(code, context, { filename: "background.js" });

  function sendMessage(msg) {
    return new Promise((resolve) => {
      let settled = false;
      const ret = onMessageCb(structuredClone(msg), {}, (resp) => {
        settled = true;
        resolve(structuredClone(resp));
      });
      if (ret !== true && !settled) {
        resolve(undefined);
      }
    });
  }

  return {
    storageData,
    triggerInstalled: () => onInstalledCb(),
    sendMessage
  };
}

async function main() {
  await test("manifest.json valid MV3 v1.1.4 (ytm-chzzk + keep_visible.js) and referenced files exist", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, "1.1.4");
    assert.ok(manifest.name.includes("ytm-chzzk"));
    assert.ok(manifest.content_scripts.some((c) => c.js.includes("keep_visible.js") && c.world === "MAIN"));
    assert.deepEqual(manifest.permissions, ["storage"]);
    assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.background.service_worker)));
    assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.action.default_popup)));
    for (const cs of manifest.content_scripts) {
      for (const jsFile of cs.js) {
        assert.ok(fs.existsSync(path.join(EXT_DIR, jsFile)));
      }
    }
  });

  await test("JS syntax check (node --check) for all scripts", () => {
    for (const f of ["background.js", "content_ytm.js", "content_chzzk.js", "keep_visible.js", "popup.js"]) {
      execFileSync(process.execPath, ["--check", path.join(EXT_DIR, f)]);
    }
  });

  await test("popup.html MV3 CSP compliance (no inline scripts/event handlers)", () => {
    const html = fs.readFileSync(path.join(EXT_DIR, "popup.html"), "utf8");
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
    assert.ok(!/\son[a-z]+\s*=/i.test(html));
    assert.ok(html.includes('<script src="popup.js"></script>'));
  });

  await test("onInstalled initializes settings without clobbering nowPlaying", async () => {
    const h = createBackgroundHarness({
      nowPlaying: { title: "Active", artist: "Art", isPlaying: true, updatedAt: Date.now() }
    });
    await h.triggerInstalled();
    assert.equal(h.storageData.settings.enabled, true);
    assert.equal(h.storageData.settings.songCommand, "!노래");
    assert.equal(h.storageData.nowPlaying.title, "Active");
  });

  await test("onInstalled upgrades legacy string commands, migrates legacy Chzzk selectors, & sanitizes empty/0 cooldown", async () => {
    const h = createBackgroundHarness({
      settings: {
        enabled: false,
        cooldownSec: 0,
        commands: { "!레거시": "구버전 응답" },
        selectors: {
          chatList: '[class*="live_chatting_list_wrapper"]',
          chatMessageText: "  ",
          chatInput: ".my-input",
          sendButton: 'button[class*="live_chatting_input_send_button"]'
        }
      }
    });
    await h.triggerInstalled();
    assert.equal(h.storageData.settings.enabled, false);
    assert.equal(h.storageData.settings.cooldownSec, 1);
    assert.deepEqual(h.storageData.settings.commands["!레거시"], {
      reply: "구버전 응답",
      enabled: true
    });
    assert.ok(h.storageData.settings.selectors.chatList.includes('[role="log"]'));
    assert.ok(h.storageData.settings.selectors.chatMessageText.includes('_chatting_message_'));
    assert.equal(h.storageData.settings.selectors.chatInput, ".my-input");
    assert.ok(h.storageData.settings.selectors.sendButton.includes('#send_chat_or_donate'));
  });

  await test("YTM_NOW_PLAYING updates and clears nowPlaying when title is empty", async () => {
    const h = createBackgroundHarness();
    await h.triggerInstalled();
    await h.sendMessage({ type: "YTM_NOW_PLAYING", title: "Magnetic", artist: "ILLIT", isPlaying: true });
    const r1 = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!노래" });
    assert.equal(r1.reply, "🎵 현재 재생 중: Magnetic - ILLIT");

    await h.sendMessage({ type: "YTM_NOW_PLAYING", title: "", artist: "", isPlaying: false });
    const r2 = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!노래" });
    assert.equal(r2.reply, "현재 재생 중인 유튜브 뮤직 곡이 없습니다.");
  });

  await test("formatTemplate avoids $ pattern injection, avoids double substitution, supports {status} and {args}", async () => {
    const h = createBackgroundHarness();
    await h.triggerInstalled();
    await h.sendMessage({
      type: "YTM_NOW_PLAYING",
      title: "Rock $& $$ {artist}",
      artist: "Singer",
      isPlaying: true
    });
    const r1 = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!노래" });
    assert.equal(r1.reply, "🎵 현재 재생 중: Rock $& $$ {artist} - Singer");

    h.storageData.settings.commands["!요청"] = {
      reply: "[{status}] {args} / {title} - {artist}",
      enabled: true
    };
    const r2 = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!요청   아이유 밤편지  " });
    assert.equal(r2.reply, "[재생 중] 아이유 밤편지 / Rock $& $$ {artist} - Singer");
  });

  await test("custom commands respect 15-min nowPlaying expiry & enabled toggle & !명령어 list", async () => {
    const h = createBackgroundHarness({
      nowPlaying: {
        title: "Yesterday Track",
        artist: "Yesterday Artist",
        isPlaying: true,
        updatedAt: Date.now() - 1000 * 60 * 60 * 24
      }
    });
    await h.triggerInstalled();
    h.storageData.settings.commands["!곡"] = { reply: "{title} / {artist} ({status})", enabled: true };
    h.storageData.settings.commands["!숨김"] = { reply: "숨겨진 응답", enabled: false };

    const rStale = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!곡" });
    assert.equal(rStale.reply, "알 수 없는 곡 / 알 수 없는 아티스트 (대기 중)");

    const rDisabled = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!숨김" });
    assert.deepEqual(rDisabled, { matched: false });

    const rList = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!명령어" });
    assert.ok(rList.reply.includes("!노래"));
    assert.ok(rList.reply.includes("!곡"));
    assert.ok(!rList.reply.includes("!숨김"));
  });

  await test("truncateForChzzk never splits UTF-16 surrogate pairs", async () => {
    const h = createBackgroundHarness();
    await h.triggerInstalled();
    h.storageData.settings.commands["!이모지"] = { reply: "a".repeat(91) + "🔥" + "bcdef", enabled: true };
    const r = await h.sendMessage({ type: "RESOLVE_COMMAND", text: "!이모지" });
    const hasLoneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
      r.reply
    );
    assert.equal(hasLoneSurrogate, false);
    assert.ok(Array.from(r.reply).length <= 95);
    assert.ok(r.reply.endsWith("..."));
    assert.equal(r.reply, "a".repeat(91) + "🔥...");
  });

  await test("PREVIEW_COMMAND formats even when bot disabled and applies prefix/paused/truncation", async () => {
    const h = createBackgroundHarness();
    await h.triggerInstalled();
    h.storageData.settings.enabled = false;
    h.storageData.settings.replyPrefix = "[봇]";
    await h.sendMessage({ type: "YTM_NOW_PLAYING", title: "A".repeat(110), artist: "Art", isPlaying: false });

    const r = await h.sendMessage({ type: "PREVIEW_COMMAND", text: "!노래" });
    assert.equal(r.matched, true);
    assert.ok(r.reply.startsWith("[봇] "));
    assert.equal(Array.from(r.reply).length, 95);
    assert.ok(r.reply.endsWith("..."));
  });

  console.log(`\nUnit/Static Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
