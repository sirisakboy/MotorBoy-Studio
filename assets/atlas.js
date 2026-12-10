/* MotorBoy Studio — Project Atlas and local project memory.
 * Search is deterministic keyword matching over curated metadata and
 * explicitly available local memory. It is not vector search and does not
 * grant a remote model access to browser storage.
 */
(() => {
  "use strict";

  const MEMORY_DB = "motorboy-project-memory";
  const MEMORY_STORE = "memories";
  const MEMORY_FALLBACK_KEY = "motorboy.studio.projectMemory.v1";
  const SHOP_DB = "motorboy-shop-ai";
  const SHOP_STORE = "knowledge";
  const MODEL_KEYS = [
    "motorboy.studio.modelLab.model.v1",
    "motorboy.studio.financeLab.model.v1",
    "motorboy.studio.visionLab.model.v1",
    "motorboy.studio.gameLab.model.v1",
    "motorboy.studio.translationLab.model.v1"
  ];
  const $ = (selector) => document.querySelector(selector);

  let manifest = null;
  let projectDocuments = [];
  let memories = [];
  let shopKnowledge = [];
  let memoryBackend = "indexeddb";
  let filter = "all";
  let selectedId = "";

  function normalizeMemory(raw) {
    if (!raw || typeof raw !== "object") return null;
    const title = String(raw.title || "").normalize("NFKC").trim().slice(0, 120);
    const content = String(raw.content || "").normalize("NFKC").trim().slice(0, 6_000);
    if (!title || !content) return null;
    const now = Date.now();
    const kind = ["note", "decision", "lesson", "model", "data"].includes(raw.kind) ? raw.kind : "note";
    return {
      id: String(raw.id || "").replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 90) ||
        `mem-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      content,
      kind,
      tags: Array.isArray(raw.tags)
        ? [...new Set(raw.tags.map((tag) => String(tag).trim().slice(0, 32)).filter(Boolean))].slice(0, 12)
        : [],
      source: String(raw.source || "Atlas").trim().slice(0, 120),
      createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : now,
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : now
    };
  }

  function fileRuntime(filePath) {
    if (filePath.startsWith("assets/")) return "browser";
    if (filePath.startsWith("api/") || filePath.startsWith("core/")) return "serverless";
    if (filePath.startsWith("tests/") || filePath.startsWith("scripts/")) return "node";
    if (filePath.startsWith("migrations/")) return "postgres";
    return "static";
  }

  function flattenManifest(index) {
    const resources = (index?.resources || []).map((resource) => ({ ...resource, source: "project-index" }));
    const curatedPaths = new Set(resources.map((resource) => resource.path).filter(Boolean));
    const indexedFiles = (index?.inventory?.files || [])
      .filter((file) => file && typeof file.path === "string" && !curatedPaths.has(file.path))
      .map((file) => {
        const segments = file.path.split("/");
        return {
          id: `path:${file.path}`,
          category: "file",
          title: file.path,
          description: `Repository ${file.extension || "file"} file, ${Number(file.bytes) || 0} bytes. Indexed path metadata only.`,
          tags: [...new Set([segments[0], file.extension, "file-index"].filter(Boolean))],
          runtime: fileRuntime(file.path),
          path: file.path,
          bytes: Number(file.bytes) || 0,
          modelUse: "Read this repository file when its path matches the task. The Atlas API does not return file contents.",
          source: "file-index"
        };
      });
    const storage = (index?.storage || []).map((entry) => ({
      id: entry.id,
      category: "data",
      title: entry.id,
      description: entry.contains,
      tags: [entry.backend, entry.owner, entry.privacy].filter(Boolean),
      runtime: entry.backend,
      path: entry.owner,
      location: entry.key || [entry.database, entry.store].filter(Boolean).join("/"),
      privacy: entry.privacy,
      modelUse: entry.modelAccess,
      source: "project-index"
    }));
    const skills = (index?.skills || []).map((skill) => ({
      id: skill.id,
      category: "skill",
      title: skill.title,
      description: `${(skill.inputs || []).join(", ")} → ${(skill.outputs || []).join(", ")}`,
      tags: skill.tags || [],
      runtime: skill.runtime,
      path: skill.entry,
      endpoint: skill.ui,
      permissions: skill.permissions || [],
      inputs: skill.inputs || [],
      outputs: skill.outputs || [],
      steps: skill.steps || [],
      modelUse: `Run the documented steps in ${skill.entry}.`,
      source: "project-index"
    }));
    const memory = (index?.memory || []).map((entry) => ({
      id: entry.id,
      category: "memory",
      title: entry.title,
      description: entry.contains,
      tags: [entry.backend, entry.owner].filter(Boolean),
      runtime: entry.backend,
      location: entry.location,
      privacy: entry.privacy,
      modelUse: entry.export,
      source: "project-index"
    }));
    return [...resources, ...storage, ...skills, ...memory, ...indexedFiles];
  }

  function memoryDocuments() {
    return memories.map((memory) => ({
      id: `project-memory:${memory.id}`,
      category: "memory",
      title: memory.title,
      description: memory.content,
      tags: [memory.kind, ...memory.tags],
      runtime: "Project Memory",
      location: memory.id,
      privacy: "local-only",
      modelUse: "Include in an exported Atlas context pack.",
      updatedAt: memory.updatedAt,
      source: "project-memory"
    }));
  }

  function knowledgeDocuments() {
    return shopKnowledge.map((record) => ({
      id: `shop-knowledge:${record.id}`,
      category: "memory",
      title: record.title,
      description: record.content,
      tags: [record.type, ...(record.tags || [])],
      runtime: "Shop AI IndexedDB",
      location: record.id,
      privacy: "local-only; customer data possible",
      modelUse: "Include only with explicit context-pack opt-in.",
      updatedAt: record.updatedAt,
      source: "shop-knowledge"
    }));
  }

  function searchDocuments(documents, query = "", category = "all", limit = 80) {
    const normalized = String(query || "").normalize("NFKC").trim().slice(0, 200);
    const terms = normalized.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const includeFileInventory = Boolean(normalized || category !== "all");
    const rows = [];
    for (const doc of documents) {
      if (category !== "all" && doc.category !== category) continue;
      if (!includeFileInventory && doc.source === "file-index") continue;
      const title = String(doc.title || "").toLocaleLowerCase();
      const tags = (doc.tags || []).join(" ").toLocaleLowerCase();
      const location = [doc.path, doc.endpoint, doc.location].filter(Boolean).join(" ").toLocaleLowerCase();
      const description = String(doc.description || "").toLocaleLowerCase();
      const haystack = `${title} ${tags} ${location} ${description}`;
      if (terms.some((term) => !haystack.includes(term))) continue;
      let score = 0;
      for (const term of terms) {
        if (title === term) score += 30;
        else if (title.includes(term)) score += 10;
        if (tags.includes(term)) score += 6;
        if (location.includes(term)) score += 4;
        if (description.includes(term)) score += 2;
      }
      rows.push({ doc, score });
    }
    rows.sort((a, b) => b.score - a.score || String(a.doc.title).localeCompare(String(b.doc.title)));
    return rows.slice(0, Math.max(1, Math.min(200, Number(limit) || 80))).map((row) => ({ ...row.doc, score: row.score }));
  }

  function modelInventory() {
    return MODEL_KEYS.map((key) => {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
      } catch {
        raw = null;
      }
      let metadata = null;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          metadata = {
            type: typeof parsed.type === "string" ? parsed.type : null,
            trainedAt: typeof parsed.trainedAt === "string" ? parsed.trainedAt : null,
            pointCount: Number.isFinite(parsed.pointCount) ? parsed.pointCount : null,
            labels: Array.isArray(parsed.labels) ? parsed.labels.length : null
          };
        } catch {
          metadata = null;
        }
      }
      return {
        key,
        present: raw !== null,
        bytes: raw ? new Blob([raw]).size : 0,
        metadata
      };
    });
  }

  function makeContextPack({ index, documents, memoryRecords, knowledgeRecords, query, category, includeShop }) {
    const allowedDocuments = (documents || []).filter((doc) => includeShop || doc.source !== "shop-knowledge");
    const results = searchDocuments(allowedDocuments, query, category, 80);
    return {
      schema: "motorboy.project-context.v1",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      project: index?.project || null,
      query: String(query || "").slice(0, 200),
      category: category || "all",
      resources: results,
      memories: memoryRecords.map((memory) => ({ ...memory })),
      modelInventory: modelInventory(),
      shopKnowledge: includeShop ? (knowledgeRecords || []).map((record) => ({ ...record })) : [],
      privacy: {
        shopKnowledgeIncluded: Boolean(includeShop),
        note: includeShop
          ? "Shop AI Knowledge was explicitly included and may contain customer data."
          : "Shop AI Knowledge was excluded. Browser memory is not remotely accessible."
      }
    };
  }

  function openMemoryDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const request = indexedDB.open(MEMORY_DB, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(MEMORY_STORE)) {
          const store = database.createObjectStore(MEMORY_STORE, { keyPath: "id" });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
          store.createIndex("kind", "kind", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Cannot open Project Memory"));
    });
  }

  async function loadMemories() {
    try {
      const database = await openMemoryDatabase();
      const records = await new Promise((resolve, reject) => {
        const transaction = database.transaction(MEMORY_STORE, "readonly");
        const request = transaction.objectStore(MEMORY_STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error("Cannot read Project Memory"));
      });
      database.close();
      memories = records.map(normalizeMemory).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
      memoryBackend = "indexeddb";
    } catch {
      try {
        const stored = JSON.parse(localStorage.getItem(MEMORY_FALLBACK_KEY) || "[]");
        memories = (Array.isArray(stored) ? stored : []).map(normalizeMemory).filter(Boolean).slice(0, 500);
        memoryBackend = "localStorage";
      } catch {
        memories = [];
        memoryBackend = "localStorage";
      }
    }
  }

  async function putMemory(record) {
    if (memoryBackend === "indexeddb") {
      const database = await openMemoryDatabase();
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(MEMORY_STORE, "readwrite");
        transaction.objectStore(MEMORY_STORE).put(record);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error("Cannot save memory"));
      });
      database.close();
      return;
    }
    localStorage.setItem(MEMORY_FALLBACK_KEY, JSON.stringify(memories));
  }

  async function removeMemory(id) {
    if (memoryBackend === "indexeddb") {
      const database = await openMemoryDatabase();
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(MEMORY_STORE, "readwrite");
        transaction.objectStore(MEMORY_STORE).delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error("Cannot delete memory"));
      });
      database.close();
      return;
    }
    localStorage.setItem(MEMORY_FALLBACK_KEY, JSON.stringify(memories));
  }

  async function loadShopKnowledge() {
    if (!("indexedDB" in window)) {
      document.body.dataset.atlasKnowledgeReady = "true";
      return;
    }
    try {
      const records = await new Promise((resolve, reject) => {
        // Match app.js schema so opening Atlas first cannot create an empty DB.
        const request = indexedDB.open(SHOP_DB, 1);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(SHOP_STORE)) {
            const store = database.createObjectStore(SHOP_STORE, { keyPath: "id" });
            store.createIndex("type", "type", { unique: false });
            store.createIndex("updatedAt", "updatedAt", { unique: false });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(SHOP_STORE)) {
            database.close();
            resolve([]);
            return;
          }
          const tx = database.transaction(SHOP_STORE, "readonly");
          const get = tx.objectStore(SHOP_STORE).getAll();
          get.onsuccess = () => resolve(get.result || []);
          get.onerror = () => reject(get.error || new Error("Cannot read Shop AI knowledge"));
          tx.oncomplete = () => database.close();
        };
        request.onerror = () => reject(request.error || new Error("Cannot open Shop AI knowledge"));
      });
      shopKnowledge = records.filter((record) => record && typeof record.title === "string").slice(0, 1_000);
      document.body.dataset.atlasKnowledgeReady = "true";
      renderAll();
    } catch {
      shopKnowledge = [];
      document.body.dataset.atlasKnowledgeReady = "true";
    }
  }

  function allDocuments() {
    return [...projectDocuments, ...memoryDocuments(), ...knowledgeDocuments()];
  }

  function renderStats() {
    const setText = (selector, value) => {
      const element = $(selector);
      if (element) element.textContent = value;
    };
    setText("#atlasResourceCount", String(projectDocuments.length).padStart(2, "0"));
    setText("#atlasMemoryCount", String(memories.length).padStart(2, "0"));
    setText("#atlasKnowledgeCount", String(shopKnowledge.length).padStart(2, "0"));
    setText("#atlasStorageBackend", memoryBackend === "indexeddb" ? "INDEXEDDB" : "LOCALSTORAGE FALLBACK");
  }

  function renderResults() {
    const list = $("#atlasResults");
    if (!list) return;
    const query = $("#atlasSearch")?.value || "";
    const results = searchDocuments(allDocuments(), query, filter, 100);
    list.replaceChildren();
    for (const doc of results) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `atlas-result${doc.id === selectedId ? " active" : ""}`;
      button.dataset.atlasId = doc.id;
      const top = document.createElement("span");
      top.className = "atlas-result-top";
      const badge = document.createElement("b");
      badge.textContent = doc.category.toUpperCase();
      const runtime = document.createElement("small");
      runtime.textContent = String(doc.runtime || "").toUpperCase();
      top.append(badge, runtime);
      const title = document.createElement("strong");
      title.textContent = doc.title;
      const description = document.createElement("span");
      description.className = "atlas-result-description";
      description.textContent = String(doc.description || "").slice(0, 220);
      const location = document.createElement("code");
      location.textContent = doc.path || doc.endpoint || doc.location || "";
      button.append(top, title, description, location);
      button.addEventListener("click", () => {
        selectedId = doc.id;
        renderResults();
        renderDetail(doc);
      });
      list.append(button);
    }
    if (!results.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ไม่พบ resource ที่ตรงกับคำค้น";
      list.append(empty);
    }
    const count = $("#atlasResultCount");
    if (count) count.textContent = `${results.length} RESULTS`;
  }

  function renderDetail(doc) {
    const panel = $("#atlasDetail");
    if (!panel) return;
    panel.replaceChildren();
    if (!doc) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "เลือก resource เพื่อดู metadata สำหรับโมเดล";
      panel.append(empty);
      return;
    }
    const eyebrow = document.createElement("span");
    eyebrow.className = "panel-eyebrow";
    eyebrow.textContent = `${doc.category.toUpperCase()} · ${String(doc.runtime || "unknown").toUpperCase()}`;
    const title = document.createElement("h3");
    title.textContent = doc.title;
    const description = document.createElement("p");
    description.className = "atlas-detail-description";
    description.textContent = doc.description || "";
    const meta = document.createElement("dl");
    meta.className = "model-artifact-meta compact";
    const entries = [
      ["ID", doc.id],
      ["LOCATION", doc.path || doc.endpoint || doc.location || "—"],
      ["PRIVACY", doc.privacy || "not specified"],
      ["MODEL USE", doc.modelUse || "—"]
    ];
    for (const [label, value] of entries) {
      const wrap = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = String(value);
      wrap.append(dt, dd);
      meta.append(wrap);
    }
    const tags = document.createElement("p");
    tags.className = "atlas-tags";
    tags.textContent = (doc.tags || []).map((tag) => `#${tag}`).join(" ");
    const json = document.createElement("pre");
    json.className = "atlas-json";
    json.textContent = JSON.stringify(doc, null, 2);
    panel.append(eyebrow, title, description, meta, tags, json);
  }

  function renderMemoryList() {
    const list = $("#atlasMemoryList");
    if (!list) return;
    list.replaceChildren();
    for (const memory of memories) {
      const article = document.createElement("article");
      article.className = "atlas-memory-item";
      const head = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = memory.title;
      const kind = document.createElement("b");
      kind.textContent = memory.kind.toUpperCase();
      head.append(title, kind);
      const content = document.createElement("p");
      content.textContent = memory.content.slice(0, 260);
      const meta = document.createElement("small");
      meta.textContent = `${memory.tags.map((tag) => `#${tag}`).join(" ") || "no tags"} · ${new Date(memory.updatedAt).toLocaleString("th-TH")}`;
      const actions = document.createElement("div");
      actions.className = "atlas-memory-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "แก้ไข";
      edit.addEventListener("click", () => editMemory(memory.id));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "danger-button";
      remove.textContent = "ลบ";
      remove.addEventListener("click", () => deleteMemory(memory.id));
      actions.append(edit, remove);
      article.append(head, content, meta, actions);
      list.append(article);
    }
    if (!memories.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มี Project Memory — บันทึก decision, lesson หรือ context ที่อยากให้โมเดลใช้ซ้ำ";
      list.append(empty);
    }
  }

  function renderAll() {
    renderStats();
    renderResults();
    renderMemoryList();
  }

  function downloadJson(value, filename) {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function resetMemoryForm() {
    $("#atlasMemoryForm")?.reset();
    const id = $("#atlasMemoryId");
    if (id) id.value = "";
    const cancel = $("#atlasMemoryCancel");
    if (cancel) cancel.hidden = true;
    const title = $("#atlasMemoryFormTitle");
    if (title) title.textContent = "เพิ่มความจำของโปรเจกต์";
  }

  function editMemory(id) {
    const memory = memories.find((entry) => entry.id === id);
    if (!memory) return;
    $("#atlasMemoryId").value = memory.id;
    $("#atlasMemoryTitle").value = memory.title;
    $("#atlasMemoryKind").value = memory.kind;
    $("#atlasMemoryTags").value = memory.tags.join(", ");
    $("#atlasMemoryContent").value = memory.content;
    $("#atlasMemoryCancel").hidden = false;
    $("#atlasMemoryFormTitle").textContent = "แก้ไขความจำ";
    $("#atlasMemoryTitle").focus();
  }

  async function saveMemory(event) {
    event.preventDefault();
    const id = $("#atlasMemoryId")?.value || "";
    const existing = memories.find((entry) => entry.id === id);
    const record = normalizeMemory({
      id,
      title: $("#atlasMemoryTitle")?.value,
      kind: $("#atlasMemoryKind")?.value,
      tags: String($("#atlasMemoryTags")?.value || "").split(","),
      content: $("#atlasMemoryContent")?.value,
      source: "Atlas",
      createdAt: existing?.createdAt,
      updatedAt: Date.now()
    });
    if (!record) {
      setStatus("error", "กรอก title และ content ให้ครบ");
      return;
    }
    try {
      memories = [record, ...memories.filter((entry) => entry.id !== record.id)].sort((a, b) => b.updatedAt - a.updatedAt);
      await putMemory(record);
      resetMemoryForm();
      renderAll();
      setStatus("ready", `บันทึก Project Memory แล้ว · ${memoryBackend === "indexeddb" ? "IndexedDB" : "localStorage"}`);
    } catch (error) {
      setStatus("error", `บันทึกไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
    }
  }

  async function deleteMemory(id) {
    const memory = memories.find((entry) => entry.id === id);
    if (!memory || !window.confirm(`ลบ Project Memory “${memory.title}”?`)) return;
    try {
      memories = memories.filter((entry) => entry.id !== id);
      await removeMemory(id);
      renderAll();
      setStatus("ready", "ลบ Project Memory แล้ว");
    } catch (error) {
      setStatus("error", `ลบไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
    }
  }

  function setStatus(state, value) {
    const status = $("#atlasStatus");
    if (!status) return;
    status.dataset.state = state;
    status.textContent = value;
  }

  async function loadManifest() {
    try {
      const response = await fetch("./atlas/project-index.json", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.resources)) {
        throw new Error("invalid_atlas_manifest");
      }
      manifest = payload;
      projectDocuments = flattenManifest(payload);
      renderAll();
      setStatus("ready", `INDEX READY · ${projectDocuments.length} resources · keyword search · ไม่มี vector index`);
    } catch (error) {
      setStatus("error", `โหลด Atlas ไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)} · เปิดผ่าน HTTP server`);
    }
  }

  function readText(file) {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Cannot read file"));
      reader.readAsText(file);
    });
  }

  async function importMemories(file) {
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 2 MB");
      const parsed = JSON.parse(await readText(file));
      const input = Array.isArray(parsed) ? parsed : parsed.records;
      if (!Array.isArray(input)) throw new Error("ไม่พบ records array");
      const records = input.slice(0, 500).map(normalizeMemory).filter(Boolean);
      if (!records.length) throw new Error("ไม่มี memory ที่นำเข้าได้");
      if (!window.confirm(`นำเข้า ${records.length} memories? ID ซ้ำจะถูกอัปเดต`)) return;
      for (const record of records) await putMemory(record);
      const merged = new Map(memories.map((memory) => [memory.id, memory]));
      records.forEach((memory) => merged.set(memory.id, memory));
      memories = [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt);
      if (memoryBackend === "localStorage") localStorage.setItem(MEMORY_FALLBACK_KEY, JSON.stringify(memories));
      renderAll();
      setStatus("ready", `นำเข้า ${records.length} memories แล้ว`);
    } catch (error) {
      setStatus("error", `Import ไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
    }
  }

  function exportContext() {
    if (!manifest) {
      setStatus("error", "Atlas ยังไม่พร้อม");
      return;
    }
    const includeShop = Boolean($("#atlasIncludeShop")?.checked);
    if (includeShop && !window.confirm("Context pack จะรวม Shop AI Knowledge ซึ่งอาจมีข้อมูลลูกค้า ต้องการส่งออกหรือไม่?")) return;
    const pack = makeContextPack({
      index: manifest,
      documents: allDocuments(),
      memoryRecords: memories,
      knowledgeRecords: shopKnowledge,
      query: $("#atlasSearch")?.value || "",
      category: filter,
      includeShop
    });
    downloadJson(pack, `motorboy-project-context-${new Date().toISOString().slice(0, 10)}.json`);
    setStatus("ready", `Export context pack แล้ว · ${pack.resources.length} resources · ${pack.memories.length} memories`);
  }

  function bind() {
    if (!$("#atlas")) return;
    renderAll();
    loadManifest();
    loadMemories().then(renderAll);
    loadShopKnowledge();

    $("#atlasSearch")?.addEventListener("input", renderResults);
    for (const button of document.querySelectorAll("[data-atlas-filter]")) {
      button.addEventListener("click", () => {
        filter = button.dataset.atlasFilter || "all";
        for (const candidate of document.querySelectorAll("[data-atlas-filter]")) {
          const active = candidate === button;
          candidate.classList.toggle("active", active);
          candidate.setAttribute("aria-pressed", String(active));
        }
        renderResults();
      });
    }
    $("#atlasMemoryForm")?.addEventListener("submit", saveMemory);
    $("#atlasMemoryCancel")?.addEventListener("click", resetMemoryForm);
    $("#atlasExportContext")?.addEventListener("click", exportContext);
    $("#atlasExportMemories")?.addEventListener("click", () => {
      downloadJson({
        schemaVersion: 1,
        type: "motorboy-project-memory",
        exportedAt: new Date().toISOString(),
        records: memories
      }, `motorboy-project-memory-${new Date().toISOString().slice(0, 10)}.json`);
    });
    $("#atlasImportMemories")?.addEventListener("click", () => $("#atlasMemoryFile")?.click());
    $("#atlasMemoryFile")?.addEventListener("change", async (event) => {
      await importMemories(event.target.files?.[0]);
      event.target.value = "";
    });
  }

  window.MotorBoyAtlas = Object.freeze({
    flattenManifest,
    searchDocuments,
    normalizeMemory,
    makeContextPack,
    modelInventory,
    constants: Object.freeze({
      memoryDb: MEMORY_DB,
      memoryStore: MEMORY_STORE,
      memoryFallbackKey: MEMORY_FALLBACK_KEY,
      shopDb: SHOP_DB,
      shopStore: SHOP_STORE
    })
  });

  bind();
})();
