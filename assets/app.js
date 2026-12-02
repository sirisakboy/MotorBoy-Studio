(() => {
  "use strict";

  const STORAGE_KEY = "motorboy.studio.catalog.v1";
  const CORE_KEY = "motorboy.studio.core.v1";
  const CORES = ["antiX-core", "TailsOS-core", "Shop-AI-Core"];

  const CATEGORIES = {
    workshop: {
      name: "Workshop Operations",
      thai: "งานอู่ซ่อมรถ",
      icon: "wrench",
      subcategories: ["Service Bay", "ECU & Diagnostics", "Customer Jobs"]
    },
    developer: {
      name: "Developer Lab",
      thai: "งานโปรแกรมเมอร์",
      icon: "code",
      subcategories: ["Web Applications", "APIs & Services", "Tools & Scripts"]
    },
    ai: {
      name: "Shop AI Database",
      thai: "ฐานข้อมูล AI ร้าน",
      icon: "database",
      subcategories: ["Knowledge Base", "Customer Memory", "Prompt & Agents"]
    }
  };

  const now = Date.now();
  const seedRepositories = [
    {
      id: "workshop-os",
      name: "motorboy/workshop-os",
      description: "ระบบเปิดงานซ่อม ติดตามสถานะรถ มอบหมายช่าง และเก็บประวัติการซ่อมของลูกค้า",
      category: "workshop",
      subcategory: "Service Bay",
      language: "TypeScript",
      branch: "main",
      files: 128,
      size: "24 MB",
      updatedAt: now - 18 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "ecu-diagnostic-suite",
      name: "motorboy/ecu-diagnostic-suite",
      description: "เครื่องมือเก็บผลตรวจ ECU, DTC และรายงานก่อน–หลังซ่อม สำหรับงานวินิจฉัยในอู่",
      category: "workshop",
      subcategory: "ECU & Diagnostics",
      language: "Python",
      branch: "main",
      files: 86,
      size: "18 MB",
      updatedAt: now - 2 * 60 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "service-job-cards",
      name: "motorboy/service-job-cards",
      description: "ใบงานดิจิทัลสำหรับหน้าร้าน ลูกค้า ช่าง และคลังอะไหล่ เชื่อมต่อกันแบบ local-first",
      category: "workshop",
      subcategory: "Customer Jobs",
      language: "JavaScript",
      branch: "develop",
      files: 54,
      size: "8 MB",
      updatedAt: now - 26 * 60 * 60 * 1000,
      offline: false,
      private: true,
      core: "antiX-core"
    },
    {
      id: "studio-web-console",
      name: "motorboy/studio-web-console",
      description: "หน้าควบคุม repository และ workspace ของ MotorBoy Studio ใช้งานได้ทั้งออนไลน์และออฟไลน์",
      category: "developer",
      subcategory: "Web Applications",
      language: "JavaScript",
      branch: "main",
      files: 32,
      size: "4 MB",
      updatedAt: now - 35 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "local-first-api",
      name: "motorboy/local-first-api",
      description: "API สำหรับเชื่อมข้อมูลหน้าร้านกับฐานข้อมูลภายใน รองรับคิวซิงก์เมื่อเครือข่ายกลับมา",
      category: "developer",
      subcategory: "APIs & Services",
      language: "Python",
      branch: "main",
      files: 71,
      size: "12 MB",
      updatedAt: now - 5 * 60 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "devbox-toolset",
      name: "motorboy/devbox-toolset",
      description: "สคริปต์ตั้งค่าเครื่องพัฒนา สำรอง Git bundle และตรวจสอบสภาพแวดล้อมก่อนเริ่มงาน",
      category: "developer",
      subcategory: "Tools & Scripts",
      language: "Shell",
      branch: "main",
      files: 24,
      size: "2 MB",
      updatedAt: now - 3 * 24 * 60 * 60 * 1000,
      offline: true,
      private: false,
      core: "TailsOS-core"
    },
    {
      id: "shop-ai-knowledge-base",
      name: "motorboy/shop-ai-knowledge-base",
      description: "คลังความรู้กลางของร้านสำหรับ RAG ครอบคลุมสินค้า บริการ ราคา สต็อก และนโยบายการรับประกัน",
      category: "ai",
      subcategory: "Knowledge Base",
      language: "Python",
      branch: "main",
      files: 96,
      size: "32 MB",
      updatedAt: now - 12 * 60 * 1000,
      offline: true,
      private: true,
      core: "Shop-AI-Core"
    },
    {
      id: "customer-memory-vault",
      name: "motorboy/customer-memory-vault",
      description: "หน่วยความจำบริบทลูกค้าและประวัติการสนทนาแบบแยกสิทธิ์ พร้อมนโยบายเก็บรักษาและลบข้อมูล",
      category: "ai",
      subcategory: "Customer Memory",
      language: "TypeScript",
      branch: "develop",
      files: 64,
      size: "16 MB",
      updatedAt: now - 4 * 60 * 60 * 1000,
      offline: true,
      private: true,
      core: "Shop-AI-Core"
    },
    {
      id: "shop-counter-agent",
      name: "motorboy/shop-counter-agent",
      description: "ผู้ช่วย AI หน้าร้านสำหรับตอบคำถาม ค้นหาสต็อก และส่งต่อให้พนักงานเมื่อคำตอบไม่มั่นใจ",
      category: "ai",
      subcategory: "Prompt & Agents",
      language: "Python",
      branch: "main",
      files: 43,
      size: "9 MB",
      updatedAt: now - 8 * 60 * 60 * 1000,
      offline: false,
      private: true,
      core: "Shop-AI-Core"
    }
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[character]);

  function loadRepositories() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(saved) && saved.length) return saved;
    } catch (error) {
      console.warn("Could not read local catalog", error);
    }
    return seedRepositories;
  }

  function saveRepositories() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.repositories));
    } catch (error) {
      showToast("เบราว์เซอร์ไม่อนุญาตให้บันทึกข้อมูล", true);
    }
  }

  const savedCore = (() => {
    try { return localStorage.getItem(CORE_KEY); } catch { return null; }
  })();

  const state = {
    repositories: loadRepositories(),
    filter: "all",
    query: "",
    sort: "updated",
    core: CORES.includes(savedCore) ? savedCore : "antiX-core"
  };

  const repoGrid = $("#repoGrid");
  const emptyState = $("#emptyState");
  const repoSearch = $("#repoSearch");
  const repoSort = $("#repoSort");
  const repoDialog = $("#repoDialog");
  const detailDialog = $("#detailDialog");
  const terminalDrawer = $("#terminalDrawer");
  const terminalOutput = $("#terminalOutput");
  const terminalInput = $("#terminalInput");
  let toastTimer;
  let terminalBooted = false;

  function timeAgo(timestamp) {
    const seconds = Math.max(1, Math.floor((Date.now() - Number(timestamp)) / 1000));
    if (seconds < 60) return "เมื่อสักครู่";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} นาทีที่แล้ว`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ชม.ที่แล้ว`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} วันที่แล้ว`;
    return new Date(timestamp).toLocaleDateString("th-TH");
  }

  function splitRepoName(fullName) {
    const parts = String(fullName).split("/");
    return { owner: parts.length > 1 ? parts[0] : "operator", name: parts.length > 1 ? parts.slice(1).join("/") : parts[0] };
  }

  function findRepository(query) {
    const needle = String(query || "").trim().toLowerCase();
    if (!needle) return null;
    return state.repositories.find((repo) => {
      const shortName = splitRepoName(repo.name).name.toLowerCase();
      return repo.id.toLowerCase() === needle || repo.name.toLowerCase() === needle || shortName === needle;
    });
  }

  function filteredRepositories() {
    const query = state.query.trim().toLowerCase();
    const filtered = state.repositories.filter((repo) => {
      const categoryMatch = state.filter === "all" || repo.category === state.filter || (state.filter === "offline" && repo.offline);
      const haystack = [repo.name, repo.description, repo.subcategory, repo.language, CATEGORIES[repo.category]?.name].join(" ").toLowerCase();
      return categoryMatch && (!query || haystack.includes(query));
    });

    return filtered.sort((a, b) => {
      if (state.sort === "name") return a.name.localeCompare(b.name);
      if (state.sort === "category") return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
      return Number(b.updatedAt) - Number(a.updatedAt);
    });
  }

  function renderStats() {
    $("#statRepos").textContent = String(state.repositories.length).padStart(2, "0");
    $("#statOffline").textContent = String(state.repositories.filter((repo) => repo.offline).length).padStart(2, "0");
    $("#navRepoCount").textContent = state.repositories.length;
    $("#repoHeadingCount").textContent = state.repositories.length;
    Object.keys(CATEGORIES).forEach((category) => {
      $$(`[data-category-count="${category}"]`).forEach((element) => {
        element.textContent = state.repositories.filter((repo) => repo.category === category).length;
      });
      $(`[data-category-card="${category}"]`)?.classList.toggle("selected", state.filter === category);
    });
  }

  function repositoryCard(repo) {
    const category = CATEGORIES[repo.category] || CATEGORIES.developer;
    const name = splitRepoName(repo.name);
    return `
      <article class="repo-card" data-repo-id="${escapeHTML(repo.id)}" tabindex="0" role="button" aria-label="เปิด ${escapeHTML(repo.name)}">
        <div class="repo-card-top">
          <span class="repo-type-icon ${escapeHTML(repo.category)}">${icon(category.icon)}</span>
          <span class="repo-title"><span>${escapeHTML(name.owner)}/</span><strong>${escapeHTML(name.name)}</strong></span>
          <span class="visibility">${repo.private ? icon("lock") : ""}${repo.private ? "PRIVATE" : "PUBLIC"}</span>
        </div>
        <p class="repo-description">${escapeHTML(repo.description)}</p>
        <div class="repo-tags">
          <span>${escapeHTML(repo.subcategory)}</span>
          <span>${escapeHTML(repo.language)}</span>
          ${repo.offline ? `<span class="offline-tag">OFFLINE READY</span>` : ""}
        </div>
        <div class="repo-meta">
          <span>${icon("branch")} ${escapeHTML(repo.branch)}</span>
          <span>${icon("folder")} ${escapeHTML(repo.size)}</span>
          <span class="updated">${escapeHTML(timeAgo(repo.updatedAt))}</span>
        </div>
      </article>`;
  }

  function renderRepositories() {
    const repositories = filteredRepositories();
    repoGrid.innerHTML = repositories.map(repositoryCard).join("");
    repoGrid.hidden = repositories.length === 0;
    emptyState.hidden = repositories.length !== 0;

    $$("[data-filter]").forEach((button) => {
      button.classList.toggle("active", button.dataset.filter === state.filter);
    });
    renderStats();
  }

  function render() {
    renderStats();
    renderRepositories();
  }

  function setFilter(filter) {
    state.filter = filter;
    renderRepositories();
  }

  function scrollToSection(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    closeSidebar();
  }

  function showToast(message, error = false) {
    const toast = $("#toast");
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle("error", error);
    toast.classList.add("show");
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function openSidebar() {
    $("#sidebar").classList.add("open");
    $("#sidebarBackdrop").classList.add("show");
  }

  function closeSidebar() {
    $("#sidebar").classList.remove("open");
    $("#sidebarBackdrop").classList.remove("show");
  }

  function updateSubcategories() {
    const category = $("#repoCategory").value;
    $("#repoSubcategory").innerHTML = CATEGORIES[category].subcategories
      .map((subcategory) => `<option value="${escapeHTML(subcategory)}">${escapeHTML(subcategory)}</option>`)
      .join("");
  }

  function openRepositoryDialog() {
    updateSubcategories();
    if (typeof repoDialog.showModal === "function") repoDialog.showModal();
    else repoDialog.setAttribute("open", "");
    setTimeout(() => $("#repoName").focus(), 50);
  }

  function closeDialog(id) {
    const dialog = document.getElementById(id);
    if (!dialog) return;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }

  function openRepositoryDetail(id) {
    const repo = state.repositories.find((item) => item.id === id);
    if (!repo) return;
    const category = CATEGORIES[repo.category] || CATEGORIES.developer;
    $("#detailContent").innerHTML = `
      <div class="detail-wrap">
        <div class="detail-hero">
          <span class="repo-type-icon ${escapeHTML(repo.category)}">${icon(category.icon)}</span>
          <div><h2>${escapeHTML(splitRepoName(repo.name).name)}</h2><p>${escapeHTML(category.name)} / ${escapeHTML(repo.subcategory)}</p></div>
          <button class="icon-button" data-close-dialog="detailDialog" aria-label="ปิด">${icon("x")}</button>
        </div>
        <p class="detail-description">${escapeHTML(repo.description)}</p>
        <div class="repo-tags"><span>${escapeHTML(repo.language)}</span><span>${escapeHTML(repo.core)}</span>${repo.offline ? '<span class="offline-tag">OFFLINE READY</span>' : ""}</div>
        <div class="detail-grid">
          <div><small>BRANCH</small><strong>${escapeHTML(repo.branch)}</strong></div>
          <div><small>FILES</small><strong>${escapeHTML(repo.files)}</strong></div>
          <div><small>SIZE</small><strong>${escapeHTML(repo.size)}</strong></div>
          <div><small>VISIBILITY</small><strong>${repo.private ? "Private" : "Public"}</strong></div>
          <div><small>UPDATED</small><strong>${escapeHTML(timeAgo(repo.updatedAt))}</strong></div>
          <div><small>STORAGE</small><strong>Browser catalog</strong></div>
        </div>
        <div class="dialog-note">${icon("shield")}<span>นี่คือ metadata ตัวอย่างใน local catalog ไม่ได้เชื่อม repository, AI index หรือ sandbox จริง</span></div>
        <div class="detail-actions">
          <button class="button button-ghost" data-export-repo="${escapeHTML(repo.id)}">${icon("download")} Export metadata</button>
          <button class="button button-primary" data-sandbox-repo="${escapeHTML(repo.id)}">${icon("terminal")} Open in console</button>
        </div>
      </div>`;
    if (typeof detailDialog.showModal === "function") detailDialog.showModal();
    else detailDialog.setAttribute("open", "");
  }

  function downloadJSON(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setActiveCore(core, notify = true) {
    if (!CORES.includes(core)) return;
    state.core = core;
    try { localStorage.setItem(CORE_KEY, core); } catch { /* local preference only */ }
    ["#activeCore", "#systemCore", "#previewCore", "#terminalCore"].forEach((selector) => {
      $(selector).textContent = core;
    });
    if (notify) showToast(`เปลี่ยน Core เป็น ${core}`);
  }

  function updateNetwork() {
    const online = navigator.onLine;
    $("#networkPill").classList.toggle("offline", !online);
    $("#networkLabel").textContent = online ? "ONLINE / LOCAL-FIRST" : "OFFLINE / LOCAL MODE";
    $("#systemNetwork").textContent = online ? "Online / Local cache" : "Offline / LAN";
  }

  function openTerminal(initialCommand = "") {
    terminalDrawer.classList.add("open");
    terminalDrawer.setAttribute("aria-hidden", "false");
    if (!terminalBooted) {
      terminalBooted = true;
      [
        ["MotorBoy Shop Server Console [safe UI preview]", "success"],
        ["Local catalog mounted at ~/shop-server", "muted"],
        ["No host shell is attached. Type 'help' for available commands.", "warning"],
        ["", "muted"]
      ].forEach(([text, type]) => printTerminal(text, type));
    }
    setTimeout(() => terminalInput.focus(), 180);
    if (initialCommand) runCommand(initialCommand);
  }

  function closeTerminal() {
    terminalDrawer.classList.remove("open");
    terminalDrawer.setAttribute("aria-hidden", "true");
  }

  function printTerminal(text = "", type = "") {
    const line = document.createElement("div");
    line.className = `terminal-line${type ? ` ${type}` : ""}`;
    line.textContent = text;
    terminalOutput.appendChild(line);
    while (terminalOutput.children.length > 250) terminalOutput.firstElementChild.remove();
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }

  function runCommand(rawCommand) {
    const raw = String(rawCommand || "").trim();
    if (!raw) return;
    printTerminal(`operator@mb-node:~$ ${raw}`, "command");
    const [command, ...args] = raw.split(/\s+/);
    const cmd = command.toLowerCase();

    if (cmd === "help") {
      [
        "Available safe commands:",
        "  status                 แสดงสถานะโหนดและเครือข่าย",
        "  repos | ls             แสดง repository ทั้งหมด",
        "  categories             แสดง 3 หมวดหมู่หลัก",
        "  ai status              ตรวจสถานะ Shop AI catalog",
        "  core [antix|tails|shop] เปลี่ยน Core profile",
        "  open <repository>      เปิดรายละเอียด repository",
        "  sandbox <repository>   เปิด safe sandbox profile",
        "  export                 ส่งออก catalog เป็น JSON",
        "  neofetch | date        ข้อมูลระบบและเวลา",
        "  clear                  ล้างหน้าจอ"
      ].forEach((line) => printTerminal(line, line.endsWith(":") ? "success" : ""));
    } else if (cmd === "status" || cmd === "server") {
      printTerminal(`node: MB-NODE-01 | core: ${state.core}`, "success");
      printTerminal(`network: ${navigator.onLine ? "online" : "offline"} | mode: local-first`);
      printTerminal(`catalog: ${state.repositories.length} repositories | shop-ai: workspace 03`);
      printTerminal("web-console: ready | host-shell: not attached", "warning");
    } else if (cmd === "repos" || cmd === "ls") {
      state.repositories.forEach((repo) => printTerminal(`${repo.offline ? "●" : "○"} ${repo.name.padEnd(38)} ${CATEGORIES[repo.category]?.name || repo.category}`));
      printTerminal("● = offline ready · ○ = online metadata", "muted");
    } else if (cmd === "categories") {
      Object.entries(CATEGORIES).forEach(([key, category], index) => {
        const count = state.repositories.filter((repo) => repo.category === key).length;
        printTerminal(`0${index + 1}  ${category.name.padEnd(24)} ${category.thai} [${count}]`);
      });
    } else if (cmd === "ai") {
      printTerminal("Shop AI Database / workspace 03", "success");
      printTerminal(`catalog: ${state.repositories.filter((repo) => repo.category === "ai").length} repositories`);
      printTerminal("knowledge-base: catalog ready | vector-index: not connected", "warning");
      printTerminal("customer-memory: metadata only | agent-runtime: safe preview", "warning");
    } else if (cmd === "core") {
      const aliases = { antix: "antiX-core", tails: "TailsOS-core", shop: "Shop-AI-Core" };
      const requested = aliases[String(args[0] || "").toLowerCase()];
      if (!requested) printTerminal(`active core: ${state.core} | use: core antix, core tails, core shop`);
      else { setActiveCore(requested, false); printTerminal(`active core changed to ${requested}`, "success"); }
    } else if (cmd === "open" || cmd === "sandbox") {
      const repo = findRepository(args.join(" "));
      if (!repo) printTerminal("ไม่พบ repository — ใช้คำสั่ง repos เพื่อดูรายการ", "error");
      else if (cmd === "open") openRepositoryDetail(repo.id);
      else {
        printTerminal(`Loading safe profile: ${repo.name}`, "success");
        printTerminal(`core: ${repo.core} | category: ${CATEGORIES[repo.category]?.name}`, "muted");
        printTerminal("Sandbox UI profile ready. No host command was executed.", "warning");
      }
    } else if (cmd === "export") {
      downloadJSON({ exportedAt: new Date().toISOString(), core: state.core, repositories: state.repositories }, "motorboy-catalog.json");
      printTerminal("Exported motorboy-catalog.json", "success");
    } else if (cmd === "date") {
      printTerminal(new Date().toString());
    } else if (cmd === "whoami") {
      printTerminal("operator @ MB-NODE-01 (local administrator / safe UI)");
    } else if (cmd === "neofetch") {
      [
        "        ▄▄▄▄        operator@mb-node",
        "      ▄██████▄      -----------------",
        "      ██ ▀██ ██     OS: MotorBoy Studio UI",
        `      ██    ██      Core: ${state.core}`,
        "      ▀██████▀      Shell: safe-console 1.0",
        "        ▀▀▀▀        Mode: local-first / offline-ready",
        `                    Repos: ${state.repositories.length}`
      ].forEach((line, index) => printTerminal(line, index < 6 ? "success" : ""));
    } else if (cmd === "clear") {
      terminalOutput.replaceChildren();
    } else {
      printTerminal(`command not found: ${command} — พิมพ์ help`, "error");
    }
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }

  // Navigation and filters
  $$("[data-scroll-target]").forEach((button) => button.addEventListener("click", () => scrollToSection(button.dataset.scrollTarget)));
  $$("[data-open-terminal]").forEach((button) => button.addEventListener("click", () => openTerminal()));
  $$("[data-new-repo]").forEach((button) => button.addEventListener("click", openRepositoryDialog));
  $$("[data-category-card]").forEach((button) => button.addEventListener("click", () => {
    setFilter(button.dataset.categoryCard);
    scrollToSection("repositories");
  }));
  $$("[data-category-nav]").forEach((button) => button.addEventListener("click", () => {
    setFilter(button.dataset.categoryNav);
    scrollToSection("repositories");
  }));
  $$("[data-filter]").forEach((button) => button.addEventListener("click", () => setFilter(button.dataset.filter)));

  $("#resetFilters").addEventListener("click", () => {
    state.query = "";
    state.filter = "all";
    repoSearch.value = "";
    renderRepositories();
  });
  repoSearch.addEventListener("input", () => { state.query = repoSearch.value; renderRepositories(); });
  repoSort.addEventListener("change", () => { state.sort = repoSort.value; renderRepositories(); });

  function focusSearch() {
    scrollToSection("repositories");
    setTimeout(() => repoSearch.focus(), 350);
  }
  $("#searchTrigger").addEventListener("click", focusSearch);

  // Repository interactions
  repoGrid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-repo-id]");
    if (card) openRepositoryDetail(card.dataset.repoId);
  });
  repoGrid.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest("[data-repo-id]");
    if (card) { event.preventDefault(); openRepositoryDetail(card.dataset.repoId); }
  });

  $("#repoCategory").addEventListener("change", updateSubcategories);
  $("#repoForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const slug = String(data.get("name") || "").trim();
    const fullName = `operator/${slug}`;
    if (state.repositories.some((repo) => repo.name.toLowerCase() === fullName.toLowerCase())) {
      showToast("มี repository ชื่อนี้อยู่แล้ว", true);
      return;
    }
    const category = String(data.get("category"));
    const language = category === "workshop" ? "TypeScript" : category === "ai" ? "Python" : "JavaScript";
    state.repositories.unshift({
      id: `repo-${Date.now().toString(36)}`,
      name: fullName,
      description: String(data.get("description") || "").trim() || "Local repository metadata — ยังไม่ได้เชื่อมต่อ Git",
      category,
      subcategory: String(data.get("subcategory")),
      language,
      branch: String(data.get("branch") || "main"),
      files: 1,
      size: "12 KB",
      updatedAt: Date.now(),
      offline: data.get("offline") === "on",
      private: data.get("private") === "on",
      core: String(data.get("core"))
    });
    saveRepositories();
    state.filter = "all";
    state.query = "";
    repoSearch.value = "";
    render();
    closeDialog("repoDialog");
    form.reset();
    scrollToSection("repositories");
    showToast(`เพิ่ม ${fullName} ใน local catalog แล้ว`);
  });

  document.addEventListener("click", (event) => {
    const closeButton = event.target.closest("[data-close-dialog]");
    if (closeButton) closeDialog(closeButton.dataset.closeDialog);

    const exportButton = event.target.closest("[data-export-repo]");
    if (exportButton) {
      const repo = state.repositories.find((item) => item.id === exportButton.dataset.exportRepo);
      if (repo) downloadJSON(repo, `${splitRepoName(repo.name).name}-metadata.json`);
    }

    const sandboxButton = event.target.closest("[data-sandbox-repo]");
    if (sandboxButton) {
      const repo = state.repositories.find((item) => item.id === sandboxButton.dataset.sandboxRepo);
      closeDialog("detailDialog");
      if (repo) openTerminal(`sandbox ${repo.name}`);
    }
  });

  [repoDialog, detailDialog].forEach((dialog) => dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog(dialog.id);
  }));

  // Core, terminal, mobile and system status
  $("#coreSelector").addEventListener("click", () => {
    setActiveCore(CORES[(CORES.indexOf(state.core) + 1) % CORES.length]);
  });
  $("#terminalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const command = terminalInput.value;
    terminalInput.value = "";
    runCommand(command);
  });
  $("#terminalClose").addEventListener("click", closeTerminal);
  $("#terminalMinimize").addEventListener("click", closeTerminal);
  $("#mobileMenu").addEventListener("click", openSidebar);
  $("#sidebarClose").addEventListener("click", closeSidebar);
  $("#sidebarBackdrop").addEventListener("click", closeSidebar);

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const isTyping = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      focusSearch();
    } else if (event.key === "/" && !isTyping) {
      event.preventDefault();
      focusSearch();
    } else if (event.key === "Escape") {
      closeTerminal();
      closeSidebar();
    }
  });

  window.addEventListener("online", updateNetwork);
  window.addEventListener("offline", updateNetwork);
  setInterval(() => { $("#localTime").textContent = new Date().toLocaleTimeString("th-TH", { hour12: false }); }, 1000);

  setActiveCore(state.core, false);
  updateNetwork();
  $("#localTime").textContent = new Date().toLocaleTimeString("th-TH", { hour12: false });
  $("#year").textContent = new Date().getFullYear();
  updateSubcategories();
  render();

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Service worker registration failed", error));
    });
  }
})();