(() => {
  const URL_RE = /https?:\/\/(?:(?!https?:\/\/)[^\s<>"'\]）)】」』，。；！？、])+/gi;
  const BARE_X_RE = /(?<![A-Za-z0-9:/._-])((?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/[A-Za-z0-9_]+\/status\/\d+[^\s<>"'\]）)】」』，。；！？、]*)/gi;
  const X_STATUS_RE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/([^/?#]+)\/status\/(\d+)/i;

  const PRESET_LABELS = {
    wechat_1m: "微信 GIF ≤1MB",
    wechat_500k: "投稿 ≤500KB",
    hd_gif: "高清 GIF",
    original: "原格式",
    gif_and_mp4: "GIF+原视频",
  };

  const state = {
    config: null,
    groups: [],
    selected: new Set(),
    cropMap: new Map(), // item_id -> { x: 0..1, y: 0..1 }
    filter: "all",
    preset: "wechat_1m",
    parsing: false,
    jobs: [],
    pollTimer: null,
    lightboxList: [],
    lightboxIndex: -1,
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    envPill: $("envPill"),
    urlInput: $("urlInput"),
    detectedCount: $("detectedCount"),
    btnParse: $("btnParse"),
    parseSpinner: $("parseSpinner"),
    parseIcon: $("parseIcon"),
    parseBtnText: $("parseBtnText"),
    btnPaste: $("btnPaste"),
    btnClearInput: $("btnClearInput"),
    chkAppend: $("chkAppend"),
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
    emptyState: $("emptyState"),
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
    cfgPhotoToGif: $("cfgPhotoToGif"),
    cfgSubfolder: $("cfgSubfolder"),
    settingsToolInfo: $("settingsToolInfo"),
    historyCount: $("historyCount"),
    btnClearHistory: $("btnClearHistory"),
    lightbox: $("lightbox"),
    lbTitle: $("lbTitle"),
    lbSelectBtn: $("lbSelectBtn"),
    lbClose: $("lbClose"),
    lbPrev: $("lbPrev"),
    lbNext: $("lbNext"),
    lbMediaWrap: $("lbMediaWrap"),
    lbMeta: $("lbMeta"),
    lbCropBar: $("lbCropBar"),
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
    }, 2600);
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

  function updateDetectedCount() {
    const urls = extractUrlsLocal(els.urlInput.value);
    if (urls.length === 0) {
      els.detectedCount.textContent = "等待粘贴链接";
      els.detectedCount.classList.remove("has-urls");
    } else {
      els.detectedCount.textContent = `已识别 ${urls.length} 条链接（已自动去重）`;
      els.detectedCount.classList.add("has-urls");
    }
  }

  function getAllItems() {
    const list = [];
    for (const g of state.groups) {
      if (!g.ok) continue;
      for (const item of g.items) {
        list.push({ group: g, item });
      }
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

  function syncToolbarAndDock() {
    const hasGroups = state.groups.length > 0;
    const allItems = getAllItems();
    const hasAnyMedia = allItems.length > 0;

    els.emptyState.classList.toggle("hidden", hasGroups);
    els.toolbar.classList.toggle("hidden", !hasAnyMedia);
    els.exportDock.classList.toggle("hidden", !hasAnyMedia);

    const cntGif = allItems.filter((x) => x.item.media_type === "gif").length;
    const cntVideo = allItems.filter((x) => x.item.media_type === "video").length;
    const cntPhoto = allItems.filter((x) => x.item.media_type === "photo").length;

    els.cntAll.textContent = allItems.length;
    els.cntGif.textContent = cntGif;
    els.cntVideo.textContent = cntVideo;
    els.cntPhoto.textContent = cntPhoto;

    const selCount = state.selected.size;
    els.selectedStat.innerHTML = `已选 <strong>${selCount}</strong> 项`;
    els.downloadBtnText.textContent = `下载已选 (${selCount})`;
    els.btnDownload.disabled = selCount === 0;

    els.gifOptions.classList.toggle("hidden", state.preset === "original");
    for (const btn of els.presetGroup.querySelectorAll(".preset-pill")) {
      btn.classList.toggle("active", btn.dataset.preset === state.preset);
    }
    for (const btn of els.filterTabs.querySelectorAll(".seg-btn")) {
      btn.classList.toggle("active", btn.dataset.filter === state.filter);
    }
  }

  function createAvatarEl(group) {
    if (group.avatar_url) {
      const img = document.createElement("img");
      img.className = "avatar";
      img.src = group.avatar_url;
      img.alt = group.author_name;
      img.loading = "lazy";
      img.onerror = () => {
        const fallback = document.createElement("div");
        fallback.className = "avatar";
        fallback.textContent = (group.author_name || "X").slice(0, 1).toUpperCase();
        img.replaceWith(fallback);
      };
      return img;
    }
    const div = document.createElement("div");
    div.className = "avatar";
    div.textContent = (group.author_name || "X").slice(0, 1).toUpperCase();
    return div;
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
      if (label) label.textContent = isSel ? "已选" : "点击勾选";
    }
    // Update group toggle button label.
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
    if (state.selected.has(itemId)) {
      state.selected.delete(itemId);
    } else {
      state.selected.add(itemId);
    }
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

    // Checkmark
    const check = document.createElement("div");
    check.className = "tile-check";
    check.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-6.5"/></svg>`;
    stage.appendChild(check);

    // Top-right badge & zoom button
    const topRight = document.createElement("div");
    topRight.className = "tile-top-right";
    if (item.downloaded) {
      const dlTag = document.createElement("span");
      dlTag.className = "downloaded-tag";
      dlTag.textContent = "已下";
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

    // Hover play indicator for GIF/video
    if (item.media_type === "gif" || item.media_type === "video") {
      const hint = document.createElement("div");
      hint.className = "tile-hover-hint";
      hint.innerHTML = `<div class="tile-play-circle"><svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M5 3.5 12.5 8 5 12.5z"/></svg></div>`;
      stage.appendChild(hint);
    }

    // Bottom badges
    const badges = document.createElement("div");
    badges.className = "tile-badges";
    const typePill = document.createElement("span");
    typePill.className = `type-pill ${item.media_type}`;
    typePill.textContent = item.media_type === "gif" ? "GIF" : item.media_type === "video" ? "视频" : "图片";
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
    selLabel.textContent = isSel ? "已选" : "点击勾选";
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
        msgDiv.textContent = group.error || "解析失败";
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
      authorWrap.appendChild(createAvatarEl(group));

      const info = document.createElement("div");
      info.className = "author-info";
      const authorLine = document.createElement("div");
      authorLine.className = "author-line";
      const nameSpan = document.createElement("span");
      nameSpan.className = "author-name";
      nameSpan.textContent = group.author_name;
      const handleSpan = document.createElement("span");
      handleSpan.className = "author-handle";
      handleSpan.textContent = `@${group.author_handle}`;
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
        textP.title = "点击展开/收起全文";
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
        s.textContent = `${gCnt} GIF`;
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
        empty.style.cssText = "padding:18px;color:#6b7280;font-size:13px;";
        empty.textContent = "这条推文没有找到可下载的媒体文件。";
        card.appendChild(empty);
      } else {
        const grid = document.createElement("div");
        grid.className = "media-grid";
        for (const item of visible) {
          grid.appendChild(buildMediaTile(item, group));
        }
        card.appendChild(grid);
      }

      els.resultsList.appendChild(card);
    });

    syncToolbarAndDock();
  }

  async function retryParseGroup(groupIdx) {
    const group = state.groups[groupIdx];
    if (!group) return;
    toast("正在重新解析这条链接...");
    try {
      const data = await api("/api/parse", {
        method: "POST",
        body: JSON.stringify({ urls: [group.input_url] }),
      });
      if (data.results && data.results[0]) {
        state.groups[groupIdx] = data.results[0];
        renderResults();
        if (data.results[0].ok) toast("重新解析成功", "ok");
        else toast(data.results[0].error || "仍然解析失败", "err");
      }
    } catch (err) {
      toast(err.message, "err");
    }
  }

  async function handleParse() {
    if (state.parsing) return;
    const urls = extractUrlsLocal(els.urlInput.value);
    if (!urls.length) {
      toast("请先粘贴至少一条推文链接", "err");
      els.urlInput.focus();
      return;
    }

    state.parsing = true;
    els.btnParse.disabled = true;
    els.parseSpinner.classList.remove("hidden");
    els.parseIcon.classList.add("hidden");
    els.parseBtnText.textContent = `解析中 (${urls.length})...`;

    try {
      const data = await api("/api/parse", {
        method: "POST",
        body: JSON.stringify({ urls }),
      });
      const incoming = data.results || [];
      if (els.chkAppend.checked) {
        const existingTweetIds = new Set(
          state.groups.filter((g) => g.ok && g.tweet_id).map((g) => `${g.platform}:${g.tweet_id}`)
        );
        for (const g of incoming) {
          const key = `${g.platform}:${g.tweet_id}`;
          if (g.ok && existingTweetIds.has(key)) continue;
          state.groups.push(g);
        }
      } else {
        state.groups = incoming;
        state.selected.clear();
      }
      renderResults();
      const s = data.summary || {};
      if (s.failed > 0 && s.succeeded === 0) {
        toast(`解析失败（${s.failed} 条链接），请检查代理或链接`, "err");
      } else {
        toast(
          `解析完成：${s.succeeded} 条成功${s.failed ? `、${s.failed} 条失败` : ""}，共 ${s.total_items} 项（${s.total_gifs} 个 GIF）`,
          "ok"
        );
      }
    } catch (err) {
      toast(err.message, "err");
    } finally {
      state.parsing = false;
      els.btnParse.disabled = false;
      els.parseSpinner.classList.add("hidden");
      els.parseIcon.classList.remove("hidden");
      els.parseBtnText.textContent = "批量解析";
    }
  }

  /* Lightbox */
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
    if (isControlledVideo) {
      // Let native video controls remain clickable; drag via the green handle pill.
      overlay.style.pointerEvents = "none";
    }
    const tag = document.createElement("span");
    tag.className = "crop-tag";
    tag.style.cursor = "grab";
    tag.textContent = isWide ? "1:1 框 · 左右拖动" : "1:1 框 · 上下拖动";
    overlay.appendChild(tag);
    box.appendChild(overlay);

    const layoutOverlay = () => {
      const rect = mediaEl.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      const dispW = rect.width;
      const dispH = rect.height;
      if (!dispW || !dispH) return;
      const side = Math.min(dispW, dispH);
      const maxX = Math.max(0, dispW - side);
      const maxY = Math.max(0, dispH - side);
      const pos = getCropPos(item.item_id);
      const left = (rect.left - boxRect.left) + maxX * pos.x;
      const top = (rect.top - boxRect.top) + maxY * pos.y;
      overlay.style.width = `${side}px`;
      overlay.style.height = `${side}px`;
      overlay.style.left = `${left}px`;
      overlay.style.top = `${top}px`;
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
    const entry = state.lightboxList[state.lightboxIndex];
    if (!entry) return;
    const { group, item } = entry;
    const isSel = state.selected.has(item.item_id);
    els.lbTitle.textContent = `${group.author_name} (@${group.author_handle}) · 第 ${state.lightboxIndex + 1} / ${state.lightboxList.length} 项`;
    els.lbSelectBtn.textContent = isSel ? "已勾选（点击取消）" : "勾选此项";
    els.lbSelectBtn.className = `btn btn-sm ${isSel ? "btn-primary" : "btn-soft"}`;

    els.lbMediaWrap.innerHTML = "";
    els.lbCropBar.innerHTML = "";
    els.lbCropBar.classList.add("hidden");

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

    const parts = [];
    parts.push(item.media_type === "gif" ? "GIF 动图" : item.media_type === "video" ? "视频" : "图片");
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
    state.lightboxList = visible;
    state.lightboxIndex = idx;
    els.lightbox.classList.remove("hidden");
    renderLightboxItem();
  }

  function closeLightbox() {
    els.lightbox.classList.add("hidden");
    els.lbMediaWrap.innerHTML = "";
    els.lbCropBar.innerHTML = "";
    els.lbCropBar.classList.add("hidden");
  }

  /* Download Jobs & Drawer */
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
      els.drawerBody.innerHTML = `<div class="drawer-empty">还没有下载任务，勾选喜欢的动图后点击「下载已选」开始。</div>`;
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
      title.textContent = `${PRESET_LABELS[job.preset] || job.preset} · ${job.done}/${job.total} 完成`;
      const meta = document.createElement("div");
      meta.className = "job-meta";
      meta.textContent = job.errors > 0 ? `失败 ${job.errors} 项 · ${shortPath(job.download_dir)}` : shortPath(job.download_dir);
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
            toast(`下载完成：${latest.done} 成功，${latest.errors} 失败`, "err");
          } else {
            toast(`全部完成！已导出 ${latest.done} 个文件到下载目录`, "ok");
          }
        }
        stopPolling();
      }
    } catch (_) {
      // Ignore transient poll errors.
    }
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
          crop_map: Object.fromEntries(state.cropMap),
        }),
      });
      toast(`已加入下载队列（${ids.length} 项）`, "ok");
      openDrawer();
      startPolling();
    } catch (err) {
      toast(err.message, "err");
    } finally {
      syncToolbarAndDock();
    }
  }

  /* Settings */
  function syncCookiesField() {
    els.cookiesFileField.classList.toggle("hidden", els.cfgCookiesSource.value !== "file");
  }

  function applyConfigToUI(cfg) {
    state.config = cfg;
    state.preset = cfg.default_preset || "wechat_1m";
    els.optSquareMode.value = cfg.square_mode || "crop";
    const allowedWidths = ["240", "320", "480", "640"];
    els.optWidth.value = allowedWidths.includes(String(cfg.default_width)) ? String(cfg.default_width) : "320";
    els.dockPathText.textContent = shortPath(cfg.download_dir);
    els.dockPathChip.title = `点击打开：${cfg.download_dir}`;

    const hasYtdlp = Boolean(cfg.ytdlp_path);
    const hasFfmpeg = Boolean(cfg.ffmpeg_path);
    if (hasYtdlp && hasFfmpeg) {
      els.envPill.textContent = "yt-dlp · ffmpeg 就绪";
      els.envPill.className = "env-pill ok";
    } else {
      const missing = [];
      if (!hasYtdlp) missing.push("yt-dlp");
      if (!hasFfmpeg) missing.push("ffmpeg");
      els.envPill.textContent = `缺少 ${missing.join(" / ")}`;
      els.envPill.className = "env-pill warn";
    }
    els.settingsToolInfo.textContent = `yt-dlp: ${hasYtdlp ? "已就绪" : "未找到"} · ffmpeg: ${hasFfmpeg ? "已就绪" : "未找到"}`;
    els.historyCount.textContent = cfg.history_count || 0;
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
    els.cfgPhotoToGif.checked = Boolean(cfg.photo_to_gif);
    els.cfgSubfolder.checked = Boolean(cfg.subfolder_per_tweet);
    els.historyCount.textContent = cfg.history_count || 0;
    syncCookiesField();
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
          photo_to_gif: els.cfgPhotoToGif.checked,
          subfolder_per_tweet: els.cfgSubfolder.checked,
          default_preset: state.preset,
          square_mode: els.optSquareMode.value,
          default_width: Number(els.optWidth.value),
        }),
      });
      applyConfigToUI(updated);
      closeSettings();
      toast("设置已保存", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  }

  /* Wire events */
  function bindEvents() {
    els.urlInput.addEventListener("input", updateDetectedCount);
    els.urlInput.addEventListener("paste", (ev) => {
      const clip = ev.clipboardData?.getData("text/plain") || "";
      if (!/[^\s]https?:\/\//i.test(clip)) return;
      ev.preventDefault();
      const cleaned = clip.replace(/([^\s])(https?:\/\/)/gi, "$1\n$2");
      const start = els.urlInput.selectionStart ?? els.urlInput.value.length;
      const end = els.urlInput.selectionEnd ?? els.urlInput.value.length;
      const before = els.urlInput.value.slice(0, start);
      const after = els.urlInput.value.slice(end);
      els.urlInput.value = `${before}${cleaned}${after}`;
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

    els.btnParse.addEventListener("click", handleParse);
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
      toast(count ? `已勾选全部 ${count} 个 GIF` : "当前列表没有 GIF");
    });

    els.btnSelectVisible.addEventListener("click", () => {
      for (const { item } of getVisibleItems()) {
        state.selected.add(item.item_id);
      }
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

    const openCurrentFolder = () => {
      api("/api/open-folder", {
        method: "POST",
        body: JSON.stringify({ path: state.config?.download_dir || "" }),
      }).catch((err) => toast(err.message, "err"));
    };
    els.btnOpenFolder.addEventListener("click", openCurrentFolder);
    els.dockPathChip.addEventListener("click", openCurrentFolder);
    els.btnDrawerOpenFolder.addEventListener("click", openCurrentFolder);

    els.btnToggleDrawer.addEventListener("click", () => {
      if (els.drawer.classList.contains("hidden")) openDrawer();
      else closeDrawer();
    });
    els.btnCloseDrawer.addEventListener("click", closeDrawer);
    els.drawerBackdrop.addEventListener("click", closeDrawer);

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
    els.btnClearHistory.addEventListener("click", async () => {
      try {
        await api("/api/history/clear", { method: "POST" });
        if (state.config) state.config.history_count = 0;
        els.historyCount.textContent = "0";
        for (const g of state.groups) {
          if (g.ok) g.items.forEach((i) => { i.downloaded = false; });
        }
        renderResults();
        toast("已清空下载记录", "ok");
      } catch (err) {
        toast(err.message, "err");
      }
    });

    /* Lightbox events */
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
    els.lbSelectBtn.addEventListener("click", () => {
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
        } else if (ev.key === " ") {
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
    refreshJobs();
  }

  init();
})();
