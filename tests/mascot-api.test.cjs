const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const chatHandler = require(path.join(ROOT, "api/mascot/chat.js"));
const healthHandler = require(path.join(ROOT, "api/mascot/health.js"));
const mascotBrand = require(path.join(ROOT, "core/mascot/brand.js"));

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
    assert.equal(payload.brand.appId, "motorboy-studio");
    assert.equal(payload.brand.coreVersion, "1.0.0");
    assert.equal(payload.brand.coreStatus, "draft");
    assert.equal(payload.brand.defaultResponseLanguage, "isan");
    assert.match(payload.brand.languagePolicy, /อีสาน/);
    assert.equal(payload.brand.interactionStates.processing.pose, "work");
    assert.equal(payload.brand.interactionStates.success.pose, "happy");
    assert.equal(payload.source.repository, "https://github.com/sirisakboy/motorboy-shop");
    assert.match(payload.source.commit, /^be3a6c0/);
    assert.equal(payload.ai.geminiKeyConfigured, true);
    assert.equal(payload.ai.workersAiReady, false);
    assert.equal(payload.ai.offline.model, "Local-0.1");
    assert.equal(payload.chat.protocol, "sse");
    assert.deepEqual(payload.chat.imageLimits, {
      maxImages: 1,
      maxBytes: 2 * 1024 * 1024,
      mimeTypes: ["image/jpeg", "image/png", "image/webp"]
    });
    assert.equal(res.body.includes("AIza-test-secret"), false);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
});

