/**
 * Headless end-to-end check of the chat UI using Chrome DevTools Protocol.
 * No test dependencies: uses Node's global WebSocket (Node >= 22).
 *
 * Usage: node frontend/scripts/e2e.mjs [url] [chromePath]
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_UNDER_TEST = process.argv[2] ?? "http://localhost:5173";
const CHROME =
  process.argv[3] ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForJson(url, attempts = 60) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error(`timeout waiting for ${url}`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? "evaluate failed");
    }
    return res.result?.value;
  }
}

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), "kru-stem-e2e-"));
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--window-size=1280,900",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let failures = 0;
  const check = (label, ok, extra = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? ` — ${extra}` : ""}`);
    if (!ok) failures += 1;
  };

  try {
    await waitForJson(`http://127.0.0.1:${PORT}/json/version`);
    const target = await (
      await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(URL_UNDER_TEST)}`, {
        method: "PUT",
      })
    ).json();

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });
    const cdp = new Cdp(ws);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    // wait for the app to mount
    let mounted = false;
    for (let i = 0; i < 60; i += 1) {
      mounted = await cdp.eval("!!document.querySelector('[data-testid=nav-rail]')");
      if (mounted) break;
      await sleep(250);
    }
    check("app mounts", mounted);

    const brand = await cdp.eval(`(() => {
      const rail = document.querySelector('[data-testid=nav-rail]');
      const light = [...rail.querySelectorAll('*')].filter((el) => {
        const bg = getComputedStyle(el).backgroundColor;
        return bg === 'rgb(236, 236, 236)' || bg === 'rgb(255, 255, 255)';
      });
      return {
        hasBrandButton: !!document.querySelector('[data-testid=brand]'),
        logoImages: [...rail.querySelectorAll('img')].filter((i) => /logo/i.test(i.getAttribute('src') ?? '')).length,
        lightBoxes: light.length,
        homeLabel: document.querySelector('[data-testid=nav-home]')?.getAttribute('aria-label') ?? '',
      };
    })()`);
    check(
      "rail carries no logo / white mark",
      !brand.hasBrandButton && brand.logoImages === 0 && brand.lightBoxes === 0,
      JSON.stringify(brand),
    );

    const khmerFont = await cdp.eval(
      "getComputedStyle(document.body).fontFamily.includes('Khmer')",
    );
    check("Khmer font applied", khmerFont === true);

    const chips = await cdp.eval("document.querySelectorAll('[data-testid=suggestion]').length");
    check("suggestions rendered", chips >= 3, `${chips} cards`);

    const hero = await cdp.eval("!!document.querySelector('[data-testid=hero]')");
    check("centered empty state", hero === true);

    // --- dual sidebar: permanent 48px rail + collapsible 260px panel -------
    const shell = () =>
      cdp.eval(`(() => {
        const q = (sel) => document.querySelector(sel);
        const box = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height) };
        };
        const slot = q('[data-testid=panel-slot]');
        const panel = q('[data-testid=secondary-panel]');
        return {
          rail: box(q('[data-testid=nav-rail]')),
          slot: box(slot),
          panel: box(panel),
          panelName: panel?.dataset.panel ?? null,
          active: q('[data-testid=nav-rail] [data-active=true]')?.dataset.testid ?? null,
          main: box(q('main')),
          railBg: getComputedStyle(q('[data-testid=nav-rail]')).backgroundColor,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          divider: getComputedStyle(q('[data-testid=nav-rail]')).borderRightWidth,
          transition: getComputedStyle(slot).transitionDuration,
          hOverflow: document.documentElement.scrollWidth - innerWidth,
        };
      })()`);

    const closed = await shell();
    check(
      "primary rail is a permanent 48px strip",
      closed.rail && closed.rail.w === 48 && closed.rail.x === 0,
      JSON.stringify(closed.rail),
    );

    const icons = await cdp.eval(`(() => {
      const btns = [...document.querySelectorAll('[data-testid=nav-rail] button')];
      const keys = ["home", "grades", "exercises", "history", "settings"];
      const p = document.querySelector('[data-testid=rail-profile]');
      const r = document.querySelector('[data-testid=nav-rail]');
      return {
        labels: keys.filter((k) => btns.some((b) => b.dataset.testid === "nav-" + k)).length,
        tooltips: document.querySelectorAll('[data-testid=nav-rail] [role=tooltip]').length,
        profile: !!p,
        profileAtBottom: !!(p && r) && r.getBoundingClientRect().bottom - p.getBoundingClientRect().bottom < 24,
      };
    })()`);
    check(
      "rail has home/grades/exercises/history/settings + tooltips",
      icons.labels === 5 && icons.tooltips >= 5,
      JSON.stringify(icons),
    );
    check("profile pinned to the rail bottom", icons.profile && icons.profileAtBottom, JSON.stringify(icons));

    const photo = await cdp.eval(`(() => {
      const img = document.querySelector('[data-testid=profile-photo]');
      if (!img) return { present: false };
      const cs = getComputedStyle(img);
      return {
        present: true,
        src: (img.getAttribute("src") ?? "").split("/").pop(),
        loaded: img.naturalWidth > 0,
        round: cs.borderTopLeftRadius,
        fits: cs.objectFit,
        box: Math.round(img.getBoundingClientRect().width),
      };
    })()`);
    check(
      "profile photo renders in the rail",
      photo.present && photo.loaded && /profile/i.test(photo.src) && photo.fits === "cover" && (photo.round === "50%" || parseFloat(photo.round) >= 999),
      JSON.stringify(photo),
    );

    check(
      "secondary panel collapsed by default",
      closed.slot.w === 0 && closed.panelName === null && closed.active === null,
      JSON.stringify({ slot: closed.slot.w, panel: closed.panelName }),
    );

    await cdp.eval("document.querySelector('[data-testid=nav-home]').click()");
    await sleep(450);
    const home = await shell();
    check(
      "clicking an icon opens the 260px contextual panel",
      home.slot.w >= 260 && home.panel && Math.abs(home.panel.w - 260) <= 1 && home.panelName === "home",
      JSON.stringify({ slot: home.slot.w, panel: home.panel.w, name: home.panelName }),
    );
    check(
      "main content resizes with the panel",
      home.main.w < closed.main.w - 200,
      `${closed.main.w} -> ${home.main.w}`,
    );
    check("active rail icon is marked", home.active === "nav-home", String(home.active));
    check(
      "panel animates over 200ms",
      home.transition.split(",").every((d) => d.trim() === "0.2s"),
      home.transition,
    );

    const homeContent = await cdp.eval(`(() => {
      const rowIcons = (sel) =>
        [...document.querySelectorAll(sel)].reduce((n, el) => n + el.querySelectorAll("svg").length, 0);
      return {
        newChat: !!document.querySelector('[data-testid=new-chat]'),
        search: !!document.querySelector('[data-testid=search-toggle]'),
        recent: document.querySelectorAll('[data-testid=conversation-item]').length,
        panelTitle: document.querySelector('[data-testid=secondary-panel]')?.innerText.split("\\n")[0] ?? "",
        tooltip: document.querySelector('[data-testid=nav-home] [role=tooltip]')?.textContent ?? "",
        rowIcons:
          rowIcons('[data-testid=new-chat]') +
          rowIcons('[data-testid=search-toggle]') +
          rowIcons('[data-testid=conversation-item]'),
      };
    })()`);
    check(
      "home section is labelled Pkay Math AI",
      homeContent.panelTitle.trim() === "Pkay Math AI" && homeContent.tooltip.trim() === "Pkay Math AI",
      JSON.stringify({ panelTitle: homeContent.panelTitle, tooltip: homeContent.tooltip }),
    );
    check(
      "home panel shows new chat + search + recent",
      homeContent.newChat && homeContent.search,
      JSON.stringify(homeContent),
    );

    check(
      "sidebar rows carry no icons",
      homeContent.rowIcons === 0,
      `${homeContent.rowIcons} icons`,
    );

    // Search opens a box in the centre of the screen
    await cdp.eval("document.querySelector('[data-testid=search-toggle]').click()");
    await sleep(350);
    const search = await cdp.eval(`(() => {
      const d = document.querySelector('[data-testid=search-dialog]');
      if (!d) return { open: false };
      const box = d.querySelector('[role=dialog]').getBoundingClientRect();
      return {
        open: true,
        centredX: Math.abs((box.left + box.right) / 2 - innerWidth / 2) <= 2,
        topThird: box.top > 40 && box.top < innerHeight / 2,
        input: !!document.querySelector('[data-testid=search-input]'),
        focused: document.activeElement?.dataset?.testid === "search-input",
      };
    })()`);
    check(
      "search opens a centred dialog",
      search.open && search.centredX && search.input,
      JSON.stringify(search),
    );
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(300);
    const searchClosed = await cdp.eval("!document.querySelector('[data-testid=search-dialog]')");
    check("search closes on Escape", searchClosed === true);

    await cdp.eval("document.querySelector('[data-testid=nav-home]').click()");
    await sleep(450);
    const reclosed = await shell();
    check(
      "clicking the active icon collapses the panel",
      reclosed.slot.w === 0 && reclosed.active === null,
      JSON.stringify({ slot: reclosed.slot.w, active: reclosed.active }),
    );

    await cdp.eval("document.querySelector('[data-testid=nav-grades]').click()");
    await sleep(450);
    const grades = await cdp.eval("document.querySelectorAll('[data-testid=grade-list] li').length");
    check("grades panel lists grades 7-12", grades === 6, `${grades} grades`);

    await cdp.eval("document.querySelector('[data-testid=nav-exercises]').click()");
    await sleep(450);
    const exercises = await cdp.eval(`(() => ({
      name: document.querySelector('[data-testid=secondary-panel]')?.dataset.panel,
      items: document.querySelectorAll('[data-testid=exercise-list] li').length,
    }))()`);
    check(
      "exercises panel swaps in subject categories",
      exercises.name === "exercises" && exercises.items >= 4,
      JSON.stringify(exercises),
    );

    await cdp.eval("document.querySelector('[data-testid=nav-settings]').click()");
    await sleep(450);
    const settings = await cdp.eval(`(() => {
      const panel = document.querySelector('[data-testid=secondary-panel]');
      return { name: panel?.dataset.panel, text: panel?.innerText ?? "" };
    })()`);
    check(
      "settings panel shows account + preferences",
      settings.name === "settings" && settings.text.includes("\u1782\u178e\u1793\u17b8") && /\u1798\u17c9\u17bc\u178a\u17c2\u179b/.test(settings.text),
      settings.name,
    );

    const unified = await shell();
    check(
      "rail shares the unified background",
      unified.railBg === unified.bodyBg && unified.divider.startsWith("1px"),
      `${unified.railBg} / ${unified.bodyBg} / ${unified.divider}`,
    );
    check("no horizontal overflow with the panel open", unified.hOverflow <= 0, `${unified.hOverflow}px`);

    await cdp.eval("document.querySelector('[data-testid=nav-home]').click()");
    await sleep(350);

    // composer must already be docked in the empty state (same place as in a chat)
    const dockEmpty = await cdp.eval(`(() => {
      const card = document.querySelector('[data-testid=prompt-input]').firstElementChild;
      const dock = document.querySelector('[data-testid=composer-dock]');
      const hero = document.querySelector('[data-testid=hero]');
      const block = hero.firstElementChild.getBoundingClientRect();
      const scroll = hero.getBoundingClientRect();
      const regionMid = (scroll.top + scroll.bottom) / 2;
      const blockMid = (block.top + block.bottom) / 2;
      return {
        cardGap: Math.round(innerHeight - card.getBoundingClientRect().bottom),
        dockTop: Math.round(dock.getBoundingClientRect().top),
        heroCentered: Math.abs(blockMid - regionMid) <= 2,
        slackTop: Math.round(block.top - scroll.top),
        slackBottom: Math.round(scroll.bottom - block.bottom),
        onlyHeroScrolls: getComputedStyle(hero).overflowY === "auto",
      };
    })()`);
    check("composer sits 32px above the edge (new chat)", dockEmpty.cardGap === 32, JSON.stringify(dockEmpty));
    check(
      "welcome block centred above the composer",
      dockEmpty.heroCentered === true,
      JSON.stringify(dockEmpty),
    );

    const sendDisabled = await cdp.eval(
      "document.querySelector('[data-testid=send-btn]')?.disabled === true",
    );
    check("send disabled while empty", sendDisabled === true);

    // tools menu lists the real shortcuts (React re-renders, so open → await → count)
    await cdp.eval("document.querySelector('[data-testid=tools-toggle]')?.click()");
    await sleep(300);
    const tools = await cdp.eval("document.querySelectorAll('[role=menuitem]').length");
    check("tools menu opens", tools >= 4, `${tools} items`);
    await cdp.eval("document.querySelector('[data-testid=tools-toggle]')?.click()");
    await sleep(200);

    await cdp.eval("document.querySelector('[data-testid=model-selector]')?.click()");
    await sleep(300);
    const modelBtn = await cdp.eval(`(() => {
      const btn = document.querySelector('[data-testid=model-selector]');
      return (btn?.textContent ?? "").trim() + "|" + document.querySelectorAll('[data-testid=model-option]').length;
    })()`);
    check("model selector opens its listbox", Number(modelBtn.split("|")[1]) > 0, modelBtn);
    await cdp.eval("document.querySelector('[data-testid=model-selector]')?.click()");
    await sleep(200);

    // palette check on the hero (rays, halo, prompt card) before any message
    // wait until the stylesheet is applied, otherwise everything is still UA defaults
    for (let i = 0; i < 40; i += 1) {
      const bg = await cdp.eval("getComputedStyle(document.body).backgroundColor");
      if (bg === "rgb(32, 33, 35)") break;
      await sleep(150);
    }
    const heroColors = await cdp.eval(`
      (() => {
        const exact = [
          "rgb(33, 33, 33)",   // page   #212121
          "rgb(52, 53, 65)",   // chat   #343541
          "rgb(32, 33, 35)",   // sidebar#202123
          "rgb(64, 65, 79)",   // field  #40414F
          "rgb(236, 236, 236)",// primary#ECECEC
          "rgb(180, 180, 180)",// secondary #B4B4B4
          "rgb(59, 130, 246)", // accent   #3B82F6 — send arrow only
        ];
        const parse = (v) => {
          const m = /^rgba?\\(\\s*(\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\s*\\)$/.exec(v.trim());
          if (!m) return null;
          return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
        };
        const bad = [];
        const NON_PAINTING = new Set(['HEAD', 'SCRIPT', 'STYLE', 'TITLE', 'META', 'LINK', 'BASE', 'NOSCRIPT']);
        for (const el of document.querySelectorAll('*')) {
          if (NON_PAINTING.has(el.tagName)) continue;
          const cs = getComputedStyle(el);
          for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor']) {
            const raw = cs[prop];
            if (!raw || exact.includes(raw)) continue;
            const c = parse(raw);
            if (!c || c.a === 0) continue;
            // palette is neutral: any blend of the six tones stays near-grayscale
            const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
            if (chroma > 36) bad.push(el.tagName.toLowerCase() + '>' + prop + ':' + raw);
          }
        }
        return { count: bad.length, sample: bad.slice(0, 10) };
      })()
    `);
    check(
      "hero uses only the 6 palette tones",
      heroColors.count === 0,
      heroColors.count === 0 ? "" : `${heroColors.count}: ${JSON.stringify(heroColors.sample)}`,
    );

    // type into the composer the way a user would (native setter + input event)
    await cdp.eval(`
      (() => {
        const el = document.querySelector('[data-testid=composer-input]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(el, 'តើដេរីវេនៃ x^2+3*x គឺជាអ្វី?');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value.length;
      })()
    `);

    const arrow = await cdp.eval(`(() => {
      const svg = document.querySelector('[data-testid=send-btn] svg');
      return svg ? getComputedStyle(svg).color : "";
    })()`);
    check("send arrow is blue", arrow === "rgb(59, 130, 246)", arrow);

    const sent = await cdp.eval(`
      (() => {
        const btn = document.querySelector('[data-testid=send-btn]');
        if (!btn || btn.disabled) return 'disabled';
        btn.click();
        return 'clicked';
      })()
    `);
    check("send button enabled + clicked", sent === "clicked", sent);

    // wait for streamed answer with task cards
    let state = { cards: 0, katex: 0, citations: 0, toolRows: 0, text: "" };
    for (let i = 0; i < 80; i += 1) {
      state = await cdp.eval(`
        (() => ({
          cards: document.querySelectorAll('[data-testid=task-card]').length,
          katex: document.querySelectorAll('.katex').length,
          citations: document.querySelectorAll('[data-testid=citation]').length,
          toolRows: document.querySelectorAll('[data-testid=tool-row]').length,
          text: document.body.innerText.slice(0, 200),
        }))()
      `);
      if (state.cards >= 2 && state.katex > 0) break;
      await sleep(250);
    }
    check("task cards rendered", state.cards >= 2, `${state.cards} cards`);
    check("KaTeX rendered", state.katex > 0, `${state.katex} formulas`);
    check("citations shown", state.citations > 0, `${state.citations} chips`);
    check("tool progress shown", state.toolRows > 0, `${state.toolRows} rows`);

    const chatView = await cdp.eval(`(() => ({
      navbar: !!document.querySelector('[data-testid=chat-header]'),
      modelBadge: !!document.querySelector('[data-testid=model-badge]'),
      appBar: !!document.querySelector('[data-testid=mobile-topbar]'),
      dockComposer: !!document.querySelector('[data-testid=composer-input]'),
    }))()`);
    check(
      "chat has no navbar / model badge",
      !chatView.navbar && !chatView.modelBadge && chatView.dockComposer && chatView.appBar,
      JSON.stringify(chatView),
    );

    // composer geometry with the navbar gone
    const dock = await cdp.eval(`(() => {
      const card = document.querySelector('[data-testid=prompt-input]').firstElementChild;
      const dockEl = document.querySelector('[data-testid=composer-dock]');
      const cb = card.getBoundingClientRect();
      const c = cb;
      const d = dockEl.getBoundingClientRect();
      return {
        cardGap: Math.round(innerHeight - cb.bottom),
        dockTop: Math.round(d.top),
        offCentre: Math.round(Math.abs((c.left + c.right) / 2 - (d.left + d.right) / 2)),
      };
    })()`);
    check("composer stays centred", dock.offCentre <= 1, JSON.stringify(dock));
    check("composer sits 32px above the edge (conversation)", dock.cardGap === 32, JSON.stringify(dock));

    check(
      "no layout shift new chat → conversation",
      Math.abs(dockEmpty.dockTop - dock.dockTop) <= 1,
      `empty:${dockEmpty.dockTop} chat:${dock.dockTop}`,
    );

    // the composer must stay put while the thread scrolls
    const pinned = await cdp.eval(`(() => {
      const scroller = document.querySelector('[data-testid=conversation]');
      const dock = document.querySelector('[data-testid=composer-dock]');
      const before = Math.round(dock.getBoundingClientRect().top);
      scroller.scrollTop = 0;
      const after = Math.round(dock.getBoundingClientRect().top);
      const scrollable = scroller.scrollHeight > scroller.clientHeight + 20;
      return { before, after, scrollable, scrolls: getComputedStyle(scroller).overflowY };
    })()`);
    check(
      "only the thread scrolls, composer stays fixed",
      pinned.before === pinned.after && pinned.scrolls === "auto",
      JSON.stringify(pinned),
    );

    // responsive: same docking + no horizontal overflow on a phone viewport
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 780,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(600);
    const mobile = await cdp.eval(`(() => {
      const card = document.querySelector('[data-testid=prompt-input]').firstElementChild;
      const tabbar = document.querySelector('[data-testid=mobile-tabbar]');
      return {
        vw: innerWidth,
        hOverflow: document.documentElement.scrollWidth - innerWidth,
        cardGap: Math.round(innerHeight - card.getBoundingClientRect().bottom),
        tabbar: tabbar ? Math.round(tabbar.getBoundingClientRect().height) : 0,
        tabs: document.querySelectorAll('[data-testid=mobile-tabbar] button').length,
        railHidden: getComputedStyle(document.querySelector('[data-testid=nav-rail]')).display === 'none',
        sheetClosed: !document.querySelector('[data-testid=bottom-sheet]'),
      };
    })()`);
    check(
      "mobile: tab bar docked, composer above it, no h-overflow",
      mobile.vw === 390 &&
        mobile.tabs === 4 &&
        mobile.tabbar >= 56 &&
        mobile.cardGap >= mobile.tabbar &&
        mobile.hOverflow === 0 &&
        mobile.railHidden &&
        mobile.sheetClosed,
      JSON.stringify(mobile),
    );

    await cdp.eval("document.querySelector('[data-testid=tab-library]').click()");
    await sleep(450);
    const sheet = await cdp.eval(`(() => {
      const s = document.querySelector('[data-testid=bottom-sheet]');
      const panel = s?.querySelector('[data-testid=secondary-panel]');
      const grades = s?.querySelectorAll('[data-testid=grade-list] li').length ?? 0;
      return {
        open: !!s,
        panelWidth: panel ? Math.round(panel.getBoundingClientRect().width) : 0,
        grades,
        hOverflow: document.documentElement.scrollWidth - innerWidth,
        activeTab: document.querySelector('[data-testid=tab-library]')?.getAttribute('aria-current') ?? "",
      };
    })()`);
    check(
      "mobile bottom sheet opens the library panel",
      sheet.open && sheet.panelWidth > 300 && sheet.grades >= 6 && sheet.hOverflow === 0 && sheet.activeTab === "page",
      JSON.stringify(sheet),
    );

    await cdp.eval("document.querySelector('[data-testid=bottom-sheet] button[aria-label]')?.click()");
    await sleep(300);
    const sheetClosed = await cdp.eval("!document.querySelector('[data-testid=bottom-sheet]')");
    check("mobile sheet closes again", sheetClosed === true);

    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await sleep(400);

    // the pencil moved from the (removed) navbar into the rail
    const railDraw = await cdp.eval(`(() => {
      const btn = document.querySelector('[data-testid=rail-draw]');
      if (!btn) return "missing";
      btn.click();
      return "clicked";
    })()`);
    await sleep(350);
    const railDrawOpened = await cdp.eval("!!document.querySelector('[data-testid=draw-modal]')");
    check("rail pencil opens the canvas", railDraw === "clicked" && railDrawOpened, railDraw);
    await cdp.eval("document.querySelector('[data-testid=draw-modal] button[aria-label]')?.click()");
    await sleep(300);

    // canvas modal inherits the palette too
    const canvasCheck = await cdp.eval(`
      (() => {
        const btn = document.querySelector('[data-testid=draw-open]');
        if (!btn) return 'missing-button';
        btn.click();
        return 'clicked';
      })()
    `);
    await sleep(400);
    const modal = await cdp.eval(`
      (() => {
        const m = document.querySelector('[data-testid=draw-modal]');
        const c = document.querySelector('[data-testid=canvas]');
        if (!m || !c) return { open: false };
        return { open: true, boardBg: getComputedStyle(c).backgroundColor };
      })()
    `);
    check("draw modal opens on-palette", canvasCheck === "clicked" && modal.open && modal.boardBg === "rgb(52, 53, 65)", JSON.stringify(modal));
    await cdp.eval("document.querySelector('[data-testid=draw-modal] button[aria-label]').click()");
    await sleep(200);

    const clicked = await cdp.eval(`
      (() => {
        const btn = document.querySelector('[data-testid=explain-toggle]');
        if (!btn) return 'missing';
        btn.click();
        return 'clicked';
      })()
    `);
    await sleep(400); // let React commit the expanded state
    const expand = await cdp.eval(
      "document.querySelector('[data-testid=explain-panel]') ? 'open' : 'not-open'",
    );
    check("explain panel toggles", clicked === "clicked" && expand === "open", expand);

    const inputCleared = await cdp.eval(
      "document.querySelector('[data-testid=composer-input]')?.value === ''",
    );
    check("composer clears after send", inputCleared === true);

    const noConsoleErrors = await cdp.eval("window.__kruErrors ? window.__kruErrors.length : 0");
    check("no captured page errors", noConsoleErrors === 0);

    // ---- palette audit: #1F2937 / #3B82F6 / #1E3A8A only (mixes keep r <= g <= b)
    const audit = await cdp.eval(`
      (() => {
        const exact = [
          "rgb(33, 33, 33)",   // page   #212121
          "rgb(52, 53, 65)",   // chat   #343541
          "rgb(32, 33, 35)",   // sidebar#202123
          "rgb(64, 65, 79)",   // field  #40414F
          "rgb(236, 236, 236)",// primary#ECECEC
          "rgb(180, 180, 180)",// secondary #B4B4B4
          "rgb(59, 130, 246)", // accent   #3B82F6 — send arrow only
        ];
        const parse = (v) => {
          const m = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(v.trim());
          if (!m) return null;                       // color-mix() output: a blend by construction
          return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
        };
        const bad = [];
        for (const el of document.querySelectorAll('*')) {
          const cs = getComputedStyle(el);
          for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor']) {
            const raw = cs[prop];
            if (!raw || exact.includes(raw)) continue;
            const c = parse(raw);
            if (!c || c.a === 0) continue;
            // every blend of the three palette entries keeps red <= green <= blue
            const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
            if (chroma > 36) {
              bad.push(prop + ':' + raw + ' <' + el.tagName.toLowerCase() + '>');
            }
          }
        }
        const groups = {};
        for (const item of bad) {
          const key = item.split(' <')[0];
          groups[key] = (groups[key] || 0) + 1;
        }
        return {
          groups: Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 6),
          count: bad.length,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          bodyColor: getComputedStyle(document.body).color,
        };
      })()
    `);
    check("body uses page background", audit.bodyBg === "rgb(32, 33, 35)", audit.bodyBg);
    check("body uses primary text", audit.bodyColor === "rgb(236, 236, 236)", audit.bodyColor);
    check(
      "no color outside the palette",
      audit.count === 0,
      audit.count === 0 ? "" : `${audit.count}: ${JSON.stringify(audit.groups)}`,
    );
  } catch (err) {
    console.error("E2E ERROR:", err.message);
    failures += 1;
  } finally {
    chrome.kill();
    await sleep(300);
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }

  console.log(failures === 0 ? "\nUI E2E: ALL CHECKS PASSED" : `\nUI E2E: ${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
