(() => {
  const STORAGE_KEY = "tuitucat_motion_enabled";
  const THEME_KEY = "tuitucat_theme_mode";
  const reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let enabled = !reducedQuery?.matches && localStorage.getItem(STORAGE_KEY) !== "0";

  let progressBar = null;
  let smoothProgress = 0;
  let targetProgress = 0;

  // 小熊猫「栗子」伴侣状态（移植自 Chestnut.c 物理节奏）
  let rpLayer = null;
  let rpActor = null;
  let rpBall = null;
  const RP_CELL = 88;
  const RP_COLS = 12;
  const BALL_CELL = 24;
  const rp = {
    x: 0, y: 0, mx: 0, my: 0, lmx: 0, lmy: 0, bx: 0, by: 0,
    ready: false, hasPointer: false, held: false, wasMoving: false, down: false,
    side: 1, dist: 0, quiet: 0, phase: 0, spin: 0, pat: 1, elapsed: 0,
    scrollBoost: 0, lastScrollY: 0, lastFrame: -1, lastBallFrame: -1,
  };

  /* ===== 1. 动态深浅主题切换（View Transitions 圆形波纹扩散） ===== */
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      document.documentElement.dataset.theme = saved;
    }
  }

  function toggleTheme(originEvent) {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      localStorage.setItem(THEME_KEY, next);
    };

    if (!enabled || !document.startViewTransition) {
      apply();
      return;
    }

    const btn = document.getElementById("btnToggleTheme");
    const rect = btn?.getBoundingClientRect();
    const x = originEvent?.clientX || (rect ? rect.left + rect.width / 2 : window.innerWidth - 80);
    const y = originEvent?.clientY || (rect ? rect.top + rect.height / 2 : 28);
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    const transition = document.startViewTransition(apply);
    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius.toFixed(1)}px at ${x}px ${y}px)`,
          ],
        },
        { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
  }

  /* ===== 2. cmdk 风格全局命令面板 (Ctrl + K) ===== */
  const COMMANDS = [
    { id: "paste-parse", label: "粘贴剪贴板链接并立即提取", hint: "推特 GIF", run: async () => { document.getElementById("btnPaste")?.click(); setTimeout(() => document.getElementById("btnParse")?.click(), 180); } },
    { id: "theme", label: "切换深色 / 浅色外观模式", hint: "圆形扩散", run: () => toggleTheme() },
    { id: "panda", label: "显示 / 隐藏小熊猫「栗子」与动效", hint: "伴侣开关", run: () => document.getElementById("btnToggleMotion")?.click() },
    { id: "tab-work", label: "切换到「本次采收」工作台", hint: "视图", run: () => document.querySelector('.view-tab[data-view="workspace"]')?.click() },
    { id: "tab-dl", label: "打开「已存表情墙」", hint: "按日期归档", run: () => document.querySelector('.view-tab[data-view="downloads"]')?.click() },
    { id: "tab-hist", label: "打开「提取历史」", hint: "防重复", run: () => document.querySelector('.view-tab[data-view="parses"]')?.click() },
    { id: "folder", label: "在资源管理器打开采收目录", hint: "本地文件夹", run: () => document.getElementById("btnOpenFolder")?.click() },
    { id: "drawer", label: "查看下载队列抽屉", hint: "任务进度", run: () => document.getElementById("btnToggleDrawer")?.click() },
    { id: "settings", label: "打开设置（导出默认参数与工具状态）", hint: "偏好", run: () => document.getElementById("btnOpenSettings")?.click() },
  ];

  let cmdkEl = null;
  let cmdkInput = null;
  let cmdkList = null;
  let cmdkFiltered = COMMANDS;
  let cmdkIndex = 0;

  function mountCmdk() {
    if (document.getElementById("cmdkBackdrop")) return;
    cmdkEl = document.createElement("div");
    cmdkEl.id = "cmdkBackdrop";
    cmdkEl.className = "cmdk-backdrop";
    cmdkEl.innerHTML = `
      <div class="cmdk-dialog" role="dialog" aria-modal="true" aria-label="快捷命令面板">
        <div class="cmdk-head">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:.55">
            <circle cx="9" cy="9" r="5.5"/><path d="m13.5 13.5 3.5 3.5"/>
          </svg>
          <input id="cmdkInput" type="text" placeholder="输入命令或关键词（如：深色、栗子、表情墙、粘贴）…" autocomplete="off" />
        </div>
        <div class="cmdk-list" id="cmdkList"></div>
        <div class="cmdk-foot">
          <span>↑↓ 选择 · Enter 执行</span>
          <span>ESC 关闭</span>
        </div>
      </div>`;
    document.body.appendChild(cmdkEl);
    cmdkInput = cmdkEl.querySelector("#cmdkInput");
    cmdkList = cmdkEl.querySelector("#cmdkList");

    cmdkEl.addEventListener("click", (e) => {
      if (e.target === cmdkEl) closeCmdk();
    });
    cmdkInput.addEventListener("input", () => {
      const q = cmdkInput.value.trim().toLowerCase();
      cmdkFiltered = q ? COMMANDS.filter((c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)) : COMMANDS;
      cmdkIndex = 0;
      renderCmdkList();
    });
    cmdkInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); cmdkIndex = (cmdkIndex + 1) % Math.max(1, cmdkFiltered.length); renderCmdkList(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); cmdkIndex = (cmdkIndex - 1 + Math.max(1, cmdkFiltered.length)) % Math.max(1, cmdkFiltered.length); renderCmdkList(); }
      else if (e.key === "Enter" && cmdkFiltered[cmdkIndex]) { e.preventDefault(); const item = cmdkFiltered[cmdkIndex]; closeCmdk(); item.run(); }
      else if (e.key === "Escape") { e.preventDefault(); closeCmdk(); }
    });
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        cmdkEl.classList.contains("open") ? closeCmdk() : openCmdk();
      } else if (e.key === "Escape" && cmdkEl.classList.contains("open")) {
        closeCmdk();
      }
    });
  }

  function renderCmdkList() {
    if (!cmdkList) return;
    if (!cmdkFiltered.length) {
      cmdkList.innerHTML = `<div class="cmdk-item" style="opacity:.6;cursor:default">没有匹配的快捷命令</div>`;
      return;
    }
    cmdkList.innerHTML = cmdkFiltered.map((c, idx) =>
      `<button type="button" class="cmdk-item${idx === cmdkIndex ? " selected" : ""}" data-idx="${idx}">
        <span>${c.label}</span>
        <span class="cmdk-item-hint">${c.hint}</span>
      </button>`
    ).join("");
    cmdkList.querySelectorAll(".cmdk-item[data-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = cmdkFiltered[Number(btn.dataset.idx)];
        closeCmdk();
        item?.run();
      });
    });
  }

  function openCmdk() {
    if (!cmdkEl) return;
    cmdkFiltered = COMMANDS;
    cmdkIndex = 0;
    cmdkInput.value = "";
    renderCmdkList();
    cmdkEl.classList.add("open");
    setTimeout(() => cmdkInput.focus(), 20);
  }

  function closeCmdk() {
    cmdkEl?.classList.remove("open");
  }

  /* ===== 3. Magic UI Number Ticker（统计数字平滑跳动） ===== */
  function animateTickers(root = document) {
    if (!enabled) return;
    root.querySelectorAll(".stat-chip strong").forEach((el) => {
      const target = parseInt(el.textContent.trim(), 10);
      if (Number.isNaN(target) || el.dataset.tickedVal === String(target)) return;
      el.dataset.tickedVal = String(target);
      if (target <= 0) return;
      const start = performance.now();
      const dur = 520;
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = String(Math.round(target * eased));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function applyState() {
    document.body.classList.toggle("motion-off", !enabled);
    const btn = document.getElementById("btnToggleMotion");
    if (btn) {
      btn.classList.toggle("active", enabled);
      const label = btn.querySelector(".motion-label");
      if (label) label.textContent = enabled ? "栗子" : "静默";
    }
    if (!enabled) {
      document.querySelectorAll(".reveal-item").forEach((el) => el.classList.add("in-view"));
    }
  }

  /* 顶部极细滚动进度线 */
  function mountScrollProgress() {
    if (document.getElementById("scrollProgressBar")) return;
    const bar = document.createElement("div");
    bar.id = "scrollProgressBar";
    document.body.appendChild(bar);
    progressBar = bar;
  }

  /* 小熊猫「栗子」精灵图层 */
  function mountRedPanda() {
    if (document.getElementById("redpandaLayer")) return;
    rpLayer = document.createElement("div");
    rpLayer.id = "redpandaLayer";
    rpLayer.className = "redpanda-layer";
    rpLayer.setAttribute("aria-hidden", "true");

    rpActor = document.createElement("div");
    rpActor.id = "redpandaActor";
    rpActor.className = "redpanda-actor";

    rpBall = document.createElement("div");
    rpBall.id = "redpandaBall";
    rpBall.className = "redpanda-ball";

    rpLayer.appendChild(rpBall);
    rpLayer.appendChild(rpActor);
    document.body.appendChild(rpLayer);

    const initX = Math.max(120, window.innerWidth - 96);
    const initY = Math.max(140, window.innerHeight - 92);
    rp.mx = rp.lmx = initX;
    rp.my = rp.lmy = initY;
    rp.x = initX - 44;
    rp.y = initY - 8;
    rp.bx = initX;
    rp.by = initY;
    rp.ready = true;
    rp.lastScrollY = window.scrollY || 0;

    window.addEventListener("pointermove", (ev) => {
      rp.hasPointer = true;
      rp.mx = ev.clientX;
      rp.my = ev.clientY;
    }, { passive: true });
    window.addEventListener("pointerdown", () => { rp.held = true; rp.pat = 0; rp.quiet = 0; }, { passive: true });
    window.addEventListener("pointerup", () => { rp.held = false; }, { passive: true });
    document.addEventListener("click", (ev) => {
      if (ev.target?.closest?.("#btnParse, #btnDownload, .media-tile, .preset-pill")) {
        rp.pat = 0;
        rp.quiet = 0;
      }
    }, { passive: true });
  }

  function stepRedPanda(dt) {
    if (!enabled || !rp.ready || !rpActor || !rpBall) return;
    rp.elapsed += dt;
    const dx = rp.mx - rp.lmx;
    const dy = rp.my - rp.lmy;
    const d = Math.hypot(dx, dy);
    rp.lmx = rp.mx;
    rp.lmy = rp.my;

    rp.scrollBoost = Math.max(0, rp.scrollBoost - dt * 2.8);
    rp.quiet = (d > 0.4 || rp.held || rp.scrollBoost > 0.15) ? 0 : rp.quiet + dt;

    rp.dist = dx * rp.side < 0 ? rp.dist + Math.abs(dx) : Math.max(0, rp.dist - Math.abs(dx) * 2);
    if (rp.dist > 34) { rp.side = -rp.side; rp.dist = 0; }
    if (rp.mx < 96) rp.side = -1;
    if (rp.mx > window.innerWidth - 96) rp.side = 1;

    const offsetX = rp.held ? 38 : 48;
    const gx = Math.max(48, Math.min(window.innerWidth - 48, rp.mx - rp.side * offsetX));
    const gy = Math.max(64, Math.min(window.innerHeight - 44, rp.my + 10));

    const k = 1 - Math.exp(-dt / (rp.held ? 0.036 : 0.068));
    const sx = (gx - rp.x) * k;
    const sy = (gy - rp.y) * k;
    rp.x += sx;
    rp.y += sy;

    const bk = 1 - Math.exp(-dt / 0.045);
    const ballTargetX = rp.hasPointer ? rp.mx + rp.side * 14 : rp.mx;
    const ballTargetY = rp.hasPointer ? rp.my + 16 : rp.my;
    rp.bx += (ballTargetX - rp.bx) * bk;
    rp.by += (ballTargetY - rp.by) * bk;

    const step = Math.hypot(sx, sy);
    const speed = step / dt;
    rp.phase += Math.min(step / 56 + rp.scrollBoost * dt * 2.2, dt * 6.5);
    rp.spin += (dx - dy) / 72 + rp.scrollBoost * dt * 1.4;
    rp.pat += dt;

    if (speed > 80 || rp.scrollBoost > 0.35) rp.wasMoving = true;
    if ((rp.held && !rp.down) || (rp.wasMoving && speed < 42 && Math.hypot(rp.x - rp.mx, rp.y - rp.my) < 74)) {
      rp.pat = 0;
      rp.wasMoving = false;
    }
    rp.down = rp.held;

    let frame = Math.floor(((rp.elapsed % 2.6) / 2.6) * 18);
    if (rp.quiet > 4.5) frame = 46 + Math.floor(((rp.elapsed % 2.2) / 2.2) * 14);
    else if (rp.held && rp.pat > 0.16) frame = 60 + Math.floor((rp.phase - Math.floor(rp.phase)) * 12);
    else if (rp.pat < 0.38) { frame = 34 + Math.min(11, Math.floor((rp.pat / 0.38) * 12)); rp.spin += dt * 2.4; }
    else if (speed > 22 || rp.scrollBoost > 0.2) frame = 18 + Math.floor((rp.phase - Math.floor(rp.phase)) * 16);

    if (frame !== rp.lastFrame) {
      rpActor.style.backgroundPosition = `${-(frame % RP_COLS) * RP_CELL}px ${-Math.floor(frame / RP_COLS) * RP_CELL}px`;
      rp.lastFrame = frame;
    }
    rpActor.style.transform = `translate3d(${(rp.x - RP_CELL / 2).toFixed(1)}px, ${(rp.y - RP_CELL / 2).toFixed(1)}px, 0) scaleX(${rp.side < 0 ? -1 : 1})`;

    const bFrame = ((Math.floor(rp.spin * 8) % 8) + 8) % 8;
    if (bFrame !== rp.lastBallFrame) {
      rpBall.style.backgroundPosition = `${-bFrame * BALL_CELL}px 0px`;
      rp.lastBallFrame = bFrame;
    }
    rpBall.style.transform = `translate3d(${(rp.bx - BALL_CELL / 2).toFixed(1)}px, ${(rp.by - BALL_CELL / 2).toFixed(1)}px, 0)`;
  }

  function updateScrollTarget() {
    const scrollY = window.scrollY || 0;
    const delta = Math.abs(scrollY - rp.lastScrollY);
    rp.lastScrollY = scrollY;
    if (delta > 2) {
      rp.scrollBoost = Math.min(1.2, rp.scrollBoost + delta / 180);
      rp.quiet = 0;
    }
    document.body.classList.toggle("scrolled", scrollY > 12);
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (maxScroll > 20) {
      targetProgress = Math.max(0, Math.min(1, scrollY / maxScroll));
      progressBar?.classList.add("visible");
    } else {
      targetProgress = 0;
      progressBar?.classList.remove("visible");
    }
  }

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in-view");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.06, rootMargin: "0px 0px -24px 0px" }
  );

  function registerReveals(root = document) {
    const nodes = root.querySelectorAll(".group-card, .shelf-card, .welcome-banner, .sticker-card, .media-tile, .parse-card");
    let stagger = 0;
    nodes.forEach((node) => {
      if (node.dataset.revWired) return;
      node.dataset.revWired = "1";
      if (!enabled) return;
      const rect = node.getBoundingClientRect();
      node.classList.add("reveal-item");
      node.style.transitionDelay = `${Math.min(stagger, 8) * 26}ms`;
      stagger++;
      if (rect.top < window.innerHeight + 40) requestAnimationFrame(() => node.classList.add("in-view"));
      else io.observe(node);
    });
    animateTickers(root);
  }

  function bindMicroInteractions() {
    document.addEventListener("pointermove", (ev) => {
      if (!enabled) return;
      const card = ev.target?.closest?.(".media-tile, .sticker-card");
      if (card) {
        const r = card.getBoundingClientRect();
        const rx = (0.5 - (ev.clientY - r.top) / r.height) * 5.2;
        const ry = ((ev.clientX - r.left) / r.width - 0.5) * 5.2;
        card.style.setProperty("--mx", `${(ev.clientX - r.left).toFixed(1)}px`);
        card.style.setProperty("--my", `${(ev.clientY - r.top).toFixed(1)}px`);
        card.style.transform = `perspective(720px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-3px)`;
      }
      const mag = ev.target?.closest?.(".btn-parse, .btn-download");
      if (mag && !mag.disabled) {
        const r = mag.getBoundingClientRect();
        const dx = ((ev.clientX - r.left) / r.width - 0.5) * 5;
        const dy = ((ev.clientY - r.top) / r.height - 0.5) * 4;
        mag.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      }
    }, { passive: true });

    document.addEventListener("pointerout", (ev) => {
      const card = ev.target?.closest?.(".media-tile, .sticker-card");
      if (card && !card.contains(ev.relatedTarget)) card.style.transform = "";
      const mag = ev.target?.closest?.(".btn-parse, .btn-download");
      if (mag && !mag.contains(ev.relatedTarget)) mag.style.transform = "";
    }, { passive: true });
  }

  let lastTs = performance.now();
  function rafLoop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    if (enabled && progressBar) {
      smoothProgress += (targetProgress - smoothProgress) * 0.14;
      progressBar.style.transform = `scaleX(${smoothProgress.toFixed(4)})`;
    }
    stepRedPanda(dt);
    requestAnimationFrame(rafLoop);
  }

  window.TuituCatMotion = {
    isEnabled: () => enabled,
    setEnabled: (v) => { enabled = Boolean(v); localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0"); applyState(); },
    toggleTheme,
    openCmdk,
    getScrollProgress: () => smoothProgress,
    cheer: () => { rp.pat = 0; rp.quiet = 0; },
  };

  function init() {
    initTheme();
    mountScrollProgress();
    mountRedPanda();
    mountCmdk();
    applyState();
    updateScrollTarget();
    registerReveals();
    bindMicroInteractions();

    window.addEventListener("scroll", updateScrollTarget, { passive: true });
    window.addEventListener("resize", updateScrollTarget, { passive: true });

    const mo = new MutationObserver(() => {
      registerReveals();
      updateScrollTarget();
    });
    for (const id of ["resultsList", "homeOverview", "downloadsHistoryList", "parsesHistoryList"]) {
      const el = document.getElementById(id);
      if (el) mo.observe(el, { childList: true, subtree: true });
    }

    document.getElementById("btnToggleMotion")?.addEventListener("click", () => {
      enabled = !enabled;
      localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
      applyState();
    });
    document.getElementById("btnToggleTheme")?.addEventListener("click", (e) => toggleTheme(e));
    document.getElementById("btnOpenCmdk")?.addEventListener("click", openCmdk);

    requestAnimationFrame(rafLoop);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
