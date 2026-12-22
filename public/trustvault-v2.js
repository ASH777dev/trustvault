(() => {
  "use strict";

  const toastRegion = document.getElementById("toast-region");
  const globalBadge = document.getElementById("global-integrity-badge");

  function showToast(message) {
    if (!toastRegion) return;
    const item = document.createElement("div");
    item.className = "toast mono";
    item.textContent = message;
    toastRegion.appendChild(item);

    requestAnimationFrame(() => item.classList.add("is-visible"));
    setTimeout(() => {
      item.classList.remove("is-visible");
      setTimeout(() => item.remove(), 220);
    }, 3000);
  }

  // Tactile click ripple via CSP-safe CSSOM custom properties
  document.addEventListener("pointerdown", (event) => {
    const btn = event.target.closest(".ripple-btn");
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    btn.style.setProperty("--rx", `${Math.round(event.clientX - rect.left)}px`);
    btn.style.setProperty("--ry", `${Math.round(event.clientY - rect.top)}px`);
    btn.classList.remove("is-rippling");
    void btn.offsetWidth;
    btn.classList.add("is-rippling");
  });

  // Proof Console Tabs
  const proofTabs = Array.from(document.querySelectorAll("[data-tab]"));
  const proofPanels = {
    viewer: document.getElementById("panel-viewer"),
    chain: document.getElementById("panel-chain"),
    upload: document.getElementById("panel-upload"),
  };

  function activateProofTab(key) {
    proofTabs.forEach((btn) => {
      const active = btn.dataset.tab === key;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    Object.entries(proofPanels).forEach(([panelKey, el]) => {
      if (!el) return;
      const active = panelKey === key;
      el.hidden = !active;
      el.classList.toggle("is-active", active);
    });
  }

  proofTabs.forEach((btn) => {
    btn.addEventListener("click", () => activateProofTab(btn.dataset.tab));
  });

  // Tab 1: Live Watermarked Viewer
  const personaSelect = document.getElementById("viewer-persona");
  const wmStamps = Array.from(document.querySelectorAll("[data-wm-stamp]"));
  const liveClock = document.getElementById("viewer-live-clock");

  function formatTimestamp() {
    return new Intl.DateTimeFormat("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "short",
    }).format(new Date());
  }

  function updateWatermark() {
    const stamp = formatTimestamp();
    const email = personaSelect ? personaSelect.value : "viewer@trustvault.local";
    if (liveClock) liveClock.textContent = stamp;
    wmStamps.forEach((el) => {
      el.textContent = `${email} // ${stamp}`;
    });
  }

  if (personaSelect) {
    personaSelect.addEventListener("change", () => {
      updateWatermark();
      showToast(`Watermark bound to ${personaSelect.value}`);
    });
  }

  updateWatermark();
  setInterval(updateWatermark, 1000);

  // Tab 2: Interactive SHA-256 Chain Verifier & Tamper Simulation
  const blocks = Array.from(document.querySelectorAll(".ledger-block"));
  const verifyBtn = document.getElementById("verify-chain-btn");
  const tamperBtn = document.getElementById("tamper-chain-btn");
  const verdictEl = document.getElementById("chain-verdict");
  const block1Hash = document.getElementById("block-1-hash");
  const jumpVerifyBtn = document.getElementById("jump-verify-btn");

  const VALID_HASH_1 = "curr: 8c31d4a09f22be61";
  const TAMPERED_HASH_1 = "curr: deadbeef0000bad1";
  let isTampered = false;

  function setBlockState(blockEl, state, label) {
    blockEl.dataset.state = state;
    const statusEl = blockEl.querySelector(".block-status");
    if (statusEl) statusEl.textContent = label;
  }

  function setGlobalBadge(valid) {
    if (!globalBadge) return;
    globalBadge.textContent = valid ? "CHAIN VERIFIED" : "TAMPER DETECTED";
    globalBadge.classList.toggle("badge-ok", valid);
    globalBadge.classList.toggle("badge-danger", !valid);
  }

  function runVerificationSweep() {
    if (!verifyBtn) return;
    verifyBtn.classList.add("is-loading");
    verifyBtn.textContent = "Verifying...";

    blocks.forEach((b, idx) => {
      setTimeout(() => {
        setBlockState(b, "checking", "HASHING...");
      }, idx * 240);

      setTimeout(() => {
        if (isTampered && idx >= 1) {
          setBlockState(b, "tampered", idx === 1 ? "HASH MISMATCH" : "BROKEN LINK");
        } else {
          setBlockState(b, "verified", "VERIFIED");
        }

        if (idx === blocks.length - 1) {
          verifyBtn.classList.remove("is-loading");
          verifyBtn.textContent = "Verify Chain";
          setGlobalBadge(!isTampered);

          if (verdictEl) {
            verdictEl.dataset.tone = isTampered ? "danger" : "ok";
            verdictEl.textContent = isTampered
              ? "ALERT: Block #002 digest mismatch broke downstream link #003."
              : "All 3 audit blocks match expected SHA-256 digests.";
          }
          showToast(isTampered ? "Integrity check failed: tampered block caught" : "SHA-256 audit chain verified");
        }
      }, idx * 240 + 210);
    });
  }

  if (verifyBtn) {
    verifyBtn.addEventListener("click", runVerificationSweep);
  }

  if (tamperBtn) {
    tamperBtn.addEventListener("click", () => {
      isTampered = !isTampered;
      if (block1Hash) {
        block1Hash.textContent = isTampered ? TAMPERED_HASH_1 : VALID_HASH_1;
      }
      tamperBtn.textContent = isTampered ? "Restore Valid Block" : "Simulate Tamper";
      runVerificationSweep();
    });
  }

  if (jumpVerifyBtn) {
    jumpVerifyBtn.addEventListener("click", () => {
      activateProofTab("chain");
      runVerificationSweep();
    });
  }

  // Tab 3: Staged Seal & Upload Simulator
  const dropzone = document.getElementById("seal-dropzone");
  const fileInput = document.getElementById("seal-file-input");
  const pipeline = document.getElementById("seal-pipeline");
  const receiptEl = document.getElementById("seal-receipt");
  const sampleSealBtn = document.getElementById("sample-seal-btn");
  const stepItems = Array.from(document.querySelectorAll(".stage-steps li"));

  function runSealSimulation(filename) {
    if (!pipeline || !receiptEl) return;
    pipeline.dataset.stage = "0";
    stepItems.forEach((li) => li.classList.remove("is-done"));
    receiptEl.textContent = `Scanning ${filename}...`;

    const stages = [
      { stage: "1", msg: `Computed SHA-256 digest for ${filename}` },
      { stage: "2", msg: `Appended chained audit block for ${filename}` },
      { stage: "3", msg: `SEALED: ${filename} bound to watermarked vault policy.` },
    ];

    stages.forEach((item, index) => {
      setTimeout(() => {
        pipeline.dataset.stage = item.stage;
        if (stepItems[index]) stepItems[index].classList.add("is-done");
        receiptEl.textContent = item.msg;
        if (index === stages.length - 1) {
          showToast(`Sealed ${filename} into audit ledger`);
        }
      }, (index + 1) * 340);
    });
  }

  if (dropzone && fileInput) {
    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    });

    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("is-dragover");
    });

    dropzone.addEventListener("dragleave", () => {
      dropzone.classList.remove("is-dragover");
    });

    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
      const file = e.dataTransfer && e.dataTransfer.files[0];
      if (file) runSealSimulation(file.name);
    });

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (file) runSealSimulation(file.name);
      fileInput.value = "";
    });
  }

  if (sampleSealBtn) {
    sampleSealBtn.addEventListener("click", () => runSealSimulation("Contract_NDA.pdf"));
  }

  // Modal Controls (Login & Workspace Preview)
  const modal = document.getElementById("vault-modal");
  const closeModalBtn = document.getElementById("close-modal-btn");
  const modalTabs = Array.from(document.querySelectorAll("[data-modal-tab]"));
  const loginPanel = document.getElementById("modal-login-panel");
  const workspacePanel = document.getElementById("modal-workspace-panel");
  const loginFeedback = document.getElementById("login-feedback");
  const loginSubmitBtn = document.getElementById("login-submit-btn");

  function switchModalTab(tabKey) {
    modalTabs.forEach((btn) => {
      const active = btn.dataset.modalTab === tabKey;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    if (loginPanel) loginPanel.hidden = tabKey !== "login";
    if (workspacePanel) workspacePanel.hidden = tabKey !== "workspace";
  }

  function openModal(initialTab) {
    if (!modal) return;
    switchModalTab(initialTab || "login");
    modal.hidden = false;
    if (closeModalBtn) closeModalBtn.focus();
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
  }

  document.querySelectorAll("[data-open-modal]").forEach((trigger) => {
    trigger.addEventListener("click", () => openModal(trigger.dataset.openModal));
  });

  modalTabs.forEach((btn) => {
    btn.addEventListener("click", () => switchModalTab(btn.dataset.modalTab));
  });

  if (closeModalBtn) closeModalBtn.addEventListener("click", closeModal);
  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && !modal.hidden) closeModal();
  });

  // Preview Login Validation (ready for live /api/auth binding in Milestone 2)
  if (loginPanel && loginFeedback && loginSubmitBtn) {
    loginPanel.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = document.getElementById("vault-email").value.trim();
      const password = document.getElementById("vault-password").value;

      if (!email || !email.includes("@")) {
        loginFeedback.classList.add("is-error");
        loginFeedback.textContent = "Enter a valid work email address.";
        return;
      }
      if (password.length < 8) {
        loginFeedback.classList.add("is-error");
        loginFeedback.textContent = "Passphrase must be at least 8 characters.";
        return;
      }

      loginFeedback.classList.remove("is-error");
      loginFeedback.textContent = "Verifying credentials...";
      loginSubmitBtn.classList.add("is-loading");

      setTimeout(() => {
        loginSubmitBtn.classList.remove("is-loading");
        loginFeedback.textContent = "Preview verified — switching to Workspace Preview.";
        switchModalTab("workspace");
        showToast(`Preview session active for ${email}`);
      }, 450);
    });
  }

  // Workspace Preview Revoke / Restore Toggle
  document.querySelectorAll(".toggle-revoke-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const row = btn.closest(".vault-doc-row");
      if (!row) return;
      const pill = row.querySelector(".doc-state-pill");
      const isRevoked = row.dataset.status === "revoked";
      const nextStatus = isRevoked ? "active" : "revoked";

      row.dataset.status = nextStatus;
      if (pill) {
        pill.textContent = nextStatus === "active" ? "ACTIVE" : "REVOKED";
        pill.classList.toggle("badge-ok", nextStatus === "active");
        pill.classList.toggle("badge-danger", nextStatus === "revoked");
      }

      btn.textContent = nextStatus === "active" ? "Revoke" : "Restore";
      btn.classList.toggle("btn-danger-outline", nextStatus === "active");
      btn.classList.toggle("btn-secondary", nextStatus === "revoked");
      showToast(`${row.dataset.docId} marked ${nextStatus.toUpperCase()}`);
    });
  });
})();