/* MotorBoy Studio — browser-local intent model training and connectivity checks.
 * No training text, model, or test prompt is sent to a server. This trains a
 * compact Naive Bayes classifier, not a generative LLM or an LLM fine-tune.
 */
(() => {
  "use strict";

  const DATASET_KEY = "motorboy.studio.modelLab.dataset.v1";
  const MODEL_KEY = "motorboy.studio.modelLab.model.v1";
  const HISTORY_KEY = "motorboy.studio.modelLab.history.v1";
  const MAX_EXAMPLES = 500;
  const MAX_TEXT = 500;
  const MAX_LABELS = 40;
  const MODEL_TYPE = "motorboy-intent-naive-bayes";
  const $ = (selector) => document.querySelector(selector);

  const DEFAULT_EXAMPLES = [
    { label: "dtc", text: "ไฟเครื่องโชว์รหัส P0300" },
    { label: "dtc", text: "อ่านค่า DTC จาก ECU" },
    { label: "dtc", text: "เครื่องสะดุดมีรหัสขัดข้อง" },
    { label: "parts", text: "มีผ้าเบรก Wave 125i ไหม" },
    { label: "parts", text: "เช็กราคาแบตเตอรี่ 12V" },
    { label: "parts", text: "สั่งโซ่สเตอร์รุ่น Click" },
    { label: "appointment", text: "จองคิวซ่อมวันพรุ่งนี้" },
    { label: "appointment", text: "ขอนัดส่งรถบ่ายสอง" },
    { label: "appointment", text: "ดูคิวงานวันนี้" },
    { label: "billing", text: "ออกบิลค่าแรงกับค่าอะไหล่" },
    { label: "billing", text: "ประเมินราคาซ่อมเบื้องต้น" },
    { label: "billing", text: "สรุปยอดใบแจ้งหนี้" },
    { label: "general", text: "สวัสดีครับ" },
    { label: "general", text: "ช่วยอธิบายระบบชาร์จ" },
    { label: "general", text: "วันนี้วันอะไร" }
  ];

  let dataset = loadDataset();
  let model = loadModel();
  let history = loadHistory();
  let training = false;

  function cleanLabel(value) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 32);
  }

  function cleanText(value) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, MAX_TEXT);
  }

  function makeId(index = 0) {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `example-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function normalizeExamples(input) {
    const source = Array.isArray(input) ? input : input?.examples;
    if (!Array.isArray(source)) return { examples: [], skipped: 0 };
    const seen = new Set();
    const examples = [];
    let skipped = 0;
    for (const [index, raw] of source.slice(0, MAX_EXAMPLES * 2).entries()) {
      const label = cleanLabel(raw?.label);
      const text = cleanText(raw?.text);
      const key = `${label.toLowerCase()}\u0000${text.toLowerCase()}`;
      if (!label || !text || seen.has(key)) {
        skipped += 1;
        continue;
      }
      seen.add(key);
      examples.push({
        id: String(raw?.id || makeId(index)).replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 90) || makeId(index),
        label,
        text
      });
      if (examples.length >= MAX_EXAMPLES) break;
    }
    return { examples, skipped };
  }

  function loadJson(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function loadDataset() {
    const stored = loadJson(DATASET_KEY, null);
    if (stored) return normalizeExamples(stored).examples;
    return DEFAULT_EXAMPLES.map((example, index) => ({
      ...example,
      id: `seed-${index + 1}`
    }));
  }

  function loadHistory() {
    const stored = loadJson(HISTORY_KEY, []);
    return Array.isArray(stored) ? stored.slice(0, 6) : [];
  }

  function tokenize(value) {
    const normalized = String(value || "").normalize("NFKC").toLowerCase().slice(0, 1000);
    const units = normalized.match(/[a-z0-9]+|[\u0e00-\u0e7f]+/g) || [];
    const tokens = [];
    for (const unit of units) {
      if (/^[a-z0-9]+$/.test(unit)) {
        if (unit.length > 1) tokens.push(`w:${unit}`);
        continue;
      }
      const chars = Array.from(unit);
      if (chars.length <= 24) tokens.push(`w:${unit}`);
      for (const size of [2, 3]) {
        for (let index = 0; index <= chars.length - size; index += 1) {
          tokens.push(`t${size}:${chars.slice(index, index + size).join("")}`);
        }
      }
    }
    return [...new Set(tokens)].slice(0, 450);
  }

  function datasetHash(examples) {
    const input = examples.map((example) => `${example.label}\u0000${example.text}`).join("\u0001");
    let hash = 0x811c9dc5;
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
  }

  function buildModel(examples) {
    const labels = Object.create(null);
    const vocabulary = new Set();
    for (const example of examples) {
      const stats = labels[example.label] || { docs: 0, tokens: Object.create(null) };
      stats.docs += 1;
      for (const token of tokenize(example.text)) {
        stats.tokens[token] = (stats.tokens[token] || 0) + 1;
        vocabulary.add(token);
      }
      labels[example.label] = stats;
    }
    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      trainedAt: new Date().toISOString(),
      totalDocs: examples.length,
      labels,
      vocabulary: [...vocabulary].sort(),
      vocabularySize: vocabulary.size,
      datasetHash: datasetHash(examples),
      metrics: null
    };
  }

  function predict(modelInput, text) {
    if (!modelInput || modelInput.type !== MODEL_TYPE || !modelInput.labels) return [];
    const names = Object.keys(modelInput.labels);
    if (!names.length || !modelInput.totalDocs) return [];
    const vocabulary = new Set(modelInput.vocabulary || []);
    const tokens = tokenize(text).filter((token) => vocabulary.has(token));
    const scores = names.map((label) => {
      const stats = modelInput.labels[label];
      if (!stats || !Number.isFinite(stats.docs) || stats.docs <= 0) {
        return { label, score: -Infinity };
      }
      let score = Math.log(stats.docs / modelInput.totalDocs);
      for (const token of tokens) {
        const count = Number(stats.tokens?.[token]) || 0;
        score += Math.log((count + 1) / (stats.docs + 2));
      }
      return { label, score };
    });
    const finite = scores.filter((entry) => Number.isFinite(entry.score));
    if (!finite.length) return names.map((label) => ({ label, probability: 1 / names.length }));
    const max = Math.max(...finite.map((entry) => entry.score));
    const weighted = scores.map((entry) => ({
      label: entry.label,
      weight: Number.isFinite(entry.score) ? Math.exp(entry.score - max) : 0
    }));
    const total = weighted.reduce((sum, entry) => sum + entry.weight, 0) || 1;
    return weighted
      .map((entry) => ({ label: entry.label, probability: entry.weight / total }))
      .sort((a, b) => b.probability - a.probability);
  }

  function crossValidate(examples) {
    const counts = new Map();
    examples.forEach((example) => { counts.set(example.label, (counts.get(example.label) || 0) + 1); });
    const eligible = examples
      .map((example, index) => ({ example, index }))
      .filter(({ example }) => counts.get(example.label) >= 2);
    const uniqueLabels = new Set(examples.map((example) => example.label));
    if (eligible.length < 2 || uniqueLabels.size < 2) {
      return { accuracy: null, samples: eligible.length, method: "insufficient-data" };
    }
    const stride = Math.max(1, Math.ceil(eligible.length / 80));
    const evaluated = eligible.filter((_entry, index) => index % stride === 0).slice(0, 80);
    let correct = 0;
    for (const { example, index } of evaluated) {
      const fold = buildModel(examples.filter((_item, itemIndex) => itemIndex !== index));
      const prediction = predict(fold, example.text)[0];
      if (prediction?.label === example.label) correct += 1;
    }
    return {
      accuracy: correct / evaluated.length,
      samples: evaluated.length,
      method: stride === 1 ? "leave-one-out" : "sampled-leave-one-out"
    };
  }

  function normalizeModel(raw) {
    if (!raw || raw.type !== MODEL_TYPE || !raw.labels || typeof raw.labels !== "object" || Array.isArray(raw.labels)) return null;
    const labels = Object.create(null);
    const names = Object.keys(raw.labels).slice(0, MAX_LABELS);
    if (!names.length) return null;
    for (const name of names) {
      const stats = raw.labels[name];
      const docs = Math.max(0, Math.floor(Number(stats?.docs) || 0));
      if (!docs) return null;
      const tokens = Object.create(null);
      for (const [token, count] of Object.entries(stats?.tokens || {}).slice(0, 30_000)) {
        const safeCount = Math.floor(Number(count));
        if (typeof token === "string" && token.length <= 120 && Number.isFinite(safeCount) && safeCount > 0) {
          tokens[token] = Math.min(safeCount, 1_000_000);
        }
      }
      labels[name] = { docs, tokens };
    }
    const vocabulary = Array.isArray(raw.vocabulary)
      ? raw.vocabulary.filter((token) => typeof token === "string" && token.length <= 120).slice(0, 30_000)
      : [];
    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      trainedAt: typeof raw.trainedAt === "string" ? raw.trainedAt.slice(0, 40) : new Date().toISOString(),
      totalDocs: Math.max(1, Math.floor(Number(raw.totalDocs) || 0)),
      labels,
      vocabulary,
      vocabularySize: vocabulary.length,
      datasetHash: typeof raw.datasetHash === "string" ? raw.datasetHash.slice(0, 24) : "",
      metrics: raw.metrics && typeof raw.metrics === "object" ? {
        accuracy: Number.isFinite(raw.metrics.accuracy) ? Math.min(1, Math.max(0, raw.metrics.accuracy)) : null,
        samples: Math.max(0, Math.floor(Number(raw.metrics.samples) || 0)),
        method: String(raw.metrics.method || "imported").slice(0, 40)
      } : null
    };
  }

  function loadModel() {
    return normalizeModel(loadJson(MODEL_KEY, null));
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function setState(selector, state, text) {
    const element = $(selector);
    if (!element) return;
    element.dataset.state = state;
    element.textContent = text;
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

  async function readText(file) {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Cannot read file"));
      reader.readAsText(file);
    });
  }

  function renderDataset() {
    const list = $("#modelDatasetList");
    if (!list) return;
    list.replaceChildren();
    const recent = dataset.slice(-12).reverse();
    for (const example of recent) {
      const row = document.createElement("article");
      row.className = "model-example";
      const copy = document.createElement("div");
      copy.className = "model-example-copy";
      const label = document.createElement("b");
      label.textContent = example.label;
      const text = document.createElement("span");
      text.textContent = example.text;
      copy.append(label, text);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "model-example-remove";
      remove.setAttribute("aria-label", `ลบตัวอย่าง ${example.label}`);
      remove.textContent = "ลบ";
      remove.addEventListener("click", () => {
        dataset = dataset.filter((item) => item.id !== example.id);
        persistDataset();
        renderAll();
        setState("#modelTrainStatus", "idle", "DATASET CHANGED · เทรนใหม่ก่อนใช้งานโมเดลล่าสุด");
      });
      row.append(copy, remove);
      list.append(row);
    }
    if (!recent.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีตัวอย่างข้อมูล — เพิ่มอย่างน้อย 2 label เพื่อเริ่มเทรน";
      list.append(empty);
    }
    setText("#modelDatasetCount", String(dataset.length).padStart(2, "0"));
    setText("#modelLabelCount", String(new Set(dataset.map((example) => example.label)).size).padStart(2, "0"));
    setText("#modelDatasetShown", dataset.length > 12 ? `แสดง 12 ล่าสุดจาก ${dataset.length}` : `${dataset.length} ตัวอย่าง`);
    const labels = [...new Set(dataset.map((example) => example.label))].sort();
    const datalist = $("#modelLabelSuggestions");
    if (datalist) datalist.replaceChildren(...labels.map((value) => {
      const option = document.createElement("option");
      option.value = value;
      return option;
    }));
  }

  function renderModel() {
    const stale = Boolean(model && model.datasetHash !== datasetHash(dataset));
    setText("#modelVocabCount", String(model?.vocabularySize || 0).padStart(2, "0"));
    setText("#modelAccuracy", model?.metrics?.accuracy === null || model?.metrics?.accuracy === undefined
      ? "—"
      : `${Math.round(model.metrics.accuracy * 100)}%`);
    setText("#modelType", model ? "NAIVE BAYES" : "NOT TRAINED");
    setText("#modelTrainedAt", model?.trainedAt ? new Date(model.trainedAt).toLocaleString("th-TH") : "ยังไม่มีโมเดล");
    setText("#modelDatasetHash", model?.datasetHash ? model.datasetHash.toUpperCase() : "—");
    setText("#modelValidationMethod", model?.metrics?.method || "—");
    setText("#modelStaleWarning", stale ? "โมเดลถูกเทรนจาก dataset คนละชุด — เทรนใหม่เพื่อให้ตรงกับข้อมูลปัจจุบัน" : "");
    const exportButton = $("#modelExport");
    if (exportButton) exportButton.disabled = !model;
    const testButton = $("#modelTestRun");
    if (testButton) testButton.disabled = !model;
    setState(
      "#modelArtifactStatus",
      stale ? "warning" : model ? "ready" : "idle",
      stale ? "STALE MODEL" : model ? "MODEL READY" : "NO MODEL"
    );
  }

  function renderHistory() {
    const list = $("#modelHistoryList");
    if (!list) return;
    list.replaceChildren();
    for (const run of history) {
      const row = document.createElement("li");
      const when = document.createElement("time");
      when.dateTime = run.at;
      when.textContent = new Date(run.at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
      const detail = document.createElement("span");
      const accuracy = Number.isFinite(run.accuracy) ? ` · ${Math.round(run.accuracy * 100)}%` : "";
      detail.textContent = `${run.examples} ตัวอย่าง · ${run.labels} labels${accuracy}`;
      row.append(when, detail);
      list.append(row);
    }
    if (!history.length) {
      const row = document.createElement("li");
      row.className = "model-empty";
      row.textContent = "ยังไม่มีประวัติการเทรน";
      list.append(row);
    }
  }

  function renderAll() {
    renderDataset();
    renderModel();
    renderHistory();
  }

  function persistDataset() {
    return saveJson(DATASET_KEY, dataset);
  }

  function persistModel() {
    return saveJson(MODEL_KEY, model);
  }

  function persistHistory() {
    return saveJson(HISTORY_KEY, history);
  }

  function train() {
    if (training) return;
    if (dataset.length < 2 || new Set(dataset.map((example) => example.label)).size < 2) {
      setState("#modelTrainStatus", "error", "ต้องมีอย่างน้อย 2 ตัวอย่าง และ 2 labels ก่อนเทรน");
      return;
    }
    training = true;
    const button = $("#modelTrain");
    if (button) button.disabled = true;
    setState("#modelTrainStatus", "working", "กำลังเทรนในเบราว์เซอร์ · ไม่มีการส่งข้อมูลออกนอกเครื่อง");
    setTimeout(() => {
      try {
        model = buildModel(dataset);
        model.metrics = crossValidate(dataset);
        persistModel();
        const accuracy = model.metrics.accuracy;
        history = [{
          at: model.trainedAt,
          examples: dataset.length,
          labels: Object.keys(model.labels).length,
          accuracy
        }, ...history].slice(0, 6);
        persistHistory();
        renderAll();
        const score = accuracy === null ? "ยังไม่มีชุดประเมิน" : `LOOCV ${Math.round(accuracy * 100)}%`;
        setState("#modelTrainStatus", "ready", `TRAINED · ${dataset.length} ตัวอย่าง · ${score}`);
      } catch (error) {
        setState("#modelTrainStatus", "error", `เทรนไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
      } finally {
        training = false;
        if (button) button.disabled = false;
      }
    }, 30);
  }

  function renderPredictions(text) {
    const list = $("#modelPredictionList");
    if (!list) return;
    list.replaceChildren();
    const predictions = predict(model, text).slice(0, 5);
    if (!predictions.length) {
      const empty = document.createElement("li");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีโมเดลสำหรับทำนาย";
      list.append(empty);
      return;
    }
    for (const prediction of predictions) {
      const item = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = prediction.label;
      const progress = document.createElement("progress");
      progress.max = 1;
      progress.value = prediction.probability;
      progress.setAttribute("aria-label", `${prediction.label} ${(prediction.probability * 100).toFixed(1)}%`);
      const value = document.createElement("b");
      value.textContent = `${(prediction.probability * 100).toFixed(1)}%`;
      item.append(label, progress, value);
      list.append(item);
    }
  }

  function bind() {
    if (!$("#model-lab")) return;
    renderAll();

    $("#modelExampleForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const label = cleanLabel($("#modelExampleLabel").value);
      const text = cleanText($("#modelExampleText").value);
      if (!label || !text) {
        setState("#modelTrainStatus", "error", "กรอก label และข้อความตัวอย่างให้ครบ");
        return;
      }
      if (dataset.some((example) => example.label === label && example.text === text)) {
        setState("#modelTrainStatus", "error", "มีตัวอย่างนี้ใน dataset แล้ว");
        return;
      }
      if (dataset.length >= MAX_EXAMPLES) {
        setState("#modelTrainStatus", "error", `dataset เต็มแล้ว (${MAX_EXAMPLES} ตัวอย่าง)`);
        return;
      }
      dataset.push({ id: makeId(), label, text });
      persistDataset();
      event.target.reset();
      renderAll();
      setState("#modelTrainStatus", "idle", "เพิ่มตัวอย่างแล้ว · กดเทรนเพื่ออัปเดตโมเดล");
      $("#modelExampleLabel").focus();
    });

    $("#modelTrain")?.addEventListener("click", train);
    $("#modelResetSeed")?.addEventListener("click", () => {
      if (!window.confirm("แทนที่ dataset ปัจจุบันด้วยข้อมูลตัวอย่างเริ่มต้น?")) return;
      dataset = DEFAULT_EXAMPLES.map((example, index) => ({ ...example, id: `seed-${index + 1}` }));
      persistDataset();
      renderAll();
      setState("#modelTrainStatus", "idle", "โหลดข้อมูลตัวอย่างแล้ว · กดเทรนเพื่อสร้างโมเดล");
    });
    $("#modelClearDataset")?.addEventListener("click", () => {
      if (!window.confirm("ลบ dataset ทั้งหมดในเบราว์เซอร์นี้? โมเดลที่เทรนไว้จะยังอยู่")) return;
      dataset = [];
      persistDataset();
      renderAll();
      setState("#modelTrainStatus", "idle", "ลบ dataset แล้ว · โมเดลเดิมยังอยู่แต่ไม่ตรงกับข้อมูลใหม่");
    });
    $("#modelDatasetExport")?.addEventListener("click", () => {
      downloadJson({ schemaVersion: 1, type: "motorboy-intent-dataset", examples: dataset }, "motorboy-intent-dataset.json");
    });
    $("#modelExport")?.addEventListener("click", () => {
      if (model) downloadJson(model, "motorboy-intent-model.json");
    });

    $("#modelDatasetImport")?.addEventListener("click", () => $("#modelDatasetFile").click());
    $("#modelDatasetFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 1024 * 1024) throw new Error("ไฟล์ dataset ใหญ่เกิน 1 MB");
        const parsed = JSON.parse(await readText(file));
        const normalized = normalizeExamples(parsed);
        if (!normalized.examples.length) throw new Error("ไม่พบตัวอย่างที่มี label และ text");
        if (!window.confirm(`นำเข้า ${normalized.examples.length} ตัวอย่างและแทนที่ dataset ปัจจุบัน?`)) return;
        dataset = normalized.examples;
        persistDataset();
        renderAll();
        setState("#modelTrainStatus", "idle", `นำเข้าแล้ว ${normalized.examples.length} ตัวอย่าง · ข้าม ${normalized.skipped} รายการ`);
      } catch (error) {
        setState("#modelTrainStatus", "error", `Import ไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
      } finally {
        event.target.value = "";
      }
    });

    $("#modelImport")?.addEventListener("click", () => $("#modelFile").click());
    $("#modelFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 2 * 1024 * 1024) throw new Error("ไฟล์โมเดลใหญ่เกิน 2 MB");
        const imported = normalizeModel(JSON.parse(await readText(file)));
        if (!imported) throw new Error("รูปแบบโมเดลไม่ถูกต้อง");
        model = imported;
        persistModel();
        renderAll();
        setState("#modelTrainStatus", "ready", "นำเข้าโมเดลแล้ว · ตรวจสอบคำเตือน dataset ก่อนใช้งาน");
      } catch (error) {
        setState("#modelTrainStatus", "error", `Import model ไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
      } finally {
        event.target.value = "";
      }
    });

    $("#modelTestForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = cleanText($("#modelTestInput").value);
      if (!text || !model) return;
      renderPredictions(text);
      setText("#modelTestEcho", text);
    });

    $("#mcpCheck")?.addEventListener("click", checkMcp);
    $("#pluginCheck")?.addEventListener("click", checkPlugins);
  }

  async function responseJson(response) {
    const type = typeof response.headers?.get === "function"
      ? String(response.headers.get("content-type") || "").toLowerCase()
      : "";
    if (type && !type.includes("json")) throw new Error("static_host_or_non_json_response");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return payload;
  }

  async function checkMcp() {
    const button = $("#mcpCheck");
    if (button) button.disabled = true;
    setState("#mcpStatus", "working", "CHECKING");
    try {
      const healthResponse = await fetch("/api/mcp/health", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      const health = await responseJson(healthResponse);
      const rpcResponse = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ jsonrpc: "2.0", id: "studio-check", method: "tools/list", params: {} })
      });
      const rpc = await responseJson(rpcResponse);
      if (rpc.error) throw new Error(rpc.error.message || "MCP tools/list failed");
      const tools = Array.isArray(rpc.result?.tools) ? rpc.result.tools : [];
      if (!health.ok || health.endpoint !== "/api/mcp") throw new Error("invalid_mcp_health");
      renderMcpTools(tools);
      setState("#mcpStatus", "ready", `ONLINE · ${tools.length} TOOLS`);
      setText("#mcpTransport", `${health.protocolVersion} · ${health.transport}`);
      setText("#mcpNote", health.readOnly
        ? "Read-only JSON-RPC · ไม่มี shell, filesystem, credential หรือข้อมูลลูกค้า"
        : "ตรวจสอบสิทธิ์ของ server ก่อนเชื่อมต่อ");
    } catch (error) {
      renderMcpTools([]);
      setState("#mcpStatus", "error", "UNAVAILABLE");
      setText("#mcpTransport", "—");
      setText("#mcpNote", `ยังเชื่อมต่อ MCP ไม่ได้: ${String(error?.message || error).slice(0, 120)} · static host ต้องมี API function`);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function renderMcpTools(tools) {
    const list = $("#mcpToolList");
    if (!list) return;
    list.replaceChildren();
    for (const tool of tools) {
      const item = document.createElement("li");
      const name = document.createElement("code");
      name.textContent = String(tool.name || "");
      const description = document.createElement("span");
      description.textContent = String(tool.description || "");
      item.append(name, description);
      list.append(item);
    }
    if (!tools.length) {
      const item = document.createElement("li");
      item.className = "model-empty";
      item.textContent = "ยังไม่มีผลตรวจสอบ MCP";
      list.append(item);
    }
  }

  async function checkPlugins() {
    const button = $("#pluginCheck");
    if (button) button.disabled = true;
    setState("#pluginStatus", "working", "SCANNING");
    try {
      const response = await fetch("/api/plugins", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      const inventory = await responseJson(response);
      const plugins = Array.isArray(inventory.plugins) ? inventory.plugins : [];
      const external = Array.isArray(inventory.externalPlugins) ? inventory.externalPlugins : [];
      renderPlugins(plugins, external);
      setState("#pluginStatus", "ready", `${plugins.length} BUILT-IN · ${external.length} EXTERNAL`);
      setText("#pluginRuntime", inventory.externalPluginRuntime === "not-installed"
        ? "ไม่มี external plugin runtime · ไม่โหลดโค้ดปลั๊กอินจากภายนอก"
        : String(inventory.externalPluginRuntime || "unknown"));
    } catch (error) {
      renderPlugins([], []);
      setState("#pluginStatus", "error", "UNAVAILABLE");
      setText("#pluginRuntime", `ตรวจสอบ plugin inventory ไม่ได้: ${String(error?.message || error).slice(0, 120)}`);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function renderPlugins(plugins, external) {
    const list = $("#pluginList");
    if (!list) return;
    list.replaceChildren();
    for (const plugin of [...plugins, ...external]) {
      const item = document.createElement("article");
      item.className = "plugin-item";
      const head = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = String(plugin.name || plugin.id || "Plugin");
      const badge = document.createElement("b");
      badge.textContent = `${String(plugin.kind || "builtin").toUpperCase()} · ${String(plugin.status || "unknown").toUpperCase()}`;
      head.append(name, badge);
      const description = document.createElement("p");
      description.textContent = String(plugin.description || "");
      const permissions = document.createElement("small");
      const values = Array.isArray(plugin.permissions) ? plugin.permissions.map(String) : [];
      permissions.textContent = `v${String(plugin.version || "?")} · ${values.join(", ") || "no permissions"}`;
      item.append(head, description, permissions);
      list.append(item);
    }
    if (!plugins.length && !external.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีผลตรวจสอบปลั๊กอิน";
      list.append(empty);
    }
  }

  window.MotorBoyModelLab = Object.freeze({
    tokenize,
    buildModel,
    predict,
    crossValidate,
    normalizeExamples,
    normalizeModel,
    datasetHash,
    MODEL_TYPE,
    storageKeys: Object.freeze({ dataset: DATASET_KEY, model: MODEL_KEY, history: HISTORY_KEY })
  });

  bind();
})();
