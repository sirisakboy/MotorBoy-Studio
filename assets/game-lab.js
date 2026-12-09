/* MotorBoy Studio — browser-local reinforcement-learning game lab.
 * A small Q-learning agent learns a built-in grid game. It does not control
 * external games, browsers, devices, or networked services.
 */
(() => {
  "use strict";

  const STORAGE_KEY = "motorboy.studio.gameLab.model.v1";
  const MODEL_TYPE = "motorboy-grid-qlearning-v1";
  const ROWS = 6;
  const COLS = 6;
  const START = 0;
  const GOAL = ROWS * COLS - 1;
  const OBSTACLES = Object.freeze([7, 8, 15, 20, 26, 27]);
  const ACTIONS = Object.freeze(["up", "down", "left", "right"]);
  const MAX_STEPS = 80;
  const $ = (selector) => document.querySelector(selector);

  function createModel() {
    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      rows: ROWS,
      cols: COLS,
      start: START,
      goal: GOAL,
      obstacles: [...OBSTACLES],
      q: Array(ROWS * COLS * ACTIONS.length).fill(0),
      episodes: 0,
      epsilon: 1,
      alpha: 0.25,
      gamma: 0.95,
      maxSteps: MAX_STEPS,
      bestReward: null,
      recentRewards: [],
      successes: 0,
      updatedAt: null
    };
  }

  function normalizeModel(raw) {
    if (!raw || raw.type !== MODEL_TYPE || !Array.isArray(raw.q) || raw.q.length !== ROWS * COLS * 4) return null;
    const base = createModel();
    return {
      ...base,
      q: raw.q.map((value) => Number.isFinite(Number(value)) ? Math.max(-1000, Math.min(1000, Number(value))) : 0),
      episodes: Math.max(0, Math.floor(Number(raw.episodes) || 0)),
      epsilon: Number.isFinite(Number(raw.epsilon))
        ? Math.max(0, Math.min(1, Number(raw.epsilon)))
        : 1,
      bestReward: Number.isFinite(raw.bestReward) ? raw.bestReward : null,
      recentRewards: Array.isArray(raw.recentRewards)
        ? raw.recentRewards.filter(Number.isFinite).slice(-100)
        : [],
      successes: Math.max(0, Math.floor(Number(raw.successes) || 0)),
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null
    };
  }

  function loadModel() {
    try {
      return normalizeModel(JSON.parse(localStorage.getItem(STORAGE_KEY))) || createModel();
    } catch {
      return createModel();
    }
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
    return OBSTACLES.includes(state);
  }

  function bestAction(model, state, random = Math.random) {
    const offset = state * ACTIONS.length;
    let best = 0;
    let ties = [0];
    for (let action = 1; action < ACTIONS.length; action += 1) {
      if (model.q[offset + action] > model.q[offset + best]) {
        best = action;
        ties = [action];
      } else if (model.q[offset + action] === model.q[offset + best]) {
        ties.push(action);
      }
    }
    return ties.length > 1 ? ties[Math.floor(random() * ties.length)] : best;
  }

  function chooseAction(model, state, epsilon = model.epsilon, random = Math.random) {
    if (random() < epsilon) return Math.floor(random() * ACTIONS.length);
    return bestAction(model, state, random);
  }

  function stepState(state, action) {
    const row = Math.floor(state / COLS);
    const col = state % COLS;
    let nextRow = row;
    let nextCol = col;
    if (action === 0) nextRow -= 1;
    else if (action === 1) nextRow += 1;
    else if (action === 2) nextCol -= 1;
    else if (action === 3) nextCol += 1;
    const outside = nextRow < 0 || nextRow >= ROWS || nextCol < 0 || nextCol >= COLS;
    const next = outside ? state : nextRow * COLS + nextCol;
    if (outside || isObstacle(next)) {
      return { state, reward: -0.8, terminated: false, blocked: true };
    }
    if (next === GOAL) return { state: next, reward: 10, terminated: true, blocked: false };
    return { state: next, reward: -0.15, terminated: false, blocked: false };
  }

  function trainBatch(input, episodes, random = Math.random) {
    const model = normalizeModel(input) || createModel();
    const count = Math.max(0, Math.min(2_000, Math.floor(Number(episodes) || 0)));
    for (let episode = 0; episode < count; episode += 1) {
      let state = START;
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
      model.epsilon = Math.max(0.03, model.epsilon * 0.995);
    }
    model.updatedAt = new Date().toISOString();
    return model;
  }

  function greedyPath(model, limit = MAX_STEPS) {
    const path = [START];
    let state = START;
    let reward = 0;
    for (let step = 0; step < limit; step += 1) {
      const action = bestAction(model, state, () => 0);
      const result = stepState(state, action);
      state = result.state;
      reward += result.reward;
      path.push(state);
      if (result.terminated) return { path, reward, success: true, steps: step + 1 };
    }
    return { path, reward, success: false, steps: limit };
  }

  let model = loadModel();
  let play = { position: START, steps: 0, reward: 0, done: false };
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
    const cell = Math.min(width / COLS, height / ROWS);
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#07100d";
    context.fillRect(0, 0, width, height);
    for (let state = 0; state < ROWS * COLS; state += 1) {
      const row = Math.floor(state / COLS);
      const col = state % COLS;
      const x = col * cell;
      const y = row * cell;
      context.fillStyle = isObstacle(state) ? "#2a302d" : (row + col) % 2 ? "#0d1b16" : "#102219";
      context.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      if (state === GOAL) {
        context.fillStyle = "#69dff5";
        context.beginPath();
        context.arc(x + cell / 2, y + cell / 2, cell * 0.25, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.fillStyle = "#f4bf5c";
    context.beginPath();
    const row = Math.floor(play.position / COLS);
    const col = play.position % COLS;
    context.arc(col * cell + cell / 2, row * cell + cell / 2, cell * 0.3, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(105,223,245,.2)";
    context.lineWidth = 1;
    for (let line = 0; line <= COLS; line += 1) {
      context.beginPath();
      context.moveTo(line * cell, 0);
      context.lineTo(line * cell, ROWS * cell);
      context.stroke();
    }
    for (let line = 0; line <= ROWS; line += 1) {
      context.beginPath();
      context.moveTo(0, line * cell);
      context.lineTo(COLS * cell, line * cell);
      context.stroke();
    }
    canvas.setAttribute("aria-label", `เกมตาราง ${ROWS} คูณ ${COLS} เอเจนต์อยู่ช่อง ${play.position + 1} จาก ${ROWS * COLS}`);
  }

  function render() {
    const recent = model.recentRewards;
    const recentSuccess = model.episodes
      ? Math.min(100, (model.successes / model.episodes) * 100)
      : 0;
    const setText = (selector, value) => {
      const element = $(selector);
      if (element) element.textContent = value;
    };
    setText("#gameEpisodes", String(model.episodes).padStart(3, "0"));
    setText("#gameBestReward", Number.isFinite(model.bestReward) ? model.bestReward.toFixed(1) : "—");
    setText("#gameSuccessRate", `${recentSuccess.toFixed(0)}%`);
    setText("#gameEpsilon", model.epsilon.toFixed(3));
    setText("#gameRecentReward", recent.length
      ? (recent.reduce((sum, value) => sum + value, 0) / recent.length).toFixed(2)
      : "—");
    setText("#gamePlayState", `STEP ${play.steps} · REWARD ${play.reward.toFixed(1)}`);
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
    play = { position: START, steps: 0, reward: 0, done: false };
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
    if (result.terminated) setState("ready", `ถึงเป้าหมายใน ${play.steps} ก้าว · reward ${play.reward.toFixed(1)}`);
    else if (play.steps >= MAX_STEPS) {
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
    setState("working", `กำลังฝึก Q-learning ${episodes} episodes…`);
    let remaining = episodes;
    const chunk = () => {
      const batch = Math.min(25, remaining);
      model = trainBatch(model, batch);
      remaining -= batch;
      saveModel();
      render();
      if (remaining > 0) {
        setState("working", `กำลังฝึก · เหลือ ${remaining} episodes`);
        setTimeout(chunk, 0);
      } else {
        training = false;
        if (button) button.disabled = false;
        if (resetModelButton) resetModelButton.disabled = false;
        const success = model.episodes ? (model.successes / model.episodes) * 100 : 0;
        setState("ready", `TRAINED · ${model.episodes} episodes · success รวม ${success.toFixed(0)}% · กด “ดู AI เล่น”`);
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
    play = { position: START, steps: 0, reward: 0, done: false };
    watching = true;
    const button = $("#gameWatch");
    if (button) button.textContent = "หยุดดู";
    setState("working", "AI กำลังเล่นแบบ greedy จาก Q-table ที่เรียนรู้");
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
        stopWatching();
        setState("ready", `AI ถึงเป้าหมายใน ${play.steps} ก้าว · reward ${play.reward.toFixed(1)}`);
      } else if (play.steps >= MAX_STEPS) {
        play.done = true;
        stopWatching();
        setState("error", "AI ยังไม่ถึงเป้าหมายในจำนวนก้าวที่กำหนด · ฝึกเพิ่มได้");
      }
    }, 120);
  }

  function exportModel() {
    if (!model.episodes) return;
    const payload = {
      ...model,
      q: model.q.map((value) => Number(value.toFixed(6))),
      exportedAt: new Date().toISOString(),
      note: "Q-learning policy for the built-in MotorBoy grid game only."
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "motorboy-grid-qlearning.json";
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
      if (!window.confirm("ล้าง Q-table และประวัติการฝึกทั้งหมดของเกมนี้?")) return;
      stopWatching();
      model = createModel();
      saveModel();
      resetPlay("รีเซ็ตโมเดลเกมแล้ว");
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
    ROWS,
    COLS,
    START,
    GOAL,
    OBSTACLES,
    ACTIONS,
    MAX_STEPS,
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
