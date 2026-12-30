(() => {
  const STORAGE_KEY = "tuitucat_motion_enabled";
  const reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let enabled = !reducedQuery?.matches && localStorage.getItem(STORAGE_KEY) !== "0";

  /* =====================================================================
   * 极简全身剪影纸贴黑猫 Canvas 绘制器（两遍渲染：外层纯白纸贴边 + 丝绒炭黑躯体 + 琥珀圆眼）
   * 支持姿态：sit | walk | run | pounce | roll | sleep
   * ===================================================================== */
  const INK = "#161614";
  const EYE_AMBER = "#f2be42";

  function drawDieCutCat(ctx, opts) {
    const {
      w, h,
      pose = "sit",
      phase = 0,          // 步行/奔跑周期
      facing = 1,         // 1 = 面朝右, -1 = 面朝左
      time = 0,           // 秒
      blink = false,
      lookX = 0,          // -1..1 瞳孔偏移
      lookY = 0,
      rollAngle = 0,
      stickerBorder = 4.6,
    } = opts;

    ctx.clearRect(0, 0, w, h);
    ctx.save();

    // 地面接触柔和投影
    const groundY = h * 0.88;
    const shadowRx = pose === "run" ? w * 0.25 : pose === "roll" ? w * 0.16 : w * 0.21;
    const shadowShift = pose === "pounce" ? 4 * facing : 0;
    ctx.fillStyle = "rgba(16, 16, 14, 0.13)";
    ctx.beginPath();
    ctx.ellipse(w * 0.5 + shadowShift, groundY, shadowRx, Math.max(2.6, h * 0.045), 0, 0, Math.PI * 2);
    ctx.fill();

    // 坐标系：以地面中心为原点，归一化到约 96x72 比例尺
    const s = Math.min(w / 96, h / 72);
    ctx.translate(w * 0.5, groundY - 2 * s);
    ctx.scale(s * facing, s);

    const drawPass = (color, pad) => {
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (pose === "roll") {
        ctx.save();
        ctx.translate(0, -16);
        ctx.rotate(rollAngle * facing);
        // 蜷成一团的滚球黑猫
        ctx.beginPath();
        ctx.arc(0, 0, 14 + pad * 0.5, 0, Math.PI * 2);
        ctx.fill();
        // 小耳朵露出来
        ctx.beginPath();
        ctx.moveTo(-10, -8); ctx.lineTo(-14, -20); ctx.lineTo(-2, -13);
        ctx.moveTo(2, -13); ctx.lineTo(10, -21); ctx.lineTo(11, -8);
        ctx.lineWidth = 3 + pad;
        ctx.stroke();
        ctx.fill();
        // 尾巴包圈
        ctx.beginPath();
        ctx.arc(0, 0, 16, Math.PI * 0.1, Math.PI * 0.9);
        ctx.lineWidth = 5 + pad;
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (pose === "sleep") {
        const breathe = Math.sin(time * 1.9) * 1.1;
        // 尾巴抱住身子
        ctx.beginPath();
        ctx.moveTo(-18, -3);
        ctx.quadraticCurveTo(-24, -14, -12, -15);
        ctx.lineWidth = 5.4 + pad;
        ctx.stroke();
        // 趴卧猫面包身体
        ctx.beginPath();
        ctx.ellipse(-2, -10.5 - breathe * 0.4, 19 + pad * 0.45, 11.2 + breathe * 0.5 + pad * 0.45, -0.05, 0, Math.PI * 2);
        ctx.fill();
        //  tucked head on front paws
        ctx.beginPath();
        ctx.ellipse(15, -9, 10.6 + pad * 0.45, 9 + pad * 0.45, 0.1, 0, Math.PI * 2);
        ctx.fill();
        // 两只小三角耳
        ctx.beginPath();
        ctx.moveTo(9, -15); ctx.lineTo(11, -24); ctx.lineTo(17, -17); ctx.closePath();
        ctx.moveTo(16, -16); ctx.lineTo(22, -23); ctx.lineTo(23, -13); ctx.closePath();
        ctx.lineWidth = 2.6 + pad;
        ctx.stroke();
        ctx.fill();
        return;
      }

      if (pose === "sit") {
        const breathe = Math.sin(time * 2.2) * 0.9;
        const tailWave = Math.sin(time * 2.1) * 5;
        // 优雅卷尾（放在身体后侧）
        ctx.beginPath();
        ctx.moveTo(-10, -4);
        ctx.bezierCurveTo(-26, -2, -31 + tailWave * 0.5, -16, -24 + tailWave, -29);
        ctx.lineWidth = 6.2 + pad;
        ctx.stroke();

        // 蹲坐圆润水滴身躯（参考 catcursor.space 坐猫比例）
        ctx.beginPath();
        ctx.moveTo(-13, -1);
        ctx.bezierCurveTo(-15, -15, -12, -28 - breathe, 0, -28 - breathe);
        ctx.bezierCurveTo(10, -28 - breathe, 13, -15, 13, -1);
        ctx.closePath();
        ctx.lineWidth = 4 + pad;
        ctx.stroke();
        ctx.fill();

        // 前爪脚垫
        ctx.beginPath();
        ctx.moveTo(2, -1); ctx.lineTo(12, -1);
        ctx.lineWidth = 5.4 + pad;
        ctx.stroke();

        // 坐猫头颅
        const hx = 3, hy = -35 - breathe;
        ctx.beginPath();
        ctx.ellipse(hx, hy, 12.2 + pad * 0.45, 10.6 + pad * 0.45, -0.04, 0, Math.PI * 2);
        ctx.fill();

        // 挺立尖圆猫耳
        ctx.beginPath();
        ctx.moveTo(hx - 10, hy - 5); ctx.lineTo(hx - 9, hy - 18.5); ctx.lineTo(hx - 1, hy - 10.5); ctx.closePath();
        ctx.moveTo(hx + 1, hy - 10.5); ctx.lineTo(hx + 9.5, hy - 18.5); ctx.lineTo(hx + 10.5, hy - 4); ctx.closePath();
        ctx.lineWidth = 2.8 + pad;
        ctx.stroke();
        ctx.fill();
        return;
      }

      // walk / run / pounce 动态四肢参数
      const isRun = pose === "run";
      const isPounce = pose === "pounce";
      const stride = Math.sin(phase);
      const opp = Math.sin(phase + Math.PI);
      const bob = isPounce ? -9 : isRun ? -Math.abs(Math.cos(phase)) * 6 - 3 : -Math.abs(Math.cos(phase)) * 2.4;
      const bodyTilt = isPounce ? -0.3 : isRun ? Math.sin(phase) * 0.08 - 0.04 : Math.sin(phase) * 0.03;
      const bodyLen = isRun ? 17.5 : isPounce ? 16 : 14.5;

      // 尾部甩动曲线
      const tailY = isRun ? -28 + Math.sin(phase * 1.4) * 5 : isPounce ? -34 : -31 + Math.sin(time * 5 + phase) * 4;
      const tailX = isRun ? -34 : isPounce ? -28 : -27;
      ctx.beginPath();
      ctx.moveTo(-12, -16 + bob);
      ctx.bezierCurveTo(-22, -20 + bob, tailX, tailY + 9, tailX + 3, tailY);
      ctx.lineWidth = 5.8 + pad;
      ctx.stroke();

      // 优雅饱满的弯曲猫腿（带圆润小肉垫，告别生硬直线）
      const drawLeg = (hipX, hipY, footX, footY, lw = 6.2, kneeBend = 0) => {
        ctx.beginPath();
        const midX = (hipX + footX) * 0.5 + kneeBend;
        const midY = (hipY + footY) * 0.5;
        ctx.moveTo(hipX, hipY);
        ctx.quadraticCurveTo(midX, midY, footX, footY);
        ctx.lineWidth = lw + pad;
        ctx.stroke();
        // 微微向前勾起的小猫爪
        ctx.beginPath();
        ctx.moveTo(footX, footY);
        ctx.lineTo(footX + 2.2, footY);
        ctx.lineWidth = Math.max(4.4, lw - 1.2) + pad;
        ctx.stroke();
      };
      if (isPounce) {
        drawLeg(-12, -13 + bob, -21, -3, 6.2, -3);
        drawLeg(-7, -12 + bob, -15, -2, 6.4, -2);
      } else {
        drawLeg(-10, -13 + bob, -10 - opp * (isRun ? 11 : 6.5), -1 - Math.max(0, opp) * (isRun ? 6 : 3), 6.2, -2);
        drawLeg(10, -13 + bob, 10 - stride * (isRun ? 11 : 6.5), -1 - Math.max(0, stride) * (isRun ? 6 : 3), 6.0, 2);
      }

      // 身体（稍微圆润丰满）
      ctx.save();
      ctx.translate(0, -15.5 + bob);
      ctx.rotate(bodyTilt);
      ctx.beginPath();
      ctx.ellipse(0, 0, bodyLen + 1 + pad * 0.45, (isRun ? 8.6 : 9.6) + pad * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 前腿（近侧）
      if (isPounce) {
        drawLeg(10, -13 + bob, 26, -15, 6.0, 3);
        drawLeg(9, -12 + bob, 21, -5, 5.8, 2);
      } else {
        drawLeg(-11, -13 + bob, -11 - stride * (isRun ? 12.5 : 7), -1 - Math.max(0, stride) * (isRun ? 7 : 3.5), 6.5, -2.5);
        drawLeg(11, -13 + bob, 11 - opp * (isRun ? 12.5 : 7), -1 - Math.max(0, opp) * (isRun ? 7 : 3.5), 6.3, 2.5);
      }

      // 头部
      const hx = isPounce ? 17 : isRun ? 16.5 : 15;
      const hy = isPounce ? -26 : isRun ? -24 + bob * 0.7 : -25 + bob * 0.65;
      ctx.beginPath();
      ctx.ellipse(hx, hy, 11.4 + pad * 0.45, 9.8 + pad * 0.45, isPounce ? -0.15 : 0.05, 0, Math.PI * 2);
      ctx.fill();

      // 耳朵
      ctx.beginPath();
      ctx.moveTo(hx - 9, hy - 5); ctx.lineTo(hx - 8, hy - 17.5); ctx.lineTo(hx - 1, hy - 9.5); ctx.closePath();
      ctx.moveTo(hx + 1, hy - 9.5); ctx.lineTo(hx + 8.5, hy - 17.5); ctx.lineTo(hx + 9.5, hy - 3.5); ctx.closePath();
      ctx.lineWidth = 2.6 + pad;
      ctx.stroke();
      ctx.fill();
    };

    // 第 1 遍：纯白纸贴剪边
    drawPass("#ffffff", stickerBorder);
    // 第 2 遍：丝绒炭黑躯体
    drawPass(INK, 0);

    // 第 3 遍：琥珀圆眼（参考 catcursor.space 标志性黄色猫眼！）
    if (pose !== "roll") {
      let ex1, ex2, ey;
      if (pose === "sit") {
        const b = Math.sin(time * 2.2) * 0.9;
        ex1 = -1.2; ex2 = 9.6; ey = -35.5 - b;
      } else if (pose === "sleep") {
        ex1 = 12.6; ex2 = 20.6; ey = -8.5;
      } else if (pose === "pounce") {
        ex1 = 14.0; ex2 = 23.2; ey = -26.5;
      } else if (pose === "run") {
        const bob = -Math.abs(Math.cos(phase)) * 6 - 3;
        ex1 = 13.8; ex2 = 23.0; ey = -24.5 + bob * 0.7;
      } else {
        const bob = -Math.abs(Math.cos(phase)) * 2.4;
        ex1 = 12.4; ex2 = 21.6; ey = -25.4 + bob * 0.65;
      }

      if (pose === "sleep" || blink) {
        // 安心闭眼弧线
        ctx.strokeStyle = EYE_AMBER;
        ctx.lineWidth = 1.9;
        ctx.lineCap = "round";
        for (const ex of [ex1, ex2]) {
          ctx.beginPath();
          ctx.arc(ex, ey, 2.7, Math.PI * 0.12, Math.PI * 0.88);
          ctx.stroke();
        }
      } else {
        for (const ex of [ex1, ex2]) {
          // 标志性清澈琥珀猫眼圈（参考 catcursor.space）
          ctx.strokeStyle = EYE_AMBER;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.ellipse(ex, ey, 3.0, 3.1, 0, 0, Math.PI * 2);
          ctx.stroke();
          // 跟随瞳孔
          ctx.fillStyle = EYE_AMBER;
          ctx.beginPath();
          ctx.arc(ex + lookX * 0.9, ey + lookY * 0.7, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  function setupHiDPICanvas(canvas, cssW, cssH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  /* ===== 1. 撕边和纸胶带角标（保留温暖手账感） ===== */
  function mountCornerTape() {
    const inputCard = document.querySelector(".input-card");
    if (!inputCard || inputCard.querySelector(".ct-corner-charm")) return;
    const charm = document.createElement("div");
    charm.className = "ct-corner-charm";
    charm.innerHTML = `<div class="ct-tape" title="新提取默认裁成 1:1 并按日期归档">默认 1:1 · 按日归档</div>`;
    inputCard.appendChild(charm);
  }

  /* ===== 2. 页面底部滚动奔跑黑猫 + 滚轮毛线球 ===== */
  const runner = {
    wrap: null,
    canvas: null,
    ctx: null,
    bubble: null,
    yarnEl: null,
    x: 110,
    targetX: 110,
    yarnX: 170,
    yarnTargetX: 170,
    yarnRot: 0,
    vx: 0,
    facing: 1,
    pose: "sit",
    phase: 0,
    lastScrollY: window.scrollY,
    lastScrollTs: 0,
    lastPawX: 110,
    idleTs: performance.now(),
    busyMode: null,
    bubbleTimer: null,
    pounceUntil: 0,
    nextBlink: performance.now() + 2600,
    blinkUntil: 0,
  };

  function showRunnerBubble(text, ms = 1800) {
    if (!runner.bubble || !enabled) return;
    runner.bubble.textContent = text;
    runner.bubble.classList.add("show");
    clearTimeout(runner.bubbleTimer);
    runner.bubbleTimer = setTimeout(() => runner.bubble?.classList.remove("show"), ms);
  }

  function spawnRunnerPaw(x, y, facing) {
    if (!enabled) return;
    const paw = document.createElement("div");
    paw.className = "runner-paw";
    paw.style.left = `${x}px`;
    paw.style.top = `${y}px`;
    paw.style.setProperty("--pr", `${facing > 0 ? 12 : -12}deg`);
    paw.innerHTML = `<svg viewBox="0 0 20 20" width="11" height="11" fill="#161614"><ellipse cx="10" cy="13" rx="4" ry="3.2"/><circle cx="5.8" cy="8.2" r="1.7"/><circle cx="9.2" cy="6.2" r="1.7"/><circle cx="12.8" cy="6.5" r="1.6"/><circle cx="15.2" cy="9" r="1.5"/></svg>`;
    document.body.appendChild(paw);
    setTimeout(() => paw.remove(), 1200);
  }

  function mountScrollTrack() {
    if (document.getElementById("scrollTrack")) return;
    const track = document.createElement("div");
    track.id = "scrollTrack";
    track.innerHTML = `
      <div id="yarnBall" aria-hidden="true">
        <svg viewBox="0 0 36 36" width="30" height="30" fill="none">
          <circle cx="18" cy="18" r="13.5" fill="#d8573d" stroke="#ffffff" stroke-width="3.2"/>
          <path d="M9 12C15 10 22 14 27 23" stroke="#9d321c" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M7 20C14 14 21 15 28 11" stroke="#9d321c" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M12 28C15 20 21 16 27 16" stroke="#f09880" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </div>
      <div id="runnerCatWrap" title="点我和猫猫玩，滑动页面我会追毛线球奔跑！">
        <div class="cat-bubble" id="runnerBubble">喵~</div>
        <canvas id="runnerCatCanvas"></canvas>
      </div>
    `;
    document.body.appendChild(track);
    runner.wrap = track.querySelector("#runnerCatWrap");
    runner.canvas = track.querySelector("#runnerCatCanvas");
    runner.bubble = track.querySelector("#runnerBubble");
    runner.yarnEl = track.querySelector("#yarnBall");
    runner.ctx = setupHiDPICanvas(runner.canvas, 96, 72);

    // 初始落在右下角比较清爽的位置
    const startX = Math.max(80, window.innerWidth * 0.72);
    runner.x = startX;
    runner.targetX = startX;
    runner.yarnX = startX + 74;
    runner.yarnTargetX = runner.yarnX;

    runner.wrap.addEventListener("click", (ev) => {
      ev.stopPropagation();
      runner.pounceUntil = performance.now() + 420;
      runner.idleTs = performance.now();
      const lines = ["喵！", "滑动追球~", "交给我来收图", "呼噜呼噜"];
      showRunnerBubble(lines[Math.floor(Math.random() * lines.length)], 1600);
      // 顺手轻轻踢一下毛线球，猫猫就会追过去！
      const goLeft = runner.yarnX > window.innerWidth * 0.5;
      const kick = goLeft ? -Math.min(260, runner.x - 40) : Math.min(260, window.innerWidth - 130 - runner.x);
      runner.yarnTargetX = Math.max(40, Math.min(window.innerWidth - 60, runner.yarnX + kick));
      runner.targetX = runner.yarnTargetX + (goLeft ? 64 : -64);
    });
  }

  /* ===== 3. 鼠标伴行全身黑猫 ===== */
  const cursorCat = {
    wrap: null,
    canvas: null,
    ctx: null,
    x: -160,
    y: -160,
    vx: 0,
    vy: 0,
    facing: 1,
    pose: "sit",
    phase: 0,
    rollAngle: 0,
    pounceUntil: 0,
    scrollUntil: 0,
    lastMoveTs: performance.now(),
    nextBlink: performance.now() + 3100,
    blinkUntil: 0,
  };
  const pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.4, moved: false };

  function mountCursorCat() {
    if (document.getElementById("cursorCatWrap")) return;
    const wrap = document.createElement("div");
    wrap.id = "cursorCatWrap";
    wrap.className = "hidden-cat";
    wrap.setAttribute("aria-hidden", "true");
    wrap.innerHTML = `<canvas id="cursorCatCanvas"></canvas>`;
    document.body.appendChild(wrap);
    cursorCat.wrap = wrap;
    cursorCat.canvas = wrap.querySelector("#cursorCatCanvas");
    cursorCat.ctx = setupHiDPICanvas(cursorCat.canvas, 68, 52);
  }

  function spawnSwatTick(x, y) {
    if (!enabled) return;
    const el = document.createElement("div");
    el.className = "swat-tick";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.innerHTML = `
      <svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="#f2be42" stroke-width="2.4" stroke-linecap="round">
        <path d="M14 2v5M14 21v5M2 14h5M21 14h5M5.5 5.5l3.5 3.5M19 19l3.5 3.5M22.5 5.5L19 9M9 19l-3.5 3.5"/>
      </svg>
    `;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 440);
  }

  function celebrateBurst() {
    if (!enabled) return;
    showRunnerBubble("全部收好啦！", 2600);
    runner.pounceUntil = performance.now() + 650;
    const cx = runner.x + 48;
    const cy = window.innerHeight - (document.body.classList.contains("dock-open") ? 110 : 48);
    const glyphs = ["✦", "♥", "★", "🐾"];
    const colors = ["#07c160", "#f2be42", "#d8573d", "#161614"];
    for (let i = 0; i < 14; i++) {
      const p = document.createElement("span");
      p.className = "confetti-piece";
      p.textContent = glyphs[i % glyphs.length];
      p.style.left = `${cx}px`;
      p.style.top = `${cy}px`;
      p.style.color = colors[i % colors.length];
      const ang = -Math.PI * (0.12 + 0.76 * (i / 13));
      const dist = 70 + Math.random() * 110;
      p.style.setProperty("--tx", `${Math.cos(ang) * dist}px`);
      p.style.setProperty("--ty", `${Math.sin(ang) * dist}px`);
      p.style.setProperty("--rot", `${(Math.random() - 0.5) * 280}deg`);
      p.style.setProperty("--dur", `${0.9 + Math.random() * 0.4}s`);
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 1400);
    }
  }

  function applyMotionClass() {
    document.body.classList.toggle("motion-off", !enabled);
    const btn = document.getElementById("btnToggleMotion");
    if (btn) {
      btn.classList.toggle("active", enabled);
      btn.querySelector(".motion-label").textContent = enabled ? "猫爪动效" : "动效已关";
      btn.title = enabled ? "点击暂停奔跑黑猫与跟随动效" : "点击开启奔跑黑猫与跟随动效";
    }
    if (cursorCat.wrap) {
      cursorCat.wrap.classList.toggle("hidden-cat", !enabled || !pointer.moved);
    }
  }

  function syncDockOffset() {
    const dock = document.getElementById("exportDock");
    document.body.classList.toggle("dock-open", Boolean(dock && !dock.classList.contains("hidden")));
  }

  /* ===== 主动画循环 ===== */
  let lastFrameTs = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
    lastFrameTs = now;
    const tSec = now / 1000;

    syncDockOffset();

    if (enabled) {
      // --- A. 底部奔跑黑猫 & 毛线球 ---
      if (runner.wrap && runner.ctx) {
        const minX = 24;
        const maxX = Math.max(minX + 40, window.innerWidth - 120);

        // 提取 / 下载忙碌时来回欢快巡逻追球
        if (runner.busyMode === "parsing" || runner.busyMode === "downloading") {
          const speed = runner.busyMode === "downloading" ? 1.85 : 1.15;
          const wave = (Math.sin(tSec * speed) + 1) * 0.5;
          runner.yarnTargetX = minX + 48 + wave * (maxX - minX - 60);
          runner.targetX = runner.yarnTargetX + (Math.cos(tSec * speed) >= 0 ? -62 : 62);
          runner.idleTs = now;
        }

        const yDx = runner.yarnTargetX - runner.yarnX;
        runner.yarnX += yDx * Math.min(1, dt * 6.5);
        runner.yarnRot += yDx * 0.095;
        runner.yarnEl.style.transform = `translate3d(${runner.yarnX.toFixed(1)}px, 0, 0) rotate(${runner.yarnRot.toFixed(2)}rad)`;

        const dx = runner.targetX - runner.x;
        const moveStep = dx * Math.min(1, dt * 5.2);
        runner.x = Math.max(minX, Math.min(maxX, runner.x + moveStep));
        const speedAbs = Math.abs(moveStep / dt);
        if (Math.abs(dx) > 4) {
          runner.facing = dx > 0 ? 1 : -1;
          runner.idleTs = now;
        }

        if (now < runner.pounceUntil) {
          runner.pose = "pounce";
        } else if (speedAbs > 140) {
          runner.pose = "run";
          runner.phase += dt * 15.5;
        } else if (speedAbs > 14) {
          runner.pose = "walk";
          runner.phase += dt * 10.5;
        } else if (now - runner.idleTs > 7500) {
          runner.pose = "sleep";
        } else {
          runner.pose = "sit";
        }

        // 跑动留下淡爪印
        if ((runner.pose === "walk" || runner.pose === "run") && Math.abs(runner.x - runner.lastPawX) > 42) {
          runner.lastPawX = runner.x;
          const baseBottom = document.body.classList.contains("dock-open") ? 74 : 10;
          spawnRunnerPaw(runner.x + 48, window.innerHeight - baseBottom, runner.facing);
        }

        // 眨眼
        if (now > runner.nextBlink) {
          runner.blinkUntil = now + 150;
          runner.nextBlink = now + 2600 + Math.random() * 2800;
        }

        // 眼神看向鼠标方向
        const lookDx = pointer.x - (runner.x + 48);
        const lookDy = pointer.y - (window.innerHeight - 50);
        const lookDist = Math.hypot(lookDx, lookDy) || 1;

        runner.wrap.style.transform = `translate3d(${runner.x.toFixed(1)}px, 0, 0)`;
        drawDieCutCat(runner.ctx, {
          w: 96,
          h: 72,
          pose: runner.pose,
          phase: runner.phase,
          facing: runner.facing,
          time: tSec,
          blink: now < runner.blinkUntil,
          lookX: Math.max(-1, Math.min(1, lookDx / lookDist)),
          lookY: Math.max(-1, Math.min(1, lookDy / lookDist)),
          stickerBorder: 4.8,
        });
      }

      // --- B. 光标伴行全身黑猫 ---
      if (cursorCat.wrap && cursorCat.ctx && pointer.moved) {
        const tx = pointer.x - 24 * cursorCat.facing;
        const ty = pointer.y + 18;
        const dx = tx - cursorCat.x;
        const dy = ty - cursorCat.y;
        const dist = Math.hypot(dx, dy);

        cursorCat.vx = cursorCat.vx * 0.72 + dx * 0.12;
        cursorCat.vy = cursorCat.vy * 0.72 + dy * 0.12;
        cursorCat.x += cursorCat.vx;
        cursorCat.y += cursorCat.vy;

        const vAbs = Math.hypot(cursorCat.vx, cursorCat.vy) * 60;
        if (Math.abs(cursorCat.vx) > 0.65) {
          cursorCat.facing = cursorCat.vx > 0 ? 1 : -1;
        }

        if (now < cursorCat.pounceUntil) {
          cursorCat.pose = "pounce";
        } else if (now < cursorCat.scrollUntil) {
          cursorCat.pose = "roll";
          cursorCat.rollAngle += dt * 9.5;
        } else if (vAbs > 220 && dist > 16) {
          cursorCat.pose = "run";
          cursorCat.phase += dt * 15;
        } else if (vAbs > 24 && dist > 8) {
          cursorCat.pose = "walk";
          cursorCat.phase += dt * 10;
        } else if (now - cursorCat.lastMoveTs > 5200) {
          cursorCat.pose = "sleep";
        } else {
          cursorCat.pose = "sit";
        }

        if (now > cursorCat.nextBlink) {
          cursorCat.blinkUntil = now + 150;
          cursorCat.nextBlink = now + 2900 + Math.random() * 2600;
        }

        const ldx = pointer.x - cursorCat.x;
        const ldy = pointer.y - cursorCat.y;
        const ldist = Math.hypot(ldx, ldy) || 1;
        cursorCat.wrap.style.transform = `translate3d(${(cursorCat.x - 34).toFixed(1)}px, ${(cursorCat.y - 44).toFixed(1)}px, 0)`;
        drawDieCutCat(cursorCat.ctx, {
          w: 68,
          h: 52,
          pose: cursorCat.pose,
          phase: cursorCat.phase,
          facing: cursorCat.facing,
          time: tSec,
          blink: now < cursorCat.blinkUntil,
          lookX: Math.max(-1, Math.min(1, ldx / ldist)),
          lookY: Math.max(-1, Math.min(1, ldy / ldist)),
          rollAngle: cursorCat.rollAngle,
          stickerBorder: 5.2,
        });
      }
    }

    requestAnimationFrame(tick);
  }

  /* ===== 事件绑定 ===== */
  function bindInteractions() {
    document.addEventListener("pointermove", (ev) => {
      pointer.x = ev.clientX;
      pointer.y = ev.clientY;
      cursorCat.lastMoveTs = performance.now();
      if (!pointer.moved) {
        pointer.moved = true;
        cursorCat.x = ev.clientX + 26;
        cursorCat.y = ev.clientY + 18;
        if (cursorCat.wrap && enabled) cursorCat.wrap.classList.remove("hidden-cat");
      }
      if (cursorCat.wrap) {
        const hit = ev.target?.closest?.("button, a, input, textarea, select, .crop-overlay, .crop-tag, .modal-card, #runnerCatWrap");
        cursorCat.wrap.classList.toggle("shy", Boolean(hit));
      }
      const card = ev.target?.closest?.(".media-tile, .sticker-card");
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${ev.clientX - r.left}px`);
        card.style.setProperty("--my", `${ev.clientY - r.top}px`);
      }
    }, { passive: true });

    document.addEventListener("pointerdown", (ev) => {
      if (!enabled) return;
      cursorCat.pounceUntil = performance.now() + 260;
      cursorCat.lastMoveTs = performance.now();
      if (!ev.target?.closest?.("textarea, input, .crop-overlay")) {
        spawnSwatTick(ev.clientX, ev.clientY);
      }
      // 点击主操作按钮时，底部跑猫也兴奋地跑过去响应
      if (ev.target?.closest?.("#btnParse, #btnDownload, .view-tab")) {
        const rect = ev.target.getBoundingClientRect();
        const aimX = Math.max(40, Math.min(window.innerWidth - 130, rect.left + rect.width * 0.5 - 48));
        runner.yarnTargetX = Math.max(30, Math.min(window.innerWidth - 50, aimX + (aimX > runner.x ? 54 : -26)));
        runner.targetX = aimX;
        runner.idleTs = performance.now();
      }
    }, { passive: true });

    // 核心：页面滑动时，底部黑猫追着滚动毛线球奔跑；伴行猫蜷成小球打滚！
    window.addEventListener("scroll", () => {
      if (!enabled) return;
      const now = performance.now();
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
      const goingDown = window.scrollY >= runner.lastScrollY;
      runner.lastScrollY = window.scrollY;
      runner.lastScrollTs = now;
      runner.idleTs = now;

      const leftBound = 36;
      const rightBound = Math.max(leftBound + 80, window.innerWidth - 76);
      const yx = leftBound + progress * (rightBound - leftBound);
      runner.yarnTargetX = yx;
      runner.targetX = Math.max(24, Math.min(window.innerWidth - 120, goingDown ? yx - 68 : yx + 12));

      cursorCat.scrollUntil = now + 260;
      cursorCat.lastMoveTs = now;
    }, { passive: true });

    // 即使页面内容短无法滚动，滚轮也能让伴行小猫打滚 + 跑猫踢球跑！
    window.addEventListener("wheel", (ev) => {
      if (!enabled) return;
      const now = performance.now();
      cursorCat.scrollUntil = now + 280;
      cursorCat.lastMoveTs = now;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll <= 10) {
        const delta = ev.deltaY > 0 ? 110 : -110;
        const ny = Math.max(40, Math.min(window.innerWidth - 60, runner.yarnTargetX + delta));
        runner.yarnTargetX = ny;
        runner.targetX = Math.max(24, Math.min(window.innerWidth - 120, ev.deltaY > 0 ? ny - 64 : ny + 12));
        runner.idleTs = now;
      }
    }, { passive: true });

    window.addEventListener("tuitucat:state", (ev) => {
      const s = ev.detail?.state;
      if (s === "parsing") {
        runner.busyMode = "parsing";
        showRunnerBubble("正在帮你抓链接...", 2600);
      } else if (s === "downloading") {
        runner.busyMode = "downloading";
        showRunnerBubble("飞奔收图中！", 2600);
      } else {
        runner.busyMode = null;
      }
    });

    window.addEventListener("tuitucat:celebrate", celebrateBurst);

    const btn = document.getElementById("btnToggleMotion");
    if (btn) {
      btn.addEventListener("click", () => {
        enabled = !enabled;
        localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
        applyMotionClass();
      });
    }
  }

  function staggerCards(selector, baseStep = 36) {
    if (!enabled) return;
    document.querySelectorAll(selector).forEach((node, idx) => {
      if (node.dataset.animDone) return;
      node.dataset.animDone = "1";
      node.classList.add("anim-enter");
      node.style.animationDelay = `${Math.min(idx, 10) * baseStep}ms`;
    });
  }

  function observeCards() {
    const mo = new MutationObserver(() => {
      staggerCards(".group-card", 48);
      staggerCards(".media-tile", 28);
      staggerCards(".sticker-card", 24);
      staggerCards(".parse-card", 36);
    });
    for (const id of ["resultsList", "homeOverview", "downloadsHistoryList", "parsesHistoryList"]) {
      const node = document.getElementById(id);
      if (node) mo.observe(node, { childList: true, subtree: true });
    }
  }

  // 暴露调试预览接口，方便截图检查所有猫猫姿态
  window.__tuitucatDrawPose = (canvas, pose, phase = 0, facing = 1) => {
    const ctx = setupHiDPICanvas(canvas, canvas.clientWidth || 96, canvas.clientHeight || 72);
    drawDieCutCat(ctx, {
      w: canvas.clientWidth || 96,
      h: canvas.clientHeight || 72,
      pose,
      phase,
      facing,
      time: 0.4,
      lookX: 0.3,
      lookY: 0,
      rollAngle: 0.5,
      stickerBorder: 4.8,
    });
  };

  function init() {
    mountCornerTape();
    mountScrollTrack();
    mountCursorCat();
    bindInteractions();
    observeCards();
    applyMotionClass();
    requestAnimationFrame(tick);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
