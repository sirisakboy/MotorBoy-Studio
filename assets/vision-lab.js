/* MotorBoy Studio — teach a small visual classifier from local video frames.
 * Features are compact color/texture descriptors, not a deep vision model.
 * Video never leaves the browser; audio and semantic scene understanding are
 * intentionally not claimed.
 */
(() => {
  "use strict";

  const DATASET_KEY = "motorboy.studio.visionLab.frames.v1";
  const MODEL_KEY = "motorboy.studio.visionLab.model.v1";
  const MODEL_TYPE = "motorboy-visual-centroid-v1";
  const MAX_FRAMES = 96;
  const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
  const FEATURE_COUNT = 56;
  const $ = (selector) => document.querySelector(selector);

  function cleanLabel(value) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 32);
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

  function normalizeFrames(input) {
    const source = Array.isArray(input) ? input : input?.frames;
    if (!Array.isArray(source)) return { frames: [], skipped: 0 };
    const frames = [];
    let skipped = 0;
    for (const [index, raw] of source.slice(0, MAX_FRAMES * 2).entries()) {
      const label = cleanLabel(raw?.label);
      const features = Array.isArray(raw?.features)
        ? raw.features.map(Number).filter(Number.isFinite).slice(0, FEATURE_COUNT)
        : [];
      if (!label || features.length !== FEATURE_COUNT) {
        skipped += 1;
        continue;
      }
      frames.push({
        id: String(raw?.id || `frame-${index}`).replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 90),
        label,
        features,
        thumb: typeof raw?.thumb === "string" && /^data:image\/(?:jpeg|png|webp);base64,/.test(raw.thumb)
          ? raw.thumb.slice(0, 120_000)
          : "",
        time: Number.isFinite(Number(raw?.time)) ? Math.max(0, Number(raw.time)) : 0,
        source: String(raw?.source || "video").slice(0, 80),
        createdAt: typeof raw?.createdAt === "string" ? raw.createdAt : new Date().toISOString()
      });
      if (frames.length >= MAX_FRAMES) break;
    }
    return { frames, skipped };
  }

  function frameHash(frames) {
    let hash = 0x811c9dc5;
    for (const frame of frames) {
      const value = `${frame.label}\u0000${frame.time}\u0000${frame.features.map((item) => item.toFixed(3)).join(",")}`;
      for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
    }
    return hash.toString(36);
  }

  function mean(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }

  function distance(features, centroid, scales) {
    let total = 0;
    for (let index = 0; index < features.length; index += 1) {
      total += ((features[index] - centroid[index]) / scales[index]) ** 2;
    }
    return Math.sqrt(total / features.length);
  }

  function fitCentroids(frames, labels) {
    const centroids = Object.create(null);
    for (const label of labels) {
      const members = frames.filter((frame) => frame.label === label);
      centroids[label] = Array.from({ length: FEATURE_COUNT }, (_unused, feature) => (
        mean(members.map((frame) => frame.features[feature]))
      ));
    }
    return centroids;
  }

  function fitScales(frames, labels) {
    // Pooled within-class variation estimates which visual descriptors are
    // stable for a label. Between-class variance must not down-weight the
    // very features that separate the labels.
    return Array.from({ length: FEATURE_COUNT }, (_unused, feature) => {
      let squared = 0;
      let count = 0;
      for (const label of labels) {
        const values = frames.filter((frame) => frame.label === label).map((frame) => frame.features[feature]);
        const average = mean(values);
        squared += values.reduce((sum, value) => sum + (value - average) ** 2, 0);
        count += values.length;
      }
      return Math.max(0.04, Math.sqrt(count ? squared / count : 0));
    });
  }

  function nearestLabel(features, centroids, scales, labels) {
    const ranked = labels
      .map((label) => ({ label, distance: distance(features, centroids[label], scales) }))
      .sort((a, b) => a.distance - b.distance);
    return ranked[0]?.label || null;
  }

  function trainVisualModel(input) {
    const { frames } = normalizeFrames(input);
    const counts = new Map();
    for (const frame of frames) counts.set(frame.label, (counts.get(frame.label) || 0) + 1);
    const labels = [...counts.keys()].sort();
    if (labels.length < 2) throw new Error("ต้องมีอย่างน้อย 2 labels");
    if (labels.some((label) => counts.get(label) < 2)) throw new Error("แต่ละ label ต้องมีอย่างน้อย 2 เฟรม");
    const scales = fitScales(frames, labels);
    const centroids = fitCentroids(frames, labels);
    let correct = 0;
    let evaluated = 0;
    for (const frame of frames) {
      const training = frames.filter((candidate) => candidate.id !== frame.id);
      const foldLabels = labels.filter((label) => training.some((candidate) => candidate.label === label));
      if (foldLabels.length !== labels.length) continue;
      const foldCentroids = fitCentroids(training, foldLabels);
      const foldScales = fitScales(training, foldLabels);
      const predicted = nearestLabel(frame.features, foldCentroids, foldScales, foldLabels);
      if (predicted === frame.label) correct += 1;
      evaluated += 1;
    }
    const distances = [];
    for (let left = 0; left < labels.length; left += 1) {
      for (let right = left + 1; right < labels.length; right += 1) {
        distances.push(distance(centroids[labels[left]], centroids[labels[right]], scales));
      }
    }
    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      trainedAt: new Date().toISOString(),
      featureCount: FEATURE_COUNT,
      labels,
      labelCounts: Object.fromEntries(labels.map((label) => [label, counts.get(label)])),
      centroids,
      scales,
      temperature: Math.max(0.12, mean(distances) * 0.6),
      datasetHash: frameHash(frames),
      metrics: {
        method: "leave-one-out",
        accuracy: evaluated ? correct / evaluated : null,
        samples: evaluated
      },
      note: "Color/texture frame classifier. Relative scores are not semantic confidence."
    };
  }

  function predictVisual(model, features) {
    if (!model || model.type !== MODEL_TYPE || !Array.isArray(features) || features.length !== FEATURE_COUNT) return [];
    const rows = model.labels.map((label) => ({
      label,
      distance: distance(features, model.centroids[label], model.scales)
    })).sort((a, b) => a.distance - b.distance);
    if (!rows.length) return [];
    const best = rows[0].distance;
    const temperature = Math.max(0.05, Number(model.temperature) || 0.2);
    const weighted = rows.map((row) => ({
      label: row.label,
      weight: Math.exp(-(row.distance - best) / temperature)
    }));
    const total = weighted.reduce((sum, row) => sum + row.weight, 0) || 1;
    return weighted.map((row) => ({ label: row.label, score: row.weight / total }));
  }

  function loadFrames() {
    return normalizeFrames(loadJson(DATASET_KEY, { frames: [] })).frames;
  }

  function loadModel() {
    const raw = loadJson(MODEL_KEY, null);
    if (!raw || raw.type !== MODEL_TYPE || !Array.isArray(raw.labels) || raw.labels.length < 2) return null;
    if (!raw.centroids || !Array.isArray(raw.scales) || raw.scales.length !== FEATURE_COUNT) return null;
    return raw;
  }

  let frames = loadFrames();
  let model = loadModel();
  let objectUrl = null;
  let sampling = false;

  function setState(selector, state, text) {
    const element = $(selector);
    if (!element) return;
    element.dataset.state = state;
    element.textContent = text;
  }

  function renderFrames() {
    const list = $("#visionFrameList");
    if (!list) return;
    list.replaceChildren();
    for (const frame of frames.slice().reverse()) {
      const card = document.createElement("article");
      card.className = "vision-frame";
      if (frame.thumb) {
        const image = document.createElement("img");
        image.src = frame.thumb;
        image.alt = `เฟรม label ${frame.label}`;
        image.loading = "lazy";
        card.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "vision-frame-placeholder";
        placeholder.textContent = "FRAME";
        card.append(placeholder);
      }
      const copy = document.createElement("div");
      const label = document.createElement("b");
      label.textContent = frame.label;
      const time = document.createElement("small");
      time.textContent = `${frame.time.toFixed(1)}s`;
      copy.append(label, time);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "model-example-remove";
      remove.textContent = "ลบ";
      remove.setAttribute("aria-label", `ลบเฟรม ${frame.label}`);
      remove.addEventListener("click", () => {
        frames = frames.filter((candidate) => candidate.id !== frame.id);
        saveJson(DATASET_KEY, { frames });
        renderAll();
        setState("#visionDataStatus", "idle", "ลบเฟรมแล้ว · เทรนใหม่เพื่ออัปเดตโมเดล");
      });
      card.append(copy, remove);
      list.append(card);
    }
    if (!frames.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีเฟรม — เปิดวิดีโอ ใส่ label แล้วเก็บหรือสุ่มเฟรม";
      list.append(empty);
    }
  }

  function renderAll() {
    const counts = new Map();
    frames.forEach((frame) => counts.set(frame.label, (counts.get(frame.label) || 0) + 1));
    const labels = [...counts.keys()];
    const setText = (selector, value) => {
      const element = $(selector);
      if (element) element.textContent = value;
    };
    setText("#visionFrameCount", String(frames.length).padStart(2, "0"));
    setText("#visionLabelCount", String(labels.length).padStart(2, "0"));
    setText("#visionFeatureCount", String(FEATURE_COUNT));
    setText("#visionAccuracy", Number.isFinite(model?.metrics?.accuracy)
      ? `${Math.round(model.metrics.accuracy * 100)}%`
      : "—");
    setText("#visionModelType", model ? "VISUAL CENTROID" : "NOT TRAINED");
    setText("#visionTrainedAt", model?.trainedAt ? new Date(model.trainedAt).toLocaleString("th-TH") : "ยังไม่มีโมเดล");
    setText("#visionValidation", model?.metrics?.method || "—");
    setText("#visionDatasetHash", model?.datasetHash ? model.datasetHash.toUpperCase() : "—");
    const stale = Boolean(model && model.datasetHash !== frameHash(frames));
    setText("#visionStaleWarning", stale ? "ชุดเฟรมเปลี่ยนหลังเทรน — เทรนใหม่ก่อนใช้ผลจำแนก" : "");
    const status = $("#visionModelStatus");
    if (status) {
      status.dataset.state = stale ? "warning" : model ? "ready" : "idle";
      status.textContent = stale ? "STALE MODEL" : model ? "MODEL READY" : "NO MODEL";
    }
    const exportButton = $("#visionExport");
    if (exportButton) exportButton.disabled = !model;
    const datalist = $("#visionLabelSuggestions");
    if (datalist) {
      datalist.replaceChildren(...labels.sort().map((label) => {
        const option = document.createElement("option");
        option.value = label;
        return option;
      }));
    }
    renderFrames();
  }

  function featuresFromRgba(pixels) {
    if (!pixels || pixels.length < 64 * 64 * 4) throw new Error("pixel buffer ไม่ครบ 64x64");
    const features = [];
    for (let cellY = 0; cellY < 4; cellY += 1) {
      for (let cellX = 0; cellX < 4; cellX += 1) {
        let red = 0;
        let green = 0;
        let blue = 0;
        let count = 0;
        for (let y = cellY * 16; y < (cellY + 1) * 16; y += 1) {
          for (let x = cellX * 16; x < (cellX + 1) * 16; x += 1) {
            const offset = (y * 64 + x) * 4;
            red += pixels[offset] / 255;
            green += pixels[offset + 1] / 255;
            blue += pixels[offset + 2] / 255;
            count += 1;
          }
        }
        features.push(red / count, green / count, blue / count);
      }
    }
    const histogram = Array(8).fill(0);
    for (let index = 0; index < 64 * 64 * 4; index += 4) {
      const gray = (pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114) / 255;
      histogram[Math.min(7, Math.floor(gray * 8))] += 1;
    }
    features.push(...histogram.map((count) => count / (64 * 64)));
    return features;
  }

  function extractFromVideo(video) {
    const canvas = $("#visionCanvas");
    if (!canvas || !video.videoWidth || !video.videoHeight) throw new Error("วิดีโอยังไม่พร้อม");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("เบราว์เซอร์ไม่รองรับ canvas 2D");
    canvas.width = 64;
    canvas.height = 64;
    context.drawImage(video, 0, 0, 64, 64);
    const pixels = context.getImageData(0, 0, 64, 64).data;
    const features = featuresFromRgba(pixels);
    const thumbCanvas = document.createElement("canvas");
    thumbCanvas.width = 96;
    thumbCanvas.height = 72;
    const thumbContext = thumbCanvas.getContext("2d");
    thumbContext.drawImage(video, 0, 0, 96, 72);
    return {
      features,
      thumb: thumbCanvas.toDataURL("image/jpeg", 0.68)
    };
  }

  function captureFrame(label, allowDuplicate = true) {
    const video = $("#visionVideo");
    if (!video?.src) throw new Error("เปิดไฟล์วิดีโอก่อน");
    const clean = cleanLabel(label);
    if (!clean) throw new Error("ใส่ label ก่อนเก็บเฟรม");
    if (frames.length >= MAX_FRAMES) throw new Error(`เก็บได้สูงสุด ${MAX_FRAMES} เฟรม`);
    const time = Number(video.currentTime) || 0;
    if (!allowDuplicate && frames.some((frame) => Math.abs(frame.time - time) < 0.05 && frame.source === "video")) return false;
    const extracted = extractFromVideo(video);
    frames.push({
      id: globalThis.crypto?.randomUUID?.() || `frame-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      label: clean,
      features: extracted.features,
      thumb: extracted.thumb,
      time,
      source: "video",
      createdAt: new Date().toISOString()
    });
    return true;
  }

  function seekVideo(video, time) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("seek timeout"));
      }, 4_000);
      const done = () => {
        cleanup();
        resolve();
      };
      const cleanup = () => {
        clearTimeout(timer);
        video.removeEventListener("seeked", done);
      };
      video.addEventListener("seeked", done);
      video.currentTime = time;
    });
  }

  async function sampleFrames() {
    if (sampling) return;
    const video = $("#visionVideo");
    const label = cleanLabel($("#visionLabel")?.value);
    if (!video?.src || !Number.isFinite(video.duration) || video.duration <= 0) {
      setState("#visionDataStatus", "error", "เปิดวิดีโอและรอ metadata ก่อน");
      return;
    }
    if (!label) {
      setState("#visionDataStatus", "error", "ใส่ label ก่อนสุ่มเฟรม");
      return;
    }
    sampling = true;
    const button = $("#visionSample");
    if (button) button.disabled = true;
    const originalTime = video.currentTime;
    const count = Math.min(12, MAX_FRAMES - frames.length);
    let added = 0;
    try {
      for (let index = 0; index < count; index += 1) {
        const ratio = (index + 1) / (count + 1);
        const time = Math.min(video.duration - 0.05, Math.max(0, video.duration * ratio));
        setState("#visionDataStatus", "working", `กำลังเก็บเฟรม ${index + 1}/${count}…`);
        await seekVideo(video, time);
        if (captureFrame(label, false)) added += 1;
      }
      saveJson(DATASET_KEY, { frames });
      renderAll();
      setState("#visionDataStatus", "ready", `เก็บ ${added} เฟรมจากวิดีโอ · label ${label}`);
    } catch (error) {
      saveJson(DATASET_KEY, { frames });
      renderAll();
      setState("#visionDataStatus", "error", `สุ่มเฟรมไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
    } finally {
      try {
        await seekVideo(video, Math.min(originalTime, video.duration));
      } catch {
        // The current frame can remain at the last sampled position.
      }
      sampling = false;
      if (button) button.disabled = false;
    }
  }

  function train() {
    try {
      model = trainVisualModel(frames);
      saveJson(MODEL_KEY, model);
      renderAll();
      const accuracy = Number.isFinite(model.metrics.accuracy) ? ` · LOOCV ${Math.round(model.metrics.accuracy * 100)}%` : "";
      setState("#visionTrainStatus", "ready", `TRAINED · ${frames.length} เฟรม · ${model.labels.length} labels${accuracy}`);
    } catch (error) {
      setState("#visionTrainStatus", "error", `เทรนไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
    }
  }

  function classifyCurrent() {
    if (!model) {
      setState("#visionTrainStatus", "error", "เทรนโมเดลก่อนจำแนกเฟรม");
      return;
    }
    try {
      const video = $("#visionVideo");
      const features = extractFromVideo(video).features;
      const predictions = predictVisual(model, features).slice(0, 4);
      const list = $("#visionPredictionList");
      list?.replaceChildren();
      for (const prediction of predictions) {
        const item = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = prediction.label;
        const progress = document.createElement("progress");
        progress.max = 1;
        progress.value = prediction.score;
        progress.setAttribute("aria-label", `${prediction.label} ${(prediction.score * 100).toFixed(1)}%`);
        const value = document.createElement("b");
        value.textContent = `${(prediction.score * 100).toFixed(1)}%`;
        item.append(label, progress, value);
        list?.append(item);
      }
      setState("#visionTrainStatus", "ready", "จำแนกเฟรมปัจจุบันแล้ว · คะแนนเป็น relative visual similarity");
    } catch (error) {
      setState("#visionTrainStatus", "error", `จำแนกไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
    }
  }

  function exportModel() {
    if (!model) return;
    const blob = new Blob([JSON.stringify(model, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "motorboy-visual-frame-model.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function bind() {
    if (!$("#vision-lab")) return;
    renderAll();
    $("#visionOpen")?.addEventListener("click", () => $("#visionFile")?.click());
    $("#visionFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("video/")) {
        setState("#visionDataStatus", "error", "รองรับเฉพาะไฟล์วิดีโอ");
        return;
      }
      if (file.size > MAX_VIDEO_BYTES) {
        setState("#visionDataStatus", "error", "ไฟล์วิดีโอใหญ่เกิน 250 MB");
        return;
      }
      const video = $("#visionVideo");
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(file);
      video.src = objectUrl;
      video.load();
      try {
        if (video.readyState < 1) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("metadata timeout")), 8_000);
            video.addEventListener("loadedmetadata", () => {
              clearTimeout(timer);
              resolve();
            }, { once: true });
            video.addEventListener("error", () => {
              clearTimeout(timer);
              reject(new Error("วิดีโอเปิดไม่ได้"));
            }, { once: true });
          });
        }
        setState("#visionDataStatus", "ready", `เปิด ${file.name} · ${video.duration.toFixed(1)} วินาที · ไม่มีการอัปโหลด`);
      } catch (error) {
        setState("#visionDataStatus", "error", String(error?.message || error));
      }
    });
    $("#visionCapture")?.addEventListener("click", () => {
      try {
        captureFrame($("#visionLabel")?.value);
        saveJson(DATASET_KEY, { frames });
        renderAll();
        setState("#visionDataStatus", "ready", `เก็บเฟรม ${($("#visionVideo")?.currentTime || 0).toFixed(1)}s แล้ว`);
      } catch (error) {
        setState("#visionDataStatus", "error", String(error?.message || error));
      }
    });
    $("#visionSample")?.addEventListener("click", sampleFrames);
    $("#visionTrain")?.addEventListener("click", train);
    $("#visionClassify")?.addEventListener("click", classifyCurrent);
    $("#visionExport")?.addEventListener("click", exportModel);
    $("#visionClear")?.addEventListener("click", () => {
      if (!window.confirm("ลบเฟรมทั้งหมดที่สอนไว้? โมเดลที่เทรนไว้จะยังอยู่")) return;
      frames = [];
      saveJson(DATASET_KEY, { frames });
      renderAll();
      setState("#visionDataStatus", "idle", "ลบชุดเฟรมแล้ว");
    });
  }

  window.MotorBoyVisionLab = Object.freeze({
    MODEL_TYPE,
    FEATURE_COUNT,
    MAX_FRAMES,
    normalizeFrames,
    frameHash,
    featuresFromRgba,
    trainVisualModel,
    predictVisual
  });

  bind();
})();