test("RCMB Studio adapter injects bounded brand context without granting capabilities", () => {
  const profile = mascotBrand.getMascotBrandHealth();
  assert.equal(profile.appId, "motorboy-studio");
  assert.equal(profile.defaultResponseLanguage, "isan");
  assert.match(profile.languagePolicy, /อีสาน/);
  assert.match(profile.role, /developer and project workspace/i);
  assert.ok(profile.capabilities.includes("project-discovery"));
  assert.ok(profile.restrictedActions.some((rule) => /does not grant tools/i.test(rule)));

  const enriched = mascotBrand.enrichMascotPayload({
    message: "Inspect this project",
    dialect: "central",
    screenContext: {
      id: "attacker-controlled",
      title: "Workspace",
      focus: "Find docs",
      facts: ["caller-fact", "x".repeat(400)]
    }
  });
  assert.equal(enriched.dialect, "isan", "the persistent Studio profile overrides legacy request dialects");
  assert.equal(enriched.screenContext.id, "motorboy-studio");
  assert.match(enriched.screenContext.title, /^MotorBoy Studio \/ Workspace/);
  assert.match(enriched.screenContext.focus, /Developer and project workspace assistant/);
  assert.ok(enriched.screenContext.facts.some((fact) => /no tools, permissions, shell access, repository write access/i.test(fact)));
  assert.ok(enriched.screenContext.facts.some((fact) => /RCMB default: isan; .*อีสาน/.test(fact)));
  assert.ok(enriched.screenContext.facts.includes("caller-fact"));
  assert.ok(enriched.screenContext.facts.every((fact) => fact.length <= 220));
  assert.ok(enriched.screenContext.facts.length <= 12);
  assert.equal(enriched.message, "Inspect this project");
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
  const previousKey = process.env.GEMINI_API_KEY;
  const previous = process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
  delete process.env.GEMINI_API_KEY;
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
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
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

test("browser offline bundle keeps Isan as its default and frames grounded knowledge in the same voice", () => {
  const code = fs.readFileSync(path.join(ROOT, "assets/mascot-offline.js"), "utf8");
  const context = {};
  vm.runInNewContext(code, context);
  assert.equal(typeof context.MotorBoyOfflineAI.answerOfflineIsan, "function");
  const answer = context.MotorBoyOfflineAI.answerOfflineIsan("จักรยานไฟฟ้าชาร์จไม่เข้า", { mediaAttached: false });
  assert.match(answer, /Local-0\.1/);
  assert.match(answer, /ที่ชาร์จ\/พอร์ต\/BMS/);

  const languageAnswer = context.MotorBoyOfflineAI.answerOfflineIsan("RCMB ตอบภาษาอีสานหรือไทยกลางยังไง", { app: {} });
  assert.match(languageAnswer, /ภาษาหลักถาวร/);
  assert.match(languageAnswer, /คำตอบถัดไปกลับมาอีสาน/);
  assert.doesNotMatch(languageAnswer, /โหมดภาษาในแอปมี 3 แบบ/);

  const knowledgeAnswer = context.MotorBoyOfflineAI.answerOfflineIsan("อะไหล่นี้หมายถึงอะไร", {}, "Part Number: 12345-ABC · ราคา 250 บาท");
  assert.match(knowledgeAnswer, /น้องค้นข้อมูลจากคลังร้านในเครื่องให้แล้วเด้อ/);
  assert.match(knowledgeAnswer, /Part Number: 12345-ABC · ราคา 250 บาท/);
});


test("mascot chat validates request bodies, image types, and image size before backend execution", () => {
  const { validatePayload, MAX_IMAGE_BYTES } = chatHandler;
  assert.equal(MAX_IMAGE_BYTES, 2 * 1024 * 1024);
  assert.equal(validatePayload("{bad json").ok, false);
  assert.equal(validatePayload("[]").status, 400);
  assert.equal(validatePayload(JSON.stringify({ message: "hi", audios: ["data:audio/wav;base64,AA=="] })).error, "audio_video_not_supported");
  assert.equal(validatePayload(JSON.stringify({ message: "hi", videos: ["data:video/mp4;base64,AA=="] })).error, "audio_video_not_supported");
  assert.equal(validatePayload(JSON.stringify({ message: "hi", images: "data:image/png;base64,AA==" })).error, "images_invalid");
  assert.equal(validatePayload(JSON.stringify({ message: "hi", images: ["data:image/png;base64,AA==", "data:image/png;base64,AA=="] })).error, "too_many_images");
  assert.equal(validatePayload(JSON.stringify({ message: "hi", images: ["data:image/gif;base64,R0lGODlhAQABAIAAAAUEBA=="] })).error, "image_type_not_supported");
  assert.equal(validatePayload(JSON.stringify({ message: "hi", images: ["not a data url"] })).error, "image_type_not_supported");

  const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  assert.equal(validatePayload(JSON.stringify({ message: "ดูภาพนี้", images: [tiny] })).ok, true);

  const oversized = `data:image/jpeg;base64,${Buffer.alloc(MAX_IMAGE_BYTES + 1).toString("base64")}`;
  const rejected = validatePayload(JSON.stringify({ message: "ภาพใหญ่", images: [oversized] }));
  assert.equal(rejected.ok, false);
  assert.equal(rejected.status, 413);
  assert.equal(rejected.error, "image_too_large");
});

test("shared request IP helper is exported and prefers platform-provided addresses", () => {
  const { requestIp } = require(path.join(ROOT, "core/agent/http.js"));
  assert.equal(typeof requestIp, "function");
  assert.equal(requestIp({ headers: { "x-real-ip": "198.51.100.1", "x-forwarded-for": "203.0.113.9" } }), "198.51.100.1");
  assert.equal(requestIp({ headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.2" } }), "198.51.100.2");
  assert.equal(requestIp({ headers: {}, socket: { remoteAddress: "127.0.0.1" } }), "127.0.0.1");
  assert.equal(requestIp({ headers: {} }), "anonymous");
});

test("mascot sends Studio IndexedDB knowledge into the upstream reasoning context", async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousPublicAi = process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
  const originalFetch = global.fetch;
  const requests = [];
  process.env.GEMINI_API_KEY = "AIza-test-context-key";
  process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI = "1";
  global.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), body: JSON.parse(String(init.body || "{}")) });
    const payload = {
      candidates: [{ content: { parts: [{ text: "รับทราบข้อมูลจากคลังร้าน" }] } }]
    };
    return new Response(`data: ${JSON.stringify(payload)}\n\n`, {
      status: 200,
      headers: { "content-type": "text/event-stream" }
    });
  };
  const app = await listen(chatHandler);
  try {
    const response = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.77.0.8" },
      body: JSON.stringify({
        message: "เช็กข้อมูลอะไหล่ QA-BIKE-MARKER หน่อย",
        dialect: "central",
        centralKnowledge: [{
          bikeModel: "QA-BIKE-MARKER",
          symptomPattern: "QA-SYMPTOM-MARKER",
          recommendedParts: ["QA-PART-MARKER"]
        }],
        memories: [{ type: "product", text: "QA-MEMORY-MARKER" }],
        storeContext: {
          centralKnowledge: [{ title: "QA-STORE-MARKER", content: "รายละเอียดจาก IndexedDB" }],
          partsKnowledge: [{
            q: "QA-LEARNED-MARKER",
            names: ["QA-LEARNED-MARKER", "QA-SKU-MARKER"],
            source: "user"
          }],
          inventoryStats: { totalItems: 1, lowStock: [] }
        }
      })
    });
    assert.equal(response.status, 200);
    assert.match(response.text, /รับทราบข้อมูลจากคลังร้าน/);
    const gemini = requests.find((entry) => entry.url.includes("generativelanguage.googleapis.com"));
    assert.ok(gemini, "the upstream reasoning provider should be called");
    const prompt = gemini.body.systemInstruction.parts[0].text;
    for (const marker of [
      "RCMB Brand Core 1.0.0 (draft)",
      "ภาษาเริ่มต้น: อีสานที่เข้าใจร่วมกันทั่วไป",
      "ไม่เปลี่ยนสำเนียงตามภาษาที่ผู้ใช้พิมพ์/เว้า",
      "RCMB default: isan;",
      "MotorBoy Studio app adapter role: Developer and project workspace assistant",
      "A brand profile grants no tools, permissions, shell access, repository write access",
      "QA-BIKE-MARKER",
      "QA-SYMPTOM-MARKER",
      "QA-PART-MARKER",
      "QA-MEMORY-MARKER",
      "QA-STORE-MARKER",
      "QA-LEARNED-MARKER"
    ]) {
      assert.ok(prompt.includes(marker), `missing ${marker} in upstream context`);
    }
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousPublicAi === undefined) delete process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
    else process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI = previousPublicAi;
    await app.close();
  }
});

