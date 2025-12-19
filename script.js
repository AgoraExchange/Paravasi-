/* =========================================================
   Paravíasi — script.js
   Intrusion Ops Console: XP · Levels · Missions · Vault · UI
   - Storyline missions to reach 100% “Main Game”
   - Endless procedural contracts after (and alongside) the main arc
   - Local-only persistence (localStorage)
   ========================================================= */

(() => {
  "use strict";

  /* -------------------------
     Helpers
  ------------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const nowISO = () => new Date().toISOString();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function safeJsonParse(str, fallback) {
    try { return JSON.parse(str); } catch { return fallback; }
  }

  function mulberry32(seed) {
    // deterministic PRNG for procedural missions
    let t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let x = Math.imul(t ^ (t >>> 15), 1 | t);
      x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashStringToSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function formatPct(n) {
    return `${Math.round(clamp(n, 0, 100))}%`;
  }

  /* -------------------------
     DOM
  ------------------------- */
  const bootScreen = $("#boot-screen");
  const bootFill = $("#boot-progress-fill");
  const bootLabel = $("#boot-status-label");
  const bootPercent = $("#boot-status-percent");
  const bootLog = $("#boot-log");

  const appShell = $("#app-shell");

  const operatorHandleEl = $("#operator-handle");
  const operatorRankEl = $("#operator-rank");
  const operatorLevelEl = $("#operator-level");
  const xpCurrentEl = $("#xp-current");
  const xpNextEl = $("#xp-next");
  const xpFillEl = $("#xp-fill");
  const signalIndicatorEl = $("#signal-indicator");

  const summaryCodenameEl = $("#summary-codename");
  const summaryMissionEl = $("#summary-mission");
  const summaryCompletedEl = $("#summary-completed");
  const threatTagEl = $("#operator-threat-tag");
  const flagIntegrityEl = $("#flag-integrity");
  const flagStealthEl = $("#flag-stealth");

  const missionGrid = $("#mission-grid");
  const missionFilter = $("#mission-filter");

  const terminalOutput = $("#terminal-output");
  const terminalForm = $("#terminal-form");
  const terminalInput = $("#terminal-input");

  const reconGrid = $("#recon-grid");
  const archiveList = $("#archive-list");

  const vaultGrid = $("#vault-grid");
  const vaultSummary = $("#vault-summary");
  const vaultFilter = $("#vault-filter");

  const btnReset = $("#btn-reset-progress");
  const btnExport = $("#btn-export-session");

  const brandTrapdoor = $("#brand-trapdoor");
  const backdoorView = $("#view-backdoor");
  const btnBackdoorMission = $("#btn-backdoor-mission");
  const backdoorMessage = $("#backdoor-message");

  const modalOverlay = $("#modal-overlay");
  const modalTitle = $("#modal-title");
  const modalBody = $("#modal-body");
  const modalFooter = $("#modal-footer");
  const modalClose = $("#modal-close");

  const tplOnboard = $("#tpl-modal-onboard");
  const tplMissionDetail = $("#tpl-mission-detail");

  /* -------------------------
     State (local persistence)
  ------------------------- */
  const STORAGE_KEY = "paraviasi_state_v3";

  const DEFAULT_STATE = {
    version: 3,
    createdAt: nowISO(),
    operatorId: null,
    codename: "GHOST-LITE",
    level: 1,
    xp: 0,
    completedMain: [],     // array of mission ids
    completedProc: [],     // array of proc mission ids
    currentMissionId: null,
    activeSince: null,
    onceRewards: {},       // map rewardId -> true
    secretMissionBound: false,
    backdoorUnlocked: false,
    vault: [],             // array of items
    archive: [],           // {kind,title,body,ts}
    settings: {
      difficulty: "standard",
      hints: true,
      motion: true,
      noise: true,
    },
    procPool: [],          // procedural mission objects
    procSerial: 0,
    lastDailySeed: null,
  };

  let state = loadState();
  let liveMetricsTimer = null;
  let feedTimer = null;

  function loadState() {
    const raw = localStorage.getItem(STORAGE_KEY);
    const s = raw ? safeJsonParse(raw, null) : null;
    if (!s || typeof s !== "object") return structuredClone(DEFAULT_STATE);

    // migrate minimal fields if needed
    const merged = { ...structuredClone(DEFAULT_STATE), ...s };
    merged.settings = { ...DEFAULT_STATE.settings, ...(s.settings || {}) };
    merged.onceRewards = { ...(s.onceRewards || {}) };
    merged.archive = Array.isArray(s.archive) ? s.archive : [];
    merged.vault = Array.isArray(s.vault) ? s.vault : [];
    merged.completedMain = Array.isArray(s.completedMain) ? s.completedMain : (Array.isArray(s.completedMissions) ? s.completedMissions : []);
    merged.completedProc = Array.isArray(s.completedProc) ? s.completedProc : [];
    merged.procPool = Array.isArray(s.procPool) ? s.procPool : [];
    merged.procSerial = Number.isFinite(s.procSerial) ? s.procSerial : 0;

    if (!merged.operatorId) merged.operatorId = makeOperatorId();
    return merged;
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function wipeState() {
    localStorage.removeItem(STORAGE_KEY);
    state = structuredClone(DEFAULT_STATE);
    state.operatorId = makeOperatorId();
    saveState();
  }

  function makeOperatorId() {
    const base = Math.floor(Math.random() * 9000) + 1000;
    return `OP-${base}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`;
  }

  /* -------------------------
     XP / Level
  ------------------------- */
  function xpNeededForLevel(level) {
    // smooth curve but not insane
    return Math.floor(90 + Math.pow(level, 1.35) * 55);
  }

  function rankForLevel(level) {
    if (level < 3) return "INITIATE";
    if (level < 6) return "RUNNER";
    if (level < 10) return "OPERATOR";
    if (level < 15) return "SPECTER";
    if (level < 22) return "GHOST";
    if (level < 30) return "WRAITH";
    return "MYTHIC";
  }

  function grantXp(amount, reason = "Contract") {
    const amt = Math.max(0, Math.floor(amount));
    if (!amt) return;

    state.xp += amt;

    // level up loop
    while (state.xp >= xpNeededForLevel(state.level)) {
      state.xp -= xpNeededForLevel(state.level);
      state.level += 1;
      pushFeedEntry("LEVEL", `Rank elevated to LVL ${state.level} (${rankForLevel(state.level)}).`);
      showToast("Rank Up", `LVL ${state.level} unlocked. New contracts available.`, "success");
      // small vault drip on level up
      maybeDropLoot({ source: "levelup" });
    }

    updateHeader();
    saveState();
    showToast("XP Awarded", `+${amt} XP — ${reason}`, "info");
  }

  function rewardOnce(rewardId, xp, reason) {
    if (state.onceRewards[rewardId]) return;
    state.onceRewards[rewardId] = true;
    grantXp(xp, reason);
  }

  /* -------------------------
     Missions
     - main arc (finite): reach 100% completion
     - procedural (endless): always available; replaces itself when completed
  ------------------------- */
  const MAIN_ARC = [
    {
      id: "M-BOOT",
      tier: "Tier I",
      unlockLevel: 1,
      xp: 25,
      eta: "~3 min",
      title: "Handshake Intrusion",
      desc: "Establish an entry handshake, confirm an access vector, and exit clean.",
      objectives: [
        "Confirm target fingerprint",
        "Acquire session token",
        "Exit without triggering trace spike",
      ],
      lootBias: "common",
    },
    {
      id: "M-TRACE",
      tier: "Tier I",
      unlockLevel: 2,
      xp: 35,
      eta: "~4 min",
      title: "Trace Evasion Loop",
      desc: "Detect trace patterns and reduce exposure while maintaining throughput.",
      objectives: [
        "Identify trace cadence",
        "Rotate route layer",
        "Stabilize Ops Heat < 60%",
      ],
      lootBias: "uncommon",
    },
    {
      id: "M-PACKET",
      tier: "Tier II",
      unlockLevel: 3,
      xp: 45,
      eta: "~5 min",
      title: "Packet Shaping",
      desc: "Tune signal noise and shape traffic to match expected baselines.",
      objectives: [
        "Match baseline jitter",
        "Blend signature profile",
        "Extract 1 encrypted artifact",
      ],
      lootBias: "uncommon",
    },
    {
      id: "M-LOCKPICK",
      tier: "Tier II",
      unlockLevel: 4,
      xp: 60,
      eta: "~6 min",
      title: "Lockpick Protocol",
      desc: "Break a hardened gate using timing windows and calibrated retries.",
      objectives: [
        "Find timing window",
        "Complete 3 clean attempts",
        "Avoid hard lockout",
      ],
      lootBias: "rare",
    },
    {
      id: "M-SHADOW",
      tier: "Tier III",
      unlockLevel: 6,
      xp: 85,
      eta: "~8 min",
      title: "Shadow Route",
      desc: "Route through a shadow channel and bind a persistent operator signature.",
      objectives: [
        "Bind signature seed",
        "Maintain trace risk < 50%",
        "Deliver intel snapshot",
      ],
      lootBias: "rare",
    },
    {
      id: "M-VAULT",
      tier: "Tier III",
      unlockLevel: 8,
      xp: 110,
      eta: "~10 min",
      title: "Vault Acquisition",
      desc: "Secure a sealed artifact and log it into your Operator Vault.",
      objectives: [
        "Acquire sealed artifact",
        "Verify integrity hash",
        "Store in vault",
      ],
      lootBias: "legendary",
    },
  ];

  function mainProgressPct() {
    const done = state.completedMain.length;
    return (done / MAIN_ARC.length) * 100;
  }

  function isMainMission(id) {
    return MAIN_ARC.some((m) => m.id === id);
  }

  function nextMainMission() {
    for (const m of MAIN_ARC) {
      if (!state.completedMain.includes(m.id)) return m;
    }
    return null;
  }

  /* ----- Procedural mission generator ----- */
  const PROC_TEMPLATES = [
    {
      kind: "Recon",
      titles: [
        "Cell Tower Sweep",
        "Passive Fingerprint",
        "Signal Triangulation",
        "Neighbor Cache Probe",
      ],
      verbs: ["sweep", "probe", "map", "enumerate", "profile"],
      objectives: [
        "Collect 3 fingerprints",
        "Tag 1 anomaly",
        "Extract 1 artifact fragment",
      ],
    },
    {
      kind: "Access",
      titles: [
        "Credential Drift",
        "Session Handoff",
        "Token Weave",
        "Gateway Slip",
      ],
      verbs: ["acquire", "forge", "rotate", "replay", "hand off"],
      objectives: [
        "Acquire access token",
        "Rotate route layer",
        "Exit clean",
      ],
    },
    {
      kind: "Stealth",
      titles: [
        "Heat Sink",
        "Trace Null",
        "Ghost Frame",
        "Silent Burst",
      ],
      verbs: ["dampen", "mask", "blend", "null", "stabilize"],
      objectives: [
        "Keep Ops Heat < 70%",
        "Keep Trace Risk < 60%",
        "Complete without hard spike",
      ],
    },
    {
      kind: "Crypto",
      titles: [
        "Cipher Relay",
        "Key Split",
        "Nonce Harvest",
        "Hash Audit",
      ],
      verbs: ["audit", "split", "harvest", "relay", "verify"],
      objectives: [
        "Recover key fragment",
        "Verify hash integrity",
        "Store proof in vault",
      ],
    },
  ];

  function procDifficultyScalar() {
    const d = state.settings.difficulty;
    if (d === "story") return 0.85;
    if (d === "hard") return 1.15;
    return 1.0;
  }

  function generateProcMission(seedStr) {
    const seed = hashStringToSeed(`${seedStr}|${state.operatorId}|${state.procSerial}`);
    const rnd = mulberry32(seed);

    const tpl = PROC_TEMPLATES[Math.floor(rnd() * PROC_TEMPLATES.length)];
    const title = tpl.titles[Math.floor(rnd() * tpl.titles.length)];

    const level = state.level;
    const tier =
      level < 4 ? "Tier I" : level < 8 ? "Tier II" : level < 15 ? "Tier III" : "Tier IV";

    const baseXp = 18 + level * 6;
    const xp = Math.floor(baseXp * procDifficultyScalar() * (0.85 + rnd() * 0.35));

    const etaMin = Math.max(2, Math.floor(2 + rnd() * 4 + level / 8));
    const eta = `~${etaMin} min`;

    const unlockLevel = Math.max(1, level - (rnd() < 0.2 ? 1 : 0)); // mostly available immediately

    const verb = tpl.verbs[Math.floor(rnd() * tpl.verbs.length)];
    const desc = `${verb[0].toUpperCase()}${verb.slice(1)} the target surface and return with proof-of-work.`;

    // objectives: choose 3, but scale complexity lightly with level
    const objPool = [...tpl.objectives];
    if (level >= 8) objPool.push("Trigger 1 decoy response");
    if (level >= 12) objPool.push("Acquire a second artifact fragment");
    if (level >= 18) objPool.push("Stabilize signal under interference");

    const objectives = [];
    while (objectives.length < 3 && objPool.length) {
      objectives.push(objPool.splice(Math.floor(rnd() * objPool.length), 1)[0]);
    }

    // rarity bias by level
    const bias =
      level < 4 ? "common" :
      level < 8 ? "uncommon" :
      level < 15 ? "rare" :
      level < 22 ? "legendary" : "mythic";

    state.procSerial += 1;

    const id = `P-${Date.now().toString(36).toUpperCase()}-${state.procSerial.toString(36).toUpperCase()}`;

    return {
      id,
      proc: true,
      tier,
      unlockLevel,
      xp,
      eta,
      kind: tpl.kind,
      title,
      desc,
      objectives,
      lootBias: bias,
      createdAt: nowISO(),
    };
  }

  function ensureProcPool() {
    // Keep a stable pool visible to the user
    const TARGET = 10;
    const seedStr = dailySeedString();

    // if day changed, rotate in 2 new "daily" contracts
    const seed = hashStringToSeed(seedStr);
    if (state.lastDailySeed !== seed) {
      state.lastDailySeed = seed;
      // nudge pool: add 2 new missions at top
      const m1 = generateProcMission(`${seedStr}|DAILY-A`);
      const m2 = generateProcMission(`${seedStr}|DAILY-B`);
      state.procPool.unshift(m2);
      state.procPool.unshift(m1);
      state.procPool = state.procPool.slice(0, TARGET);
    }

    while (state.procPool.length < TARGET) {
      state.procPool.push(generateProcMission(`${seedStr}|FILL`));
    }

    // drop any proc missions that were completed long ago to keep it fresh
    state.procPool = state.procPool.filter((m) => !state.completedProc.includes(m.id));
    while (state.procPool.length < TARGET) {
      state.procPool.push(generateProcMission(`${seedStr}|REFILL`));
    }

    saveState();
  }

  function dailySeedString() {
    const d = new Date();
    // local day
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    return `DAY:${key}`;
  }

  /* -------------------------
     Vault / Loot
  ------------------------- */
  const RARITY = ["common", "uncommon", "rare", "legendary", "mythic"];
  const RARITY_LABEL = {
    common: "Common",
    uncommon: "Uncommon",
    rare: "Rare",
    legendary: "Legendary",
    mythic: "Mythic",
  };

  const LOOT_TABLE = {
    common: [
      { name: "Packet Shard", kind: "Artifact" },
      { name: "Trace Residue", kind: "Signature" },
      { name: "Node Stub", kind: "Intel" },
      { name: "Route Coupon", kind: "Token" },
    ],
    uncommon: [
      { name: "Session Glyph", kind: "Artifact" },
      { name: "Cipher Tag", kind: "Signature" },
      { name: "Handshake Key", kind: "Token" },
      { name: "Proxy Map", kind: "Intel" },
    ],
    rare: [
      { name: "Ghost Token", kind: "Token" },
      { name: "Encrypted Relic", kind: "Artifact" },
      { name: "Stealth Seal", kind: "Signature" },
      { name: "Vector Atlas", kind: "Intel" },
    ],
    legendary: [
      { name: "Black-ICE Fragment", kind: "Artifact" },
      { name: "Wraith Signature", kind: "Signature" },
      { name: "Persistent Keyring", kind: "Token" },
    ],
    mythic: [
      { name: "Oni Root Sigil", kind: "Artifact" },
      { name: "Cerberus Hash", kind: "Signature" },
      { name: "Agora Master Token", kind: "Token" },
    ],
  };

  function rollRarity(bias = "common") {
    // weights depend on bias (and operator level)
    const lvl = state.level;
    const base = {
      common: 0.62,
      uncommon: 0.24,
      rare: 0.10,
      legendary: 0.035,
      mythic: 0.005,
    };

    // level tweaks
    const boost = clamp((lvl - 1) / 30, 0, 0.25);
    base.rare += boost * 0.45;
    base.legendary += boost * 0.25;
    base.mythic += boost * 0.08;
    base.common -= boost * 0.55;
    base.uncommon -= boost * 0.23;

    // bias tweaks
    const biasIdx = RARITY.indexOf(bias);
    const biasBoost = clamp(biasIdx / 10, 0, 0.25);
    base.rare += biasBoost * 0.30;
    base.legendary += biasBoost * 0.20;
    base.mythic += biasBoost * 0.06;
    base.common -= biasBoost * 0.35;
    base.uncommon -= biasBoost * 0.21;

    // normalize
    const sum = Object.values(base).reduce((a, b) => a + b, 0);
    const weights = {};
    for (const k of Object.keys(base)) weights[k] = base[k] / sum;

    const r = Math.random();
    let acc = 0;
    for (const k of ["common","uncommon","rare","legendary","mythic"]) {
      acc += weights[k];
      if (r <= acc) return k;
    }
    return "common";
  }

  function maybeDropLoot({ bias = "common", source = "mission" } = {}) {
    // chance scales with difficulty and source
    const d = state.settings.difficulty;
    const baseChance =
      source === "levelup" ? 0.65 :
      source === "mission" ? 0.55 :
      0.35;

    const diffScalar = d === "hard" ? 0.72 : d === "story" ? 0.58 : 0.65;
    const chance = clamp(baseChance * diffScalar, 0.12, 0.78);

    if (Math.random() > chance) return;

    const rarity = rollRarity(bias);
    const items = LOOT_TABLE[rarity] || LOOT_TABLE.common;
    const pick = items[Math.floor(Math.random() * items.length)];

    const item = {
      id: `L-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(16).slice(2,6).toUpperCase()}`,
      name: pick.name,
      kind: pick.kind,
      rarity,
      acquiredAt: nowISO(),
      source,
    };

    state.vault.unshift(item);
    state.vault = state.vault.slice(0, 250); // cap
    saveState();

    pushFeedEntry("DROP", `${RARITY_LABEL[rarity].toUpperCase()} loot acquired: ${item.name}.`);
    showToast("Loot Acquired", `${RARITY_LABEL[rarity]} — ${item.name}`, rarity === "mythic" ? "success" : "info");
    renderVault();
  }
  function addSpecificVaultItem({ name, rarity = "common", tag = "Drop", desc = "", source = "claim" }) {
    const r = String(rarity || "common").toLowerCase();
    const item = {
      id: `L-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      name: String(name || "Unknown"),
      rarity: r,
      tag,
      desc,
      acquiredAt: nowISO(),
      source,
    };

    state.vault.unshift(item);
    state.vault = state.vault.slice(0, 250);
    saveState();

    pushFeedEntry("DROP", `${RARITY_LABEL[r]?.toUpperCase() || r.toUpperCase()} loot acquired: ${item.name}.`);
  }


  /* -------------------------
     UI: Modal
  ------------------------- */
  function openModal(title, bodyNodeOrFrag, buttons = []) {
    if (!modalOverlay) return;

    modalTitle.textContent = title;
    modalBody.innerHTML = "";
    modalFooter.innerHTML = "";

    if (bodyNodeOrFrag) modalBody.appendChild(bodyNodeOrFrag);

    buttons.forEach((b) => {
      const btn = document.createElement("button");
      btn.className = `btn ${b.variant === "primary" ? "btn-primary" : "btn-ghost"}`;
      btn.type = "button";
      btn.textContent = b.label;
      btn.addEventListener("click", b.onClick);
      modalFooter.appendChild(btn);
    });

    modalOverlay.classList.remove("hidden");
    modalOverlay.setAttribute("aria-hidden", "false");
  }

  function closeModal() {
    if (!modalOverlay) return;
    modalOverlay.classList.add("hidden");
    modalOverlay.setAttribute("aria-hidden", "true");
  }

  function openOnboardModal() {
    if (!tplOnboard) return;

    const frag = tplOnboard.content.cloneNode(true);

    openModal(
      "Initialize Operator Session",
      frag,
      [
        { label: "Abort", variant: "ghost", onClick: () => closeModal() },
        {
          label: "Initialize",
          variant: "primary",
          onClick: () => {
            beginFirstIntrusion();
            closeModal();
          },
        },
      ]
    );
  }

  /* -------------------------
     UI: Toasts / Feed / Archive
  ------------------------- */
  function showToast(title, msg, type = "info") {
    const container = $("#toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <div class="toast-title">${escapeHtml(title)}</div>
      <div class="toast-msg">${escapeHtml(msg)}</div>
    `;
    container.appendChild(toast);

    setTimeout(() => toast.classList.add("toast-show"), 10);
    setTimeout(() => {
      toast.classList.remove("toast-show");
      setTimeout(() => toast.remove(), 220);
    }, 2600);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>'"]/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    }[c]));
  }

  function pushFeedEntry(kind, message) {
    const feed = $("#feed-list");
    if (!feed) return;

    const row = document.createElement("div");
    row.className = "feed-row";
    row.innerHTML = `
      <span class="feed-kind">${escapeHtml(kind)}</span>
      <span class="feed-msg">${escapeHtml(message)}</span>
      <span class="feed-ts">${new Date().toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}</span>
    `;
    feed.prepend(row);

    // cap list
    while (feed.children.length > 18) feed.removeChild(feed.lastChild);
  }

  function addArchiveEntry(kind, title, body) {
    state.archive.unshift({ kind, title, body, ts: nowISO() });
    state.archive = state.archive.slice(0, 120);
    saveState();
    renderArchive();
  }

  /* -------------------------
     Navigation / Views
  ------------------------- */
  function activateView(viewId) {
    $$(".app-view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById(viewId);
    if (target) target.classList.add("active");

    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.target === viewId));
    $$(".thumb-item").forEach((b) => b.classList.toggle("active", b.dataset.target === viewId));

    // XP drip for exploring views (once per view)
    rewardOnce(`view_${viewId}`, 4, `Exploration: ${viewId.replace("view-","")}`);
  }

  /* -------------------------
     Terminal
  ------------------------- */
  function terminalPrint(line, tone = "normal") {
    if (!terminalOutput) return;
    const div = document.createElement("div");
    div.className = `term-line term-${tone}`;
    div.textContent = line;
    terminalOutput.appendChild(div);
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }

  function terminalHelp() {
    terminalPrint("Commands:", "hint");
    terminalPrint("  help            - show commands");
    terminalPrint("  status          - operator status");
    terminalPrint("  missions        - contract summary");
    terminalPrint("  vault           - vault summary");
    terminalPrint("  claim <code>    - claim a drop code");
    terminalPrint("                   example: claim stoner kit", "hint");
    terminalPrint("  backdoor        - attempt to open a hidden channel");
  }

  function terminalStatus() {
    terminalPrint(`OPERATOR: ${state.operatorId} // ${rankForLevel(state.level)} LVL ${state.level}`, "ok");
    terminalPrint(`XP: ${state.xp}/${xpNeededForLevel(state.level)} // Main: ${formatPct(mainProgressPct())}`, "hint");
    if (state.currentMissionId) terminalPrint(`ACTIVE: ${state.currentMissionId}`, "warn");
  }

  function terminalMissions() {
    const mainDone = state.completedMain.length;
    terminalPrint(`Main arc: ${mainDone}/${MAIN_ARC.length} complete (${formatPct(mainProgressPct())})`, "hint");
    terminalPrint(`Procedural: ${state.completedProc.length} cleared`, "hint");
    terminalPrint("Tip: open the Missions view for full board.", "normal");
  }

  function terminalVault() {
    const counts = tallyVault();
    terminalPrint(`Vault items: ${state.vault.length}`, "ok");
    terminalPrint(`Common ${counts.common} · Uncommon ${counts.uncommon} · Rare ${counts.rare} · Legendary ${counts.legendary} · Mythic ${counts.mythic}`, "hint");
  }

  function handleTerminalCommand(input) {
    const raw = input.trim();
    if (!raw) return;

    terminalPrint(`guest@paraviasi:~$ ${raw}`, "cmd");

    const [cmd, ...args] = raw.split(/\s+/);
    const lc = cmd.toLowerCase();

    if (lc === "help") return terminalHelp();
    if (lc === "status") return terminalStatus();
    if (lc === "missions") return terminalMissions();
    if (lc === "vault") return terminalVault();

    if (lc === "claim") {
      const code = args.join(" ").trim();
      return claimDropCode(code);
    }

    if (lc === "backdoor") {
      return attemptBackdoor("terminal");
    }

    // hidden mini-rewards: typing random stuff
    if (raw.length >= 10) rewardOnce(`term_${hashStringToSeed(raw)}`, 3, "Terminal activity");

    terminalPrint("Unrecognized. Type 'help'.", "warn");
  }

  function claimDropCode(code) {
    const raw = String(code || "").trim();
    if (!raw) {
      terminalPrint("Usage: claim <code>", "warn");
      terminalPrint("Example: claim stoner kit", "hint");
      return;
    }

    // Normalize: allow spaces, hyphens, underscores; case-insensitive
    const normalized = raw
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    // Seeded codes (expand anytime)
    const codes = {
      "agora": { xp: 40, loot: "rare" },
      "oni": { xp: 70, loot: "legendary" },
      "cerberus": { xp: 120, loot: "mythic" },

      // Fun kit codes
      "stoner kit": { xp: 35, kit: true },
    };

    const hit = codes[normalized];
    if (!hit) {
      terminalPrint("Invalid code.", "warn");
      return;
    }

    const claimKey = `claim_${normalized}`;
    if (state.onceRewards[claimKey]) {
      terminalPrint("Code already claimed.", "hint");
      return;
    }

    state.onceRewards[claimKey] = true;
    saveState();

    // Special kit handling
    if (hit.kit) {
      terminalPrint(`Code accepted: ${raw}`, "ok");
      grantXp(hit.xp, `Drop Code: ${raw}`);

      // Add two specific vault items (show-off collectible)
      addSpecificVaultItem({
        name: "Joint",
        rarity: "uncommon",
        tag: "Kit",
        desc: "Rolled tight. Smells like trouble.",
        source: `code:${normalized}`,
      });
      addSpecificVaultItem({
        name: "Lighter",
        rarity: "common",
        tag: "Kit",
        desc: "Simple. Reliable. Goes everywhere.",
        source: `code:${normalized}`,
      });

      terminalPrint("Kit delivered: Joint + Lighter", "ok");
      showToast("Claimed", "Stoner Kit delivered (+XP).", "success");
      renderVault();
      return;
    }

    // Default: XP + loot roll
    terminalPrint(`Code accepted: ${raw}`, "ok");
    grantXp(hit.xp, `Drop Code: ${raw}`);
    maybeDropLoot({ bias: hit.loot, source: "claim" });
  }

  /* -------------------------
     Recon grid
  ------------------------- */
  function renderRecon() {
    if (!reconGrid) return;
    reconGrid.innerHTML = "";

    const tiles = 18;
    for (let i = 0; i < tiles; i++) {
      const tile = document.createElement("button");
      tile.className = "recon-tile";
      tile.type = "button";

      const rnd = Math.random();
      const label = rnd < 0.18 ? "NODE" : rnd < 0.32 ? "CAM" : rnd < 0.46 ? "CACHE" : "SIG";
      tile.innerHTML = `
        <span class="recon-label">${label}</span>
        <span class="recon-sub">#${String(i + 1).padStart(2,"0")}</span>
      `;

      tile.addEventListener("click", () => {
        rewardOnce(`recon_${i}`, 5, `Recon interaction: tile ${i+1}`);
        pushFeedEntry("RECON", `Tile ${i+1} interrogated.`);
        spikeMetrics(0.6);
      });

      reconGrid.appendChild(tile);
    }
  }

  /* -------------------------
     Missions UI
  ------------------------- */
  function missionState(m) {
    const completed = isMainMission(m.id) ? state.completedMain.includes(m.id) : state.completedProc.includes(m.id);
    if (completed) return "completed";
    if (state.currentMissionId === m.id) return "active";
    if (state.level >= (m.unlockLevel || 1)) return "available";
    return "locked";
  }

  function tierClass(tier) {
    const t = tier.toLowerCase();
    if (t.includes("i") && !t.includes("ii") && !t.includes("iii") && !t.includes("iv")) return "mission-tag-easy";
    if (t.includes("ii")) return "mission-tag-mid";
    if (t.includes("iii")) return "mission-tag-hard";
    return "mission-tag-hard";
  }

  function renderMissionBoard() {
    if (!missionGrid) return;

    ensureProcPool();

    const filter = missionFilter ? missionFilter.value : "all";
    missionGrid.innerHTML = "";

    const main = MAIN_ARC.map((m) => ({...m, proc:false, kind:"Main Arc"}));
    const proc = state.procPool.map((m) => ({...m, proc:true}));

    // show main arc first, then proc
    const list = [...main, ...proc];

    const visible = list.filter((m) => {
      const st = missionState(m);
      if (filter === "all") return st !== "hidden";
      return st === filter;
    });

    if (!visible.length) {
      const empty = document.createElement("div");
      empty.className = "panel";
      empty.innerHTML = `
        <header class="panel-header"><h3 class="panel-title">No contracts</h3></header>
        <div class="panel-body">
          <p class="muted">Try raising your level, switching the filter, or generating recon activity.</p>
        </div>
      `;
      missionGrid.appendChild(empty);
      return;
    }

    visible.forEach((m) => {
      const st = missionState(m);

      const card = document.createElement("article");
      card.className = "mission-card";
      card.dataset.missionId = m.id;
      card.dataset.missionState = st;

      const req = st === "locked" ? `Requires LVL ${m.unlockLevel}` :
                  st === "completed" ? "Cleared" :
                  st === "active" ? "In progress" :
                  "Ready";

      const xpText = `+${m.xp} XP`;
      const durText = m.eta || "~5 min";
      const tag = m.tier || "Tier I";

      card.innerHTML = `
        <header class="mission-header">
          <span class="mission-tag ${tierClass(tag)}">${escapeHtml(tag)}</span>
          <h3 class="mission-title">${escapeHtml(m.title)}</h3>
        </header>
        <p class="mission-desc">${escapeHtml(m.desc)}</p>
        <div class="mission-meta">
          <span class="mission-xp">${escapeHtml(xpText)}</span>
          <span class="mission-duration">${escapeHtml(durText)}</span>
        </div>
        <footer class="mission-footer">
          <div class="mission-actions"></div>
          <span class="mission-requirement">${escapeHtml(req)}</span>
        </footer>
      `;

      const actions = $(".mission-actions", card);

      if (st === "available") {
        const startBtn = document.createElement("button");
        startBtn.className = "btn btn-primary";
        startBtn.textContent = "Initiate";
        startBtn.type = "button";
        startBtn.addEventListener("click", () => startMission(m.id));

        const detailBtn = document.createElement("button");
        detailBtn.className = "btn btn-ghost";
        detailBtn.textContent = "Details";
        detailBtn.type = "button";
        detailBtn.addEventListener("click", () => openMissionDetail(m.id));

        actions.appendChild(startBtn);
        actions.appendChild(detailBtn);
      } else if (st === "active") {
        const completeBtn = document.createElement("button");
        completeBtn.className = "btn btn-primary";
        completeBtn.textContent = "Complete";
        completeBtn.type = "button";
        completeBtn.addEventListener("click", () => completeMission(m.id));

        const abortBtn = document.createElement("button");
        abortBtn.className = "btn btn-ghost";
        abortBtn.textContent = "Abort";
        abortBtn.type = "button";
        abortBtn.addEventListener("click", () => abortMission(m.id));

        actions.appendChild(completeBtn);
        actions.appendChild(abortBtn);
      } else if (st === "completed") {
        const replayBtn = document.createElement("button");
        replayBtn.className = "btn btn-primary";
        replayBtn.textContent = "Replay";
        replayBtn.type = "button";
        replayBtn.addEventListener("click", () => startMission(m.id));

        const detailBtn = document.createElement("button");
        detailBtn.className = "btn btn-ghost";
        detailBtn.textContent = "Details";
        detailBtn.type = "button";
        detailBtn.addEventListener("click", () => openMissionDetail(m.id));

        actions.appendChild(replayBtn);
        actions.appendChild(detailBtn);
      } else {
        const lockedBtn = document.createElement("button");
        lockedBtn.className = "btn btn-ghost btn-disabled";
        lockedBtn.textContent = "Locked";
        lockedBtn.type = "button";
        lockedBtn.disabled = true;

        const detailBtn = document.createElement("button");
        detailBtn.className = "btn btn-ghost";
        detailBtn.textContent = "Details";
        detailBtn.type = "button";
        detailBtn.addEventListener("click", () => openMissionDetail(m.id));

        actions.appendChild(lockedBtn);
        actions.appendChild(detailBtn);
      }

      missionGrid.appendChild(card);
    });
  }

  function openMissionDetail(missionId) {
    const m = MAIN_ARC.find(x => x.id === missionId) || state.procPool.find(x => x.id === missionId);
    if (!m || !tplMissionDetail) return;

    rewardOnce(`brief_${missionId}`, 6, `Briefing reviewed: ${m.title}`);

    const frag = tplMissionDetail.content.cloneNode(true);
    const tagEl = frag.querySelector(".mission-detail-tag");
    const titleEl = frag.querySelector(".mission-detail-title");
    const bodyEl = frag.querySelector(".mission-detail-body");
    const objectivesEl = frag.querySelector("#mission-detail-objectives");

    if (tagEl) tagEl.textContent = m.tier || "Tier";
    if (titleEl) titleEl.textContent = m.title;
    if (bodyEl) bodyEl.textContent = m.desc;
    if (objectivesEl) {
      m.objectives.forEach((obj) => {
        const li = document.createElement("li");
        li.textContent = obj;
        objectivesEl.appendChild(li);
      });
    }

    openModal(
      `Mission Brief — ${m.title}`,
      frag,
      [
        { label: "Close", variant: "ghost", onClick: () => closeModal() },
        {
          label: "Initiate",
          variant: "primary",
          onClick: () => {
            startMission(missionId);
            closeModal();
          },
        },
      ]
    );
  }

  function startMission(missionId) {
    const m = MAIN_ARC.find(x => x.id === missionId) || state.procPool.find(x => x.id === missionId);
    if (!m) return;

    if (state.level < (m.unlockLevel || 1)) {
      showToast("Mission Locked", "Raise your level to unlock this contract.", "error");
      return;
    }

    state.currentMissionId = missionId;
    state.activeSince = nowISO();
    saveState();

    summaryMissionEl.textContent = m.title;
    pushFeedEntry("MISSION", `Contract live: «${m.title}».`);
    spikeMetrics(0.9);
    renderMissionBoard();

    // open a crisp briefing
    const wrapper = document.createElement("div");
    wrapper.className = "modal-body-inner";
    wrapper.innerHTML = `
      <p><strong>${escapeHtml(m.title)}</strong> is live.</p>
      <p>${escapeHtml(m.desc)}</p>
      <p class="muted">Complete objectives, then mark the contract as complete.</p>
    `;

    openModal(
      "Contract Active",
      wrapper,
      [
        { label: "Close", variant: "ghost", onClick: () => closeModal() },
        {
          label: "Mark Complete",
          variant: "primary",
          onClick: () => { completeMission(missionId); closeModal(); },
        },
      ]
    );

    // reward for first ever mission start
    rewardOnce("first_start", 10, "First contract initiated");
  }

  function abortMission(missionId) {
    if (state.currentMissionId !== missionId) return;
    state.currentMissionId = null;
    state.activeSince = null;
    saveState();
    summaryMissionEl.textContent = "None assigned";
    pushFeedEntry("MISSION", `Contract aborted: ${missionId}.`);
    showToast("Contract Aborted", "Operator withdrew from contract.", "error");
    renderMissionBoard();
  }

  function completeMission(missionId) {
    const m = MAIN_ARC.find(x => x.id === missionId) || state.procPool.find(x => x.id === missionId);
    if (!m) return;

    // mark completion
    if (isMainMission(missionId)) {
      if (!state.completedMain.includes(missionId)) state.completedMain.push(missionId);
    } else {
      if (!state.completedProc.includes(missionId)) state.completedProc.push(missionId);
      // replace this proc mission with a new one to keep board fresh
      state.procPool = state.procPool.filter(x => x.id !== missionId);
      state.procPool.push(generateProcMission(`${dailySeedString()}|REPLACE`));
    }

    // clear active
    if (state.currentMissionId === missionId) {
      state.currentMissionId = null;
      state.activeSince = null;
      summaryMissionEl.textContent = "None assigned";
    }

    saveState();

    // payout
    grantXp(m.xp, m.title);
    maybeDropLoot({ bias: m.lootBias || "common", source: "mission" });

    pushFeedEntry("MISSION", `Contract cleared: «${m.title}».`);
    addArchiveEntry(
      "CONTRACT CLEARED",
      m.title,
      `Cleared at LVL ${state.level}. Main progress: ${formatPct(mainProgressPct())}.`
    );

    // unlock next main mission nudge
    const next = nextMainMission();
    if (next && state.level >= next.unlockLevel && !state.completedMain.includes(next.id)) {
      showToast("New Contract", `Main arc updated: ${next.title}`, "success");
    }

    // if main game complete: enable “infinite mode” badge
    if (mainProgressPct() >= 100) {
      rewardOnce("main_complete_bonus", 200, "Main Game: 100% completion");
      pushFeedEntry("SYSTEM", "Main arc completed. Endless contracts now prioritized.");
      addArchiveEntry("MAIN ARC", "100% COMPLETE", "You cleared the main arc. Procedural contracts will continue generating indefinitely.");
    }

    updateSummary();
    renderMissionBoard();
  }

  function beginFirstIntrusion() {
    // If already started before, just jump to missions
    const next = nextMainMission();
    const pick = next && state.level >= next.unlockLevel ? next : MAIN_ARC[0];

    activateView("view-missions");
    startMission(pick.id);
  }

  /* -------------------------
     Summary + Header
  ------------------------- */
  function updateHeader() {
    if (operatorHandleEl) operatorHandleEl.textContent = state.operatorId || "GUEST-00";
    if (operatorRankEl) operatorRankEl.textContent = rankForLevel(state.level);
    if (operatorLevelEl) operatorLevelEl.textContent = String(state.level);

    const nextXp = xpNeededForLevel(state.level);
    if (xpCurrentEl) xpCurrentEl.textContent = String(state.xp);
    if (xpNextEl) xpNextEl.textContent = String(nextXp);

    const pct = (state.xp / nextXp) * 100;
    if (xpFillEl) xpFillEl.style.width = `${clamp(pct, 0, 100)}%`;

    // "signal" garnish
    if (signalIndicatorEl) {
      const hot = Number($("#metric-heat")?.textContent?.replace("%","")) || 0;
      const secure = hot < 75;
      signalIndicatorEl.classList.toggle("signal-warn", !secure);
      $(".signal-text", signalIndicatorEl)?.replaceChildren(document.createTextNode(secure ? "LINK: SECURE" : "LINK: DEGRADED"));
    }

    // FX toggles
    const noise = $("#fx-noise");
    const grad = $("#fx-gradient");
    if (noise) noise.style.display = state.settings.noise ? "" : "none";
    if (grad) grad.style.display = "";
    document.documentElement.classList.toggle("reduced-motion", !state.settings.motion);
  }

  function updateSummary() {
    if (summaryCodenameEl) summaryCodenameEl.textContent = state.codename || "GHOST-LITE";

    const active = state.currentMissionId
      ? (MAIN_ARC.find(x=>x.id===state.currentMissionId)?.title || state.procPool.find(x=>x.id===state.currentMissionId)?.title || state.currentMissionId)
      : "None assigned";
    if (summaryMissionEl) summaryMissionEl.textContent = active;

    const totalCompleted = state.completedMain.length + state.completedProc.length;
    if (summaryCompletedEl) summaryCompletedEl.textContent = String(totalCompleted);

    // threat tag is flavor, tied to metrics and level
    const lvl = state.level;
    const clearance =
      lvl < 4 ? "LOW" :
      lvl < 10 ? "MED" :
      lvl < 18 ? "HIGH" : "BLACK";
    if (threatTagEl) threatTagEl.textContent = `Clearance: ${clearance}`;

    if (flagIntegrityEl) flagIntegrityEl.textContent = `SYSTEM INTEGRITY: ${lvl < 12 ? "STABLE" : "HARDENED"}`;
    if (flagStealthEl) flagStealthEl.textContent = `STEALTH RATING: ${lvl < 6 ? "UNKNOWN" : lvl < 14 ? "ACTIVE" : "ELITE"}`;
  }

  /* -------------------------
     Metrics + Feed cadence
  ------------------------- */
  function spikeMetrics(intensity = 0.7) {
    const heat = $("#metric-heat");
    const heatFill = $("#metric-heat-fill");
    const trace = $("#metric-trace");
    const traceFill = $("#metric-trace-fill");
    const sync = $("#metric-sync");
    const syncFill = $("#metric-sync-fill");

    const baseHeat = clamp(Math.floor((Math.random() * 35 + 15) * intensity), 0, 100);
    const baseTrace = clamp(Math.floor((Math.random() * 28 + 12) * intensity), 0, 100);
    const baseSync = clamp(100 - Math.floor((Math.random() * 25) * intensity), 55, 100);

    if (heat) heat.textContent = `${baseHeat}%`;
    if (trace) trace.textContent = `${baseTrace}%`;
    if (sync) sync.textContent = `${baseSync}%`;
    if (heatFill) heatFill.style.width = `${baseHeat}%`;
    if (traceFill) traceFill.style.width = `${baseTrace}%`;
    if (syncFill) syncFill.style.width = `${baseSync}%`;

    updateHeader();
  }

  function startLiveMetrics() {
    stopLiveMetrics();
    spikeMetrics(0.35);

    liveMetricsTimer = setInterval(() => {
      const active = !!state.currentMissionId;
      spikeMetrics(active ? 0.9 : 0.35);
    }, 3200);
  }

  function stopLiveMetrics() {
    if (liveMetricsTimer) clearInterval(liveMetricsTimer);
    liveMetricsTimer = null;
  }

  function startFeed() {
    const samples = [
      ["SIGNAL", "Beacon handshake acknowledged."],
      ["SIGNAL", "Noise floor normalized."],
      ["SYSTEM", "Operator cache warmed."],
      ["SYSTEM", "Route layer rotated."],
      ["RECON", "Passive scan returned 0 anomalies."],
      ["RECON", "Signature map updated."],
      ["NODE", "Edge relay stable."],
    ];

    if (feedTimer) clearInterval(feedTimer);
    feedTimer = setInterval(() => {
      const [k, m] = samples[Math.floor(Math.random() * samples.length)];
      pushFeedEntry(k, m);
    }, 4200);
  }

  /* -------------------------
     Archive + Vault render
  ------------------------- */
  function renderArchive() {
    if (!archiveList) return;
    archiveList.innerHTML = "";

    if (!state.archive.length) {
      const empty = document.createElement("div");
      empty.className = "panel";
      empty.innerHTML = `
        <header class="panel-header"><h3 class="panel-title">No entries</h3></header>
        <div class="panel-body"><p class="muted">Clear contracts to generate intel logs.</p></div>
      `;
      archiveList.appendChild(empty);
      return;
    }

    state.archive.slice(0, 30).forEach((e) => {
      const card = document.createElement("div");
      card.className = "archive-entry";
      const dt = new Date(e.ts);
      card.innerHTML = `
        <div class="archive-meta">
          <span class="archive-kind">${escapeHtml(e.kind)}</span>
          <span class="archive-ts">${dt.toLocaleString()}</span>
        </div>
        <div class="archive-title">${escapeHtml(e.title)}</div>
        <div class="archive-body">${escapeHtml(e.body)}</div>
      `;
      archiveList.appendChild(card);
    });
  }

  function tallyVault() {
    const counts = { common: 0, uncommon: 0, rare: 0, legendary: 0, mythic: 0 };
    state.vault.forEach((i) => { if (counts[i.rarity] != null) counts[i.rarity]++; });
    return counts;
  }

  function renderVault() {
    if (!vaultGrid || !vaultSummary) return;

    const counts = tallyVault();
    const total = state.vault.length;

    vaultSummary.innerHTML = `
      <div class="vault-kpis">
        <div class="vault-kpi"><span class="vk-label">Total</span><span class="vk-value">${total}</span></div>
        <div class="vault-kpi"><span class="vk-label">Main</span><span class="vk-value">${formatPct(mainProgressPct())}</span></div>
        <div class="vault-kpi"><span class="vk-label">Mythic</span><span class="vk-value">${counts.mythic}</span></div>
      </div>
      <div class="vault-breakdown">
        <span>Common ${counts.common}</span>
        <span>Uncommon ${counts.uncommon}</span>
        <span>Rare ${counts.rare}</span>
        <span>Legendary ${counts.legendary}</span>
        <span>Mythic ${counts.mythic}</span>
      </div>
    `;

    const filter = vaultFilter ? vaultFilter.value : "all";
    const items = state.vault.filter((it) => filter === "all" ? true : it.rarity === filter);

    vaultGrid.innerHTML = "";
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "panel";
      empty.innerHTML = `
        <header class="panel-header"><h3 class="panel-title">Vault empty</h3></header>
        <div class="panel-body"><p class="muted">Clear contracts to collect artifacts.</p></div>
      `;
      vaultGrid.appendChild(empty);
      return;
    }

    items.slice(0, 60).forEach((it) => {
      const card = document.createElement("div");
      card.className = `vault-item vault-${it.rarity}`;
      const dt = new Date(it.acquiredAt);
      card.innerHTML = `
        <div class="vault-item-top">
          <span class="vault-rarity">${RARITY_LABEL[it.rarity]}</span>
          <span class="vault-kind">${escapeHtml(it.kind)}</span>
        </div>
        <div class="vault-name">${escapeHtml(it.name)}</div>
        <div class="vault-meta">${dt.toLocaleDateString()} · ${escapeHtml(it.source)}</div>
      `;
      vaultGrid.appendChild(card);
    });
  }

  /* -------------------------
     Backdoor / Hidden
  ------------------------- */
  function attemptBackdoor(source = "ui") {
    if (state.backdoorUnlocked) {
      activateView("view-backdoor");
      backdoorMessage.textContent = "Channel already open. Bind a redacted contract when ready.";
      showToast("Backdoor", "Hidden channel online.", "success");
      return;
    }

    // requirement: either main progress >= 50% OR 25 proc completions OR typed backdoor command
    const ok =
      mainProgressPct() >= 50 ||
      state.completedProc.length >= 25 ||
      source === "terminal";

    if (!ok) {
      showToast("Access Denied", "Not enough signal authority. Clear more contracts.", "error");
      return;
    }

    state.backdoorUnlocked = true;
    saveState();

    pushFeedEntry("BACKDOOR", "Hidden channel discovered. Traffic no longer appears in standard logs.");
    addArchiveEntry("BACKDOOR", "CHANNEL OPENED", "You discovered an off-ledger channel. Redacted contracts may appear.");
    activateView("view-backdoor");
    showToast("Backdoor Open", "Off-ledger channel online.", "success");
  }

  function bindBackdoorContract() {
    state.secretMissionBound = true;
    saveState();

    // add a spicy proc mission with mythic bias
    state.procPool.unshift(generateProcMission(`${dailySeedString()}|REDACTED`));
    state.procPool[0].tier = "Tier X";
    state.procPool[0].title = "Redacted Contract";
    state.procPool[0].desc = "A contract that shouldn’t exist. Clear it anyway.";
    state.procPool[0].lootBias = "mythic";
    state.procPool[0].xp = Math.floor(state.procPool[0].xp * 1.6);

    showToast("Contract Bound", "A redacted contract was injected into your mission board.", "success");
    pushFeedEntry("BACKDOOR", "Redacted contract injected into board.");
    addArchiveEntry("BACKDOOR", "CONTRACT INJECTED", "A redacted contract was bound to your operator profile.");

    renderMissionBoard();
  }

  /* -------------------------
     Export
  ------------------------- */
  function exportSnapshot() {
    const snapshot = {
      exportedAt: nowISO(),
      operatorId: state.operatorId,
      codename: state.codename,
      level: state.level,
      rank: rankForLevel(state.level),
      mainProgress: formatPct(mainProgressPct()),
      completedMain: state.completedMain,
      completedProcCount: state.completedProc.length,
      vaultCount: state.vault.length,
      archiveCount: state.archive.length,
      settings: state.settings,
    };

    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `paraviasi_snapshot_${state.operatorId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    showToast("Exported", "Intel snapshot downloaded.", "success");
  }

  /* -------------------------
     Boot sequence
  ------------------------- */
  async function runBoot() {
    if (!bootScreen) return;

    const lines = [
      "Warming operator cache…",
      "Negotiating route layer…",
      "Binding signature map…",
      "Syncing telemetry…",
      "Indexing contract queue…",
      "Console integrity check…",
      "Handshake accepted.",
    ];

    let pct = 0;
    for (let i = 0; i < lines.length; i++) {
      bootLabel.textContent = lines[i];
      bootLogLine(lines[i]);

      pct = Math.min(100, Math.floor(((i + 1) / lines.length) * 100));
      bootPercent.textContent = `${pct}%`;
      if (bootFill) bootFill.style.width = `${pct}%`;

      await sleep(240 + Math.random() * 220);
    }

    bootScreen.classList.add("hidden");
    appShell.classList.remove("hidden");
  }

  function bootLogLine(text) {
    if (!bootLog) return;
    const p = document.createElement("div");
    p.className = "boot-log-line";
    p.textContent = text;
    bootLog.prepend(p);
    while (bootLog.children.length > 10) bootLog.removeChild(bootLog.lastChild);
  }

  /* -------------------------
     Wire events
  ------------------------- */
  function wireNav() {
    // Side nav + thumb nav
    [...$$(".nav-item"), ...$$(".thumb-item")].forEach((btn) => {
      btn.addEventListener("click", () => {
        const tgt = btn.dataset.target;
        if (tgt) activateView(tgt);
      });
    });

    // Buttons inside panels pointing to views
    $$("[data-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tgt = btn.dataset.target;
        if (tgt && tgt.startsWith("view-")) activateView(tgt);
      });
    });
  }

  function wireModal() {
    modalClose?.addEventListener("click", closeModal);
    modalOverlay?.addEventListener("click", (e) => {
      if (e.target === modalOverlay) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
    });

    // Begin First Intrusion
    const beginBtn = $("[data-open-modal=\"modal-onboard\"]");
    beginBtn?.addEventListener("click", () => openOnboardModal());
  }

  function wireMissionFilter() {
    missionFilter?.addEventListener("change", renderMissionBoard);
  }

  function wireTerminal() {
    if (!terminalForm || !terminalInput) return;

    terminalForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = terminalInput.value;
      terminalInput.value = "";
      handleTerminalCommand(v);
    });

    // first hints
    terminalPrint("Type 'help' for command list.", "hint");
    rewardOnce("terminal_first", 6, "Terminal accessed");
  }

  function wireSettings() {
    const selDiff = $("#setting-difficulty");
    const chkHints = $("#setting-hints");
    const chkMotion = $("#setting-motion");
    const chkNoise = $("#setting-noise");

    if (selDiff) selDiff.value = state.settings.difficulty;
    if (chkHints) chkHints.checked = !!state.settings.hints;
    if (chkMotion) chkMotion.checked = !!state.settings.motion;
    if (chkNoise) chkNoise.checked = !!state.settings.noise;

    selDiff?.addEventListener("change", () => {
      state.settings.difficulty = selDiff.value;
      saveState();
      showToast("Updated", "Difficulty applied.", "success");
    });

    chkHints?.addEventListener("change", () => {
      state.settings.hints = chkHints.checked;
      saveState();
      showToast("Updated", "Hints toggled.", "success");
    });

    chkMotion?.addEventListener("change", () => {
      state.settings.motion = chkMotion.checked;
      saveState();
      updateHeader();
      showToast("Updated", "Motion preference applied.", "success");
    });

    chkNoise?.addEventListener("change", () => {
      state.settings.noise = chkNoise.checked;
      saveState();
      updateHeader();
      showToast("Updated", "Noise layer updated.", "success");
    });

    btnReset?.addEventListener("click", () => {
      openModal(
        "Confirm Wipe",
        (() => {
          const d = document.createElement("div");
          d.className = "modal-body-inner";
          d.innerHTML = `<p>This wipes your local operator profile and starts a new session.</p>`;
          return d;
        })(),
        [
          { label: "Cancel", variant: "ghost", onClick: () => closeModal() },
          {
            label: "Wipe",
            variant: "primary",
            onClick: () => {
              wipeState();
              closeModal();
              initApp(true);
            },
          },
        ]
      );
    });

    btnExport?.addEventListener("click", exportSnapshot);
  }

  function wireBackdoor() {
    // trapdoor click count
    let taps = 0;
    let tapTimer = null;

    brandTrapdoor?.addEventListener("click", () => {
      taps += 1;
      if (tapTimer) clearTimeout(tapTimer);
      tapTimer = setTimeout(() => (taps = 0), 1200);

      if (taps >= 7) {
        rewardOnce("trapdoor_taps", 20, "Hidden gesture discovered");
        attemptBackdoor("ui");
        taps = 0;
      }
    });

    btnBackdoorMission?.addEventListener("click", () => {
      if (!state.backdoorUnlocked) return attemptBackdoor("ui");
      bindBackdoorContract();
    });
  }

  function wireVault() {
    vaultFilter?.addEventListener("change", renderVault);
  }

  /* -------------------------
     Init
  ------------------------- */
  function initApp(fromWipe = false) {
    if (!state.operatorId) state.operatorId = makeOperatorId();

    // Set codename if missing
    if (!state.codename) state.codename = "GHOST-LITE";

    // ensure proc pool always exists
    ensureProcPool();

    // hydrate UI
    updateHeader();
    updateSummary();
    renderRecon();
    renderArchive();
    renderVault();
    renderMissionBoard();

    // keep current mission label synced
    if (state.currentMissionId) {
      const m = MAIN_ARC.find(x=>x.id===state.currentMissionId) || state.procPool.find(x=>x.id===state.currentMissionId);
      summaryMissionEl.textContent = m ? m.title : "None assigned";
    }

    // welcome feed
    if (!fromWipe) pushFeedEntry("SYSTEM", "Console online. Awaiting operator action.");
    pushFeedEntry("QUEUE", `Contracts available: ${MAIN_ARC.length + state.procPool.length}`);

    // nudge main mission summary
    const nm = nextMainMission();
    if (nm && !state.currentMissionId) summaryMissionEl.textContent = nm.title;

    startLiveMetrics();
    startFeed();
  }

  document.addEventListener("DOMContentLoaded", async () => {
    // first-time operator id
    if (!state.operatorId) state.operatorId = makeOperatorId();
    saveState();

    wireNav();
    wireModal();
    wireMissionFilter();
    wireTerminal();
    wireSettings();
    wireBackdoor();
    wireVault();

    await runBoot();
    initApp(false);

    // first-run onboarding (only once)
    if (!state.onceRewards["onboard_seen"]) {
      state.onceRewards["onboard_seen"] = true;
      saveState();
      openOnboardModal();
    }
  });
})();
