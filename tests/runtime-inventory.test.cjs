const test = require("node:test");
const assert = require("node:assert/strict");
const runtimeInventory = require("../api/runtime-inventory");

function responseRecorder() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test("runtime inventory exposes only safe Node.js serverless metadata", () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const res = responseRecorder();
    runtimeInventory({ method: "GET" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["Cache-Control"], "no-store, max-age=0");
    assert.equal(res.headers["X-Content-Type-Options"], "nosniff");
    assert.equal(res.body.schemaVersion, 1);
    assert.equal(res.body.provider, "Vercel");
    assert.equal(res.body.runtime.name, "Node.js Serverless Function");
    assert.equal(res.body.runtime.majorVersion, Number.parseInt(process.versions.node.split(".")[0], 10));
    assert.equal(res.body.inventory.find((item) => item.id === "nodejs-runtime").status, "available");
    for (const id of ["git-cli", "python", "java", "adb", "serial-usb"]) {
      assert.equal(res.body.inventory.find((item) => item.id === id).status, "unknown");
    }
    assert.equal(res.body.inventory.find((item) => item.id === "quickjs-wasm").status, "available");
    assert.equal(res.body.inventory.find((item) => item.id === "sucrase-transpiler").status, "available");
    assert.deepEqual(res.body.capabilities.isolatedCodeExecution, ["javascript", "typescript-transpile-only"]);
    assert.equal(res.body.capabilities.arbitraryCommandExecution, "not-exposed");
    assert.equal(res.body.capabilities.hostBinaryInventory, "not-probed");
    assert.equal(Object.keys(res.body).some((key) => /secret|token|environmentVariables/i.test(key)), false);
    assert.equal(JSON.stringify(res.body).includes(process.env.PATH || "\u0000"), false);
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

test("runtime inventory rejects non-GET requests", () => {
  const res = responseRecorder();
  runtimeInventory({ method: "POST" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET");
  assert.deepEqual(res.body, { error: "method_not_allowed" });
});