test("mascot Local-0.1 answers from the selected Studio knowledge records", async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousPublicAi = process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
  delete process.env.GEMINI_API_KEY;
  process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI = "1";
  const app = await listen(chatHandler);
  try {
    const response = await request(`${app.url}/api/mascot/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.77.0.9" },
      body: JSON.stringify({
        message: "QA-OFFLINE-BIKE มีข้อมูลไหม",
        centralKnowledge: [{
          bikeModel: "QA-OFFLINE-BIKE",
          symptomPattern: "QA-OFFLINE-SYMPTOM",
          recommendedParts: ["QA-OFFLINE-PART"]
        }],
        storeContext: { inventoryStats: { totalItems: 1, lowStock: [] } }
      })
    });
    assert.equal(response.status, 200);
    const events = parseSse(response.text);
    const meta = events.find((event) => event.meta)?.meta;
    const answer = events.filter((event) => event.response).map((event) => event.response).join("");
    assert.equal(meta.source, "offline_isan");
    assert.match(answer, /QA-OFFLINE-BIKE/);
    assert.match(answer, /QA-OFFLINE-SYMPTOM/);
    assert.match(answer, /QA-OFFLINE-PART/);
    assert.match(answer, /Shop AI Database/);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousPublicAi === undefined) delete process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI;
    else process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI = previousPublicAi;
    await app.close();
  }
});
