/* MotorBoy Studio — Finance & Revenue Model Lab.
 * Browser-local ridge regression for daily time-series forecasting and
 * educational walk-forward/paper backtests. No order, payment, or trading API
 * is called. Market data connectors are read-only and allowlisted server-side.
 */
(() => {
  "use strict";

  const DATASET_KEY = "motorboy.studio.financeLab.dataset.v1";
  const MODEL_KEY = "motorboy.studio.financeLab.model.v1";
  const HISTORY_KEY = "motorboy.studio.financeLab.history.v1";
  const MODEL_TYPE = "motorboy-finance-ridge-v1";
  const MIN_POINTS = 40;
  const MAX_POINTS = 2_000;
  const LAGS = 5;
  const $ = (selector) => document.querySelector(selector);

  function syntheticPoints(count = 180) {
    const start = Date.UTC(2025, 0, 1);
    let state = 123456789;
    let value = 1_200;
    return Array.from({ length: count }, (_unused, index) => {
      // Deterministic random-walk-like demo data. It intentionally has no
      // guaranteed trend or profit so the UI does not imply an easy win.
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      const noise = (state / 4_294_967_296 - 0.5) * 22;
      value = Math.max(50, value + noise + Math.sin(index / 12) * 1.5);
      return {
        t: new Date(start + index * 86_400_000).toISOString(),
        close: Number(value.toFixed(2))
      };
    });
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

  function parseTime(value) {
    if (value instanceof Date) {
      const time = value.getTime();
      return Number.isFinite(time) ? time : null;
    }
    const text = String(value || "").trim();
    const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
    if (compact) {
      const parsedDate = Date.parse(`${compact[1]}-${compact[2]}-${compact[3]}T00:00:00Z`);
      return Number.isFinite(parsedDate) ? parsedDate : null;
    }
    if (typeof value === "number" || /^\d+(\.\d+)?$/.test(text)) {
      const numeric = Number(value);
      if (!Number.isFinite(numeric) || numeric <= 0) return null;
      return numeric < 100_000_000_000 ? numeric * 1_000 : numeric;
    }
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function normalizePoints(input) {
    const source = Array.isArray(input)
      ? input
      : Array.isArray(input?.points) ? input.points
        : Array.isArray(input?.data) ? input.data : [];
    const byTime = new Map();
    let skipped = 0;
    for (const raw of source.slice(0, MAX_POINTS * 2)) {
      const time = parseTime(raw?.t ?? raw?.timestamp ?? raw?.date ?? raw?.time ?? raw?.datetime ?? raw?.ds);
      const value = raw?.close ?? raw?.price ?? raw?.value ?? raw?.revenue ?? raw?.sales ?? raw?.y;
      const close = typeof value === "number" ? value : Number(String(value ?? "").replace(/,/g, "").trim());
      if (time === null || !Number.isFinite(close) || close <= 0) {
        skipped += 1;
        continue;
      }
      byTime.set(time, { t: new Date(time).toISOString(), close });
    }
    const points = [...byTime.entries()]
      .sort((a, b) => a[0] - b[0])
      .map((entry) => entry[1])
      .slice(-MAX_POINTS);
    return { points, skipped };
  }

  function parseDelimited(text) {
    const sample = String(text || "").slice(0, 4_096);
    const firstLine = sample.split(/\r?\n/, 1)[0] || "";
    const candidates = [",", ";", "\t"];
    const delimiter = candidates
      .map((candidate) => ({ candidate, count: firstLine.split(candidate).length }))
      .sort((a, b) => b.count - a.count)[0].candidate;
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const input = String(text || "").replace(/^\uFEFF/, "");
    for (let index = 0; index < input.length; index += 1) {
      const char = input[index];
      if (quoted) {
        if (char === '"' && input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
        } else {
          field += char;
        }
      } else if (char === '"' && !field) {
        quoted = true;
      } else if (char === delimiter) {
        row.push(field);
        field = "";
      } else if (char === "\n") {
        row.push(field.replace(/\r$/, ""));
        if (row.some((cell) => cell.trim())) rows.push(row);
        row = [];
        field = "";
      } else {
        field += char;
      }
    }
    row.push(field.replace(/\r$/, ""));
    if (row.some((cell) => cell.trim())) rows.push(row);
    return rows;
  }

  function parseCsv(text) {
    const rows = parseDelimited(text).slice(0, MAX_POINTS * 2 + 2);
    if (!rows.length) return { points: [], skipped: 0 };
    const headers = rows[0].map((cell) => cell.trim().toLowerCase());
    const asciiHeaders = headers.map((header) => header.replace(/[^a-z0-9_]/g, ""));
    const timeNames = ["date", "time", "timestamp", "datetime", "t", "ds", "วันที่", "เวลา"];
    const valueNames = ["close", "price", "value", "revenue", "sales", "y", "ราคา", "มูลค่า", "ยอดขาย", "รายรับ"];
    let timeIndex = headers.findIndex((header, index) => timeNames.includes(header) || timeNames.includes(asciiHeaders[index]));
    let valueIndex = headers.findIndex((header, index) => valueNames.includes(header) || valueNames.includes(asciiHeaders[index]));
    let start = 0;
    if (timeIndex >= 0 && valueIndex >= 0) {
      start = 1;
    } else {
      timeIndex = 0;
      valueIndex = 1;
    }
    return normalizePoints(rows.slice(start).map((row) => ({
      t: row[timeIndex],
      close: row[valueIndex]
    })));
  }

  function datasetHash(points) {
    const input = points.map((point) => `${point.t}\u0000${point.close}`).join("\u0001");
    let hash = 0x811c9dc5;
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
  }

  function mean(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }

  function standardDeviation(values) {
    if (values.length < 2) return 0;
    const average = mean(values);
    return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
  }

  function returnsFor(points) {
    const returns = [];
    for (let index = 1; index < points.length; index += 1) {
      returns.push(Math.log(points[index].close / points[index - 1].close));
    }
    return returns;
  }

  function featuresAt(points, returns, targetIndex, lags = LAGS) {
    const lagReturns = [];
    for (let lag = 1; lag <= lags; lag += 1) lagReturns.push(returns[targetIndex - lag] || 0);
    const recent = returns.slice(targetIndex - lags, targetIndex);
    const anchor = points[targetIndex - lags]?.close;
    return [
      ...lagReturns,
      mean(recent),
      standardDeviation(recent),
      anchor > 0 ? Math.log(points[targetIndex].close / anchor) : 0
    ];
  }

  function buildSamples(points, lags = LAGS) {
    const returns = returnsFor(points);
    const samples = [];
    for (let target = lags; target <= points.length - 2; target += 1) {
      samples.push({
        target,
        x: featuresAt(points, returns, target, lags),
        y: returns[target]
      });
    }
    return { samples, returns };
  }

  function solveLinear(matrix, vector) {
    const size = vector.length;
    const augmented = matrix.map((row, index) => [...row, vector[index]]);
    for (let column = 0; column < size; column += 1) {
      let pivot = column;
      for (let row = column + 1; row < size; row += 1) {
        if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
      }
      if (Math.abs(augmented[pivot][column]) < 1e-12) return Array(size).fill(0);
      [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
      for (let row = column + 1; row < size; row += 1) {
        const factor = augmented[row][column] / augmented[column][column];
        for (let cell = column; cell <= size; cell += 1) augmented[row][cell] -= factor * augmented[column][cell];
      }
    }
    const solution = Array(size).fill(0);
    for (let row = size - 1; row >= 0; row -= 1) {
      let value = augmented[row][size];
      for (let column = row + 1; column < size; column += 1) value -= augmented[row][column] * solution[column];
      solution[row] = value / augmented[row][row];
    }
    return solution.map((value) => Number.isFinite(value) ? value : 0);
  }

  function fitRidge(samples, featureCount, lambda = 1) {
    const means = Array(featureCount).fill(0);
    const scales = Array(featureCount).fill(1);
    for (let feature = 0; feature < featureCount; feature += 1) {
      const values = samples.map((sample) => sample.x[feature]);
      means[feature] = mean(values);
      scales[feature] = Math.max(standardDeviation(values), 1e-8);
    }
    const targetMean = mean(samples.map((sample) => sample.y));
    const matrix = Array.from({ length: featureCount }, () => Array(featureCount).fill(0));
    const vector = Array(featureCount).fill(0);
    for (const sample of samples) {
      const x = sample.x.map((value, index) => (value - means[index]) / scales[index]);
      const y = sample.y - targetMean;
      for (let row = 0; row < featureCount; row += 1) {
        vector[row] += x[row] * y;
        for (let column = 0; column < featureCount; column += 1) matrix[row][column] += x[row] * x[column];
      }
    }
    for (let index = 0; index < featureCount; index += 1) matrix[index][index] += lambda;
    return { means, scales, weights: solveLinear(matrix, vector), targetMean };
  }

  function predictReturn(model, features) {
    if (!Array.isArray(model?.weights) || !Array.isArray(features)) return 0;
    let value = Number(model.targetMean) || 0;
    for (let index = 0; index < model.weights.length; index += 1) {
      const normalized = ((Number(features[index]) || 0) - model.means[index]) / model.scales[index];
      value += model.weights[index] * normalized;
    }
    return Math.max(-0.5, Math.min(0.5, value));
  }

  function paperBacktest(validation, costBps) {
    const cost = Math.max(0, Math.min(500, Number(costBps) || 0)) / 10_000;
    let equity = 1;
    let buyHold = 1;
    let previousPosition = 0;
    let peak = 1;
    let maxDrawdown = 0;
    let trades = 0;
    let exposed = 0;
    for (const row of validation) {
      const position = row.predictedReturn > 0 ? 1 : 0;
      if (position !== previousPosition) {
        equity *= 1 - cost;
        trades += 1;
        previousPosition = position;
      }
      if (position) exposed += 1;
      equity *= 1 + position * row.actualReturn;
      buyHold *= 1 + row.actualReturn;
      peak = Math.max(peak, equity);
      maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak - equity) / peak : 0);
    }
    return {
      totalReturn: equity - 1,
      buyHoldReturn: buyHold - 1,
      maxDrawdown,
      trades,
      exposure: validation.length ? exposed / validation.length : 0,
      costBps: Math.round(cost * 10_000),
      method: "long-flat-paper-simulation"
    };
  }

  function trainModel(input, options = {}) {
    const normalized = normalizePoints(input);
    const points = normalized.points;
    if (points.length < MIN_POINTS) throw new Error(`ต้องมีข้อมูลอย่างน้อย ${MIN_POINTS} จุด`);
    const lags = LAGS;
    const { samples, returns } = buildSamples(points, lags);
    const split = Math.floor(samples.length * 0.75);
    if (split < 15 || samples.length - split < 5) throw new Error("ข้อมูลไม่พอสำหรับ walk-forward validation");
    const training = samples.slice(0, split);
    const validation = samples.slice(split);
    const fitted = fitRidge(training, 8, 1);
    const draft = { ...fitted, lags };
    const rows = validation.map((sample) => {
      const predictedReturn = predictReturn(draft, sample.x);
      const actualReturn = Math.exp(sample.y) - 1;
      const previousClose = points[sample.target].close;
      return {
        t: points[sample.target + 1].t,
        predictedReturn,
        actualReturn,
        predictedClose: previousClose * Math.exp(predictedReturn),
        actualClose: points[sample.target + 1].close
      };
    });
    const errors = rows.map((row) => row.predictedClose - row.actualClose);
    const baselineErrors = rows.map((row, index) => points[validation[index].target].close - row.actualClose);
    const directionMatches = rows.filter((row) => (row.predictedReturn > 0) === (row.actualReturn > 0)).length;
    const residualStd = standardDeviation(rows.map((row) => row.predictedReturn - row.actualReturn));
    const backtest = paperBacktest(rows, options.costBps ?? 15);
    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      trainedAt: new Date().toISOString(),
      asset: String(options.asset || "Custom series").slice(0, 80),
      provider: String(options.provider || "manual").slice(0, 32),
      interval: "1d",
      pointCount: points.length,
      datasetHash: datasetHash(points),
      featureNames: ["lag-1", "lag-2", "lag-3", "lag-4", "lag-5", "mean-5", "volatility-5", "momentum-5"],
      ...fitted,
      metrics: {
        method: "walk-forward-75-25",
        trainSamples: training.length,
        samples: validation.length,
        mae: mean(errors.map((error) => Math.abs(error))),
        rmse: Math.sqrt(mean(errors.map((error) => error ** 2))),
        directionalAccuracy: directionMatches / rows.length,
        baselineMae: mean(baselineErrors.map((error) => Math.abs(error))),
        residualStd,
        backtest
      },
      validation: rows,
      last: {
        t: points[points.length - 1].t,
        close: points[points.length - 1].close,
        features: featuresAt(points, returns, points.length - 1, lags)
      },
      disclaimer: "Educational forecast and paper simulation only. Not financial advice; past performance does not guarantee future results."
    };
  }

  function forecastNext(model) {
    if (!model || model.type !== MODEL_TYPE || !model.last) return null;
    const predictedReturn = predictReturn(model, model.last.features);
    const sigma = Math.max(0, Number(model.metrics?.residualStd) || 0);
    const lastClose = Number(model.last.close);
    if (!Number.isFinite(lastClose) || lastClose <= 0) return null;
    return {
      lastClose,
      predictedReturn,
      close: lastClose * Math.exp(predictedReturn),
      low: lastClose * Math.exp(predictedReturn - sigma),
      high: lastClose * Math.exp(predictedReturn + sigma),
      residualStd: sigma
    };
  }

  function loadDataset() {
    const stored = loadJson(DATASET_KEY, null);
    if (stored?.points) {
      const normalized = normalizePoints(stored.points);
      if (normalized.points.length) {
        return {
          points: normalized.points,
          source: String(stored.source || "imported").slice(0, 32),
          symbol: String(stored.symbol || "custom").slice(0, 64),
          fetchedAt: typeof stored.fetchedAt === "string" ? stored.fetchedAt : null
        };
      }
    }
    return { points: syntheticPoints(), source: "synthetic", symbol: "DEMO", fetchedAt: null };
  }

  function loadModel() {
    const raw = loadJson(MODEL_KEY, null);
    if (!raw || raw.type !== MODEL_TYPE || !Array.isArray(raw.weights) || raw.weights.length !== 8) return null;
    if (!raw.metrics || !raw.metrics.backtest || !Number.isFinite(raw.metrics.mae)) return null;
    if (!Array.isArray(raw.means) || !Array.isArray(raw.scales) || !Array.isArray(raw.weights)) return null;
    if (raw.means.length !== 8 || raw.scales.length !== 8 || raw.weights.length !== 8) return null;
    if (!raw.last || !Number.isFinite(raw.last.close) || !Array.isArray(raw.last.features) || raw.last.features.length !== 8) return null;
    return raw;
  }

  let dataset = loadDataset();
  let model = loadModel();
  let history = loadJson(HISTORY_KEY, []);
  if (!Array.isArray(history)) history = [];
  let training = false;

  function formatNumber(value, digits = 2) {
    return Number.isFinite(value)
      ? value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })
      : "—";
  }

  function formatPercent(value, digits = 1) {
    return Number.isFinite(value) ? `${(value * 100).toFixed(digits)}%` : "—";
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function setState(selector, state, value) {
    const element = $(selector);
    if (!element) return;
    element.dataset.state = state;
    element.textContent = value;
  }

  function renderChart(forecast) {
    const svg = $("#financeChart");
    if (!svg) return;
    svg.replaceChildren();
    const points = dataset.points.slice(-120);
    if (points.length < 2) return;
    const values = points.map((point) => point.close);
    if (forecast) values.push(forecast.close);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const spread = Math.max(max - min, 1e-9);
    const width = 600;
    const height = 180;
    const x = (index) => (index / Math.max(points.length - 1 + (forecast ? 1 : 0), 1)) * (width - 20) + 10;
    const y = (value) => height - 12 - ((value - min) / spread) * (height - 28);
    const actual = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    actual.setAttribute("points", points.map((point, index) => `${x(index).toFixed(1)},${y(point.close).toFixed(1)}`).join(" "));
    actual.setAttribute("class", "finance-line-actual");
    svg.append(actual);
    if (forecast) {
      const projection = document.createElementNS("http://www.w3.org/2000/svg", "line");
      projection.setAttribute("x1", x(points.length - 1));
      projection.setAttribute("y1", y(points[points.length - 1].close));
      projection.setAttribute("x2", x(points.length));
      projection.setAttribute("y2", y(forecast.close));
      projection.setAttribute("class", "finance-line-forecast");
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", x(points.length));
      dot.setAttribute("cy", y(forecast.close));
      dot.setAttribute("r", "4");
      dot.setAttribute("class", "finance-forecast-dot");
      svg.append(projection, dot);
    }
    svg.setAttribute("aria-label", `กราฟอนุกรมเวลา ${points.length} จุด ล่าสุด ${points[points.length - 1].close}`);
  }

  function renderHistory() {
    const list = $("#financeHistoryList");
    if (!list) return;
    list.replaceChildren();
    for (const run of history.slice(0, 6)) {
      const row = document.createElement("li");
      const time = document.createElement("time");
      time.dateTime = run.at;
      time.textContent = new Date(run.at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
      const detail = document.createElement("span");
      detail.textContent = `${run.points} จุด · MAE ${formatNumber(run.mae)} · ทิศทาง ${formatPercent(run.directionalAccuracy, 0)}`;
      row.append(time, detail);
      list.append(row);
    }
    if (!history.length) {
      const empty = document.createElement("li");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีประวัติการเทรนโมเดลการเงิน";
      list.append(empty);
    }
  }

  function renderAll() {
    const first = dataset.points[0];
    const last = dataset.points[dataset.points.length - 1];
    setText("#financePointCount", String(dataset.points.length).padStart(2, "0"));
    setText("#financeTrainSamples", String(model?.metrics?.trainSamples || 0).padStart(2, "0"));
    setText("#financeValidationSamples", String(model?.metrics?.samples || 0).padStart(2, "0"));
    setText("#financeDataRange", first && last
      ? `${first.t.slice(0, 10)} → ${last.t.slice(0, 10)}`
      : "—");
    setText("#financeDataSource", `${dataset.source.toUpperCase()} · ${dataset.symbol}`);
    setText("#financeModelType", model ? "RIDGE REGRESSION" : "NOT TRAINED");
    setText("#financeTrainedAt", model?.trainedAt ? new Date(model.trainedAt).toLocaleString("th-TH") : "ยังไม่มีโมเดล");
    setText("#financeDatasetHash", model?.datasetHash ? model.datasetHash.toUpperCase() : "—");
    setText("#financeValidationMethod", model?.metrics?.method || "—");
    setText("#financeMae", model ? formatNumber(model.metrics.mae) : "—");
    setText("#financeRmse", model ? formatNumber(model.metrics.rmse) : "—");
    setText("#financeDirection", model ? formatPercent(model.metrics.directionalAccuracy) : "—");
    setText("#financeBaseline", model ? formatNumber(model.metrics.baselineMae) : "—");
    setText("#financePaperReturn", model ? formatPercent(model.metrics.backtest.totalReturn) : "—");
    setText("#financeBuyHold", model ? formatPercent(model.metrics.backtest.buyHoldReturn) : "—");
    setText("#financeDrawdown", model ? formatPercent(model.metrics.backtest.maxDrawdown) : "—");
    setText("#financeTrades", model ? String(model.metrics.backtest.trades) : "—");
    const stale = Boolean(model && model.datasetHash !== datasetHash(dataset.points));
    setText("#financeStaleWarning", stale ? "ข้อมูลเปลี่ยนหลังเทรน — เทรนใหม่ก่อนใช้ผลประมาณการ" : "");
    const exportButton = $("#financeExport");
    if (exportButton) exportButton.disabled = !model;
    const status = $("#financeArtifactStatus");
    if (status) {
      status.dataset.state = stale ? "warning" : model ? "ready" : "idle";
      status.textContent = stale ? "STALE MODEL" : model ? "MODEL READY" : "NO MODEL";
    }
    const forecast = model ? forecastNext(model) : null;
    setText("#financeForecastClose", forecast ? formatNumber(forecast.close) : "—");
    setText("#financeForecastRange", forecast ? `${formatNumber(forecast.low)} – ${formatNumber(forecast.high)}` : "—");
    setText("#financeForecastReturn", forecast ? formatPercent(forecast.predictedReturn, 2) : "—");
    renderChart(forecast);
    renderHistory();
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

  function readText(file) {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Cannot read file"));
      reader.readAsText(file);
    });
  }

  function usePoints(points, metadata, message) {
    if (points.length < 2) throw new Error("ไม่พบข้อมูล date/time และ close/value ที่ถูกต้อง");
    dataset = {
      points,
      source: metadata.source,
      symbol: metadata.symbol,
      fetchedAt: metadata.fetchedAt || null
    };
    saveJson(DATASET_KEY, dataset);
    renderAll();
    setState("#financeDataStatus", "ready", message);
  }

  function train() {
    if (training) return;
    training = true;
    const button = $("#financeTrain");
    if (button) button.disabled = true;
    setState("#financeTrainStatus", "working", "กำลังเทรนและ walk-forward backtest ในเบราว์เซอร์…");
    setTimeout(() => {
      try {
        const costBps = Math.max(0, Math.min(500, Number($("#financeCostBps")?.value) || 0));
        model = trainModel(dataset.points, {
          costBps,
          asset: `${dataset.source}:${dataset.symbol}`,
          provider: dataset.source
        });
        saveJson(MODEL_KEY, model);
        history = [{
          at: model.trainedAt,
          points: model.pointCount,
          mae: model.metrics.mae,
          directionalAccuracy: model.metrics.directionalAccuracy
        }, ...history].slice(0, 6);
        saveJson(HISTORY_KEY, history);
        renderAll();
        setState("#financeTrainStatus", "ready", `TRAINED · ${model.metrics.trainSamples} train · ${model.metrics.samples} validation · ไม่มีการส่งคำสั่งซื้อขาย`);
      } catch (error) {
        setState("#financeTrainStatus", "error", `เทรนไม่สำเร็จ: ${String(error?.message || error).slice(0, 140)}`);
      } finally {
        training = false;
        if (button) button.disabled = false;
      }
    }, 30);
  }

  async function responseJson(response) {
    const type = typeof response.headers?.get === "function"
      ? String(response.headers.get("content-type") || "").toLowerCase()
      : "application/json";
    if (type && !type.includes("json")) throw new Error("static_host_or_non_json_response");
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return payload;
  }

  async function loadProviders() {
    try {
      const response = await fetch("/api/market-data?providers=1", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      const payload = await responseJson(response);
      const options = [...document.querySelectorAll("#financeProvider option")];
      for (const provider of payload.providers || []) {
        const option = options.find((candidate) => candidate.value === provider.id);
        if (option) {
          option.textContent = `${provider.name}${provider.auth === "none" ? " · PUBLIC" : provider.configured ? " · KEY READY" : " · KEY REQUIRED"}`;
        }
      }
      setText("#financeProviderNote", "Public market data ผ่าน same-origin API · ไม่มี order/payment/trading endpoint · ข้อมูลอาจล่าช้า");
    } catch {
      setText("#financeProviderNote", "Static/API offline: นำเข้า CSV หรือ JSON ได้ แต่ตัวดึงข้อมูลตลาดต้องมี serverless API");
    }
  }

  async function fetchMarketData() {
    const provider = $("#financeProvider")?.value || "coingecko";
    const symbol = $("#financeSymbol")?.value.trim() || "";
    const days = $("#financeDays")?.value || "180";
    const button = $("#financeFetch");
    if (button) button.disabled = true;
    setState("#financeDataStatus", "working", "กำลังดึงข้อมูล read-only ผ่าน same-origin API…");
    try {
      const query = new URLSearchParams({ provider, symbol, days });
      const response = await fetch(`/api/market-data?${query}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      const payload = await responseJson(response);
      const normalized = normalizePoints(payload.points);
      usePoints(normalized.points, {
        source: payload.provider,
        symbol: payload.symbol,
        fetchedAt: payload.fetchedAt
      }, `โหลด ${normalized.points.length} จุดจาก ${payload.providerName} · เทรนใหม่เพื่ออัปเดตโมเดล`);
    } catch (error) {
      setState("#financeDataStatus", "error", `ดึงข้อมูลไม่สำเร็จ: ${String(error?.message || error).slice(0, 140)}`);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function bind() {
    if (!$("#finance-lab")) return;
    renderAll();
    loadProviders();

    $("#financeTrain")?.addEventListener("click", train);
    $("#financeFetch")?.addEventListener("click", fetchMarketData);
    $("#financeProvider")?.addEventListener("change", (event) => {
      const hints = { coingecko: "bitcoin", binance: "BTCUSDT", alphavantage: "IBM", twelvedata: "AAPL" };
      const symbol = $("#financeSymbol");
      if (symbol) symbol.value = hints[event.target.value] || "";
    });
    $("#financeSample")?.addEventListener("click", () => {
      usePoints(syntheticPoints(), { source: "synthetic", symbol: "DEMO" }, "โหลดข้อมูลสังเคราะห์ 180 จุด · ไม่ใช่ราคาตลาดจริง");
    });
    $("#financeApplyCsv")?.addEventListener("click", () => {
      try {
        const parsed = parseCsv($("#financeCsv")?.value || "");
        usePoints(parsed.points, { source: "csv", symbol: "CUSTOM" }, `นำเข้า ${parsed.points.length} จุด · ข้าม ${parsed.skipped} แถว`);
      } catch (error) {
        setState("#financeDataStatus", "error", String(error?.message || error));
      }
    });
    $("#financeImport")?.addEventListener("click", () => $("#financeFile")?.click());
    $("#financeFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 1 MB");
        const text = await readText(file);
        const parsed = /\.json$/i.test(file.name) || text.trim().startsWith("{") || text.trim().startsWith("[")
          ? normalizePoints(JSON.parse(text))
          : parseCsv(text);
        usePoints(parsed.points, { source: "file", symbol: file.name.slice(0, 64) }, `นำเข้า ${parsed.points.length} จุด · ข้าม ${parsed.skipped} แถว`);
      } catch (error) {
        setState("#financeDataStatus", "error", `Import ไม่สำเร็จ: ${String(error?.message || error).slice(0, 140)}`);
      } finally {
        event.target.value = "";
      }
    });
    $("#financeExport")?.addEventListener("click", () => {
      if (model) downloadJson(model, "motorboy-finance-model.json");
    });
  }

  window.MotorBoyFinanceLab = Object.freeze({
    MODEL_TYPE,
    MIN_POINTS,
    syntheticPoints,
    normalizePoints,
    parseCsv,
    datasetHash,
    buildSamples,
    trainModel,
    forecastNext,
    paperBacktest
  });

  bind();
})();
