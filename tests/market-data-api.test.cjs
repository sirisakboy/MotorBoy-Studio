const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const marketHandler = require(path.join(ROOT, "core/http/market-data.js"));
const { resetRateLimits } = require(path.join(ROOT, "core/agent/http.js"));

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

function request(url, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8")
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === "content-type" ? "application/json" : "" },
    text: async () => JSON.stringify(payload)
  };
}

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

test("market provider inventory exposes metadata without exposing API keys", async () => {
  resetRateLimits();
  const app = await listen(marketHandler);
  const originalFetch = global.fetch;
  const originalAlpha = process.env.ALPHAVANTAGE_API_KEY;
  const originalTwelve = process.env.TWELVEDATA_API_KEY;
  delete process.env.ALPHAVANTAGE_API_KEY;
  delete process.env.TWELVEDATA_API_KEY;
  try {
    const response = await request(`${app.url}/api/market-data?providers=1`);
    assert.equal(response.status, 200);
    const payload = JSON.parse(response.text);
    assert.equal(payload.ok, true);
    assert.equal(payload.readOnly, true);
    assert.deepEqual(payload.providers.map((provider) => provider.id), [
      "coingecko",
      "binance",
      "alphavantage",
      "twelvedata"
    ]);
    assert.equal(payload.providers.find((provider) => provider.id === "coingecko").configured, true);
    assert.equal(payload.providers.find((provider) => provider.id === "alphavantage").configured, false);
    assert.doesNotMatch(response.text, /ALPHAVANTAGE_API_KEY|TWELVEDATA_API_KEY|apikey/i);
  } finally {
    global.fetch = originalFetch;
    if (originalAlpha === undefined) delete process.env.ALPHAVANTAGE_API_KEY;
    else process.env.ALPHAVANTAGE_API_KEY = originalAlpha;
    if (originalTwelve === undefined) delete process.env.TWELVEDATA_API_KEY;
    else process.env.TWELVEDATA_API_KEY = originalTwelve;
    await app.close();
  }
});

test("CoinGecko and Binance connectors use fixed hosts and normalize daily closes", async () => {
  resetRateLimits();
  const app = await listen(marketHandler);
  const originalFetch = global.fetch;
  const calls = [];
  const now = Date.now();
  global.fetch = async (url) => {
    calls.push(new URL(url));
    if (String(url).includes("coingecko")) {
      return jsonResponse({ prices: [[now - 86_400_000, 100], [now, 110]] });
    }
    return jsonResponse([
      [now - 86_400_000, "99", "105", "95", "100", "1"],
      [now, "100", "112", "99", "110", "1"]
    ]);
  };
  try {
    const gecko = await request(`${app.url}/api/market-data?provider=coingecko&symbol=bitcoin&days=30`);
    assert.equal(gecko.status, 200);
    const geckoPayload = JSON.parse(gecko.text);
    assert.equal(geckoPayload.readOnly, true);
    assert.equal(geckoPayload.points.length, 2);
    assert.deepEqual(geckoPayload.points.map((point) => point.close), [100, 110]);
    assert.equal(calls[0].hostname, "api.coingecko.com");
    assert.equal(calls[0].searchParams.get("vs_currency"), "usd");

    const binance = await request(`${app.url}/api/market-data?provider=binance&symbol=BTCUSDT&days=30`);
    assert.equal(binance.status, 200);
    const binancePayload = JSON.parse(binance.text);
    assert.deepEqual(binancePayload.points.map((point) => point.close), [100, 110]);
    assert.equal(calls[1].hostname, "api.binance.com");
    assert.equal(calls[1].searchParams.get("symbol"), "BTCUSDT");
  } finally {
    global.fetch = originalFetch;
    await app.close();
  }
});

