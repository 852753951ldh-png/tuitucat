(() => {
  const STORAGE_KEY = "tuitucat_motion_enabled";
  const reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let enabled = !reducedQuery?.matches && localStorage.getItem(STORAGE_KEY) !== "0";

  const pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.35, moved: false };
  const follower = { x: -80, y: -80, vx: 0, vy: 0, angle: 0, el: null };
  let idleTimer = null;
  let lastClickTime = 0;

  function applyMotionClass() {
    document.body.classList.toggle("motion-off", !enabled);
    const toggleBtn = document.getElementById("btnToggleMotion");
    if (toggleBtn) {
      toggleBtn.classList.toggle("active", enabled);
      toggleBtn.querySelector(".motion-label").textContent = enabled ? "猫爪动效" : "动效已关";
      toggleBtn.title = enabled ? "点击暂停猫爪跟随与微动效" : "点击开启猫爪跟随与微动效";
    }
    if (follower.el) {
      follower.el.classList.toggle("hidden-cat", !enabled || !pointer.moved);
    }
  }

  /* 1. 创建纸贴胶带（输入卡片右上角，不挡按钮） */
  function mountCornerCharm() {
    const inputCard = document.querySelector(".input-card");
    if (!inputCard || inputCard.querySelector(".ct-corner-charm")) return;

    const charm = document.createElement("div");
    charm.className = "ct-corner-charm";
    charm.innerHTML = `<div class="ct-tape" title="新提取默认裁成 1:1 并按日期归档">默认 1:1 · 按日归档</div>`;
    inputCard.appendChild(charm);
  }

  /* 挂在互动小猫身旁的摇摆逗猫棒 */
  function mountMascotToy(wrap) {
    if (!wrap || wrap.querySelector("#ctToySwing")) return;
    const toy = document.createElement("div");
    toy.className = "ct-toy-swing";
    toy.id = "ctToySwing";
    toy.title = "点我晃晃逗猫棒";
    toy.innerHTML = `
      <svg viewBox="0 0 48 64" width="38" height="52" fill="none">
        <path d="M24 0V20" stroke="#9c7e3b" stroke-width="2" stroke-linecap="round"/>
        <g class="ct-feathers">
          <path d="M24 30C14 38 9 48 12 58C20 55 24 45 24 30Z" fill="#07c160" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
          <path d="M24 30C34 38 39 48 36 58C28 55 24 45 24 30Z" fill="#ff6b35" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
          <path d="M24 30C19 42 19 52 24 61C29 52 29 42 24 30Z" fill="#f3c84d" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
        </g>
        <circle cx="24" cy="24" r="8.5" fill="#f3c84d" stroke="#ffffff" stroke-width="3"/>
        <circle cx="24" cy="26" r="2" fill="#5d3f03"/>
        <path d="M21 26.5H27" stroke="#5d3f03" stroke-width="1.3" stroke-linecap="round"/>
      </svg>
    `;
    toy.addEventListener("click", (ev) => {
      ev.stopPropagation();
      toy.classList.remove("excited");
      void toy.offsetWidth;
      toy.classList.add("excited");
      spawnHearts(ev.clientX, ev.clientY, 4, ["✦", "♥", "🐾"]);
      setMood("好晃眼喵~");
    });
    wrap.appendChild(toy);
  }

  /* 2. 创建弹簧跟随的迷你白猫伙伴 */
  function mountFollower() {
    if (document.getElementById("catFollower")) return;
    const el = document.createElement("div");
    el.id = "catFollower";
    el.className = "hidden-cat";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `
      <svg viewBox="0 0 40 40" width="34" height="34" fill="none">
        <path d="M10 18L8 7L17 12C18.9 11.4 21.1 11.4 23 12L32 7L30 18C32.2 20.6 33 23.6 32.5 26.6C31.3 32.6 26.2 35.6 20 35.6C13.8 35.6 8.7 32.6 7.5 26.6C7 23.6 7.8 20.6 10 18Z" fill="#07c160" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M12.2 15.6L11.2 10.6L15.6 13.2" fill="#ffd2be"/>
        <path d="M27.8 15.6L28.8 10.6L24.4 13.2" fill="#ffd2be"/>
        <circle cx="15.2" cy="22.4" r="2.1" fill="#133325"/>
        <circle cx="24.8" cy="22.4" r="2.1" fill="#133325"/>
        <circle cx="14.6" cy="21.7" r="0.8" fill="#ffffff"/>
        <circle cx="24.2" cy="21.7" r="0.8" fill="#ffffff"/>
        <ellipse cx="11.6" cy="25.6" rx="2.3" ry="1.3" fill="#ff9f86" opacity="0.85"/>
        <ellipse cx="28.4" cy="25.6" rx="2.3" ry="1.3" fill="#ff9f86" opacity="0.85"/>
        <path d="M18.2 25.8Q20 27.6 21.8 25.8" stroke="#133325" stroke-width="1.6" stroke-linecap="round" fill="none"/>
      </svg>
    `;
    document.body.appendChild(el);
    follower.el = el;
  }

  /* 3. 浮动爱心 / 猫爪粒子 */
  function spawnHearts(x, y, count = 3, glyphs = ["♥", "✦", "💛"]) {
    if (!enabled) return;
    for (let i = 0; i < count; i++) {
      const h = document.createElement("span");
      h.className = "float-heart";
      h.textContent = glyphs[i % glyphs.length];
      h.style.left = `${x + (Math.random() - 0.5) * 18}px`;
      h.style.top = `${y + (Math.random() - 0.5) * 10}px`;
      h.style.color = i % 2 === 0 ? "#07c160" : "#ff6b35";
      h.style.setProperty("--dx", `${(Math.random() - 0.5) * 48}px`);
      h.style.setProperty("--r", `${(Math.random() - 0.5) * 20}deg`);
      h.style.setProperty("--r2", `${(Math.random() - 0.5) * 36}deg`);
      document.body.appendChild(h);
      setTimeout(() => h.remove(), 1100);
    }
  }

  /* 4. 点击猫爪涟漪 */
  function spawnPawRipple(x, y) {
    if (!enabled) return;
    const now = performance.now();
    if (now - lastClickTime < 120) return;
    lastClickTime = now;
    const el = document.createElement("div");
    el.className = "paw-ripple";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty("--pr", `${(Math.random() - 0.5) * 44}deg`);
    el.innerHTML = `
      <svg viewBox="0 0 24 24" width="22" height="22" fill="#07c160" opacity="0.65">
        <ellipse cx="12" cy="15.2" rx="4.4" ry="3.6"/>
        <circle cx="7.4" cy="10.2" r="1.9"/>
        <circle cx="10.8" cy="7.6" r="1.9"/>
        <circle cx="14.4" cy="7.8" r="1.9"/>
        <circle cx="17.2" cy="10.8" r="1.8"/>
      </svg>
    `;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }

  /* 5. 下载完成庆祝彩雨 */
  function celebrateBurst() {
    if (!enabled) return;
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.55;
    const glyphs = ["🐾", "✦", "♥", "★", "🎉"];
    const colors = ["#07c160", "#f3c84d", "#ff6b35", "#34d399"];
    for (let i = 0; i < 16; i++) {
      const p = document.createElement("span");
      p.className = "confetti-piece";
      p.textContent = glyphs[i % glyphs.length];
      p.style.left = `${cx}px`;
      p.style.top = `${cy}px`;
      p.style.color = colors[i % colors.length];
      const angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.3;
      const dist = 80 + Math.random() * 140;
      p.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
      p.style.setProperty("--ty", `${Math.sin(angle) * dist - 60}px`);
      p.style.setProperty("--rot", `${(Math.random() - 0.5) * 320}deg`);
      p.style.setProperty("--dur", `${0.9 + Math.random() * 0.45}s`);
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 1450);
    }
    setMood("全部收好啦！");
  }

  /* 6. 欢迎区互动纸贴小猫：眼球跟踪 & 摸头反应 */
  let moodHideTimer = null;
  function setMood(text, ms = 2200) {
    const bubble = document.querySelector(".mascot-mood-bubble");
    if (!bubble) return;
    bubble.textContent = text;
    bubble.classList.add("show");
    clearTimeout(moodHideTimer);
    moodHideTimer = setTimeout(() => bubble.classList.remove("show"), ms);
  }

  function updateMascotEyes() {
    const svg = document.querySelector(".mascot-svg");
    if (!svg || !enabled) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * 0.48;
    const dx = pointer.x - cx;
    const dy = pointer.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const maxShift = 3.6;
    const shiftX = (dx / dist) * Math.min(maxShift, dist / 45);
    const shiftY = (dy / dist) * Math.min(maxShift * 0.85, dist / 55);
    for (const pupil of svg.querySelectorAll(".mascot-pupil")) {
      pupil.setAttribute("transform", `translate(${shiftX.toFixed(2)}, ${shiftY.toFixed(2)})`);
    }
  }

  function wireMascot() {
    const wrap = document.querySelector(".welcome-mascot-wrap");
    if (!wrap || wrap.dataset.wired) return;
    wrap.dataset.wired = "1";
    mountMascotToy(wrap);
    wrap.addEventListener("mouseenter", () => {
      wrap.classList.remove("sleepy");
      setMood("喵~ 粘链接吧");
    });
    wrap.addEventListener("click", (ev) => {
      wrap.classList.remove("petted", "sleepy");
      void wrap.offsetWidth;
      wrap.classList.add("petted");
      spawnHearts(ev.clientX, ev.clientY - 12, 4, ["♥", "✦", "🐾"]);
      const lines = ["今天也要攒可爱表情！", "咕噜咕噜~", "再喂几条链接嘛", "已备好 1:1 裁方"];
      setMood(lines[Math.floor(Math.random() * lines.length)], 2400);
    });
  }

  /* 7. 卡片入场交错动画与光泽跟随 */
  function staggerCards(selector, baseStep = 40) {
    if (!enabled) return;
    const nodes = document.querySelectorAll(selector);
    nodes.forEach((node, idx) => {
      if (node.dataset.animDone) return;
      node.dataset.animDone = "1";
      node.classList.add("anim-enter");
      node.style.animationDelay = `${Math.min(idx, 10) * baseStep}ms`;
    });
  }

  function observeDynamicCards() {
    const targetIds = ["resultsList", "homeOverview", "downloadsHistoryList", "parsesHistoryList"];
    const mo = new MutationObserver(() => {
      wireMascot();
      staggerCards(".group-card", 55);
      staggerCards(".media-tile", 32);
      staggerCards(".sticker-card", 28);
      staggerCards(".parse-card", 42);
    });
    for (const id of targetIds) {
      const node = document.getElementById(id);
      if (node) mo.observe(node, { childList: true, subtree: true });
    }
    wireMascot();
  }

  /* 8. 鼠标光泽追踪 & 跟随小猫物理循环 */
  function rafLoop() {
    if (enabled && follower.el && pointer.moved) {
      const targetX = pointer.x + 18;
      const targetY = pointer.y + 18;
      const dx = targetX - follower.x;
      const dy = targetY - follower.y;
      follower.vx = follower.vx * 0.72 + dx * 0.14;
      follower.vy = follower.vy * 0.72 + dy * 0.14;
      follower.x += follower.vx;
      follower.y += follower.vy;
      const targetAngle = Math.max(-22, Math.min(22, follower.vx * 2.2));
      follower.angle += (targetAngle - follower.angle) * 0.2;
      follower.el.style.transform = `translate3d(${(follower.x - 17).toFixed(1)}px, ${(follower.y - 17).toFixed(1)}px, 0) rotate(${follower.angle.toFixed(1)}deg)`;
    }
    requestAnimationFrame(rafLoop);
  }

  function handlePointerMove(ev) {
    pointer.x = ev.clientX;
    pointer.y = ev.clientY;
    if (!pointer.moved) {
      pointer.moved = true;
      follower.x = ev.clientX + 18;
      follower.y = ev.clientY + 18;
      if (follower.el && enabled) follower.el.classList.remove("hidden-cat");
    }

    // 悬停在输入控件、按钮或灯箱内时自动淡出，不遮挡文字与操作
    if (follower.el) {
      const hit = ev.target?.closest?.("button, a, input, textarea, select, .crop-overlay, .crop-tag, .modal-card");
      follower.el.classList.toggle("shy", Boolean(hit));
    }

    // 卡片内光泽坐标
    const card = ev.target?.closest?.(".media-tile, .sticker-card");
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${ev.clientX - r.left}px`);
      card.style.setProperty("--my", `${ev.clientY - r.top}px`);
    }

    updateMascotEyes();

    // 静止 6 秒小猫进入打盹状态
    const wrap = document.querySelector(".welcome-mascot-wrap");
    if (wrap) wrap.classList.remove("sleepy");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const w = document.querySelector(".welcome-mascot-wrap");
      if (w && !document.body.classList.contains("cat-busy")) {
        w.classList.add("sleepy");
      }
    }, 6000);
  }

  function init() {
    mountCornerCharm();
    mountFollower();
    applyMotionClass();
    observeDynamicCards();

    const toggleBtn = document.getElementById("btnToggleMotion");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        enabled = !enabled;
        localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
        applyMotionClass();
      });
    }

    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerdown", (ev) => {
      if (!enabled) return;
      if (follower.el) {
        follower.el.classList.remove("swat");
        void follower.el.offsetWidth;
        follower.el.classList.add("swat");
      }
      if (!ev.target?.closest?.(".crop-overlay, textarea, input")) {
        spawnPawRipple(ev.clientX, ev.clientY);
      }
    }, { passive: true });

    window.addEventListener("tuitucat:state", (ev) => {
      const state = ev.detail?.state;
      const busy = state === "parsing" || state === "downloading";
      document.body.classList.toggle("cat-busy", busy);
      if (state === "parsing") setMood("正在抓链接...", 3000);
      else if (state === "downloading") setMood("飞速收图中！", 3000);
      const toy = document.getElementById("ctToySwing");
      if (toy && busy) {
        toy.classList.remove("excited");
        void toy.offsetWidth;
        toy.classList.add("excited");
      }
    });

    window.addEventListener("tuitucat:celebrate", celebrateBurst);

    requestAnimationFrame(rafLoop);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
