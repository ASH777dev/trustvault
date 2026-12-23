(() => {
  "use strict";

  const state = {
    user: null,
    mine: [],
    shared: [],
    auditLogs: [],
    auditFilter: "ALL",
    activeTab: "mine",
    activeShareDoc: null,
    activeViewerBlobUrl: null,
    activeViewerDoc: null,
    activeViewerCanDownload: true,
    viewerRenderSeq: 0,
    pendingDeleteDoc: null,
    selectedUploadFile: null,
    demoTimers: [],
  };

  const $ = (id) => document.getElementById(id);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearDemoTimers() {
    while (state.demoTimers.length > 0) {
      window.clearTimeout(state.demoTimers.pop());
    }
  }

  function scheduleDemoTimer(fn, delay) {
    const id = window.setTimeout(() => {
      const idx = state.demoTimers.indexOf(id);
      if (idx !== -1) state.demoTimers.splice(idx, 1);
      fn();
    }, delay);
    state.demoTimers.push(id);
    return id;
  }

  function setButtonBusy(btn, busy, busyLabel) {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.origText) btn.dataset.origText = btn.textContent.trim();
      btn.disabled = true;
      btn.textContent = "";
      btn.appendChild(el("span", "btn-spinner"));
      btn.appendChild(el("span", "", busyLabel || "Working..."));
    } else {
      btn.disabled = false;
      if (btn.dataset.origText) {
        btn.textContent = btn.dataset.origText;
        delete btn.dataset.origText;
      }
    }
  }

  function showToast(message, type = "ok") {
    const container = $("toast-container");
    if (!container) return;
    const toast = el("div", `toast toast-${type} mono`, message);
    container.appendChild(toast);
    window.setTimeout(() => toast.remove(), 4000);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
  }

  function actionPillClass(action) {
    if (action === "ACCESS_DENIED" || action === "REVOKE" || action === "DELETE") {
      return "pill pill-danger";
    }
    if (action === "SHARE" || action === "UPLOAD") return "pill pill-accent";
    if (action === "DOWNLOAD" || action === "VIEW") return "pill pill-warn";
    return "pill pill-ok";
  }

  /* ================================================================
     LANDING PAGE: INTERACTIVE LIVE SECURITY PROOF
     ================================================================ */
  const proofTabs = Array.from(document.querySelectorAll("[data-proof-tab]"));
  const proofPanels = {
    viewer: $("proof-panel-viewer"),
    chain: $("proof-panel-chain"),
    upload: $("proof-panel-upload"),
  };

  function activateProofTab(key) {
    proofTabs.forEach((btn) => {
      const active = btn.dataset.proofTab === key;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    Object.entries(proofPanels).forEach(([panelKey, panel]) => {
      if (!panel) return;
      const active = panelKey === key;
      panel.hidden = !active;
      panel.classList.toggle("is-active", active);
    });
  }

  proofTabs.forEach((btn) => {
    btn.addEventListener("click", () => activateProofTab(btn.dataset.proofTab));
  });

  // Proof Tab 1: Live Watermarked Viewer
  const personaSelect = $("viewer-persona");
  const wmStamps = Array.from(document.querySelectorAll("[data-wm-stamp]"));
  const liveClock = $("viewer-live-clock");

  function updateDemoWatermark() {
    if ($("auth-view").classList.contains("hidden")) return;
    const stamp = new Intl.DateTimeFormat("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "short",
    }).format(new Date());
    const email = personaSelect ? personaSelect.value : "viewer@trustvault.local";
    if (liveClock) liveClock.textContent = stamp;
    wmStamps.forEach((node) => {
      node.textContent = `VIEW ONLY // ${email} // ${stamp}`;
    });
  }

  if (personaSelect) {
    personaSelect.addEventListener("change", () => {
      updateDemoWatermark();
      showToast(`Watermark session bound to ${personaSelect.value}`);
    });
  }
  updateDemoWatermark();
  window.setInterval(updateDemoWatermark, 1000);

  // Proof Tab 2: Interactive SHA-256 Chain & Tamper Simulation
  const demoBlocks = Array.from(document.querySelectorAll("#demo-ledger-list .ledger-block"));
  const demoVerifyBtn = $("demo-verify-chain-btn");
  const demoTamperBtn = $("demo-tamper-chain-btn");
  const demoVerdict = $("demo-chain-verdict");
  const demoBlock1Hash = $("demo-block-1-hash");
  const globalBadge = $("global-integrity-badge");
  let demoTampered = false;

  function runDemoChainSweep() {
    if (!demoVerifyBtn) return;
    clearDemoTimers();
    setButtonBusy(demoVerifyBtn, true, "Verifying...");

    demoBlocks.forEach((block, idx) => {
      scheduleDemoTimer(() => {
        block.dataset.state = "checking";
        const status = block.querySelector(".block-status");
        if (status) status.textContent = "HASHING...";
      }, idx * 200);

      scheduleDemoTimer(() => {
        const failed = demoTampered && idx >= 1;
        block.dataset.state = failed ? "tampered" : "verified";
        const status = block.querySelector(".block-status");
        if (status) {
          status.textContent = failed
            ? idx === 1 ? "ENTRY_HASH_MISMATCH" : "PREV_HASH_MISMATCH"
            : "VERIFIED";
        }

        if (idx === demoBlocks.length - 1) {
          setButtonBusy(demoVerifyBtn, false);
          if (globalBadge) {
            globalBadge.textContent = demoTampered ? "TAMPER DETECTED" : "CHAIN VERIFIED";
            globalBadge.classList.toggle("badge-ok", !demoTampered);
            globalBadge.classList.toggle("badge-danger", demoTampered);
          }
          if (demoVerdict) {
            demoVerdict.dataset.tone = demoTampered ? "danger" : "ok";
            demoVerdict.textContent = demoTampered
              ? "ALERT: Seq #002 entry_hash_mismatch broke downstream link #003."
              : "All 3 audit blocks match canonical SHA-256 digests.";
          }
        }
      }, idx * 200 + 170);
    });
  }

  if (demoVerifyBtn) demoVerifyBtn.addEventListener("click", runDemoChainSweep);
  if (demoTamperBtn) {
    demoTamperBtn.addEventListener("click", () => {
      demoTampered = !demoTampered;
      if (demoBlock1Hash) {
        demoBlock1Hash.textContent = demoTampered
          ? "curr: deadbeef0000bad1"
          : "curr: 8c31d4a09f22be61";
      }
      demoTamperBtn.textContent = demoTampered ? "Restore Valid Block" : "Simulate Tamper";
      runDemoChainSweep();
    });
  }

  $("jump-verify-btn").addEventListener("click", () => {
    activateProofTab("chain");
    runDemoChainSweep();
  });

  // Proof Tab 3: Staged Seal & Upload Demo
  const demoDropzone = $("demo-dropzone");
  const demoFileInput = $("demo-file-input");
  const demoPipeline = $("demo-seal-pipeline");
  const demoReceipt = $("demo-seal-receipt");
  const demoSteps = Array.from(document.querySelectorAll("#demo-seal-pipeline .stage-steps li"));

  function runDemoSeal(filename) {
    if (!demoPipeline || !demoReceipt) return;
    clearDemoTimers();
    demoPipeline.dataset.stage = "0";
    demoSteps.forEach((li) => li.classList.remove("is-done"));
    demoReceipt.textContent = `Validating MIME allowlist for ${filename}...`;

    const stages = [
      { stage: "1", msg: `SHA-256 checksum generated for ${filename}` },
      { stage: "2", msg: `Stored private BYTEA blob for ${filename}` },
      { stage: "3", msg: `SEALED: ${filename} logged to append-only audit chain.` },
    ];

    stages.forEach((step, idx) => {
      scheduleDemoTimer(() => {
        demoPipeline.dataset.stage = step.stage;
        if (demoSteps[idx]) demoSteps[idx].classList.add("is-done");
        demoReceipt.textContent = step.msg;
      }, (idx + 1) * 300);
    });
  }

  demoDropzone.addEventListener("click", () => demoFileInput.click());
  demoDropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      demoFileInput.click();
    }
  });
  demoDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    demoDropzone.classList.add("dragover");
  });
  demoDropzone.addEventListener("dragleave", () => demoDropzone.classList.remove("dragover"));
  demoDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    demoDropzone.classList.remove("dragover");
    const file = e.dataTransfer && e.dataTransfer.files[0];
    if (file) runDemoSeal(file.name);
  });
  demoFileInput.addEventListener("change", () => {
    const file = demoFileInput.files && demoFileInput.files[0];
    if (file) runDemoSeal(file.name);
    demoFileInput.value = "";
  });
  $("demo-sample-seal-btn").addEventListener("click", () => runDemoSeal("Merger_Memo.pdf"));

  /* ================================================================
     LIVE API CLIENT & AUTHENTICATION
     ================================================================ */
  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      ...options,
    });
    const isJson = (res.headers.get("content-type") || "").includes("application/json");
    const data = isJson ? await res.json() : null;

    if (!res.ok) {
      if (res.status === 401 && state.user) handleSessionExpired();
      const message = (data && data.error) || `Request failed (HTTP ${res.status})`;
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function resetWorkspaceState() {
    state.user = null;
    state.mine = [];
    state.shared = [];
    state.auditLogs = [];
    state.auditFilter = "ALL";
    state.selectedUploadFile = null;

    $("mine-list").textContent = "";
    $("shared-list").textContent = "";
    $("audit-table-body").textContent = "";
    $("badge-mine").textContent = "0";
    $("badge-shared").textContent = "0";
    $("kpi-owned-count").textContent = "0";
    $("kpi-shared-count").textContent = "0";
    $("kpi-chain-status").textContent = "UNVERIFIED";
    delete $("kpi-chain-status").dataset.tone;

    const banner = $("chain-banner");
    banner.className = "chain-banner hidden";
    banner.textContent = "";

    $("upload-file").value = "";
    $("upload-title").value = "";
    updateDropzoneDisplay(null);

    document.querySelectorAll("[data-audit-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.auditFilter === "ALL");
    });
  }

  function handleSessionExpired() {
    closeAllModals();
    resetWorkspaceState();
    $("app-view").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    openAuthModal("login");
    showToast("Session ended. Please log in again.", "error");
  }

  function setAuthTab(mode) {
    const isLogin = mode === "login";
    $("tab-login").classList.toggle("is-active", isLogin);
    $("tab-signup").classList.toggle("is-active", !isLogin);
    $("tab-login").setAttribute("aria-selected", String(isLogin));
    $("tab-signup").setAttribute("aria-selected", String(!isLogin));
    $("login-form").classList.toggle("hidden", !isLogin);
    $("signup-form").classList.toggle("hidden", isLogin);
    $("auth-error").classList.add("hidden");
    $("auth-error").textContent = "";
  }

  function openAuthModal(mode) {
    setAuthTab(mode || "login");
    $("auth-modal").classList.remove("hidden");
    const targetInput = mode === "signup" ? $("signup-name") : $("login-email");
    if (targetInput) targetInput.focus();
  }

  function showAuthError(msg) {
    const box = $("auth-error");
    box.textContent = msg;
    box.classList.remove("hidden");
  }

  function setWorkspaceTab(tab) {
    state.activeTab = tab;
    for (const name of ["mine", "shared", "audit"]) {
      $(`nav-${name}`).classList.toggle("is-active", name === tab);
      $(`panel-${name}`).classList.toggle("hidden", name !== tab);
    }
    if (tab === "mine") void loadMine();
    if (tab === "shared") void loadShared();
    if (tab === "audit") void loadAudit();
  }

  function enterWorkspace(user) {
    clearDemoTimers();
    state.user = user;
    $("current-user-name").textContent = user.name;
    $("current-user-email").textContent = user.email;
    $("current-user-role").textContent = user.role;
    $("auth-modal").classList.add("hidden");
    $("auth-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    setWorkspaceTab("mine");
    void loadShared();
  }

  async function bootstrapSession() {
    try {
      const data = await apiJson("/api/auth/me");
      enterWorkspace(data.user);
    } catch (_) {
      $("app-view").classList.add("hidden");
      $("auth-view").classList.remove("hidden");
      updateDemoWatermark();
    } finally {
      document.body.classList.remove("is-booting");
    }
  }

  /* ================================================================
     LIVE WORKSPACE: UPLOAD, OWNED DOCS, SHARED DOCS, AUDIT LEDGER
     ================================================================ */
  function updateDropzoneDisplay(file) {
    state.selectedUploadFile = file || null;
    const zone = $("file-dropzone");
    const label = $("file-chosen-label");
    const meta = $("file-chosen-meta");
    if (file) {
      zone.classList.add("has-file");
      label.textContent = file.name;
      meta.textContent = `${file.type || "application/octet-stream"} · ${formatBytes(file.size)} · Ready to seal`;
    } else {
      zone.classList.remove("has-file");
      label.textContent = "Click to select a file or drag & drop here";
      meta.textContent = "Private by default · SHA-256 checksummed on ingest";
    }
  }

  $("upload-file").addEventListener("change", (e) => {
    updateDropzoneDisplay((e.target.files && e.target.files[0]) || null);
  });

  const liveDropzone = $("file-dropzone");
  liveDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    liveDropzone.classList.add("dragover");
  });
  liveDropzone.addEventListener("dragleave", () => liveDropzone.classList.remove("dragover"));
  liveDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    liveDropzone.classList.remove("dragover");
    const dropped = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (dropped) {
      updateDropzoneDisplay(dropped);
    }
  });

  function makeActionButton(label, className, action, docId) {
    const btn = el("button", className, label);
    btn.type = "button";
    btn.dataset.action = action;
    btn.dataset.id = docId;
    return btn;
  }

  async function loadMine() {
    try {
      const data = await apiJson("/api/documents/mine");
      state.mine = data.documents || [];
      $("badge-mine").textContent = String(state.mine.length);
      $("kpi-owned-count").textContent = String(state.mine.length);
      renderMineList();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function renderMineList() {
    const container = $("mine-list");
    container.textContent = "";

    if (state.mine.length === 0) {
      container.appendChild(
        el("div", "empty-state", "No documents sealed yet. Upload a confidential file above to begin.")
      );
      return;
    }

    for (const doc of state.mine) {
      const row = el("div", "doc-item");
      const info = el("div", "doc-info");

      const titleRow = el("div", "doc-title-row");
      titleRow.appendChild(el("span", "doc-title", doc.title));
      titleRow.appendChild(el("span", "pill pill-ok", "owner"));
      titleRow.appendChild(
        el(
          "span",
          doc.share_count > 0 ? "pill pill-accent" : "pill",
          doc.share_count === 0 ? "private" : `shared: ${doc.share_count}`
        )
      );

      const sub = el("div", "doc-sub mono");
      sub.appendChild(
        document.createTextNode(
          `${doc.original_filename} · ${doc.mime_type} · ${formatBytes(doc.size_bytes)}`
        )
      );

      if (doc.sha256_checksum) {
        const hashBtn = el("button", "hash-chip", `SHA-256: ${doc.sha256_checksum.slice(0, 12)}…`);
        hashBtn.type = "button";
        hashBtn.title = "Copy full SHA-256 checksum";
        hashBtn.dataset.action = "copy-hash";
        hashBtn.dataset.hash = doc.sha256_checksum;
        sub.appendChild(hashBtn);
      }

      info.appendChild(titleRow);
      info.appendChild(sub);

      const actions = el("div", "btn-row");
      actions.appendChild(makeActionButton("View", "btn btn-ghost btn-sm", "view-mine", doc.id));
      actions.appendChild(makeActionButton("Download", "btn btn-ghost btn-sm", "download", doc.id));
      actions.appendChild(makeActionButton("Share / Revoke", "btn btn-primary btn-sm", "manage-share", doc.id));
      actions.appendChild(makeActionButton("Audit Log", "btn btn-ghost btn-sm", "doc-audit", doc.id));
      actions.appendChild(makeActionButton("Delete", "btn btn-danger btn-sm", "delete-doc", doc.id));

      row.appendChild(info);
      row.appendChild(actions);
      container.appendChild(row);
    }
  }

  async function loadShared() {
    try {
      const data = await apiJson("/api/documents/shared");
      state.shared = data.documents || [];
      $("badge-shared").textContent = String(state.shared.length);
      $("kpi-shared-count").textContent = String(state.shared.length);
      renderSharedList();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function renderSharedList() {
    const container = $("shared-list");
    container.textContent = "";

    if (state.shared.length === 0) {
      container.appendChild(
        el("div", "empty-state", "No documents are currently shared with your account.")
      );
      return;
    }

    for (const doc of state.shared) {
      const row = el("div", "doc-item");
      const info = el("div", "doc-info");

      const titleRow = el("div", "doc-title-row");
      titleRow.appendChild(el("span", "doc-title", doc.title));
      titleRow.appendChild(
        el(
          "span",
          doc.permission === "download" ? "pill pill-ok" : "pill pill-warn",
          doc.permission === "download" ? "view + download" : "view only"
        )
      );

      const sub = el(
        "div",
        "doc-sub mono",
        `Owner: ${doc.owner_name} (${doc.owner_email}) · ${doc.original_filename} · ${formatBytes(doc.size_bytes)}`
      );
      info.appendChild(titleRow);
      info.appendChild(sub);

      const actions = el("div", "btn-row");
      actions.appendChild(makeActionButton("View Inline", "btn btn-primary btn-sm", "view-shared", doc.id));
      if (doc.permission === "download") {
        actions.appendChild(makeActionButton("Download", "btn btn-ghost btn-sm", "download", doc.id));
      } else {
        actions.appendChild(el("span", "pill", "download blocked"));
      }

      row.appendChild(info);
      row.appendChild(actions);
      container.appendChild(row);
    }
  }

  async function loadAudit() {
    try {
      const data = await apiJson("/api/audit?limit=150");
      state.auditLogs = data.logs || [];
      renderFilteredAudit();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function renderFilteredAudit() {
    const logs =
      state.auditFilter === "ALL"
        ? state.auditLogs
        : state.auditLogs.filter((entry) => entry.action === state.auditFilter);
    renderAuditRows($("audit-table-body"), logs);
  }

  function formatMetadata(meta) {
    if (!meta || typeof meta !== "object") return "—";
    const pairs = Object.entries(meta)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${k}=${v}`);
    return pairs.length > 0 ? pairs.join(" · ") : "—";
  }

  function renderAuditRows(tbody, logs) {
    tbody.textContent = "";
    if (!logs || logs.length === 0) {
      const tr = el("tr");
      const td = el("td", "muted", "No matching audit entries found.");
      td.colSpan = 7;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const row of logs) {
      const tr = el("tr");
      tr.appendChild(el("td", "mono", `#${row.seq}`));
      tr.appendChild(el("td", "", formatDate(row.created_at)));
      tr.appendChild(el("td", "mono", row.actor_email));

      const actionTd = el("td");
      actionTd.appendChild(el("span", actionPillClass(row.action), row.action));
      tr.appendChild(actionTd);

      tr.appendChild(
        el("td", "", row.document_title || (row.document_id ? row.document_id.slice(0, 8) : "—"))
      );
      tr.appendChild(el("td", "mono", formatMetadata(row.metadata)));

      const shortHash = row.entry_hash ? `${row.entry_hash.slice(0, 14)}…` : "—";
      const hashTd = el("td", "mono", shortHash);
      if (row.entry_hash) hashTd.title = `prev: ${row.prev_hash}\nentry: ${row.entry_hash}`;
      tr.appendChild(hashTd);
      tbody.appendChild(tr);
    }
  }

  /* ================================================================
     CONTROLLED VIEWER (PDF.JS CANVAS + WATERMARK) & DOWNLOAD
     ================================================================ */
  function clearViewerBlob() {
    if (state.activeViewerBlobUrl) {
      URL.revokeObjectURL(state.activeViewerBlobUrl);
      state.activeViewerBlobUrl = null;
    }
  }

  function getPdfJs() {
    const lib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
    if (lib && lib.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) {
      lib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
    }
    return lib || null;
  }

  async function renderPdfToCanvases({ arrayBuffer, container, canDownload, renderSeq }) {
    const pdfjsLib = getPdfJs();
    if (!pdfjsLib) {
      throw new Error("Local PDF renderer failed to load. Refresh and try again.");
    }

    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    if (renderSeq !== state.viewerRenderSeq) return;

    let currentScale = 1.25;
    container.textContent = "";

    const toolbar = el("div", "pdf-toolbar");
    const leftInfo = el("div", "btn-row");
    leftInfo.appendChild(el("span", "pill", `${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"}`));
    if (!canDownload) {
      leftInfo.appendChild(el("span", "pill pill-warn", "View-Only · Download & Print Locked"));
    }

    const controls = el("div", "btn-row");
    const zoomOutBtn = el("button", "btn btn-ghost btn-sm", "−");
    zoomOutBtn.type = "button";
    zoomOutBtn.setAttribute("aria-label", "Zoom out");
    const zoomLabel = el("span", "mono muted", `${Math.round(currentScale * 100)}%`);
    const zoomInBtn = el("button", "btn btn-ghost btn-sm", "+");
    zoomInBtn.type = "button";
    zoomInBtn.setAttribute("aria-label", "Zoom in");

    controls.appendChild(zoomOutBtn);
    controls.appendChild(zoomLabel);
    controls.appendChild(zoomInBtn);
    toolbar.appendChild(leftInfo);
    toolbar.appendChild(controls);

    const stack = el("div", "pdf-canvas-stack");
    container.appendChild(toolbar);
    container.appendChild(stack);

    async function drawAllPages() {
      stack.textContent = "";
      zoomLabel.textContent = `${Math.round(currentScale * 100)}%`;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        if (renderSeq !== state.viewerRenderSeq) return;
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: currentScale });

        const wrap = el("div", "pdf-page-wrap");
        const canvas = document.createElement("canvas");
        canvas.className = "pdf-page-canvas";
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport }).promise;

        if (!canDownload && state.user) {
          ctx.save();
          ctx.translate(viewport.width / 2, viewport.height / 2);
          ctx.rotate(-Math.PI / 6);
          ctx.fillStyle = "rgba(225, 29, 72, 0.14)";
          ctx.font = "700 22px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(`VIEW ONLY • ${state.user.email}`, 0, -10);
          ctx.font = "600 13px monospace";
          ctx.fillText(new Date().toISOString(), 0, 14);
          ctx.restore();
        }

        wrap.appendChild(canvas);
        wrap.appendChild(el("span", "pdf-page-label", `Page ${pageNum} of ${pdf.numPages}`));
        stack.appendChild(wrap);
      }
    }

    zoomOutBtn.addEventListener("click", () => {
      currentScale = Math.max(0.75, Number((currentScale - 0.25).toFixed(2)));
      void drawAllPages();
    });
    zoomInBtn.addEventListener("click", () => {
      currentScale = Math.min(2.25, Number((currentScale + 0.25).toFixed(2)));
      void drawAllPages();
    });

    await drawAllPages();
  }

  async function openDocumentViewer(doc, canDownload) {
    clearViewerBlob();
    state.viewerRenderSeq += 1;
    const renderSeq = state.viewerRenderSeq;
    state.activeViewerDoc = doc;
    state.activeViewerCanDownload = Boolean(canDownload);

    const viewerModal = $("viewer-modal");
    const viewerBody = $("viewer-body");
    viewerModal.classList.toggle("view-only-locked", !canDownload);
    viewerBody.classList.toggle("view-only-locked", !canDownload);

    $("viewer-title").textContent = doc.title;
    $("viewer-meta").textContent = `${doc.original_filename} · ${doc.mime_type} · ${formatBytes(doc.size_bytes)}`;
    $("viewer-download-btn").classList.toggle("hidden", !canDownload);
    viewerBody.textContent = "";
    viewerBody.appendChild(el("p", "muted mono", "Verifying live DB permissions and streaming BYTEA payload..."));
    viewerModal.classList.remove("hidden");

    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}/view`, {
        credentials: "same-origin",
        cache: "no-store",
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 401) handleSessionExpired();
        throw new Error(errData.error || `Access refused (HTTP ${res.status})`);
      }

      const contentType = res.headers.get("content-type") || doc.mime_type || "application/octet-stream";
      viewerBody.textContent = "";

      if (contentType.startsWith("text/") || contentType === "application/json") {
        viewerBody.appendChild(el("pre", "viewer-text", await res.text()));
      } else if (contentType.startsWith("image/")) {
        const blobUrl = URL.createObjectURL(await res.blob());
        state.activeViewerBlobUrl = blobUrl;
        const img = el("img", "viewer-img");
        img.src = blobUrl;
        img.alt = doc.title;
        img.draggable = Boolean(canDownload);
        viewerBody.appendChild(img);
      } else if (contentType === "application/pdf") {
        await renderPdfToCanvases({
          arrayBuffer: await res.arrayBuffer(),
          container: viewerBody,
          canDownload: Boolean(canDownload),
          renderSeq,
        });
      } else {
        const notice = el("div", "empty-state");
        notice.appendChild(
          el("p", "", `Inline preview is not supported for ${contentType}. Authorization succeeded and VIEW was audited.`)
        );
        notice.appendChild(el("p", "mono muted", `SHA-256: ${doc.sha256_checksum}`));
        viewerBody.appendChild(notice);
      }
    } catch (err) {
      viewerBody.textContent = "";
      viewerBody.appendChild(el("div", "alert-error", err.message));
      showToast(err.message, "error");
      void loadShared();
    }
  }

  async function downloadDocument(doc, triggerBtn) {
    setButtonBusy(triggerBtn, true, "Downloading...");
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}/download`, {
        credentials: "same-origin",
        cache: "no-store",
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 401) handleSessionExpired();
        throw new Error(errData.error || `Download refused (HTTP ${res.status})`);
      }

      const blobUrl = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = doc.original_filename || "document";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      showToast(`Downloaded "${doc.title}"`);
    } catch (err) {
      showToast(err.message, "error");
      void loadShared();
    } finally {
      setButtonBusy(triggerBtn, false);
    }
  }

  /* ================================================================
     SHARE / REVOKE, PER-DOC AUDIT, DELETE CONFIRM & CHAIN VERIFY
     ================================================================ */
  async function openShareModal(doc) {
    state.activeShareDoc = doc;
    $("share-doc-title").textContent = `${doc.title} (${doc.original_filename})`;
    $("share-email").value = "";
    $("share-permission").value = "view";
    $("share-modal").classList.remove("hidden");
    await refreshShareList();
  }

  async function refreshShareList() {
    if (!state.activeShareDoc) return;
    const list = $("share-list");
    list.textContent = "";
    list.appendChild(el("p", "muted mono", "Loading active collaborators..."));

    try {
      const data = await apiJson(`/api/documents/${encodeURIComponent(state.activeShareDoc.id)}/shares`);
      const shares = data.shares || [];
      list.textContent = "";

      if (shares.length === 0) {
        list.appendChild(el("div", "empty-state", "Private document — not shared with anyone."));
        return;
      }

      for (const s of shares) {
        const row = el("div", "share-row");
        const left = el("div");
        left.appendChild(el("strong", "", s.user_name));
        left.appendChild(el("div", "muted mono", s.user_email));

        const right = el("div", "btn-row");
        right.appendChild(
          el("span", s.permission === "download" ? "pill pill-ok" : "pill pill-warn", s.permission)
        );
        const revokeBtn = el("button", "btn btn-danger btn-sm", "Revoke Now");
        revokeBtn.type = "button";
        revokeBtn.dataset.action = "revoke-share";
        revokeBtn.dataset.userId = s.user_id;
        right.appendChild(revokeBtn);

        row.appendChild(left);
        row.appendChild(right);
        list.appendChild(row);
      }
    } catch (err) {
      list.textContent = "";
      list.appendChild(el("div", "alert-error", err.message));
    }
  }

  async function openDocumentAuditModal(doc) {
    $("doc-audit-title").textContent = `${doc.title} · ID: ${doc.id}`;
    $("doc-audit-body").textContent = "";
    $("doc-audit-body").appendChild(el("p", "muted mono", "Loading document audit trail..."));
    $("doc-audit-modal").classList.remove("hidden");

    try {
      const data = await apiJson(`/api/documents/${encodeURIComponent(doc.id)}/audit`);
      const table = el("table", "audit-table");
      const thead = el("thead");
      const headRow = el("tr");
      for (const h of ["Seq", "Timestamp", "Actor", "Action", "Document", "Details", "Entry Hash"]) {
        headRow.appendChild(el("th", "", h));
      }
      thead.appendChild(headRow);
      const tbody = el("tbody");
      renderAuditRows(tbody, data.logs || []);
      table.appendChild(thead);
      table.appendChild(tbody);

      $("doc-audit-body").textContent = "";
      $("doc-audit-body").appendChild(table);
    } catch (err) {
      $("doc-audit-body").textContent = "";
      $("doc-audit-body").appendChild(el("div", "alert-error", err.message));
    }
  }

  function openConfirmDelete(doc) {
    state.pendingDeleteDoc = doc;
    $("confirm-title").textContent = `Delete "${doc.title}"?`;
    $("confirm-message").textContent =
      "All active shares will be revoked immediately. Append-only audit logs for this document will remain preserved.";
    $("confirm-modal").classList.remove("hidden");
    $("confirm-cancel-btn").focus();
  }

  async function verifyAuditChain() {
    const btn = $("verify-chain-btn");
    const banner = $("chain-banner");
    const kpiStatus = $("kpi-chain-status");
    setButtonBusy(btn, true, "Verifying...");
    banner.className = "chain-banner";
    banner.textContent = "Recomputing SHA-256 hash links from genesis across audit_logs...";
    banner.classList.remove("hidden");

    try {
      const report = await apiJson("/api/audit/verify");
      if (report.valid) {
        banner.classList.add("chain-valid");
        banner.textContent = `VALID CHAIN · Verified ${report.totalEntries} append-only entries · Head SHA-256: ${report.headHash}`;
        kpiStatus.textContent = `VERIFIED (${report.totalEntries})`;
        kpiStatus.dataset.tone = "ok";
      } else {
        banner.classList.add("chain-invalid");
        banner.textContent = `TAMPER DETECTED at seq #${report.brokenAtSeq} (${report.reason}) across ${report.totalEntries} entries.`;
        kpiStatus.textContent = "TAMPER ALERT";
        kpiStatus.dataset.tone = "danger";
      }
    } catch (err) {
      banner.classList.add("chain-invalid");
      banner.textContent = `Verification failed: ${err.message}`;
    } finally {
      setButtonBusy(btn, false);
    }
  }

  function closeAllModals() {
    clearViewerBlob();
    state.activeViewerDoc = null;
    state.activeShareDoc = null;
    state.pendingDeleteDoc = null;
    state.viewerRenderSeq += 1;
    state.activeViewerCanDownload = true;
    for (const id of ["auth-modal", "viewer-modal", "share-modal", "doc-audit-modal", "confirm-modal"]) {
      const node = $(id);
      if (node) node.classList.add("hidden");
    }
  }

  /* ================================================================
     EVENT BINDINGS
     ================================================================ */
  document.querySelectorAll("[data-open-auth]").forEach((btn) => {
    btn.addEventListener("click", () => openAuthModal(btn.dataset.openAuth));
  });

  $("auth-modal-close").addEventListener("click", closeAllModals);
  $("tab-login").addEventListener("click", () => setAuthTab("login"));
  $("tab-signup").addEventListener("click", () => setAuthTab("signup"));

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("auth-error").classList.add("hidden");
    const submitBtn = e.target.querySelector("button[type='submit']");
    setButtonBusy(submitBtn, true, "Unlocking...");
    try {
      const data = await apiJson("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: $("login-email").value,
          password: $("login-password").value,
        }),
      });
      $("login-password").value = "";
      enterWorkspace(data.user);
      showToast(`Vault unlocked for ${data.user.name}`);
    } catch (err) {
      showAuthError(err.message);
    } finally {
      setButtonBusy(submitBtn, false);
    }
  });

  $("signup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("auth-error").classList.add("hidden");
    const submitBtn = e.target.querySelector("button[type='submit']");
    setButtonBusy(submitBtn, true, "Creating...");
    try {
      const data = await apiJson("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: $("signup-name").value,
          email: $("signup-email").value,
          password: $("signup-password").value,
        }),
      });
      $("signup-password").value = "";
      enterWorkspace(data.user);
      showToast(`Secure vault initialized for ${data.user.email}`);
    } catch (err) {
      showAuthError(err.message);
    } finally {
      setButtonBusy(submitBtn, false);
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    try {
      await apiJson("/api/auth/logout", { method: "POST" });
    } catch (_) {
      // Clear local session regardless
    }
    closeAllModals();
    resetWorkspaceState();
    $("app-view").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    updateDemoWatermark();
    showToast("Session terminated on server");
  });

  $("nav-mine").addEventListener("click", () => setWorkspaceTab("mine"));
  $("nav-shared").addEventListener("click", () => setWorkspaceTab("shared"));
  $("nav-audit").addEventListener("click", () => setWorkspaceTab("audit"));

  $("refresh-shared-btn").addEventListener("click", () => void loadShared());
  $("refresh-audit-btn").addEventListener("click", () => void loadAudit());
  $("verify-chain-btn").addEventListener("click", () => void verifyAuditChain());

  $("audit-filter-bar").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-audit-filter]");
    if (!chip) return;
    state.auditFilter = chip.dataset.auditFilter;
    document.querySelectorAll("[data-audit-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn === chip);
    });
    renderFilteredAudit();
  });

  $("upload-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fileInput = $("upload-file");
    const file = state.selectedUploadFile || (fileInput.files && fileInput.files[0]);
    if (!file) {
      showToast("Select or drop a file before uploading.", "error");
      return;
    }

    const btn = $("upload-btn");
    const stageBar = $("upload-stage-bar");
    setButtonBusy(btn, true, "Sealing...");
    stageBar.classList.remove("hidden");

    try {
      const formData = new FormData();
      formData.append("title", $("upload-title").value.trim());
      formData.append("file", file);

      const data = await apiJson("/api/documents", {
        method: "POST",
        body: formData,
      });

      $("upload-title").value = "";
      fileInput.value = "";
      updateDropzoneDisplay(null);
      showToast(`Sealed "${data.document.title}" privately`);
      await loadMine();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setButtonBusy(btn, false);
      stageBar.classList.add("hidden");
    }
  });

  $("mine-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;

    if (btn.dataset.action === "copy-hash") {
      try {
        await navigator.clipboard.writeText(btn.dataset.hash);
        showToast("Copied full SHA-256 digest");
      } catch (_) {
        showToast("Clipboard unavailable in this browser context", "error");
      }
      return;
    }

    const doc = state.mine.find((d) => d.id === btn.dataset.id);
    if (!doc) return;

    if (btn.dataset.action === "view-mine") await openDocumentViewer(doc, true);
    if (btn.dataset.action === "download") await downloadDocument(doc, btn);
    if (btn.dataset.action === "manage-share") await openShareModal(doc);
    if (btn.dataset.action === "doc-audit") await openDocumentAuditModal(doc);
    if (btn.dataset.action === "delete-doc") openConfirmDelete(doc);
  });

  $("confirm-cancel-btn").addEventListener("click", closeAllModals);
  $("confirm-ok-btn").addEventListener("click", async () => {
    const doc = state.pendingDeleteDoc;
    if (!doc) return;
    const btn = $("confirm-ok-btn");
    setButtonBusy(btn, true, "Deleting...");
    try {
      await apiJson(`/api/documents/${encodeURIComponent(doc.id)}`, { method: "DELETE" });
      closeAllModals();
      showToast(`Soft-deleted "${doc.title}" (audit trail preserved)`);
      await loadMine();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setButtonBusy(btn, false);
    }
  });

  $("shared-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const doc = state.shared.find((d) => d.id === btn.dataset.id);
    if (!doc) return;

    if (btn.dataset.action === "view-shared") {
      await openDocumentViewer(doc, doc.permission === "download");
    } else if (btn.dataset.action === "download") {
      await downloadDocument(doc, btn);
    }
  });

  $("share-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeShareDoc) return;
    const submitBtn = e.target.querySelector("button[type='submit']");
    setButtonBusy(submitBtn, true, "Saving...");
    try {
      const res = await apiJson(
        `/api/documents/${encodeURIComponent(state.activeShareDoc.id)}/shares`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: $("share-email").value.trim(),
            permission: $("share-permission").value,
          }),
        }
      );
      $("share-email").value = "";
      showToast(`Granted ${res.share.permission} access to ${res.share.user_email}`);
      await refreshShareList();
      await loadMine();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setButtonBusy(submitBtn, false);
    }
  });

  $("share-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action='revoke-share']");
    if (!btn || !state.activeShareDoc) return;
    setButtonBusy(btn, true, "Revoking...");
    try {
      await apiJson(
        `/api/documents/${encodeURIComponent(state.activeShareDoc.id)}/shares/${encodeURIComponent(btn.dataset.userId)}`,
        { method: "DELETE" }
      );
      showToast("Access revoked immediately");
      await refreshShareList();
      await loadMine();
    } catch (err) {
      showToast(err.message, "error");
      setButtonBusy(btn, false);
    }
  });

  $("viewer-download-btn").addEventListener("click", (e) => {
    if (state.activeViewerDoc) void downloadDocument(state.activeViewerDoc, e.currentTarget);
  });

  $("viewer-close-btn").addEventListener("click", closeAllModals);
  $("share-close-btn").addEventListener("click", closeAllModals);
  $("doc-audit-close-btn").addEventListener("click", closeAllModals);

  for (const modalId of ["auth-modal", "viewer-modal", "share-modal", "doc-audit-modal", "confirm-modal"]) {
    $(modalId).addEventListener("click", (e) => {
      if (e.target === $(modalId)) closeAllModals();
    });
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllModals();
    const viewerOpen = !$("viewer-modal").classList.contains("hidden");
    if (
      viewerOpen &&
      !state.activeViewerCanDownload &&
      (e.ctrlKey || e.metaKey) &&
      (e.key.toLowerCase() === "s" || e.key.toLowerCase() === "p")
    ) {
      e.preventDefault();
      showToast("Saving and printing are disabled for view-only files", "error");
    }
  });

  $("viewer-body").addEventListener("contextmenu", (e) => {
    if (!state.activeViewerCanDownload) {
      e.preventDefault();
      showToast("Download and save actions are disabled for view-only files", "error");
    }
  });

  void bootstrapSession();
})();