test("keyed providers fail closed until configured and never expose the key", async () => {
  resetRateLimits();
  const app = await listen(marketHandler);
  const originalFetch = global.fetch;
  const originalAlpha = process.env.ALPHAVANTAGE_API_KEY;
  const originalTwelve = process.env.TWELVEDATA_API_KEY;
  let calls = 0;
  let requestedUrl;
  global.fetch = async (url) => {
    calls += 1;
    requestedUrl = new URL(url);
    return jsonResponse({
      "Time Series (Daily)": {
        [isoDaysAgo(1).slice(0, 10)]: { "4. close": "201.50" },
        [isoDaysAgo(0).slice(0, 10)]: { "4. close": "203.25" }
      }
    });
  };
  try {
    delete process.env.ALPHAVANTAGE_API_KEY;
    const missing = await request(`${app.url}/api/market-data?provider=alphavantage&symbol=IBM&days=30`);
    assert.equal(missing.status, 503);
    assert.deepEqual(JSON.parse(missing.text), { ok: false, error: "provider_not_configured" });
    assert.equal(calls, 0);

    process.env.ALPHAVANTAGE_API_KEY = "test-secret-key";
    const response = await request(`${app.url}/api/market-data?provider=alphavantage&symbol=IBM&days=30`);
    assert.equal(response.status, 200);
    assert.equal(requestedUrl.hostname, "www.alphavantage.co");
    assert.equal(requestedUrl.searchParams.get("apikey"), "test-secret-key");
    const payload = JSON.parse(response.text);
    assert.deepEqual(payload.points.map((point) => point.close), [201.5, 203.25]);
    assert.doesNotMatch(response.text, /test-secret-key|apikey/i);
  } finally {
    global.fetch = originalFetch;
    if (originalAlpha === undefined) delete process.env.ALPHAVANTAGE_API_KEY;
    else process.env.ALPHAVANTAGE_API_KEY = originalAlpha;
    if (originalTwelve === undefined) delete process.env.TWELVEDATA_API_KEY;
    else process.env.TWELVEDATA_API_KEY = originalTwelve;
    await app.close();
  }
});

test("market endpoint rejects arbitrary providers, malformed symbols, writes, and rate abuse", async () => {
  resetRateLimits();
  const app = await listen(marketHandler);
  const originalFetch = global.fetch;
  global.fetch = async () => jsonResponse({ prices: [[Date.now(), 100]] });
  try {
    const arbitrary = await request(`${app.url}/api/market-data?provider=${encodeURIComponent("https://evil.example")}&symbol=bitcoin`);
    assert.equal(arbitrary.status, 400);
    assert.deepEqual(JSON.parse(arbitrary.text), { ok: false, error: "unknown_provider" });

    const symbol = await request(`${app.url}/api/market-data?provider=binance&symbol=${encodeURIComponent("BTCUSDT/../../secret")}`);
    assert.equal(symbol.status, 400);
    assert.deepEqual(JSON.parse(symbol.text), { ok: false, error: "invalid_symbol" });

    const write = await request(`${app.url}/api/market-data?provider=coingecko&symbol=bitcoin`, "POST");
    assert.equal(write.status, 405);
    assert.equal(write.headers.allow, "GET");

    let last;
    for (let index = 0; index < 21; index += 1) {
      last = await request(`${app.url}/api/market-data?providers=1`);
    }
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers["retry-after"]) >= 1);
  } finally {
    global.fetch = originalFetch;
    await app.close();
  }
});

test("Twelve Data connector normalizes values without returning the configured key", async () => {
  resetRateLimits();
  const app = await listen(marketHandler);
  const originalFetch = global.fetch;
  const originalTwelve = process.env.TWELVEDATA_API_KEY;
  let requestedUrl;
  process.env.TWELVEDATA_API_KEY = "twelve-test-secret";
  global.fetch = async (url) => {
    requestedUrl = new URL(url);
    return jsonResponse({
      status: "ok",
      values: [
        { datetime: isoDaysAgo(0).slice(0, 10), close: "189.50" },
        { datetime: isoDaysAgo(1).slice(0, 10), close: "188.25" }
      ]
    });
  };
  try {
    const response = await request(`${app.url}/api/market-data?provider=twelvedata&symbol=AAPL&days=30`);
    assert.equal(response.status, 200);
    assert.equal(requestedUrl.hostname, "api.twelvedata.com");
    assert.equal(requestedUrl.searchParams.get("symbol"), "AAPL");
    assert.equal(requestedUrl.searchParams.get("apikey"), "twelve-test-secret");
    const payload = JSON.parse(response.text);
    assert.deepEqual(payload.points.map((point) => point.close), [188.25, 189.5]);
    assert.doesNotMatch(response.text, /twelve-test-secret|apikey/i);
  } finally {
    global.fetch = originalFetch;
    if (originalTwelve === undefined) delete process.env.TWELVEDATA_API_KEY;
    else process.env.TWELVEDATA_API_KEY = originalTwelve;
    await app.close();
  }
});
