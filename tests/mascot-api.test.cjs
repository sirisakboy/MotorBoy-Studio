const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const chatHandler = require(path.join(ROOT, "api/mascot/chat.js"));
const healthHandler = require(path.join(ROOT, "api/mascot/health.js"));

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

function request(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8")
      }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

function parseSse(text) {
  const events = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6).trim();
    if (!data || data === "[DONE]") continue;
    events.push(JSON.parse(data));
  }
  return events;
}

test("mascot health reports the MotorBoy Studio AI backend without exposing secrets", () => {
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "AIza-test-secret-that-must-not-leak";
  const res = {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body || ""; }
  };
  try {
    healthHandler({ method: "GET" }, res);
    const payload = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(payload.app, "MotorBoy Studio AI");
    assert.equal(payload.source.repository, "https://github.com/sirisakboy/motorboy-shop");
    assert.match(payload.source.commit, /^be3a6c0/);
    assert.equal(payload.ai.geminiKeyConfigured, true);
    assert.equal(payload.ai.workersAiReady, false);
    assert.equal(payload.ai.offline.model, "Local-0.1");
    assert.equal(payload.chat.protocol, "sse");
    assert.equal(res.body.includes("AIza-test-secret"), false);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
});

test("mascot health rejects non-GET methods", () => {
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end() {}
  };
  healthHandler({ method: "POST" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET");
});

test("mascot health and chat honor the public-AI privacy kill switch", async () => {
  const previous = process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
  process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI = "1";
  const healthRes = {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body || ""; }
  };
  healthHandler({ method: "GET" }, healthRes);
  const health = JSON.parse(healthRes.body);
  assert.equal(health.ai.publicAiFallback.enabled, false);
  assert.equal(health.ai.cascade.includes("public-ai-when-allowed-and-online"), false);

  const app = await listen(chatHandler);
  try {
    const response = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.10.0.9" },
      body: JSON.stringify({ message: "สวัสดี" })
    });
    assert.equal(response.status, 200);
    const events = parseSse(response.text);
    const meta = events.find((event) => event.meta)?.meta;
    assert.equal(meta.source, "offline_isan");
    assert.equal(meta.model, "Local-0.1");
    assert.doesNotMatch(response.text, /"source":"backup_ai"/);
  } finally {
    if (previous === undefined) delete process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
    else process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI = previous;
    await app.close();
  }
});

test("mascot chat streams upstream department and offline grounding metadata", async () => {
  const app = await listen(chatHandler);
  try {
    const response = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "10.10.0.1"
      },
      body: JSON.stringify({
        message: "มื้อนี้มีกี่คิว",
        storeContext: {
          appointments: { today: 2, overdue: 0, next7Days: 3, upcoming: ["10:00 Wave 125i"] }
        }
      })
    });
    assert.equal(response.status, 200);
    assert.match(response.headers["content-type"], /text\/event-stream/);
    assert.match(response.headers["cache-control"], /no-store/);
    const events = parseSse(response.text);
    const meta = events.find((event) => event.meta)?.meta;
    assert.equal(meta.source, "offline_isan");
    assert.equal(meta.model, "Local-0.1");
    assert.equal(meta.department, "shop");
    assert.equal(meta.grounded, true);
    assert.equal(meta.realShopData, true);
    const answer = events.filter((event) => event.response).map((event) => event.response).join("");
    assert.match(answer, /มื้อนี้ 2 คิว/);
    assert.match(response.text, /\[DONE\]/);
  } finally {
    await app.close();
  }
});

test("mascot chat accepts images and reports honestly when offline vision is unavailable", async () => {
  const app = await listen(chatHandler);
  try {
    const response = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "10.10.0.2"
      },
      body: JSON.stringify({
        message: "ภาพนี้คืออะไหล่ชิ้นไหน",
        images: ["data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2w=="]
      })
    });
    assert.equal(response.status, 200);
    const events = parseSse(response.text);
    const meta = events.find((event) => event.meta)?.meta;
    assert.equal(meta.source, "offline_isan");
    assert.equal(meta.mediaAnalyzed, false);
    const answer = events.filter((event) => event.response).map((event) => event.response).join("");
    assert.match(answer, /เบิ่งรูป\/วิดีโอ\/เสียงที่แนบมาบ่ได้/);
  } finally {
    await app.close();
  }
});

test("mascot chat rejects invalid methods, content types, empty prompts, and rate-limit abuse", async () => {
  const previousLimit = process.env.MOTORBOY_MASCOT_RATE_LIMIT;
  process.env.MOTORBOY_MASCOT_RATE_LIMIT = "1";
  const app = await listen(chatHandler);
  try {
    const get = await request(`${app.url}/api/mascot/chat`);
    assert.equal(get.status, 405);
    assert.equal(get.headers.allow, "POST");

    const wrongType = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "text/plain", "x-forwarded-for": "10.10.0.3" },
      body: "{}"
    });
    assert.equal(wrongType.status, 415);

    const empty = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.10.0.4" },
      body: "{}"
    });
    assert.equal(empty.status, 400);

    const first = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.10.0.5" },
      body: JSON.stringify({ message: "วันนี้วันอะไร" })
    });
    assert.equal(first.status, 200);
    const limited = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.10.0.5" },
      body: JSON.stringify({ message: "วันนี้วันอะไร" })
    });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers["retry-after"]) >= 1);
  } finally {
    if (previousLimit === undefined) delete process.env.MOTORBOY_MASCOT_RATE_LIMIT;
    else process.env.MOTORBOY_MASCOT_RATE_LIMIT = previousLimit;
    await app.close();
  }
});

test("browser offline bundle exposes the same Local-0.1 responder", () => {
  const code = fs.readFileSync(path.join(ROOT, "assets/mascot-offline.js"), "utf8");
  const context = {};
  vm.runInNewContext(code, context);
  assert.equal(typeof context.MotorBoyOfflineAI.answerOfflineIsan, "function");
  const answer = context.MotorBoyOfflineAI.answerOfflineIsan("จักรยานไฟฟ้าชาร์จไม่เข้า", { mediaAttached: false });
  assert.match(answer, /Local-0\.1/);
  assert.match(answer, /ที่ชาร์จ\/พอร์ต\/BMS/);
});
