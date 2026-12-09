(() => {
  "use strict";

  const state = {
    user: null,
    mine: [],
    shared: [],
    auditLogs: [],
    activeTab: "mine",
    activeShareDoc: null,
    activeViewerBlobUrl: null,
    activeViewerDoc: null,
  };

  const $ = (id) => document.getElementById(id);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function showToast(message, type = "ok") {
    const toast = el("div", `toast toast-${type}`, message);
    $("toast-container").appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 4200);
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
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString();
  }

  function actionPillClass(action) {
    if (action === "ACCESS_DENIED" || action === "REVOKE" || action === "DELETE") {
      return "pill pill-danger";
    }
    if (action === "SHARE" || action === "UPLOAD") {
      return "pill pill-accent";
    }
    if (action === "DOWNLOAD" || action === "VIEW") {
      return "pill pill-warn";
    }
    return "pill pill-ok";
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      ...options,
    });

    const isJson = (res.headers.get("content-type") || "").includes("application/json");
    const data = isJson ? await res.json() : null;

    if (!res.ok) {
      if (res.status === 401 && state.user) {
        handleSessionExpired();
      }
      const message = (data && data.error) || `Request failed (HTTP ${res.status})`;
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }

    return data;
  }

  function handleSessionExpired() {
    state.user = null;
    closeAllModals();
    $("app-view").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    showToast("Session ended. Please log in again.", "error");
  }

  function setAuthTab(mode) {
    const isLogin = mode === "login";
    $("tab-login").classList.toggle("active", isLogin);
    $("tab-signup").classList.toggle("active", !isLogin);
    $("tab-login").setAttribute("aria-selected", String(isLogin));
    $("tab-signup").setAttribute("aria-selected", String(!isLogin));
    $("login-form").classList.toggle("hidden", !isLogin);
    $("signup-form").classList.toggle("hidden", isLogin);
    $("auth-error").classList.add("hidden");
    $("auth-error").textContent = "";
  }

  function showAuthError(msg) {
    const box = $("auth-error");
    box.textContent = msg;
    box.classList.remove("hidden");
  }

  function setWorkspaceTab(tab) {
    state.activeTab = tab;
    const tabs = ["mine", "shared", "audit"];
    for (const name of tabs) {
      $(`nav-${name}`).classList.toggle("active", name === tab);
      $(`panel-${name}`).classList.toggle("hidden", name !== tab);
    }

    if (tab === "mine") void loadMine();
    if (tab === "shared") void loadShared();
    if (tab === "audit") void loadAudit();
  }

  function enterWorkspace(user) {
    state.user = user;
    $("current-user-name").textContent = user.name;
    $("current-user-email").textContent = user.email;
    $("current-user-role").textContent = user.role;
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
    }
  }

  /* ---- Data Loaders & Renderers ---- */

  async function loadMine() {
    try {
      const data = await apiJson("/api/documents/mine");
      state.mine = data.documents || [];
      $("badge-mine").textContent = String(state.mine.length);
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
        el("div", "empty-state", "No documents uploaded yet. Upload your first confidential file above.")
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

      const sub = el(
        "div",
        "doc-sub",
        `${doc.original_filename} • ${doc.mime_type} • ${formatBytes(doc.size_bytes)} • ID: ${doc.id}`
      );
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
        "doc-sub",
        `Owner: ${doc.owner_name} (${doc.owner_email}) • ${doc.original_filename} • ${formatBytes(doc.size_bytes)}`
      );
      info.appendChild(titleRow);
      info.appendChild(sub);

      const actions = el("div", "btn-row");
      actions.appendChild(makeActionButton("View Inline", "btn btn-primary btn-sm", "view-shared", doc.id));
      if (doc.permission === "download") {
        actions.appendChild(makeActionButton("Download", "btn btn-ghost btn-sm", "download", doc.id));
      } else {
        const locked = el("span", "pill", "download blocked");
        actions.appendChild(locked);
      }

      row.appendChild(info);
      row.appendChild(actions);
      container.appendChild(row);
    }
  }

  async function loadAudit() {
    try {
      const data = await apiJson("/api/audit?limit=100");
      state.auditLogs = data.logs || [];
      renderAuditRows($("audit-table-body"), state.auditLogs);
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function renderAuditRows(tbody, logs) {
    tbody.textContent = "";
    if (!logs || logs.length === 0) {
      const tr = el("tr");
      const td = el("td", "muted", "No audit entries recorded yet.");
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

      tr.appendChild(el("td", "", row.document_title || (row.document_id ? row.document_id.slice(0, 8) : "—")));

      const metaSummary = formatMetadata(row.metadata);
      tr.appendChild(el("td", "mono", metaSummary));

      const shortHash = row.entry_hash ? `${row.entry_hash.slice(0, 14)}…` : "—";
      const hashTd = el("td", "mono", shortHash);
      if (row.entry_hash) hashTd.title = `prev: ${row.prev_hash}\nentry: ${row.entry_hash}`;
      tr.appendChild(hashTd);

      tbody.appendChild(tr);
    }
  }

  function formatMetadata(meta) {
    if (!meta || typeof meta !== "object") return "—";
    const pairs = Object.entries(meta)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${k}=${v}`);
    return pairs.length > 0 ? pairs.join(" · ") : "—";
  }

  function makeActionButton(label, className, action, docId) {
    const btn = el("button", className, label);
    btn.type = "button";
    btn.dataset.action = action;
    btn.dataset.id = docId;
    return btn;
  }

  /* ---- Viewer & Download ---- */

  function clearViewerBlob() {
    if (state.activeViewerBlobUrl) {
      URL.revokeObjectURL(state.activeViewerBlobUrl);
      state.activeViewerBlobUrl = null;
    }
  }

  async function openDocumentViewer(doc, canDownload) {
    clearViewerBlob();
    state.activeViewerDoc = doc;

    $("viewer-title").textContent = doc.title;
    $("viewer-meta").textContent = `${doc.original_filename} • ${doc.mime_type} • ${formatBytes(doc.size_bytes)}`;
    $("viewer-download-btn").classList.toggle("hidden", !canDownload);
    $("viewer-body").textContent = "";
    $("viewer-body").appendChild(el("p", "muted", "Verifying authorization and loading file from PostgreSQL..."));
    $("viewer-modal").classList.remove("hidden");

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
      const body = $("viewer-body");
      body.textContent = "";

      if (
        contentType.startsWith("text/") ||
        contentType === "application/json"
      ) {
        const text = await res.text();
        body.appendChild(el("pre", "viewer-text", text));
      } else if (contentType.startsWith("image/")) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        state.activeViewerBlobUrl = url;
        const img = el("img", "viewer-img");
        img.src = url;
        img.alt = doc.title;
        body.appendChild(img);
      } else if (contentType === "application/pdf") {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        state.activeViewerBlobUrl = url;
        const frame = el("iframe", "viewer-frame");
        frame.src = url;
        frame.title = doc.title;
        body.appendChild(frame);
      } else {
        // Office formats (DOCX/XLSX) cannot render natively inline in browsers
        const notice = el("div", "empty-state");
        notice.appendChild(
          el(
            "p",
            "",
            `Inline browser preview is not available for ${contentType}. Server authorization succeeded and the VIEW event was logged.`
          )
        );
        notice.appendChild(
          el("p", "mono muted", `SHA-256: ${doc.sha256_checksum}`)
        );
        body.appendChild(notice);
      }
    } catch (err) {
      $("viewer-body").textContent = "";
      $("viewer-body").appendChild(el("div", "alert-error", err.message));
      showToast(err.message, "error");
      void loadShared();
    }
  }

  async function downloadDocument(doc) {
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

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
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
    }
  }

  /* ---- Share & Revoke Modal ---- */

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
    list.appendChild(el("p", "muted", "Loading active collaborators..."));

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
        const revokeBtn = el("button", "btn btn-danger btn-sm", "Revoke Immediately");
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

  /* ---- Document Audit Modal ---- */

  async function openDocumentAuditModal(doc) {
    $("doc-audit-title").textContent = `${doc.title} — ID: ${doc.id}`;
    $("doc-audit-body").textContent = "";
    $("doc-audit-body").appendChild(el("p", "muted", "Loading document audit trail..."));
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

  /* ---- Chain Verification ---- */

  async function verifyAuditChain() {
    const banner = $("chain-banner");
    banner.className = "chain-banner";
    banner.textContent = "Recomputing SHA-256 hash links across all audit_logs entries...";
    banner.classList.remove("hidden");

    try {
      const report = await apiJson("/api/audit/verify");
      if (report.valid) {
        banner.classList.add("chain-valid");
        banner.textContent = `VALID CHAIN • Verified ${report.totalEntries} append-only entries • Head SHA-256: ${report.headHash}`;
      } else {
        banner.classList.add("chain-invalid");
        banner.textContent = `TAMPER DETECTED at seq #${report.brokenAtSeq} (${report.reason}) across ${report.totalEntries} entries.`;
      }
    } catch (err) {
      banner.classList.add("chain-invalid");
      banner.textContent = `Verification failed: ${err.message}`;
    }
  }

  function closeAllModals() {
    clearViewerBlob();
    state.activeViewerDoc = null;
    state.activeShareDoc = null;
    $("viewer-modal").classList.add("hidden");
    $("share-modal").classList.add("hidden");
    $("doc-audit-modal").classList.add("hidden");
  }

  /* ---- Event Bindings ---- */

  $("tab-login").addEventListener("click", () => setAuthTab("login"));
  $("tab-signup").addEventListener("click", () => setAuthTab("signup"));

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("auth-error").classList.add("hidden");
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
      showToast(`Welcome back, ${data.user.name}`);
    } catch (err) {
      showAuthError(err.message);
    }
  });

  $("signup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("auth-error").classList.add("hidden");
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
      showToast(`Account created for ${data.user.email}`);
    } catch (err) {
      showAuthError(err.message);
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    try {
      await apiJson("/api/auth/logout", { method: "POST" });
    } catch (_) {
      // Clear local state regardless
    }
    state.user = null;
    closeAllModals();
    $("app-view").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
    showToast("Logged out securely");
  });

  $("nav-mine").addEventListener("click", () => setWorkspaceTab("mine"));
  $("nav-shared").addEventListener("click", () => setWorkspaceTab("shared"));
  $("nav-audit").addEventListener("click", () => setWorkspaceTab("audit"));

  $("refresh-shared-btn").addEventListener("click", () => void loadShared());
  $("refresh-audit-btn").addEventListener("click", () => void loadAudit());
  $("verify-chain-btn").addEventListener("click", () => void verifyAuditChain());

  $("upload-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fileInput = $("upload-file");
    const file = fileInput.files && fileInput.files[0];
    if (!file) {
      showToast("Please choose a file to upload.", "error");
      return;
    }

    const btn = $("upload-btn");
    btn.disabled = true;
    btn.textContent = "Uploading...";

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
      showToast(`Uploaded "${data.document.title}" privately`);
      await loadMine();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Upload Privately";
    }
  });

  $("mine-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const doc = state.mine.find((d) => d.id === btn.dataset.id);
    if (!doc) return;

    const action = btn.dataset.action;
    if (action === "view-mine") {
      await openDocumentViewer(doc, true);
    } else if (action === "download") {
      await downloadDocument(doc);
    } else if (action === "manage-share") {
      await openShareModal(doc);
    } else if (action === "doc-audit") {
      await openDocumentAuditModal(doc);
    } else if (action === "delete-doc") {
      const confirmed = window.confirm(
        `Delete "${doc.title}"? All active shares will be revoked immediately, while audit history remains preserved.`
      );
      if (!confirmed) return;
      try {
        await apiJson(`/api/documents/${encodeURIComponent(doc.id)}`, {
          method: "DELETE",
        });
        showToast(`Deleted "${doc.title}"`);
        await loadMine();
      } catch (err) {
        showToast(err.message, "error");
      }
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
      await downloadDocument(doc);
    }
  });

  $("share-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeShareDoc) return;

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
    }
  });

  $("share-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action='revoke-share']");
    if (!btn || !state.activeShareDoc) return;
    const userId = btn.dataset.userId;

    try {
      await apiJson(
        `/api/documents/${encodeURIComponent(state.activeShareDoc.id)}/shares/${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
      showToast("Access revoked immediately");
      await refreshShareList();
      await loadMine();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("viewer-download-btn").addEventListener("click", () => {
    if (state.activeViewerDoc) {
      void downloadDocument(state.activeViewerDoc);
    }
  });

  $("viewer-close-btn").addEventListener("click", closeAllModals);
  $("share-close-btn").addEventListener("click", closeAllModals);
  $("doc-audit-close-btn").addEventListener("click", closeAllModals);

  for (const modalId of ["viewer-modal", "share-modal", "doc-audit-modal"]) {
    $(modalId).addEventListener("click", (e) => {
      if (e.target === $(modalId)) closeAllModals();
    });
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllModals();
  });

  void bootstrapSession();
})();