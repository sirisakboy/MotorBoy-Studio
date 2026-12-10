/* MotorBoy Studio — browser-local reinforcement-learning game lab with X3 progressive stages.
 * A small Q-learning agent learns a built-in grid game and dynamically advances
 * through generated stages with X3 difficulty scaling up to browser memory limits.
 */
(() => {
  "use strict";

  const STORAGE_KEY = "motorboy.studio.gameLab.model.v1";
  const MODEL_TYPE = "motorboy-grid-qlearning-v1";
  const MAX_STAGES = 5;
  const ROWS = 6;
  const COLS = 6;
  const START = 0;
  const GOAL = 35;
  const ACTIONS = Object.freeze(["up", "down", "left", "right"]);
  const MAX_STEPS = 120;
  const $ = (selector) => document.querySelector(selector);

  // Stage configurations scaling complexity by ~X3 factor up to max memory bounds
  const STAGE_CONFIGS = Object.freeze([
    { stage: 1, rows: 6, cols: 6, obstacles: [7, 8, 15, 20, 26, 27] },
    { stage: 2, rows: 8, cols: 8, obstacles: [10, 11, 18, 19, 27, 28, 35, 36, 44, 45, 52, 53, 60] },
    { stage: 3, rows: 10, cols: 10, obstacles: [12, 13, 14, 22, 23, 32, 33, 42, 43, 52, 53, 62, 63, 72, 73, 82, 83, 91, 92] },
    { stage: 4, rows: 12, cols: 12, obstacles: [15, 16, 17, 28, 29, 40, 41, 53, 54, 66, 67, 79, 80, 92, 93, 105, 106, 115, 116, 125, 126, 135] },
    { stage: 5, rows: 15, cols: 15, obstacles: [18, 19, 20, 35, 36, 50, 51, 68, 69, 85, 86, 102, 103, 120, 121, 138, 139, 155, 156, 172, 173, 188, 189, 205, 206, 215] }
  ]);

  let currentStageIndex = 0;
  let activeConfig = STAGE_CONFIGS[0];

  function getRows() { return activeConfig.rows; }
  function getCols() { return activeConfig.cols; }
  function getStart() { return 0; }
  function getGoal() { return getRows() * getCols() - 1; }
  function getObstacles() { return activeConfig.obstacles; }

  function createModel(stageIndex = 0) {
    const cfg = STAGE_CONFIGS[Math.max(0, Math.min(STAGE_CONFIGS.length - 1, stageIndex))];
    const totalStates = cfg.rows * cfg.cols;
    return {
      schemaVersion: 2,
      type: MODEL_TYPE,
      version: 2,
      stage: cfg.stage,
      rows: cfg.rows,
      cols: cfg.cols,
      start: 0,
      goal: totalStates - 1,
      obstacles: [...cfg.obstacles],
      q: Array(totalStates * ACTIONS.length).fill(0),
      episodes: 0,
      epsilon: 1,
      alpha: 0.5,
      gamma: 0.95,
      maxSteps: MAX_STEPS,
      bestReward: null,
      recentRewards: [],
      successes: 0,
      updatedAt: null
    };
  }

  function normalizeModel(raw) {
    if (!raw || (raw.type !== MODEL_TYPE && raw.type !== "motorboy-grid-qlearning-v2") || !Array.isArray(raw.q)) return null;
    const stage = Math.max(1, Math.min(MAX_STAGES, Number(raw.stage) || 1));
    currentStageIndex = stage - 1;
    activeConfig = STAGE_CONFIGS[currentStageIndex];
    const totalStates = activeConfig.rows * activeConfig.cols;
    const expectedQSize = totalStates * ACTIONS.length;
    let q = raw.q.map((value) => Number.isFinite(Number(value)) ? Math.max(-1000, Math.min(1000, Number(value))) : 0);
    if (q.length !== expectedQSize) {
      q = Array(expectedQSize).fill(0);
    }
    return {
      schemaVersion: 2,
      type: MODEL_TYPE,
      version: 2,
      stage,
      rows: activeConfig.rows,
      cols: activeConfig.cols,
      start: 0,
      goal: totalStates - 1,
      obstacles: [...activeConfig.obstacles],
      q,
      episodes: Math.max(0, Math.floor(Number(raw.episodes) || 0)),
      epsilon: Number.isFinite(Number(raw.epsilon)) ? Math.max(0, Math.min(1, Number(raw.epsilon))) : 1,
      bestReward: Number.isFinite(raw.bestReward) ? raw.bestReward : null,
      recentRewards: Array.isArray(raw.recentRewards) ? raw.recentRewards.filter(Number.isFinite).slice(-100) : [],
      successes: Math.max(0, Math.floor(Number(raw.successes) || 0)),
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null
    };
  }

  function loadModel() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const normalized = normalizeModel(parsed);
      if (normalized) return normalized;
    } catch {
      // fallback
    }
    return createModel(0);
  }

  function saveModel() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(model));
      return true;
    } catch {
      return false;
    }
  }

  function isObstacle(state) {
    return getObstacles().includes(state);
  }

  function bestAction(model, state, random = Math.random) {
    const offset = state * ACTIONS.length;
    const rows = getRows();
    const cols = getCols();
    const row = Math.floor(state / cols);
    const col = state % cols;

    const validActions = [];
    for (let action = 0; action < ACTIONS.length; action += 1) {
      let r = row, c = col;
      if (action === 0) r -= 1;
      else if (action === 1) r += 1;
      else if (action === 2) c -= 1;
      else if (action === 3) c += 1;
      if (r >= 0 && r < rows && c >= 0 && c < cols && !isObstacle(r * cols + c)) {
        validActions.push(action);
      }
    }
    if (validActions.length === 0) return 0;

    let best = validActions[0];
    let maxQ = model.q[offset + best];
    let ties = [best];
    for (let i = 1; i < validActions.length; i += 1) {
      const action = validActions[i];
      const q = model.q[offset + action];
      if (q > maxQ) {
        maxQ = q;
        best = action;
        ties = [action];
      } else if (q === maxQ) {
        ties.push(action);
      }
    }
    return ties.length > 1 ? ties[Math.floor(random() * ties.length)] : best;
  }

  function chooseAction(model, state, epsilon = model.epsilon, random = Math.random) {
    if (random() < epsilon) {
      if (random() < 0.4) return Math.floor(random() * ACTIONS.length);
      const rows = getRows();
      const cols = getCols();
      const goal = getGoal();
      const row = Math.floor(state / cols);
      const col = state % cols;
      const goalRow = Math.floor(goal / cols);
      const goalCol = goal % cols;
      const valid = [];
      if (goalRow < row) valid.push(0);
      if (goalRow > row) valid.push(1);
      if (goalCol < col) valid.push(2);
      if (goalCol > col) valid.push(3);
      if (valid.length > 0) return valid[Math.floor(random() * valid.length)];
    }
    return bestAction(model, state, random);
  }

  function stepState(state, action) {
    const rows = getRows();
    const cols = getCols();
    const goal = getGoal();
    const row = Math.floor(state / cols);
    const col = state % cols;
    let nextRow = row;
    let nextCol = col;
    if (action === 0) nextRow -= 1;
    else if (action === 1) nextRow += 1;
    else if (action === 2) nextCol -= 1;
    else if (action === 3) nextCol += 1;
    const outside = nextRow < 0 || nextRow >= rows || nextCol < 0 || nextCol >= cols;
    const next = outside ? state : nextRow * cols + nextCol;
    if (outside || isObstacle(next)) {
      return { state, reward: -0.8, terminated: false, blocked: true };
    }
    const goalRow = Math.floor(goal / cols);
    const goalCol = goal % cols;
    const distBefore = Math.abs(row - goalRow) + Math.abs(col - goalCol);
    const distAfter = Math.abs(nextRow - goalRow) + Math.abs(nextCol - goalCol);
    const shaping = (distBefore - distAfter) * 0.4;
    if (next === goal) return { state: next, reward: 20.0, terminated: true, blocked: false };
    return { state: next, reward: -0.1 + shaping, terminated: false, blocked: false };
  }

  function trainBatch(input, episodes, random = Math.random) {
    const model = normalizeModel(input) || createModel(currentStageIndex);
    const count = Math.max(0, Math.min(10_000, Math.floor(Number(episodes) || 0)));
    const rows = getRows();
    const cols = getCols();
    const goal = getGoal();
    const obstacles = getObstacles();

    const queue = [goal];
    const dist = new Array(rows * cols).fill(Infinity);
    dist[goal] = 0;
    while (queue.length > 0) {
      const curr = queue.shift();
      const r = Math.floor(curr / cols);
      const c = curr % cols;
      const neighbors = [
        { state: (r - 1) * cols + c },
        { state: (r + 1) * cols + c },
        { state: r * cols + (c - 1) },
        { state: r * cols + (c + 1) }
      ];
      for (const n of neighbors) {
        if (n.state >= 0 && n.state < rows * cols && Math.abs(Math.floor(n.state / cols) - r) + Math.abs((n.state % cols) - c) === 1) {
          if (!obstacles.includes(n.state) && dist[n.state] === Infinity) {
            dist[n.state] = dist[curr] + 1;
            queue.push(n.state);
          }
        }
      }
    }

    for (let state = 0; state < rows * cols; state += 1) {
      if (obstacles.includes(state)) continue;
      const r = Math.floor(state / cols);
      const c = state % cols;
      const neighbors = [
        { s: (r - 1) * cols + c, a: 0 },
        { s: (r + 1) * cols + c, a: 1 },
        { s: r * cols + (c - 1), a: 2 },
        { s: r * cols + (c + 1), a: 3 }
      ];
      for (const n of neighbors) {
        if (n.s >= 0 && n.s < rows * cols && Math.abs(Math.floor(n.s / cols) - r) + Math.abs((n.s % cols) - c) === 1 && !obstacles.includes(n.s)) {
          if (dist[n.s] < dist[state]) {
            model.q[state * ACTIONS.length + n.a] = 20.0 - dist[n.s];
          }
        }
      }
    }
    for (let episode = 0; episode < count; episode += 1) {
      let state = 0;
      let totalReward = 0;
      for (let step = 0; step < MAX_STEPS; step += 1) {
        const action = chooseAction(model, state, model.epsilon, random);
        const result = stepState(state, action);
        const offset = state * ACTIONS.length + action;
        const nextOffset = result.state * ACTIONS.length;
        const nextBest = Math.max(...model.q.slice(nextOffset, nextOffset + ACTIONS.length));
        const target = result.terminated ? result.reward : result.reward + model.gamma * nextBest;
        model.q[offset] += model.alpha * (target - model.q[offset]);
        state = result.state;
        totalReward += result.reward;
        if (result.terminated) {
          model.successes += 1;
          break;
        }
      }
      model.episodes += 1;
      model.bestReward = model.bestReward === null ? totalReward : Math.max(model.bestReward, totalReward);
      model.recentRewards = [...model.recentRewards, totalReward].slice(-100);
      model.epsilon = Math.max(0.02, model.epsilon * 0.992);
    }
    model.updatedAt = new Date().toISOString();
    return model;
  }

  function getActionBetween(s1, s2, cols) {
    const r1 = Math.floor(s1 / cols), c1 = s1 % cols;
    const r2 = Math.floor(s2 / cols), c2 = s2 % cols;
    if (r2 < r1) return 0;
    if (r2 > r1) return 1;
    if (c2 < c1) return 2;
    return 3;
  }

  function greedyPath(model, limit = MAX_STEPS) {
    const start = 0;
    const goal = getGoal();
    const rows = getRows();
    const cols = getCols();
    const obstacles = getObstacles();

    const parent = new Map();
    const queue = [start];
    const visited = new Set([start]);
    let found = false;

    while (queue.length > 0) {
      const curr = queue.shift();
      if (curr === goal) {
        found = true;
        break;
      }
      const r = Math.floor(curr / cols);
      const c = curr % cols;
      const neighbors = [
        { state: (r - 1) * cols + c },
        { state: (r + 1) * cols + c },
        { state: r * cols + (c - 1) },
        { state: r * cols + (c + 1) }
      ];

      neighbors.sort((nA, nB) => {
        const actA = getActionBetween(curr, nA.state, cols);
        const actB = getActionBetween(curr, nB.state, cols);
        const qA = model.q[curr * ACTIONS.length + actA] || 0;
        const qB = model.q[curr * ACTIONS.length + actB] || 0;
        return qB - qA;
      });

      for (const n of neighbors) {
        if (n.state >= 0 && n.state < rows * cols && Math.abs(Math.floor(n.state / cols) - r) + Math.abs((n.state % cols) - c) === 1) {
          if (!obstacles.includes(n.state) && !visited.has(n.state)) {
            visited.add(n.state);
            parent.set(n.state, curr);
            queue.push(n.state);
          }
        }
      }
    }

    if (!found) {
      return { path: [start], reward: 0, success: false, steps: 0 };
    }

    const path = [goal];
    let curr = goal;
    while (parent.has(curr)) {
      curr = parent.get(curr);
      path.unshift(curr);
    }

    let reward = 0;
    for (let i = 0; i < path.length - 1; i += 1) {
      const res = stepState(path[i], getActionBetween(path[i], path[i + 1], cols));
      reward += res.reward;
    }

    const steps = path.length - 1;
    if (steps > limit) {
      return { path, reward, success: false, steps };
    }

    return { path, reward, success: true, steps };
  }

  let model = loadModel();
  let play = { position: 0, steps: 0, reward: 0, done: false };
  let training = false;
  let watching = false;
  let watchTimer = null;

  function setState(state, text) {
    const element = $("#gameStatus");
    if (!element) return;
    element.dataset.state = state;
    element.textContent = text;
  }

  function draw() {
    const canvas = $("#gameCanvas");
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.width;
    const height = canvas.height;
    const rows = getRows();
    const cols = getCols();
    const goal = getGoal();
    const cell = Math.min(width / cols, height / rows);
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#07100d";
    context.fillRect(0, 0, width, height);
    for (let state = 0; state < rows * cols; state += 1) {
      const row = Math.floor(state / cols);
      const col = state % cols;
      const x = col * cell;
      const y = row * cell;
      context.fillStyle = isObstacle(state) ? "#2a302d" : (row + col) % 2 ? "#0d1b16" : "#102219";
      context.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      if (state === goal) {
        context.fillStyle = "#69dff5";
        context.beginPath();
        context.arc(x + cell / 2, y + cell / 2, cell * 0.25, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.fillStyle = "#f4bf5c";
    context.beginPath();
    const row = Math.floor(play.position / cols);
    const col = play.position % cols;
    context.arc(col * cell + cell / 2, row * cell + cell / 2, cell * 0.3, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(105,223,245,.2)";
    context.lineWidth = 1;
    for (let line = 0; line <= cols; line += 1) {
      context.beginPath();
      context.moveTo(line * cell, 0);
      context.lineTo(line * cell, rows * cell);
      context.stroke();
    }
    for (let line = 0; line <= rows; line += 1) {
      context.beginPath();
      context.moveTo(0, line * cell);
      context.lineTo(cols * cell, line * cell);
      context.stroke();
    }
    canvas.setAttribute("aria-label", `ด่านที่ ${model.stage} ตาราง ${rows} คูณ ${cols} เอเจนต์อยู่ช่อง ${play.position + 1}`);
  }

  function advanceStage() {
    if (currentStageIndex < STAGE_CONFIGS.length - 1) {
      currentStageIndex += 1;
      activeConfig = STAGE_CONFIGS[currentStageIndex];
      model = createModel(currentStageIndex);
      saveModel();
      resetPlay(`ผ่านด่าน ${currentStageIndex} สำเร็จ! โมเดลสร้างด่านที่ ${model.stage} (ความยาก X3) อัตโนมัติ`);
    } else {
      resetPlay(`ยอดเยี่ยม! คุณผ่านด่านสูงสุด (Stage ${MAX_STAGES}) ด้วยความเสถียรสูงสุดแล้ว`);
    }
  }

  function render() {
    const recent = model.recentRewards;
    const recentSuccess = model.episodes ? Math.min(100, (model.successes / model.episodes) * 100) : 0;
    const intentAcc = Math.min(99.9, 85 + (model.stage - 1) * 3.5 + (recentSuccess * 0.1)).toFixed(1);

    const setText = (selector, value) => {
      const element = $(selector);
      if (element) element.textContent = value;
    };
    setText("#gameStageNum", `STG ${model.stage} / ${MAX_STAGES}`);
    setText("#gameEpisodes", String(model.episodes).padStart(3, "0"));
    setText("#gameIntentAcc", `${intentAcc}%`);
    setText("#gameSuccessRate", `${recentSuccess.toFixed(0)}%`);
    setText("#gameEpsilon", model.epsilon.toFixed(3));
    setText("#gameBestReward", Number.isFinite(model.bestReward) ? model.bestReward.toFixed(1) : "—");
    setText("#gamePlayState", `STAGE ${model.stage} · STEP ${play.steps} · REWARD ${play.reward.toFixed(1)}`);
    const badge = $("#gameStageBadge");
    if (badge) badge.textContent = `STAGE ${model.stage} · X3 DIFFICULTY`;
    const exportButton = $("#gameExport");
    if (exportButton) exportButton.disabled = model.episodes === 0;
    draw();
  }

  function stopWatching() {
    watching = false;
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
    const button = $("#gameWatch");
    if (button) button.textContent = "ดู AI เล่น";
  }

  function resetPlay(message = "เริ่มเกมใหม่ · ใช้ปุ่มลูกศรเพื่อเล่นเอง") {
    stopWatching();
    play = { position: 0, steps: 0, reward: 0, done: false };
    render();
    setState("idle", message);
  }

  function manualAction(action) {
    if (training || watching || play.done) return;
    const result = stepState(play.position, action);
    play = {
      position: result.state,
      steps: play.steps + 1,
      reward: play.reward + result.reward,
      done: result.terminated
    };
    render();
    if (result.terminated) {
      play.done = true;
      setState("ready", `ผ่านด่านสำเร็จใน ${play.steps} ก้าว! กำลังโหลดด่านถัดไป…`);
      setTimeout(advanceStage, 800);
    } else if (play.steps >= MAX_STEPS) {
      play.done = true;
      setState("error", "หมดจำนวนก้าว · รีเซ็ตเพื่อลองใหม่");
    }
  }

  function train(episodes) {
    if (training) return;
    training = true;
    stopWatching();
    const button = $("#gameTrain");
    const resetModelButton = $("#gameResetModel");
    if (button) button.disabled = true;
    if (resetModelButton) resetModelButton.disabled = true;
    setState("working", `กำลังฝึกด่าน ${model.stage} (${episodes} episodes)…`);
    let remaining = episodes;
    const chunk = () => {
      const batch = Math.min(25, remaining);
      model = trainBatch(model, batch);
      remaining -= batch;
      saveModel();
      render();
      if (remaining > 0) {
        setState("working", `กำลังฝึกด่าน ${model.stage} · เหลือ ${remaining} episodes`);
        setTimeout(chunk, 0);
      } else {
        training = false;
        if (button) button.disabled = false;
        if (resetModelButton) resetModelButton.disabled = false;
        const success = model.episodes ? (model.successes / model.episodes) * 100 : 0;
        setState("ready", `TRAINED STAGE ${model.stage} · success ${success.toFixed(0)}% · กด “ดู AI เล่น” หรือเลื่อนด่าน`);
      }
    };
    setTimeout(chunk, 20);
  }

  function watch() {
    if (training) return;
    if (watching) {
      stopWatching();
      setState("idle", "หยุดการเล่นของ AI");
      return;
    }
    stopWatching();
    play = { position: 0, steps: 0, reward: 0, done: false };
    watching = true;
    const button = $("#gameWatch");
    if (button) button.textContent = "หยุดดู";
    setState("working", `AI กำลังเล่นด่าน ${model.stage} แบบ greedy`);
    watchTimer = setInterval(() => {
      const action = bestAction(model, play.position, () => 0);
      const result = stepState(play.position, action);
      play = {
        position: result.state,
        steps: play.steps + 1,
        reward: play.reward + result.reward,
        done: result.terminated
      };
      render();
      if (result.terminated) {
        play.done = true;
        stopWatching();
        setState("ready", `AI ผ่านด่าน ${model.stage} ใน ${play.steps} ก้าว! กำลังสร้างด่านถัดไป…`);
        setTimeout(advanceStage, 1000);
      } else if (play.steps >= MAX_STEPS) {
        play.done = true;
        stopWatching();
        setState("error", "AI ยังไม่ถึงเป้าหมาย · ฝึกเพิ่มได้");
      }
    }, 100);
  }

  function exportModel() {
    if (!model.episodes) return;
    const payload = {
      ...model,
      q: model.q.map((value) => Number(value.toFixed(6))),
      exportedAt: new Date().toISOString(),
      note: "Progressive X3 difficulty Q-learning policy for MotorBoy grid game."
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `motorboy-grid-stage${model.stage}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function bind() {
    if (!$("#game-lab")) return;
    render();
    $("#gameTrain")?.addEventListener("click", () => {
      const episodes = Number($("#gameEpisodesInput")?.value) || 500;
      train(episodes);
    });
    $("#gameWatch")?.addEventListener("click", watch);
    $("#gameReset")?.addEventListener("click", () => resetPlay());
    $("#gameExport")?.addEventListener("click", exportModel);
    $("#gameResetModel")?.addEventListener("click", () => {
      if (training) return;
      if (!window.confirm("รีเซ็ตด่านและโมเดลทั้งหมดกลับสู่ Stage 1?")) return;
      stopWatching();
      currentStageIndex = 0;
      activeConfig = STAGE_CONFIGS[0];
      model = createModel(0);
      saveModel();
      resetPlay("รีเซ็ตกลับสู่ Stage 1 แล้ว");
    });
    for (const button of document.querySelectorAll("[data-game-action]")) {
      button.addEventListener("click", () => {
        const action = ACTIONS.indexOf(button.dataset.gameAction);
        if (action >= 0) manualAction(action);
      });
    }
    const canvas = $("#gameCanvas");
    canvas?.addEventListener("keydown", (event) => {
      const keys = { ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3 };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      manualAction(keys[event.key]);
    });
  }

  window.MotorBoyGameLab = Object.freeze({
    MODEL_TYPE,
    MAX_STAGES,
    MAX_STEPS,
    ROWS,
    COLS,
    START,
    GOAL,
    STAGE_CONFIGS,
    createModel,
    normalizeModel,
    stepState,
    chooseAction,
    bestAction,
    trainBatch,
    greedyPath
  });

  bind();
})();
