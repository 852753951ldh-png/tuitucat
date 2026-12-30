(() => {
  const URL_RE = /https?:\/\/(?:(?!https?:\/\/)[^\s<>"'\]）)】」』，。；！？、])+/gi;
  const BARE_X_RE = /(?<![A-Za-z0-9:/._-])((?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/[A-Za-z0-9_]+\/status\/\d+[^\s<>"'\]）)】」』，。；！？、]*)/gi;
  const X_STATUS_RE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/([^/?#]+)\/status\/(\d+)/i;

  const PRESET_LABELS = {
    wechat_1m: "微信动图 ≤1M",
    wechat_500k: "投稿 ≤500K",
    hd_gif: "高清动图",
    original: "保留原文件",
    gif_and_mp4: "动图+原视频",
  };

  const state = {
    config: null,
    activeView: "workspace", // workspace | downloads | parses
    groups: [],
    selected: new Set(),
    cropMap: new Map(), // item_id -> { x, y }
    filter: "all",
    preset: "wechat_1m",
    parsing: false,
    jobs: [],
    pollTimer: null,
    parseHistory: [],
    downloadHistory: [],
    showMissingDownloads: false,
    lastSkipped: [],
    lightboxList: [],
    lightboxIndex: -1,
    lightboxMode: "media", // media | history
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    envPill: $("envPill"),
    envBanner: $("envBanner"),
    envBannerText: $("envBannerText"),
    urlInput: $("urlInput"),
    detectedCount: $("detectedCount"),
    btnParse: $("btnParse"),
    parseSpinner: $("parseSpinner"),
    parseIcon: $("parseIcon"),
    parseBtnText: $("parseBtnText"),
    btnPaste: $("btnPaste"),
    btnClearInput: $("btnClearInput"),
    chkAppend: $("chkAppend"),
    chkSkipDup: $("chkSkipDup"),
    skipBanner: $("skipBanner"),
    skipBannerText: $("skipBannerText"),
    btnLoadSkipped: $("btnLoadSkipped"),
    btnForceReparse: $("btnForceReparse"),
    btnCloseSkipBanner: $("btnCloseSkipBanner"),
    viewTabs: $("viewTabs"),
    tabCntWorkspace: $("tabCntWorkspace"),
    tabCntDownloads: $("tabCntDownloads"),
    tabCntParses: $("tabCntParses"),
    todayDirHint: $("todayDirHint"),
    viewWorkspace: $("viewWorkspace"),
    viewDownloads: $("viewDownloads"),
    viewParses: $("viewParses"),
    homeOverview: $("homeOverview"),
    downloadsHistoryList: $("downloadsHistoryList"),
    parsesHistoryList: $("parsesHistoryList"),
    btnRefreshDownloads: $("btnRefreshDownloads"),
    btnDownloadsOpenDir: $("btnDownloadsOpenDir"),
    btnRefreshParses: $("btnRefreshParses"),
    btnClearParseHistoryTop: $("btnClearParseHistoryTop"),
    toolbar: $("toolbar"),
    filterTabs: $("filterTabs"),
    cntAll: $("cntAll"),
    cntGif: $("cntGif"),
    cntVideo: $("cntVideo"),
    cntPhoto: $("cntPhoto"),
    btnSelectAllGif: $("btnSelectAllGif"),
    btnSelectVisible: $("btnSelectVisible"),
    btnInvertVisible: $("btnInvertVisible"),
    btnClearSelection: $("btnClearSelection"),
    btnClearResults: $("btnClearResults"),
    selectedStat: $("selectedStat"),
    resultsList: $("resultsList"),
    exportDock: $("exportDock"),
    presetGroup: $("presetGroup"),
    gifOptions: $("gifOptions"),
    optSquareMode: $("optSquareMode"),
    optWidth: $("optWidth"),
    dockPathChip: $("dockPathChip"),
    dockPathText: $("dockPathText"),
    btnDownload: $("btnDownload"),
    downloadBtnText: $("downloadBtnText"),
    btnOpenFolder: $("btnOpenFolder"),
    btnToggleDrawer: $("btnToggleDrawer"),
    drawerBadge: $("drawerBadge"),
    drawerBackdrop: $("drawerBackdrop"),
    drawer: $("drawer"),
    drawerSub: $("drawerSub"),
    drawerBody: $("drawerBody"),
    btnClearJobs: $("btnClearJobs"),
    btnDrawerOpenFolder: $("btnDrawerOpenFolder"),
    btnCloseDrawer: $("btnCloseDrawer"),
    btnOpenSettings: $("btnOpenSettings"),
    settingsModal: $("settingsModal"),
    btnCloseSettings: $("btnCloseSettings"),
    btnCancelSettings: $("btnCancelSettings"),
    btnSaveSettings: $("btnSaveSettings"),
    cfgDownloadDir: $("cfgDownloadDir"),
    btnChooseDir: $("btnChooseDir"),
    btnCfgOpenDir: $("btnCfgOpenDir"),
    cfgProxy: $("cfgProxy"),
    cfgCookiesSource: $("cfgCookiesSource"),
    cookiesFileField: $("cookiesFileField"),
    cfgCookiesFile: $("cfgCookiesFile"),
    btnChooseCookies: $("btnChooseCookies"),
    cfgConcurrency: $("cfgConcurrency"),
    cfgFps: $("cfgFps"),
    cfgMaxSeconds: $("cfgMaxSeconds"),
    cfgFolderByDate: $("cfgFolderByDate"),
    cfgSkipExtracted: $("cfgSkipExtracted"),
    cfgPhotoToGif: $("cfgPhotoToGif"),
    cfgSubfolder: $("cfgSubfolder"),
    settingsToolInfo: $("settingsToolInfo"),
    parseHistoryCount: $("parseHistoryCount"),
    historyCount: $("historyCount"),
    btnClearParseHistory: $("btnClearParseHistory"),
    btnClearHistory: $("btnClearHistory"),
    lightbox: $("lightbox"),
    lbTitle: $("lbTitle"),
    lbActionBtn: $("lbActionBtn"),
    lbClose: $("lbClose"),
    lbPrev: $("lbPrev"),
    lbNext: $("lbNext"),
    lbMediaWrap: $("lbMediaWrap"),
    lbMeta: $("lbMeta"),
    lbCropBar: $("lbCropBar"),
    lbKeysHint: $("lbKeysHint"),
    toastStack: $("toastStack"),
  };

  function toast(msg, type = "") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    els.toastStack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  async function api(path, opts = {}) {
    const resp = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data.detail || `请求失败 (${resp.status})`);
    }
    return data;
  }

  function extractUrlsLocal(text) {
    const spans = [];
    const cleanTail = /[.,;:!?)]}"'”’。，；！？）、】」』]+$/;
    for (const m of text.matchAll(URL_RE)) spans.push([m.index ?? 0, m[0]]);
    for (const m of text.matchAll(BARE_X_RE)) spans.push([m.index ?? 0, `https://${m[1]}`]);
    spans.sort((a, b) => a[0] - b[0]);

    const found = [];
    const seen = new Set();
    for (const [, raw] of spans) {
      const url = raw.replace(cleanTail, "");
      if (!url) continue;
      const m = url.match(X_STATUS_RE);
      const key = m ? `x:${m[2]}` : url;
      if (!seen.has(key)) {
        seen.add(key);
        found.push(url);
      }
    }
    return found;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function shortPath(p) {
    if (!p) return "downloads";
    const parts = p.split(/[\\/]/).filter(Boolean);
    if (parts.length <= 2) return p;
    return `…\\${parts.slice(-2).join("\\")}`;
  }

  function todayStr() {
    if (state.config?.today_folder) return state.config.today_folder;
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${mm}-${dd}`;
  }

  function formatChineseDate(dateStr) {
    if (!dateStr) return "未知日期";
    const today = todayStr();
    const [y, m, d] = dateStr.split("-");
    if (!y || !m || !d) return dateStr;
    const readable = `${y}年${Number(m)}月${Number(d)}日`;
    if (dateStr === today) return `今天 · ${readable}`;
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yStr = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;
    if (dateStr === yStr) return `昨天 · ${readable}`;
    return readable;
  }

  function getTargetDirDisplay() {
    const base = state.config?.download_dir || "downloads";
    const byDate = state.config?.folder_by_date !== false;
    return byDate ? `${base}\\${todayStr()}` : base;
  }

  function updateDetectedCount() {
    const urls = extractUrlsLocal(els.urlInput.value);
    if (urls.length === 0) {
      els.detectedCount.textContent = "等待粘贴链接";
      els.detectedCount.classList.remove("has-urls");
    } else {
      els.detectedCount.textContent = `已识别 ${urls.length} 条链接（自动去重）`;
      els.detectedCount.classList.add("has-urls");
    }
  }

  function getAllItems() {
    const list = [];
    for (const g of state.groups) {
      if (!g.ok) continue;
      for (const item of g.items) list.push({ group: g, item });
    }
    return list;
  }

  function getVisibleItems() {
    return getAllItems().filter(({ item }) => state.filter === "all" || item.media_type === state.filter);
  }

  function findItem(itemId) {
    for (const g of state.groups) {
      if (!g.ok) continue;
      const found = g.items.find((i) => i.item_id === itemId);
      if (found) return { group: g, item: found };
    }
    return null;
  }

  function switchView(viewName) {
    state.activeView = viewName;
    for (const tab of els.viewTabs.querySelectorAll(".view-tab")) {
      tab.classList.toggle("active", tab.dataset.view === viewName);
    }
    els.viewWorkspace.classList.toggle("hidden", viewName !== "workspace");
    els.viewDownloads.classList.toggle("hidden", viewName !== "downloads");
    els.viewParses.classList.toggle("hidden", viewName !== "parses");
    syncToolbarAndDock();
    if (viewName === "downloads") loadDownloadHistory();
    if (viewName === "parses") loadParseHistory();
  }

  function syncTabCounts() {
    els.tabCntWorkspace.textContent = getAllItems().length;
    const dlCount = state.downloadHistory.filter((x) => x.exists).length || state.config?.history_count || 0;
    const parseCount = state.parseHistory.length || state.config?.parse_history_count || 0;
    els.tabCntDownloads.textContent = dlCount;
    els.tabCntParses.textContent = parseCount;
    els.historyCount.textContent = state.config?.history_count ?? state.downloadHistory.length;
    els.parseHistoryCount.textContent = state.config?.parse_history_count ?? parseCount;
  }

  function syncToolbarAndDock() {
    const hasGroups = state.groups.length > 0;
    const allItems = getAllItems();
    const hasAnyMedia = allItems.length > 0;

    els.homeOverview.classList.toggle("hidden", hasGroups);
    els.toolbar.classList.toggle("hidden", !hasAnyMedia || state.activeView !== "workspace");
    els.exportDock.classList.toggle("hidden", !hasAnyMedia || state.activeView !== "workspace");

    els.cntAll.textContent = allItems.length;
    els.cntGif.textContent = allItems.filter((x) => x.item.media_type === "gif").length;
    els.cntVideo.textContent = allItems.filter((x) => x.item.media_type === "video").length;
    els.cntPhoto.textContent = allItems.filter((x) => x.item.media_type === "photo").length;

    const selCount = state.selected.size;
    els.selectedStat.innerHTML = `已选 <strong>${selCount}</strong> 项`;
    els.downloadBtnText.textContent = `收下已选 (${selCount})`;
    els.btnDownload.disabled = selCount === 0;

    els.gifOptions.classList.toggle("hidden", state.preset === "original");
    for (const btn of els.presetGroup.querySelectorAll(".preset-pill")) {
      btn.classList.toggle("active", btn.dataset.preset === state.preset);
    }
    for (const btn of els.filterTabs.querySelectorAll(".seg-btn")) {
      btn.classList.toggle("active", btn.dataset.filter === state.filter);
    }

    const targetDisplay = getTargetDirDisplay();
    els.dockPathText.textContent = shortPath(targetDisplay);
    els.dockPathChip.title = `点击打开：${targetDisplay}`;
    els.todayDirHint.textContent = state.config?.folder_by_date !== false
      ? `今日采收目录：downloads\\${todayStr()}`
      : "当前保存到总目录（未按日期拆分）";
    syncTabCounts();
  }

  function createAvatarEl(name, avatarUrl) {
    if (avatarUrl) {
      const img = document.createElement("img");
      img.className = "avatar";
      img.src = avatarUrl;
      img.alt = name || "";
      img.loading = "lazy";
      img.onerror = () => {
        const fallback = document.createElement("div");
        fallback.className = "avatar";
        fallback.textContent = (name || "猫").slice(0, 1).toUpperCase();
        img.replaceWith(fallback);
      };
      return img;
    }
    const div = document.createElement("div");
    div.className = "avatar";
    div.textContent = (name || "猫").slice(0, 1).toUpperCase();
    return div;
  }

  function buildStickerCard(entry, allList, idxInList) {
    const card = document.createElement("div");
    card.className = "sticker-card";

    const stage = document.createElement("div");
    stage.className = "sticker-stage";
    if (entry.exists && entry.is_image) {
      const img = document.createElement("img");
      img.src = entry.file_url;
      img.alt = entry.filename;
      img.loading = "lazy";
      stage.appendChild(img);
    } else if (entry.exists) {
      const badge = document.createElement("div");
      badge.className = "sticker-missing";
      badge.textContent = "视频文件（点定位查看）";
      stage.appendChild(badge);
    } else {
      const miss = document.createElement("div");
      miss.className = "sticker-missing";
      miss.textContent = "文件已移动或删除";
      stage.appendChild(miss);
    }

    if (entry.exists && entry.is_image) {
      stage.addEventListener("click", () => openHistoryLightbox(allList, idxInList));
    }

    const info = document.createElement("div");
    info.className = "sticker-info";
    const meta = document.createElement("div");
    meta.className = "sticker-meta";
    const nameDiv = document.createElement("div");
    nameDiv.className = "sticker-name";
    nameDiv.textContent = entry.filename || "表情文件";
    nameDiv.title = entry.path;
    const subParts = [];
    if (entry.width && entry.height) subParts.push(`${entry.width}×${entry.height}`);
    if (entry.size_bytes) subParts.push(formatBytes(entry.size_bytes));
    const subDiv = document.createElement("div");
    subDiv.className = "sticker-sub";
    subDiv.textContent = subParts.join(" · ") || entry.date;
    meta.append(nameDiv, subDiv);

    const btns = document.createElement("div");
    btns.className = "sticker-btns";
    if (entry.exists) {
      const locBtn = document.createElement("button");
      locBtn.className = "btn btn-soft btn-sm";
      locBtn.style.cssText = "padding:3px 7px;font-size:11px;";
      locBtn.type = "button";
      locBtn.textContent = "定位";
      locBtn.addEventListener("click", () => {
        api("/api/reveal-file", { method: "POST", body: JSON.stringify({ path: entry.path }) })
          .catch((err) => toast(err.message, "err"));
      });
      btns.appendChild(locBtn);
    }
    const delBtn = document.createElement("button");
    delBtn.className = "icon-btn";
    delBtn.style.cssText = "width:22px;height:22px;font-size:12px;";
    delBtn.type = "button";
    delBtn.title = "仅移除此条历史记录（不删磁盘文件）";
    delBtn.textContent = "×";
    delBtn.addEventListener("click", async () => {
      try {
        await api("/api/download-history/delete", {
          method: "POST",
          body: JSON.stringify({ entry_id: entry.entry_id }),
        });
        toast("已从记录中移除（原文件仍保留）");
        await loadDownloadHistory();
      } catch (err) {
        toast(err.message, "err");
      }
    });
    btns.appendChild(delBtn);

    info.append(meta, btns);
    card.append(stage, info);
    return card;
  }

  function buildParseHistoryCard(rec) {
    const card = document.createElement("div");
    card.className = "parse-card";

    const left = document.createElement("div");
    left.className = "parse-card-left";
    left.appendChild(createAvatarEl(rec.author_name, rec.avatar_url));

    const info = document.createElement("div");
    info.className = "author-info";
    const line = document.createElement("div");
    line.className = "author-line";
    const nSpan = document.createElement("span");
    nSpan.className = "author-name";
    nSpan.textContent = rec.author_name;
    const hSpan = document.createElement("span");
    hSpan.className = "author-handle";
    hSpan.textContent = rec.author_handle ? `@${rec.author_handle}` : "";
    const tSpan = document.createElement("span");
    tSpan.className = "note-pill";
    tSpan.textContent = rec.time_text || rec.date;
    line.append(nSpan, hSpan, tSpan);

    const summary = document.createElement("div");
    summary.className = "author-line";
    summary.style.marginTop = "4px";
    if (rec.gif_count) {
      const p = document.createElement("span");
      p.className = "type-summary gif";
      p.textContent = `${rec.gif_count} 动图`;
      summary.appendChild(p);
    }
    if (rec.video_count) {
      const p = document.createElement("span");
      p.className = "type-summary";
      p.textContent = `${rec.video_count} 视频`;
      summary.appendChild(p);
    }
    if (rec.photo_count) {
      const p = document.createElement("span");
      p.className = "type-summary";
      p.textContent = `${rec.photo_count} 图片`;
      summary.appendChild(p);
    }
    if (rec.total) {
      const p = document.createElement("span");
      p.className = "note-pill";
      p.textContent = `已存 ${rec.downloaded_count}/${rec.total}`;
      summary.appendChild(p);
    }

    info.append(line, summary);
    if (rec.text) {
      const p = document.createElement("p");
      p.className = "tweet-text";
      p.textContent = rec.text;
      info.appendChild(p);
    }
    left.appendChild(info);

    const thumbs = document.createElement("div");
    thumbs.className = "parse-thumbs";
    for (const th of rec.thumbs || []) {
      const im = document.createElement("img");
      im.className = "parse-mini-thumb";
      im.src = th.thumb_url;
      im.loading = "lazy";
      im.alt = "";
      thumbs.appendChild(im);
    }

    const actions = document.createElement("div");
    actions.className = "parse-card-actions";
    if (rec.total > 0) {
      const loadBtn = document.createElement("button");
      loadBtn.className = "btn btn-primary btn-sm";
      loadBtn.type = "button";
      loadBtn.textContent = "载入挑图";
      loadBtn.addEventListener("click", () => loadFromParseHistory([rec.key_hash]));
      actions.appendChild(loadBtn);
    }
    const openBtn = document.createElement("button");
    openBtn.className = "chip-btn";
    openBtn.type = "button";
    openBtn.textContent = "原推 ↗";
    openBtn.addEventListener("click", () => {
      api("/api/open-url", { method: "POST", body: JSON.stringify({ url: rec.canonical_url }) }).catch(() => {});
    });
    const delBtn = document.createElement("button");
    delBtn.className = "icon-btn";
    delBtn.type = "button";
    delBtn.title = "移除这条提取记录（移除后可重新提取）";
    delBtn.textContent = "×";
    delBtn.addEventListener("click", async () => {
      try {
        await api(`/api/parse-history/${rec.key_hash}`, { method: "DELETE" });
        toast("已移除提取记录");
        await loadParseHistory();
      } catch (err) {
        toast(err.message, "err");
      }
    });
    actions.append(openBtn, delBtn);

    card.append(left, thumbs, actions);
    return card;
  }

  function renderHomeOverview() {
    els.homeOverview.innerHTML = "";
    const existingDownloads = state.downloadHistory.filter((x) => x.exists);
    const hasAnyHistory = existingDownloads.length > 0 || state.parseHistory.length > 0;

    if (!hasAnyHistory) {
      const steps = document.createElement("div");
      steps.className = "empty-steps";
      const data = [
        ["1", "粘贴多条链接", "从 X/推特复制任意数量的推文链接，整段分享文字或连在一起的链接都可以直接粘进来。"],
        ["2", "悬停预览与调框", "自动展开推文里的全部动图、视频和图片；鼠标悬停即动，非方图点「调1:1框」拖动选重点。"],
        ["3", "按日期收纳到微信", "默认裁成 1:1 且压到 ≤1MB，自动归入当天日期文件夹，拖进微信文件传输助手即可添加表情。"],
      ];
      for (const [num, title, desc] of data) {
        const sc = document.createElement("div");
        sc.className = "step-card";
        const n = document.createElement("div");
        n.className = "step-num";
        n.textContent = num;
        const t = document.createElement("div");
        t.className = "step-title";
        t.textContent = title;
        const d = document.createElement("div");
        d.className = "step-desc";
        d.textContent = desc;
        sc.append(n, t, d);
        steps.appendChild(sc);
      }
      els.homeOverview.appendChild(steps);
      return;
    }

    // 温情欢迎统计条
    const banner = document.createElement("div");
    banner.className = "welcome-banner";
    const bLeft = document.createElement("div");
    const wt = document.createElement("div");
    wt.className = "welcome-title";
    wt.textContent = "欢迎回到推图猫采收小栈";
    const ws = document.createElement("div");
    ws.className = "welcome-sub";
    ws.textContent = "新采收会自动跳过已提取链接，并按当天日期文件夹整齐归档。";
    bLeft.append(wt, ws);

    const todayCnt = existingDownloads.filter((x) => x.date === todayStr()).length;
    const stats = document.createElement("div");
    stats.className = "welcome-stats";
    for (const [num, label] of [
      [existingDownloads.length, "已存表情"],
      [todayCnt, "今日新收"],
      [state.parseHistory.length, "提取留档"],
    ]) {
      const chip = document.createElement("div");
      chip.className = "stat-chip";
      const sn = document.createElement("div");
      sn.className = "stat-num";
      sn.textContent = String(num);
      const sl = document.createElement("div");
      sl.className = "stat-label";
      sl.textContent = label;
      chip.append(sn, sl);
      stats.appendChild(chip);
    }
    banner.append(bLeft, stats);
    // 纸贴互动推图猫吉祥物（眼球跟随鼠标、点击摸头冒爱心）
    const mascotWrap = document.createElement("div");
    mascotWrap.className = "welcome-mascot-wrap";
    mascotWrap.title = "点我摸摸猫头";
    mascotWrap.innerHTML = `
      <div class="mascot-mat"></div>
      <div class="mascot-mood-bubble">喵~</div>
      <div class="mascot-zzz">Zzz</div>
      <svg class="mascot-svg" viewBox="0 0 110 100" fill="none" aria-hidden="true">
        <path class="mascot-tail" d="M76 74C92 72 99 61 95 49" stroke="#ffffff" stroke-width="14" stroke-linecap="round"/>
        <path class="mascot-tail" d="M76 74C92 72 99 61 95 49" stroke="#07c160" stroke-width="8" stroke-linecap="round"/>
        <path d="M24 38L20 13L42 25C46.4 23.2 51.6 23.2 56 25L78 13L74 38C80.5 45.2 83 54.4 81 64.5C78.2 79 65.5 87 49 87C32.5 87 19.8 79 17 64.5C15 54.4 17.5 45.2 24 38Z" fill="#07c160" stroke="#ffffff" stroke-width="7" stroke-linejoin="round"/>
        <path d="M29 33L26.5 19.5L39.5 26.8Z" fill="#ffd2be"/>
        <path d="M69 33L71.5 19.5L58.5 26.8Z" fill="#ffd2be"/>
        <ellipse cx="36" cy="54" rx="7.6" ry="8.2" fill="#ffffff"/>
        <ellipse cx="62" cy="54" rx="7.6" ry="8.2" fill="#ffffff"/>
        <g class="mascot-pupil">
          <circle cx="36" cy="54" r="4.6" fill="#133325"/>
          <circle cx="34.4" cy="52" r="1.8" fill="#ffffff"/>
        </g>
        <g class="mascot-pupil">
          <circle cx="62" cy="54" r="4.6" fill="#133325"/>
          <circle cx="60.4" cy="52" r="1.8" fill="#ffffff"/>
        </g>
        <ellipse cx="26" cy="64" rx="5.5" ry="3.2" fill="#ff9f86" opacity="0.82"/>
        <ellipse cx="72" cy="64" rx="5.5" ry="3.2" fill="#ff9f86" opacity="0.82"/>
        <rect x="46" y="59" width="6" height="4.4" rx="2.2" fill="#ff6b35"/>
        <path d="M43 65.5Q46 69.5 49 65.5Q52 69.5 55 65.5" stroke="#133325" stroke-width="2.4" stroke-linecap="round" fill="none"/>
      </svg>
    `;
    banner.appendChild(mascotWrap);
    els.homeOverview.appendChild(banner);

    // 最近已存动图精选
    if (existingDownloads.length > 0) {
      const shelf = document.createElement("div");
      shelf.className = "shelf-card";
      const head = document.createElement("div");
      head.className = "shelf-head";
      const h3 = document.createElement("h3");
      h3.textContent = "最近已存表情";
      const moreBtn = document.createElement("button");
      moreBtn.className = "chip-btn";
      moreBtn.type = "button";
      moreBtn.textContent = `查看全部 (${existingDownloads.length})`;
      moreBtn.addEventListener("click", () => switchView("downloads"));
      head.append(h3, moreBtn);

      const grid = document.createElement("div");
      grid.className = "sticker-grid";
      const previewSlice = existingDownloads.slice(0, 8);
      previewSlice.forEach((entry, i) => {
        grid.appendChild(buildStickerCard(entry, previewSlice, i));
      });
      shelf.append(head, grid);
      els.homeOverview.appendChild(shelf);
    }

    // 最近提取留档
    if (state.parseHistory.length > 0) {
      const shelf = document.createElement("div");
      shelf.className = "shelf-card";
      const head = document.createElement("div");
      head.className = "shelf-head";
      const h3 = document.createElement("h3");
      h3.textContent = "最近提取过的推文";
      const moreBtn = document.createElement("button");
      moreBtn.className = "chip-btn";
      moreBtn.type = "button";
      moreBtn.textContent = `全部提取记录 (${state.parseHistory.length})`;
      moreBtn.addEventListener("click", () => switchView("parses"));
      head.append(h3, moreBtn);

      const list = document.createElement("div");
      list.className = "parse-history-list";
      state.parseHistory.slice(0, 4).forEach((rec) => list.appendChild(buildParseHistoryCard(rec)));
      shelf.append(head, list);
      els.homeOverview.appendChild(shelf);
    }
  }

  function renderDownloadHistory() {
    els.downloadsHistoryList.innerHTML = "";
    const allItems = state.downloadHistory;
    if (!allItems.length) {
      const emp = document.createElement("div");
      emp.className = "history-empty";
      emp.textContent = "还没有已存表情，去「本次采收」提取几张喜欢的动图试试吧。";
      els.downloadsHistoryList.appendChild(emp);
      return;
    }

    const missingCount = allItems.filter((x) => !x.exists).length;
    const items = state.showMissingDownloads ? allItems : allItems.filter((x) => x.exists);
    if (missingCount > 0) {
      const noteRow = document.createElement("div");
      noteRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--text-muted);margin-bottom:10px;";
      const noteTxt = document.createElement("span");
      noteTxt.textContent = state.showMissingDownloads
        ? `当前已显示全部记录（含 ${missingCount} 条原文件已移动/删除的记录）`
        : `已自动收起 ${missingCount} 条原文件已移动/删除的记录`;
      const toggleMissing = document.createElement("button");
      toggleMissing.className = "link-btn";
      toggleMissing.type = "button";
      toggleMissing.textContent = state.showMissingDownloads ? "仅看本地存在的" : "显示全部";
      toggleMissing.addEventListener("click", () => {
        state.showMissingDownloads = !state.showMissingDownloads;
        renderDownloadHistory();
      });
      noteRow.append(noteTxt, toggleMissing);
      els.downloadsHistoryList.appendChild(noteRow);
    }

    if (!items.length) {
      const emp = document.createElement("div");
      emp.className = "history-empty";
      emp.textContent = "本地当前没有找到历史表情文件，可点击上方「显示全部」查看记录。";
      els.downloadsHistoryList.appendChild(emp);
      return;
    }

    const grouped = new Map();
    for (const entry of items) {
      const d = entry.date || "未知日期";
      if (!grouped.has(d)) grouped.set(d, []);
      grouped.get(d).push(entry);
    }

    const viewables = items.filter((x) => x.exists && x.is_image);
    for (const [dateStr, groupItems] of grouped.entries()) {
      const sec = document.createElement("div");
      sec.className = "date-section";
      const label = document.createElement("div");
      label.className = "date-label";
      const dot = document.createElement("span");
      dot.className = "date-dot";
      const txt = document.createElement("span");
      txt.textContent = `${formatChineseDate(dateStr)}（${groupItems.length} 张）`;
      label.append(dot, txt);

      const grid = document.createElement("div");
      grid.className = "sticker-grid";
      for (const entry of groupItems) {
        const idx = viewables.findIndex((v) => v.entry_id === entry.entry_id);
        grid.appendChild(buildStickerCard(entry, viewables, idx >= 0 ? idx : 0));
      }
      sec.append(label, grid);
      els.downloadsHistoryList.appendChild(sec);
    }
  }

  function renderParseHistory() {
    els.parsesHistoryList.innerHTML = "";
    if (!state.parseHistory.length) {
      const emp = document.createElement("div");
      emp.className = "history-empty";
      emp.textContent = "暂无提取历史，每次成功解析的推文都会自动留档在这里。";
      els.parsesHistoryList.appendChild(emp);
      return;
    }

    const grouped = new Map();
    for (const rec of state.parseHistory) {
      const d = rec.date || "未知日期";
      if (!grouped.has(d)) grouped.set(d, []);
      grouped.get(d).push(rec);
    }

    for (const [dateStr, records] of grouped.entries()) {
      const sec = document.createElement("div");
      sec.className = "date-section";
      const label = document.createElement("div");
      label.className = "date-label";
      const dot = document.createElement("span");
      dot.className = "date-dot";
      const txt = document.createElement("span");
      txt.textContent = `${formatChineseDate(dateStr)}（${records.length} 条）`;
      label.append(dot, txt);

      const list = document.createElement("div");
      list.className = "parse-history-list";
      records.forEach((rec) => list.appendChild(buildParseHistoryCard(rec)));
      sec.append(label, list);
      els.parsesHistoryList.appendChild(sec);
    }
  }

  async function loadDownloadHistory() {
    try {
      const data = await api("/api/download-history");
      state.downloadHistory = data.items || [];
      if (state.config) state.config.history_count = data.count ?? state.downloadHistory.length;
      syncTabCounts();
      renderHomeOverview();
      renderDownloadHistory();
    } catch (_) {}
  }

  async function loadParseHistory() {
    try {
      const data = await api("/api/parse-history");
      state.parseHistory = data.records || [];
      if (state.config) state.config.parse_history_count = data.count ?? state.parseHistory.length;
      syncTabCounts();
      renderHomeOverview();
      renderParseHistory();
    } catch (_) {}
  }

  async function loadFromParseHistory(keyHashes) {
    if (!keyHashes || !keyHashes.length) return;
    try {
      const data = await api("/api/parse-history/load", {
        method: "POST",
        body: JSON.stringify({ key_hashes: keyHashes }),
      });
      const incoming = data.results || [];
      if (!incoming.length) {
        toast("未找到对应历史卡片", "err");
        return;
      }
      const existingKeys = new Set(state.groups.filter((g) => g.ok && g.key).map((g) => g.key));
      let added = 0;
      for (const g of incoming) {
        if (!existingKeys.has(g.key)) {
          state.groups.unshift(g);
          existingKeys.add(g.key);
          added++;
        }
      }
      switchView("workspace");
      renderResults();
      toast(added ? `已从历史载入 ${added} 条推文，可以继续挑图` : "这些推文已经在当前列表里啦", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  }

  function attachHoverVideo(tile, item) {
    if (item.media_type !== "gif" && item.media_type !== "video") return;
    let videoEl = null;
    tile.addEventListener("mouseenter", () => {
      if (videoEl) return;
      const stage = tile.querySelector(".tile-stage");
      videoEl = document.createElement("video");
      videoEl.className = "tile-video";
      videoEl.src = item.preview_url;
      videoEl.autoplay = true;
      videoEl.muted = true;
      videoEl.loop = true;
      videoEl.playsInline = true;
      videoEl.addEventListener("canplay", () => {
        tile.classList.add("playing");
      }, { once: true });
      stage.appendChild(videoEl);
    });
    tile.addEventListener("mouseleave", () => {
      tile.classList.remove("playing");
      if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute("src");
        videoEl.load();
        videoEl.remove();
        videoEl = null;
      }
    });
  }

  function updateTileSelectedUI(itemId) {
    const isSel = state.selected.has(itemId);
    const tile = els.resultsList.querySelector(`.media-tile[data-item-id="${itemId}"]`);
    if (tile) {
      tile.classList.toggle("selected", isSel);
      const label = tile.querySelector(".tile-sel-label");
      if (label) label.textContent = isSel ? "已选" : "点选";
    }
    for (const card of els.resultsList.querySelectorAll(".group-card[data-group-idx]")) {
      const idx = Number(card.dataset.groupIdx);
      const group = state.groups[idx];
      if (!group || !group.ok) continue;
      const visible = group.items.filter((i) => state.filter === "all" || i.media_type === state.filter);
      const btn = card.querySelector(".btn-group-toggle");
      if (btn && visible.length) {
        const allSel = visible.every((i) => state.selected.has(i.item_id));
        btn.textContent = allSel ? "取消本组" : "全选本组";
      }
    }
    syncToolbarAndDock();
  }

  function toggleSelect(itemId) {
    if (state.selected.has(itemId)) state.selected.delete(itemId);
    else state.selected.add(itemId);
    updateTileSelectedUI(itemId);
  }

  function buildMediaTile(item, group) {
    const isSel = state.selected.has(item.item_id);
    const tile = document.createElement("div");
    tile.className = `media-tile${isSel ? " selected" : ""}`;
    tile.dataset.itemId = item.item_id;

    const stage = document.createElement("div");
    stage.className = "tile-stage";

    const img = document.createElement("img");
    img.className = "tile-thumb";
    img.src = item.thumb_url;
    img.alt = item.alt_text || `${group.author_handle} ${item.index}`;
    img.loading = "lazy";
    stage.appendChild(img);

    const check = document.createElement("div");
    check.className = "tile-check";
    check.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-6.5"/></svg>`;
    stage.appendChild(check);

    const topRight = document.createElement("div");
    topRight.className = "tile-top-right";
    if (item.downloaded) {
      const dlTag = document.createElement("span");
      dlTag.className = "downloaded-tag";
      dlTag.textContent = "已存";
      topRight.appendChild(dlTag);
    }
    const zoomBtn = document.createElement("button");
    zoomBtn.className = "zoom-btn";
    zoomBtn.type = "button";
    zoomBtn.title = "放大预览";
    zoomBtn.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5M7 5v4M5 7h4"/></svg>`;
    zoomBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openLightbox(item.item_id);
    });
    topRight.appendChild(zoomBtn);
    stage.appendChild(topRight);

    if (item.media_type === "gif" || item.media_type === "video") {
      const hint = document.createElement("div");
      hint.className = "tile-hover-hint";
      hint.innerHTML = `<div class="tile-play-circle"><svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M5 3.5 12.5 8 5 12.5z"/></svg></div>`;
      stage.appendChild(hint);
    }

    const badges = document.createElement("div");
    badges.className = "tile-badges";
    const typePill = document.createElement("span");
    typePill.className = `type-pill ${item.media_type}`;
    typePill.textContent = item.media_type === "gif" ? "动图" : item.media_type === "video" ? "视频" : "图片";
    badges.appendChild(typePill);

    const metaParts = [];
    if (item.width && item.height) metaParts.push(`${item.width}×${item.height}`);
    if (item.duration) metaParts.push(`${Number(item.duration).toFixed(1)}s`);
    if (metaParts.length) {
      const meta = document.createElement("span");
      meta.className = "meta-chip";
      meta.textContent = metaParts.join(" · ");
      badges.appendChild(meta);
    }
    stage.appendChild(badges);

    const footer = document.createElement("div");
    footer.className = "tile-footer";
    const idxSpan = document.createElement("span");
    idxSpan.textContent = `第 ${item.index} 项`;
    footer.appendChild(idxSpan);

    const w = Number(item.width || 0);
    const h = Number(item.height || 0);
    const isNonSquare = w > 0 && h > 0 && Math.abs(w - h) / Math.max(w, h) > 0.05;
    if (isNonSquare && state.preset !== "original" && els.optSquareMode.value === "crop") {
      const hasCustomCrop = state.cropMap.has(item.item_id);
      const cropBtn = document.createElement("button");
      cropBtn.type = "button";
      cropBtn.className = `tile-crop-btn${hasCustomCrop ? " adjusted" : ""}`;
      cropBtn.textContent = hasCustomCrop ? "已调框" : "调1:1框";
      cropBtn.title = "预览并拖动 1:1 裁剪重点位置";
      cropBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openLightbox(item.item_id);
      });
      footer.appendChild(cropBtn);
    }

    const selLabel = document.createElement("span");
    selLabel.className = "tile-sel-label";
    selLabel.textContent = isSel ? "已选" : "点选";
    footer.appendChild(selLabel);

    tile.append(stage, footer);
    tile.addEventListener("click", () => toggleSelect(item.item_id));
    attachHoverVideo(tile, item);
    return tile;
  }

  function renderResults() {
    els.resultsList.innerHTML = "";

    state.groups.forEach((group, groupIdx) => {
      if (!group.ok) {
        const card = document.createElement("div");
        card.className = "group-card error";
        const left = document.createElement("div");
        left.className = "err-left";
        const urlDiv = document.createElement("div");
        urlDiv.className = "err-url";
        urlDiv.textContent = group.input_url;
        const msgDiv = document.createElement("div");
        msgDiv.className = "err-msg";
        msgDiv.textContent = group.error || "提取失败";
        left.append(urlDiv, msgDiv);

        const retryBtn = document.createElement("button");
        retryBtn.className = "btn btn-soft btn-sm";
        retryBtn.type = "button";
        retryBtn.textContent = "重试";
        retryBtn.addEventListener("click", () => retryParseGroup(groupIdx));
        card.append(left, retryBtn);
        els.resultsList.appendChild(card);
        return;
      }

      const visible = group.items.filter((i) => state.filter === "all" || i.media_type === state.filter);
      if (visible.length === 0 && state.filter !== "all") return;

      const card = document.createElement("div");
      card.className = "group-card";
      card.dataset.groupIdx = String(groupIdx);

      const header = document.createElement("div");
      header.className = "group-header";

      const authorWrap = document.createElement("div");
      authorWrap.className = "group-author";
      authorWrap.appendChild(createAvatarEl(group.author_name, group.avatar_url));

      const info = document.createElement("div");
      info.className = "author-info";
      const authorLine = document.createElement("div");
      authorLine.className = "author-line";
      const nameSpan = document.createElement("span");
      nameSpan.className = "author-name";
      nameSpan.textContent = group.author_name;
      const handleSpan = document.createElement("span");
      handleSpan.className = "author-handle";
      handleSpan.textContent = group.author_handle ? `@${group.author_handle}` : "";
      authorLine.append(nameSpan, handleSpan);
      if (group.source_note) {
        const note = document.createElement("span");
        note.className = "note-pill";
        note.textContent = group.source_note;
        authorLine.appendChild(note);
      }
      info.appendChild(authorLine);
      if (group.text) {
        const textP = document.createElement("p");
        textP.className = "tweet-text";
        textP.textContent = group.text;
        textP.title = "点击展开或收起全文";
        textP.addEventListener("click", () => textP.classList.toggle("expanded"));
        info.appendChild(textP);
      }
      authorWrap.appendChild(info);

      const actions = document.createElement("div");
      actions.className = "group-actions";
      const gCnt = group.items.filter((i) => i.media_type === "gif").length;
      const vCnt = group.items.filter((i) => i.media_type === "video").length;
      const pCnt = group.items.filter((i) => i.media_type === "photo").length;
      if (gCnt) {
        const s = document.createElement("span");
        s.className = "type-summary gif";
        s.textContent = `${gCnt} 动图`;
        actions.appendChild(s);
      }
      if (vCnt) {
        const s = document.createElement("span");
        s.className = "type-summary";
        s.textContent = `${vCnt} 视频`;
        actions.appendChild(s);
      }
      if (pCnt) {
        const s = document.createElement("span");
        s.className = "type-summary";
        s.textContent = `${pCnt} 图片`;
        actions.appendChild(s);
      }

      if (visible.length) {
        const allSelected = visible.every((i) => state.selected.has(i.item_id));
        const toggleBtn = document.createElement("button");
        toggleBtn.className = "chip-btn btn-group-toggle";
        toggleBtn.type = "button";
        toggleBtn.textContent = allSelected ? "取消本组" : "全选本组";
        toggleBtn.addEventListener("click", () => {
          const nowAll = visible.every((i) => state.selected.has(i.item_id));
          for (const it of visible) {
            if (nowAll) state.selected.delete(it.item_id);
            else state.selected.add(it.item_id);
          }
          renderResults();
        });
        actions.appendChild(toggleBtn);
      }

      const openBtn = document.createElement("button");
      openBtn.className = "chip-btn";
      openBtn.type = "button";
      openBtn.textContent = "原推 ↗";
      openBtn.title = group.canonical_url;
      openBtn.addEventListener("click", () => {
        api("/api/open-url", { method: "POST", body: JSON.stringify({ url: group.canonical_url }) }).catch(() => {});
      });
      actions.appendChild(openBtn);

      header.append(authorWrap, actions);
      card.appendChild(header);

      if (visible.length === 0) {
        const empty = document.createElement("div");
        empty.style.cssText = "padding:18px;color:#6c7770;font-size:13px;";
        empty.textContent = "这条推文里没有可采收的动图、图片或视频。";
        card.appendChild(empty);
      } else {
        const grid = document.createElement("div");
        grid.className = "media-grid";
        for (const item of visible) grid.appendChild(buildMediaTile(item, group));
        card.appendChild(grid);
      }

      els.resultsList.appendChild(card);
    });

    syncToolbarAndDock();
  }

  function showSkipBanner(skipped, newlyParsedCount) {
    state.lastSkipped = skipped || [];
    if (!state.lastSkipped.length) {
      els.skipBanner.classList.add("hidden");
      return;
    }
    els.skipBannerText.textContent = newlyParsedCount > 0
      ? `本次新提取 ${newlyParsedCount} 条，已自动跳过 ${state.lastSkipped.length} 条已提取过的链接`
      : `这 ${state.lastSkipped.length} 条链接之前都已提取过，已自动跳过（不重复采收）`;
    els.skipBanner.classList.remove("hidden");
  }

  async function retryParseGroup(groupIdx) {
    const group = state.groups[groupIdx];
    if (!group) return;
    toast("正在重新提取这条链接...");
    try {
      const data = await api("/api/parse", {
        method: "POST",
        body: JSON.stringify({ urls: [group.input_url], force: true, skip_duplicates: false }),
      });
      if (data.results && data.results[0]) {
        state.groups[groupIdx] = data.results[0];
        renderResults();
        loadParseHistory();
        if (data.results[0].ok) toast("重新提取成功", "ok");
        else toast(data.results[0].error || "仍然提取失败", "err");
      }
    } catch (err) {
      toast(err.message, "err");
    }
  }

  async function handleParse(overrideUrls = null, force = false) {
    if (state.parsing) return;
    const urls = overrideUrls || extractUrlsLocal(els.urlInput.value);
    if (!urls.length) {
      toast("请先粘贴至少一条推文链接", "err");
      els.urlInput.focus();
      return;
    }

    state.parsing = true;
    window.dispatchEvent(new CustomEvent("tuitucat:state", { detail: { state: "parsing" } }));
    els.btnParse.disabled = true;
    els.parseSpinner.classList.remove("hidden");
    els.parseIcon.classList.add("hidden");
    els.parseBtnText.textContent = `提取中 (${urls.length})...`;

    try {
      const data = await api("/api/parse", {
        method: "POST",
        body: JSON.stringify({
          urls,
          skip_duplicates: force ? false : els.chkSkipDup.checked,
          force,
        }),
      });
      const incoming = data.results || [];
      const skipped = data.skipped || [];
      const s = data.summary || {};

      if (incoming.length > 0) {
        if (els.chkAppend.checked || force) {
          const existingKeys = new Set(state.groups.filter((g) => g.ok && g.key).map((g) => g.key));
          for (const g of incoming) {
            if (g.ok && existingKeys.has(g.key)) {
              const idx = state.groups.findIndex((old) => old.ok && old.key === g.key);
              if (idx >= 0) state.groups[idx] = g;
            } else {
              state.groups.push(g);
              if (g.ok && g.key) existingKeys.add(g.key);
            }
          }
        } else {
          state.groups = incoming;
          state.selected.clear();
          state.cropMap.clear();
        }
        switchView("workspace");
        renderResults();
      }

      if (force) {
        els.skipBanner.classList.add("hidden");
        state.lastSkipped = [];
      } else {
        showSkipBanner(skipped, s.succeeded || 0);
      }

      await loadParseHistory();

      if (s.skipped > 0 && s.succeeded === 0 && s.failed === 0) {
        toast(`已跳过 ${s.skipped} 条已提取链接，可点「载入旧卡片」查看`, "");
      } else if (s.failed > 0 && s.succeeded === 0) {
        toast(`提取失败（${s.failed} 条链接），请检查代理或链接`, "err");
      } else {
        toast(
          `提取完成：新增 ${s.succeeded} 条${s.skipped ? `、跳过 ${s.skipped} 条` : ""}${s.failed ? `、失败 ${s.failed} 条` : ""}，共 ${s.total_items} 项（${s.total_gifs} 张动图）`,
          "ok"
        );
      }
    } catch (err) {
      toast(err.message, "err");
    } finally {
      state.parsing = false;
      window.dispatchEvent(new CustomEvent("tuitucat:state", { detail: { state: "idle" } }));
      els.btnParse.disabled = false;
      els.parseSpinner.classList.add("hidden");
      els.parseIcon.classList.remove("hidden");
      els.parseBtnText.textContent = "立即提取";
    }
  }

  /* 灯箱与 1:1 拖动框 */
  function getCropPos(itemId) {
    return state.cropMap.get(itemId) || { x: 0.5, y: 0.5 };
  }

  function setCropPos(itemId, x, y) {
    const clamped = {
      x: Math.max(0, Math.min(1, Number(x.toFixed(4)))),
      y: Math.max(0, Math.min(1, Number(y.toFixed(4)))),
    };
    if (Math.abs(clamped.x - 0.5) < 0.01 && Math.abs(clamped.y - 0.5) < 0.01) {
      state.cropMap.delete(itemId);
    } else {
      state.cropMap.set(itemId, clamped);
    }
    const tileBtn = els.resultsList.querySelector(`.media-tile[data-item-id="${itemId}"] .tile-crop-btn`);
    if (tileBtn) {
      const adjusted = state.cropMap.has(itemId);
      tileBtn.classList.toggle("adjusted", adjusted);
      tileBtn.textContent = adjusted ? "已调框" : "调1:1框";
    }
  }

  function setupLightboxCropOverlay(box, mediaEl, item) {
    els.lbCropBar.innerHTML = "";
    els.lbCropBar.classList.add("hidden");
    if (state.preset === "original" || els.optSquareMode.value !== "crop") return;

    const nw = mediaEl.tagName === "VIDEO" ? mediaEl.videoWidth : mediaEl.naturalWidth;
    const nh = mediaEl.tagName === "VIDEO" ? mediaEl.videoHeight : mediaEl.naturalHeight;
    if (!nw || !nh) return;
    if (Math.abs(nw - nh) / Math.max(nw, nh) <= 0.05) return;

    const isWide = nw > nh;
    const isControlledVideo = item.media_type === "video";
    const overlay = document.createElement("div");
    overlay.className = "crop-overlay";
    if (isControlledVideo) overlay.style.pointerEvents = "none";

    const tag = document.createElement("span");
    tag.className = "crop-tag";
    tag.style.cursor = "grab";
    tag.textContent = isWide ? "1:1 框 · 左右拖动" : "1:1 框 · 上下拖动";
    overlay.appendChild(tag);
    box.appendChild(overlay);

    const layoutOverlay = () => {
      const rect = mediaEl.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const side = Math.min(rect.width, rect.height);
      const maxX = Math.max(0, rect.width - side);
      const maxY = Math.max(0, rect.height - side);
      const pos = getCropPos(item.item_id);
      overlay.style.width = `${side}px`;
      overlay.style.height = `${side}px`;
      overlay.style.left = `${(rect.left - boxRect.left) + maxX * pos.x}px`;
      overlay.style.top = `${(rect.top - boxRect.top) + maxY * pos.y}px`;
    };

    const presets = isWide
      ? [
          { label: "偏左", x: 0.2, y: 0.5 },
          { label: "居中", x: 0.5, y: 0.5 },
          { label: "偏右", x: 0.8, y: 0.5 },
        ]
      : [
          { label: "偏上", x: 0.5, y: 0.2 },
          { label: "居中", x: 0.5, y: 0.5 },
          { label: "偏下", x: 0.5, y: 0.8 },
        ];

    const syncBar = () => {
      const cur = getCropPos(item.item_id);
      for (const b of els.lbCropBar.querySelectorAll(".crop-chip-btn")) {
        const px = Number(b.dataset.x);
        const py = Number(b.dataset.y);
        const hit = isWide ? Math.abs(cur.x - px) < 0.08 : Math.abs(cur.y - py) < 0.08;
        b.classList.toggle("active", hit);
      }
    };

    for (const p of presets) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "crop-chip-btn";
      b.dataset.x = String(p.x);
      b.dataset.y = String(p.y);
      b.textContent = p.label;
      b.addEventListener("click", () => {
        setCropPos(item.item_id, p.x, p.y);
        layoutOverlay();
        syncBar();
      });
      els.lbCropBar.appendChild(b);
    }
    els.lbCropBar.classList.remove("hidden");
    layoutOverlay();
    syncBar();

    const dragTarget = isControlledVideo ? tag : overlay;
    let dragStart = null;
    dragTarget.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      dragTarget.setPointerCapture(ev.pointerId);
      overlay.classList.add("dragging");
      tag.style.cursor = "grabbing";
      const rect = mediaEl.getBoundingClientRect();
      const side = Math.min(rect.width, rect.height);
      dragStart = {
        px: ev.clientX,
        py: ev.clientY,
        maxX: Math.max(0, rect.width - side),
        maxY: Math.max(0, rect.height - side),
        orig: { ...getCropPos(item.item_id) },
      };
    });
    dragTarget.addEventListener("pointermove", (ev) => {
      if (!dragStart) return;
      let nx = dragStart.orig.x;
      let ny = dragStart.orig.y;
      if (dragStart.maxX > 0) nx = dragStart.orig.x + (ev.clientX - dragStart.px) / dragStart.maxX;
      if (dragStart.maxY > 0) ny = dragStart.orig.y + (ev.clientY - dragStart.py) / dragStart.maxY;
      setCropPos(item.item_id, nx, ny);
      layoutOverlay();
      syncBar();
    });
    const endDrag = () => {
      dragStart = null;
      overlay.classList.remove("dragging");
      tag.style.cursor = "grab";
    };
    dragTarget.addEventListener("pointerup", endDrag);
    dragTarget.addEventListener("pointercancel", endDrag);
  }

  function renderLightboxItem() {
    els.lbMediaWrap.innerHTML = "";
    els.lbCropBar.innerHTML = "";
    els.lbCropBar.classList.add("hidden");

    if (state.lightboxMode === "history") {
      const entry = state.lightboxList[state.lightboxIndex];
      if (!entry) return;
      els.lbTitle.textContent = `${entry.filename} · 第 ${state.lightboxIndex + 1} / ${state.lightboxList.length} 张`;
      els.lbActionBtn.textContent = "定位文件";
      els.lbActionBtn.className = "btn btn-primary btn-sm";
      els.lbKeysHint.textContent = "← / → 切换 · Esc 退出";

      const box = document.createElement("div");
      box.className = "lb-crop-box";
      const img = document.createElement("img");
      img.src = entry.file_url;
      img.alt = entry.filename;
      box.appendChild(img);
      els.lbMediaWrap.appendChild(box);

      const parts = [entry.date];
      if (entry.width && entry.height) parts.push(`${entry.width}×${entry.height}`);
      if (entry.size_bytes) parts.push(formatBytes(entry.size_bytes));
      els.lbMeta.textContent = parts.join(" · ");
      els.lbPrev.disabled = state.lightboxIndex <= 0;
      els.lbNext.disabled = state.lightboxIndex >= state.lightboxList.length - 1;
      return;
    }

    const entry = state.lightboxList[state.lightboxIndex];
    if (!entry) return;
    const { group, item } = entry;
    const isSel = state.selected.has(item.item_id);
    els.lbTitle.textContent = `${group.author_name} · 第 ${state.lightboxIndex + 1} / ${state.lightboxList.length} 项`;
    els.lbActionBtn.textContent = isSel ? "已勾选（点此取消）" : "勾选此项";
    els.lbActionBtn.className = `btn btn-sm ${isSel ? "btn-primary" : "btn-soft"}`;
    els.lbKeysHint.textContent = "拖动绿框调重点 · ← / → 切换 · 空格 勾选 · Esc 退出";

    const box = document.createElement("div");
    box.className = "lb-crop-box";
    let mediaEl;
    if (item.media_type === "gif") {
      mediaEl = document.createElement("video");
      mediaEl.src = item.preview_url;
      mediaEl.autoplay = true;
      mediaEl.loop = true;
      mediaEl.muted = true;
      mediaEl.playsInline = true;
      mediaEl.addEventListener("loadedmetadata", () => setupLightboxCropOverlay(box, mediaEl, item), { once: true });
    } else if (item.media_type === "video") {
      mediaEl = document.createElement("video");
      mediaEl.src = item.preview_url;
      mediaEl.autoplay = true;
      mediaEl.playsInline = true;
      mediaEl.controls = true;
      mediaEl.addEventListener("loadedmetadata", () => setupLightboxCropOverlay(box, mediaEl, item), { once: true });
    } else {
      mediaEl = document.createElement("img");
      mediaEl.src = item.preview_url;
      mediaEl.alt = item.alt_text || "";
      mediaEl.addEventListener("load", () => setupLightboxCropOverlay(box, mediaEl, item), { once: true });
    }
    box.appendChild(mediaEl);
    els.lbMediaWrap.appendChild(box);

    const parts = [item.media_type === "gif" ? "动图 GIF" : item.media_type === "video" ? "视频" : "图片"];
    if (item.width && item.height) parts.push(`${item.width}×${item.height}`);
    if (item.duration) parts.push(`${Number(item.duration).toFixed(1)} 秒`);
    if (item.alt_text) parts.push(item.alt_text);
    els.lbMeta.textContent = parts.join(" · ");

    els.lbPrev.disabled = state.lightboxIndex <= 0;
    els.lbNext.disabled = state.lightboxIndex >= state.lightboxList.length - 1;
  }

  function openLightbox(itemId) {
    const visible = getVisibleItems();
    const idx = visible.findIndex((x) => x.item.item_id === itemId);
    if (idx < 0) return;
    state.lightboxMode = "media";
    state.lightboxList = visible;
    state.lightboxIndex = idx;
    els.lightbox.classList.remove("hidden");
    renderLightboxItem();
  }

  function openHistoryLightbox(list, idx) {
    if (!list.length) return;
    state.lightboxMode = "history";
    state.lightboxList = list;
    state.lightboxIndex = Math.max(0, Math.min(list.length - 1, idx));
    els.lightbox.classList.remove("hidden");
    renderLightboxItem();
  }

  function closeLightbox() {
    els.lightbox.classList.add("hidden");
    els.lbMediaWrap.innerHTML = "";
    els.lbCropBar.innerHTML = "";
    els.lbCropBar.classList.add("hidden");
  }

  /* 下载队列抽屉 */
  function openDrawer() {
    els.drawerBackdrop.classList.remove("hidden");
    els.drawer.classList.remove("hidden");
    refreshJobs();
  }

  function closeDrawer() {
    els.drawerBackdrop.classList.add("hidden");
    els.drawer.classList.add("hidden");
  }

  function updateDrawerBadge() {
    let running = 0;
    let totalTasks = 0;
    for (const j of state.jobs) {
      totalTasks += j.total;
      if (j.status === "running") {
        running += j.tasks.filter((t) => t.status !== "done" && t.status !== "error").length;
      }
    }
    if (running > 0) {
      els.drawerBadge.textContent = running;
      els.drawerBadge.classList.remove("hidden");
      els.drawerBadge.classList.add("busy");
    } else if (totalTasks > 0) {
      els.drawerBadge.textContent = totalTasks;
      els.drawerBadge.classList.remove("hidden", "busy");
    } else {
      els.drawerBadge.classList.add("hidden");
    }
  }

  function renderJobs() {
    updateDrawerBadge();
    if (!state.jobs.length) {
      els.drawerBody.innerHTML = `<div class="drawer-empty">还没有下载任务，勾选喜欢的动图后点「收下已选」开始吧。</div>`;
      return;
    }

    const activeCount = state.jobs.filter((j) => j.status === "running").length;
    els.drawerSub.textContent = activeCount > 0 ? `正在处理 ${activeCount} 个批次...` : "完成后点「定位」即可直接拖进微信";

    els.drawerBody.innerHTML = "";
    for (const job of state.jobs) {
      const card = document.createElement("div");
      card.className = "job-card";

      const head = document.createElement("div");
      head.className = "job-header";
      const hLeft = document.createElement("div");
      const title = document.createElement("div");
      title.className = "job-title";
      title.textContent = `${PRESET_LABELS[job.preset] || job.preset} · ${job.done}/${job.total} 已收`;
      const meta = document.createElement("div");
      meta.className = "job-meta";
      const timeTag = job.time_text ? `${job.time_text} · ` : "";
      meta.textContent = job.errors > 0
        ? `${timeTag}失败 ${job.errors} 项 · ${shortPath(job.download_dir)}`
        : `${timeTag}${shortPath(job.download_dir)}`;
      hLeft.append(title, meta);

      const hRight = document.createElement("div");
      hRight.style.cssText = "display:flex;gap:5px;";
      if (job.errors > 0 && job.status !== "running") {
        const retryBtn = document.createElement("button");
        retryBtn.className = "btn btn-soft btn-sm";
        retryBtn.type = "button";
        retryBtn.textContent = "重试失败";
        retryBtn.addEventListener("click", async () => {
          try {
            await api(`/api/jobs/${job.job_id}/retry`, { method: "POST" });
            startPolling();
            refreshJobs();
          } catch (err) {
            toast(err.message, "err");
          }
        });
        hRight.appendChild(retryBtn);
      }
      head.append(hLeft, hRight);
      card.appendChild(head);

      const list = document.createElement("div");
      list.className = "task-list";
      for (const task of job.tasks) {
        const row = document.createElement("div");
        row.className = "task-row";

        const thumb = document.createElement("img");
        thumb.className = "task-thumb";
        if (task.status === "done" && task.is_image_output) {
          thumb.src = `/api/result-file/${job.job_id}/${task.task_id}?t=${job.done}`;
        } else {
          const found = findItem(task.item_id);
          if (found) thumb.src = found.item.thumb_url;
        }
        thumb.alt = task.filename || "";
        row.appendChild(thumb);

        const info = document.createElement("div");
        info.className = "task-info";
        const name = document.createElement("div");
        name.className = "task-name";
        name.textContent = task.filename || `@${task.author_handle}_${task.tweet_id}_${String(task.index).padStart(2, "0")}`;
        info.appendChild(name);

        const stage = document.createElement("div");
        stage.className = `task-stage${task.status === "error" ? " err" : ""}`;
        const stageText = document.createElement("span");
        stageText.textContent = task.status === "error" ? (task.error || "失败") : task.stage_text;
        stage.appendChild(stageText);

        if (task.status === "done" && task.size_bytes) {
          const sizePill = document.createElement("span");
          sizePill.className = `size-pill${task.size_warning ? " warn" : ""}`;
          sizePill.textContent = formatBytes(task.size_bytes);
          stage.appendChild(sizePill);
          if (task.width && task.height) {
            const dimSpan = document.createElement("span");
            dimSpan.textContent = `${task.width}×${task.height}`;
            stage.appendChild(dimSpan);
          }
        }
        info.appendChild(stage);

        if (task.status !== "done") {
          const bar = document.createElement("div");
          bar.className = "progress-bar";
          const fill = document.createElement("div");
          fill.className = `progress-fill${task.status === "converting" ? " converting" : task.status === "error" ? " error" : ""}`;
          fill.style.width = `${task.status === "error" ? 100 : Math.max(4, task.progress)}%`;
          bar.appendChild(fill);
          info.appendChild(bar);
        }
        row.appendChild(info);

        const act = document.createElement("div");
        act.className = "task-actions";
        if (task.status === "done" && task.output_path) {
          const revBtn = document.createElement("button");
          revBtn.className = "btn btn-soft btn-sm";
          revBtn.type = "button";
          revBtn.textContent = "定位";
          revBtn.title = "在资源管理器中选中此文件";
          revBtn.addEventListener("click", () => {
            api("/api/reveal-file", {
              method: "POST",
              body: JSON.stringify({ path: task.output_path }),
            }).catch((err) => toast(err.message, "err"));
          });
          act.appendChild(revBtn);
        }
        row.appendChild(act);
        list.appendChild(row);
      }

      card.appendChild(list);
      els.drawerBody.appendChild(card);
    }
  }

  function markDownloadedInResults(jobs) {
    let changed = false;
    for (const job of jobs) {
      for (const task of job.tasks) {
        if (task.status === "done") {
          const found = findItem(task.item_id);
          if (found && !found.item.downloaded) {
            found.item.downloaded = true;
            changed = true;
          }
        }
      }
    }
    if (changed) renderResults();
  }

  async function refreshJobs() {
    try {
      const prevRunning = state.jobs.some((j) => j.status === "running");
      const data = await api("/api/jobs");
      state.jobs = data.jobs || [];
      renderJobs();
      markDownloadedInResults(state.jobs);
      const nowRunning = state.jobs.some((j) => j.status === "running");
      if (prevRunning && !nowRunning) {
        const latest = state.jobs[0];
        if (latest) {
          if (latest.errors > 0) {
            toast(`采收完成：${latest.done} 成功，${latest.errors} 失败`, "err");
          } else {
            toast(`全部收好！已保存到 ${shortPath(latest.download_dir)}`, "ok");
            window.dispatchEvent(new CustomEvent("tuitucat:celebrate"));
          }
        }
        window.dispatchEvent(new CustomEvent("tuitucat:state", { detail: { state: "idle" } }));
        loadDownloadHistory();
        loadParseHistory();
        stopPolling();
      }
    } catch (_) {}
  }

  function startPolling() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(refreshJobs, 450);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function handleDownload() {
    const ids = Array.from(state.selected);
    if (!ids.length) return;
    els.btnDownload.disabled = true;
    try {
      await api("/api/download", {
        method: "POST",
        body: JSON.stringify({
          item_ids: ids,
          preset: state.preset,
          square_mode: els.optSquareMode.value,
          width: Number(els.optWidth.value),
          folder_by_date: state.config?.folder_by_date !== false,
          crop_map: Object.fromEntries(state.cropMap),
        }),
      });
      toast(`已加入下载队列（${ids.length} 项）`, "ok");
      window.dispatchEvent(new CustomEvent("tuitucat:state", { detail: { state: "downloading" } }));
      openDrawer();
      startPolling();
    } catch (err) {
      toast(err.message, "err");
    } finally {
      syncToolbarAndDock();
    }
  }

  /* 设置 */
  function syncCookiesField() {
    els.cookiesFileField.classList.toggle("hidden", els.cfgCookiesSource.value !== "file");
  }

  function applyConfigToUI(cfg) {
    state.config = cfg;
    state.preset = cfg.default_preset || "wechat_1m";
    els.optSquareMode.value = cfg.square_mode || "crop";
    els.chkSkipDup.checked = cfg.skip_extracted !== false;
    const allowedWidths = ["240", "320", "480", "640"];
    els.optWidth.value = allowedWidths.includes(String(cfg.default_width)) ? String(cfg.default_width) : "320";

    const hasYtdlp = Boolean(cfg.ytdlp_path);
    const hasFfmpeg = Boolean(cfg.ffmpeg_path);
    if (hasYtdlp && hasFfmpeg) {
      els.envPill.textContent = "解析与动图引擎就绪";
      els.envPill.className = "env-pill ok";
      els.envPill.title = "yt-dlp 与 ffmpeg 均已就绪";
      if (els.envBanner) els.envBanner.classList.add("hidden");
    } else {
      const missing = [];
      const tips = [];
      if (!hasYtdlp) {
        missing.push("yt-dlp");
        tips.push("winget install yt-dlp.yt-dlp");
      }
      if (!hasFfmpeg) {
        missing.push("ffmpeg");
        tips.push("winget install Gyan.FFmpeg");
      }
      els.envPill.textContent = `缺少 ${missing.join(" / ")}`;
      els.envPill.className = "env-pill warn";
      els.envPill.title = `请安装缺少的工具：${missing.join("、")}`;
      if (els.envBanner && els.envBannerText) {
        els.envBannerText.textContent = `未检测到 ${missing.join(" / ")}，可在 PowerShell 运行：${tips.join(" ； ")}（或将 exe 放到程序旁的 tools 文件夹）`;
        els.envBanner.classList.remove("hidden");
      }
    }
    els.settingsToolInfo.textContent = `yt-dlp：${hasYtdlp ? "已就绪" : "未找到"} · ffmpeg：${hasFfmpeg ? "已就绪" : "未找到"}`;
    syncToolbarAndDock();
  }

  function openSettings() {
    const cfg = state.config;
    if (!cfg) return;
    els.cfgDownloadDir.value = cfg.download_dir || "";
    els.cfgProxy.value = cfg.proxy || "";
    els.cfgCookiesSource.value = cfg.cookies_source || "none";
    els.cfgCookiesFile.value = cfg.cookies_file || "";
    els.cfgConcurrency.value = String(cfg.concurrency || 3);
    els.cfgFps.value = String(cfg.default_fps || 12);
    els.cfgMaxSeconds.value = String(cfg.max_gif_seconds || 10);
    els.cfgFolderByDate.checked = cfg.folder_by_date !== false;
    els.cfgSkipExtracted.checked = cfg.skip_extracted !== false;
    els.cfgPhotoToGif.checked = Boolean(cfg.photo_to_gif);
    els.cfgSubfolder.checked = Boolean(cfg.subfolder_per_tweet);
    syncCookiesField();
    syncTabCounts();
    els.settingsModal.classList.remove("hidden");
  }

  function closeSettings() {
    els.settingsModal.classList.add("hidden");
  }

  async function saveSettings() {
    try {
      const updated = await api("/api/config", {
        method: "POST",
        body: JSON.stringify({
          download_dir: els.cfgDownloadDir.value.trim(),
          proxy: els.cfgProxy.value.trim(),
          cookies_source: els.cfgCookiesSource.value,
          cookies_file: els.cfgCookiesFile.value.trim(),
          concurrency: Number(els.cfgConcurrency.value),
          default_fps: Number(els.cfgFps.value),
          max_gif_seconds: Number(els.cfgMaxSeconds.value),
          folder_by_date: els.cfgFolderByDate.checked,
          skip_extracted: els.cfgSkipExtracted.checked,
          photo_to_gif: els.cfgPhotoToGif.checked,
          subfolder_per_tweet: els.cfgSubfolder.checked,
          default_preset: state.preset,
          square_mode: els.optSquareMode.value,
          default_width: Number(els.optWidth.value),
        }),
      });
      applyConfigToUI(updated);
      closeSettings();
      toast("偏好设置已保存", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  }

  async function clearParseHistoryAll() {
    try {
      await api("/api/parse-history/clear", { method: "POST" });
      state.parseHistory = [];
      if (state.config) state.config.parse_history_count = 0;
      els.skipBanner.classList.add("hidden");
      syncTabCounts();
      renderHomeOverview();
      renderParseHistory();
      toast("已清空提取历史", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  }

  async function clearDownloadHistoryAll() {
    try {
      await api("/api/history/clear", { method: "POST" });
      state.downloadHistory = [];
      if (state.config) state.config.history_count = 0;
      for (const g of state.groups) {
        if (g.ok) g.items.forEach((i) => { i.downloaded = false; });
      }
      renderResults();
      renderHomeOverview();
      renderDownloadHistory();
      toast("已清空已存记录（磁盘文件仍保留）", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  }

  /* 事件绑定 */
  function bindEvents() {
    els.urlInput.addEventListener("input", updateDetectedCount);
    els.urlInput.addEventListener("paste", (ev) => {
      const clip = ev.clipboardData?.getData("text/plain") || "";
      if (!/[^\s]https?:\/\//i.test(clip)) return;
      ev.preventDefault();
      const cleaned = clip.replace(/([^\s])(https?:\/\/)/gi, "$1\n$2");
      const start = els.urlInput.selectionStart ?? els.urlInput.value.length;
      const end = els.urlInput.selectionEnd ?? els.urlInput.value.length;
      els.urlInput.value = `${els.urlInput.value.slice(0, start)}${cleaned}${els.urlInput.value.slice(end)}`;
      const pos = start + cleaned.length;
      els.urlInput.setSelectionRange(pos, pos);
      updateDetectedCount();
    });
    els.urlInput.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        handleParse();
      }
    });

    els.btnParse.addEventListener("click", () => handleParse());
    els.btnPaste.addEventListener("click", async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) {
          toast("剪贴板是空的");
          return;
        }
        const cleaned = text.trim().replace(/([^\s])(https?:\/\/)/gi, "$1\n$2");
        const cur = els.urlInput.value.trim();
        els.urlInput.value = cur ? `${cur}\n${cleaned}` : cleaned;
        updateDetectedCount();
        toast("已粘贴剪贴板内容");
      } catch (_) {
        els.urlInput.focus();
        toast("请直接在输入框按 Ctrl + V 粘贴");
      }
    });
    els.btnClearInput.addEventListener("click", () => {
      els.urlInput.value = "";
      updateDetectedCount();
      els.urlInput.focus();
    });

    els.chkSkipDup.addEventListener("change", () => {
      api("/api/config", {
        method: "POST",
        body: JSON.stringify({ skip_extracted: els.chkSkipDup.checked }),
      }).then((cfg) => { state.config = cfg; }).catch(() => {});
    });

    els.btnLoadSkipped.addEventListener("click", () => {
      const hashes = state.lastSkipped.map((x) => x.key_hash).filter(Boolean);
      loadFromParseHistory(hashes);
      els.skipBanner.classList.add("hidden");
    });
    els.btnForceReparse.addEventListener("click", () => {
      const urls = state.lastSkipped.map((x) => x.url).filter(Boolean);
      if (urls.length) handleParse(urls, true);
    });
    els.btnCloseSkipBanner.addEventListener("click", () => {
      els.skipBanner.classList.add("hidden");
    });

    els.viewTabs.addEventListener("click", (ev) => {
      const tab = ev.target.closest(".view-tab");
      if (!tab) return;
      switchView(tab.dataset.view);
    });

    els.btnRefreshDownloads.addEventListener("click", loadDownloadHistory);
    els.btnRefreshParses.addEventListener("click", loadParseHistory);
    els.btnClearParseHistoryTop.addEventListener("click", clearParseHistoryAll);

    els.filterTabs.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".seg-btn");
      if (!btn) return;
      state.filter = btn.dataset.filter;
      renderResults();
    });

    els.btnSelectAllGif.addEventListener("click", () => {
      let count = 0;
      for (const { item } of getAllItems()) {
        if (item.media_type === "gif") {
          state.selected.add(item.item_id);
          count++;
        }
      }
      renderResults();
      toast(count ? `已勾选全部 ${count} 张动图` : "当前列表没有动图");
    });

    els.btnSelectVisible.addEventListener("click", () => {
      for (const { item } of getVisibleItems()) state.selected.add(item.item_id);
      renderResults();
    });
    els.btnInvertVisible.addEventListener("click", () => {
      for (const { item } of getVisibleItems()) {
        if (state.selected.has(item.item_id)) state.selected.delete(item.item_id);
        else state.selected.add(item.item_id);
      }
      renderResults();
    });
    els.btnClearSelection.addEventListener("click", () => {
      state.selected.clear();
      renderResults();
    });
    els.btnClearResults.addEventListener("click", () => {
      state.groups = [];
      state.selected.clear();
      state.cropMap.clear();
      state.filter = "all";
      renderResults();
      renderHomeOverview();
    });

    els.presetGroup.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".preset-pill");
      if (!btn) return;
      state.preset = btn.dataset.preset;
      if (state.preset === "wechat_500k" && Number(els.optWidth.value) > 320) {
        els.optWidth.value = "240";
      }
      renderResults();
      api("/api/config", {
        method: "POST",
        body: JSON.stringify({ default_preset: state.preset, default_width: Number(els.optWidth.value) }),
      }).catch(() => {});
    });

    els.optSquareMode.addEventListener("change", () => {
      renderResults();
      api("/api/config", {
        method: "POST",
        body: JSON.stringify({ square_mode: els.optSquareMode.value }),
      }).then((cfg) => { state.config = cfg; }).catch(() => {});
    });

    els.optWidth.addEventListener("change", () => {
      api("/api/config", {
        method: "POST",
        body: JSON.stringify({ default_width: Number(els.optWidth.value) }),
      }).then((cfg) => { state.config = cfg; }).catch(() => {});
    });

    els.btnDownload.addEventListener("click", handleDownload);

    const openBaseFolder = () => {
      api("/api/open-folder", { method: "POST", body: JSON.stringify({ path: "" }) })
        .catch((err) => toast(err.message, "err"));
    };
    const openTodayFolder = () => {
      const todayPath = getTargetDirDisplay();
      api("/api/open-folder", { method: "POST", body: JSON.stringify({ path: todayPath }) })
        .catch(() => openBaseFolder());
    };
    els.btnOpenFolder.addEventListener("click", openBaseFolder);
    els.btnDownloadsOpenDir.addEventListener("click", openBaseFolder);
    els.btnDrawerOpenFolder.addEventListener("click", openTodayFolder);
    els.dockPathChip.addEventListener("click", openTodayFolder);

    els.btnToggleDrawer.addEventListener("click", () => {
      if (els.drawer.classList.contains("hidden")) openDrawer();
      else closeDrawer();
    });
    els.btnCloseDrawer.addEventListener("click", closeDrawer);
    els.drawerBackdrop.addEventListener("click", closeDrawer);
    els.btnClearJobs.addEventListener("click", async () => {
      try {
        await api("/api/jobs/clear", { method: "POST" });
        await refreshJobs();
        toast("已清空下载队列记录");
      } catch (err) {
        toast(err.message, "err");
      }
    });

    els.btnOpenSettings.addEventListener("click", openSettings);
    els.btnCloseSettings.addEventListener("click", closeSettings);
    els.btnCancelSettings.addEventListener("click", closeSettings);
    els.btnSaveSettings.addEventListener("click", saveSettings);
    els.settingsModal.addEventListener("click", (ev) => {
      if (ev.target === els.settingsModal) closeSettings();
    });
    els.cfgCookiesSource.addEventListener("change", syncCookiesField);
    els.btnChooseDir.addEventListener("click", async () => {
      try {
        const res = await api("/api/choose-folder", {
          method: "POST",
          body: JSON.stringify({ path: els.cfgDownloadDir.value.trim() }),
        });
        if (res.path) els.cfgDownloadDir.value = res.path;
        else if (res.message) toast(res.message);
      } catch (err) {
        toast(err.message, "err");
      }
    });
    els.btnCfgOpenDir.addEventListener("click", () => {
      api("/api/open-folder", {
        method: "POST",
        body: JSON.stringify({ path: els.cfgDownloadDir.value.trim() }),
      }).catch((err) => toast(err.message, "err"));
    });
    els.btnChooseCookies.addEventListener("click", async () => {
      try {
        const res = await api("/api/choose-cookies-file", { method: "POST" });
        if (res.path) els.cfgCookiesFile.value = res.path;
      } catch (err) {
        toast(err.message, "err");
      }
    });
    els.btnClearParseHistory.addEventListener("click", clearParseHistoryAll);
    els.btnClearHistory.addEventListener("click", clearDownloadHistoryAll);

    /* 灯箱事件 */
    els.lbClose.addEventListener("click", closeLightbox);
    els.lightbox.addEventListener("click", (ev) => {
      if (ev.target === els.lightbox) closeLightbox();
    });
    els.lbPrev.addEventListener("click", () => {
      if (state.lightboxIndex > 0) {
        state.lightboxIndex--;
        renderLightboxItem();
      }
    });
    els.lbNext.addEventListener("click", () => {
      if (state.lightboxIndex < state.lightboxList.length - 1) {
        state.lightboxIndex++;
        renderLightboxItem();
      }
    });
    els.lbActionBtn.addEventListener("click", () => {
      if (state.lightboxMode === "history") {
        const entry = state.lightboxList[state.lightboxIndex];
        if (entry?.path) {
          api("/api/reveal-file", { method: "POST", body: JSON.stringify({ path: entry.path }) })
            .catch((err) => toast(err.message, "err"));
        }
        return;
      }
      const entry = state.lightboxList[state.lightboxIndex];
      if (!entry) return;
      toggleSelect(entry.item.item_id);
      renderLightboxItem();
    });

    document.addEventListener("keydown", (ev) => {
      if (!els.lightbox.classList.contains("hidden")) {
        if (ev.key === "Escape") closeLightbox();
        else if (ev.key === "ArrowLeft" && state.lightboxIndex > 0) {
          state.lightboxIndex--;
          renderLightboxItem();
        } else if (ev.key === "ArrowRight" && state.lightboxIndex < state.lightboxList.length - 1) {
          state.lightboxIndex++;
          renderLightboxItem();
        } else if (ev.key === " " && state.lightboxMode === "media") {
          ev.preventDefault();
          const entry = state.lightboxList[state.lightboxIndex];
          if (entry) {
            toggleSelect(entry.item.item_id);
            renderLightboxItem();
          }
        }
      } else if (ev.key === "Escape") {
        if (!els.settingsModal.classList.contains("hidden")) closeSettings();
        else if (!els.drawer.classList.contains("hidden")) closeDrawer();
      }
    });
  }

  async function init() {
    bindEvents();
    try {
      const cfg = await api("/api/config");
      applyConfigToUI(cfg);
    } catch (err) {
      els.envPill.textContent = "连接后端失败";
      els.envPill.className = "env-pill warn";
      toast(err.message, "err");
    }
    await Promise.all([loadDownloadHistory(), loadParseHistory(), refreshJobs()]);
  }

  init();
})();
