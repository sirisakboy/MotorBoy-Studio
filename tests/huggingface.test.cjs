const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const {
  createHuggingFaceRouter,
  normalizeRepoId,
  normalizeRef,
  isSafeRepoPath,
  extractCharacterPack
} = require("../core/huggingface/routes");

async function startTestServer(router) {
  const app = express();
  app.use("/api/huggingface", router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

test("Hugging Face repo/ref/path validators accept valid HF inputs and reject traversal/injection", () => {
  assert.equal(normalizeRepoId("sirisakboy/motorboy-studio-character"), "sirisakboy/motorboy-studio-character");
  assert.equal(
    normalizeRepoId("git clone https://huggingface.co/sirisakboy/motorboy-studio-character"),
    "sirisakboy/motorboy-studio-character"
  );
  assert.equal(
    normalizeRepoId("https://huggingface.co/sirisakboy/motorboy-studio-character.git"),
    "sirisakboy/motorboy-studio-character"
  );
  assert.equal(normalizeRepoId("https://evil.example/a/b"), "");
  assert.equal(normalizeRepoId("../etc/passwd"), "");
  assert.equal(normalizeRef("main"), "main");
  assert.equal(normalizeRef("49eaacbb2496b12975e5b43267c587723a492b1d"), "49eaacbb2496b12975e5b43267c587723a492b1d");
  assert.equal(normalizeRef("../secret"), "");
  assert.equal(isSafeRepoPath("prompts/master/character-identity-MASTER.md"), true);
  assert.equal(isSafeRepoPath("../package.json"), false);
  assert.equal(isSafeRepoPath("/etc/passwd"), false);
  assert.equal(isSafeRepoPath("prompts/a?token=1"), false);
});

test("Hugging Face router serves local imported character pack without leaking secrets", async () => {
  const secretToken = "hf_test_secret_token_should_never_leak";
  const srv = await startTestServer(
    createHuggingFaceRouter({
      envProvider: () => ({ HF_TOKEN: secretToken })
    })
  );
  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/huggingface/status`);
    assert.equal(statusRes.status, 200);
    const statusRaw = await statusRes.text();
    assert.equal(statusRaw.includes(secretToken), false);
    const status = JSON.parse(statusRaw);
    assert.equal(status.ok, true);
    assert.equal(status.tokenConfigured, true);
    assert.equal(status.localImported, true);
    assert.equal(status.defaultRepo, "sirisakboy/motorboy-studio-character");

    const localRes = await fetch(`${srv.baseUrl}/api/huggingface/local`);
    assert.equal(localRes.status, 200);
    const local = await localRes.json();
    assert.equal(local.ok, true);
    assert.equal(local.bundle.repoId, "sirisakboy/motorboy-studio-character");
    assert.deepEqual(local.bundle.characterPack.triggerWords, ["MOTORBOY_BOY", "MOTORBOY_LOGO"]);
    assert.match(local.bundle.characterPack.universalPrompt, /reference image/i);
    assert.ok(local.bundle.characterPack.brandColors.includes("#A51931"));
    assert.ok(local.bundle.characterPack.brandColors.includes("#FFD600"));

    const fileRes = await fetch(`${srv.baseUrl}/api/huggingface/file`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "local",
        filePath: "training/dataset/boy/caption-template.txt"
      })
    });
    assert.equal(fileRes.status, 200);
    const fileData = await fileRes.json();
    assert.match(fileData.content, /MOTORBOY_BOY/);

    const badFileRes = await fetch(`${srv.baseUrl}/api/huggingface/file`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "local",
        filePath: "../../package.json"
      })
    });
    assert.equal(badFileRes.status, 400);
  } finally {
    await srv.close();
  }
});

test("Hugging Face live sync strips bearer token on cross-origin CDN redirect and rejects unauthorized hosts", async () => {
  const seenCalls = [];
  const fakeFetch = async (url, opts) => {
    seenCalls.push({ url, auth: opts?.headers?.Authorization || "" });
    if (url.startsWith("https://huggingface.co/api/models/")) {
      return new Response(
        JSON.stringify({
          id: "sirisakboy/motorboy-studio-character",
          author: "sirisakboy",
          private: true,
          sha: "abc123456",
          siblings: [{ rfilename: "README.md" }, { rfilename: "model.safetensors" }]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.startsWith("https://huggingface.co/sirisakboy/motorboy-studio-character/resolve/")) {
      return new Response("", {
        status: 302,
        headers: { Location: "https://cdn-lfs.hf.co/obj/readme-blob" }
      });
    }
    if (url === "https://cdn-lfs.hf.co/obj/readme-blob") {
      return new Response("# MotorBoy Private Model", {
        status: 200,
        headers: { "Content-Type": "text/plain" }
      });
    }
    return new Response("not found", { status: 404 });
  };

  const srv = await startTestServer(
    createHuggingFaceRouter({
      envProvider: () => ({ HF_TOKEN: "hf_server_only_secret_123456789" }),
      fetchImpl: fakeFetch
    })
  );
  try {
    const syncRes = await fetch(`${srv.baseUrl}/api/huggingface/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoId: "git clone https://huggingface.co/sirisakboy/motorboy-studio-character" })
    });
    assert.equal(syncRes.status, 200);
    const data = await syncRes.json();
    assert.equal(data.ok, true);
    assert.equal(data.bundle.private, true);
    assert.deepEqual(data.bundle.weightFiles, ["model.safetensors"]);
    assert.deepEqual(data.bundle.files, ["README.md"]);

    const cdnCall = seenCalls.find((c) => c.url === "https://cdn-lfs.hf.co/obj/readme-blob");
    assert.ok(cdnCall, "redirected to allowed hf.co CDN");
    assert.equal(cdnCall.auth, "", "Bearer token must not be forwarded cross-origin");

    const apiCall = seenCalls.find((c) => c.url.startsWith("https://huggingface.co/api/models/"));
    assert.equal(apiCall.auth, "Bearer hf_server_only_secret_123456789");
  } finally {
    await srv.close();
  }
});

test("extractCharacterPack parses lock sections cleanly", () => {
  const pack = extractCharacterPack({
    "prompts/master/character-identity-MASTER.md":
      "## CHARACTER LOCK\nThai mechanic\n## LOGO LOCK\nCircle #A51931\n## UNIVERSAL PROMPT\n\"Keep same face.\"",
    "training/README.md": "Trigger Word: MOTORBOY_BOY , MOTORBOY_LOGO\n"
  });
  assert.equal(pack.characterLock, "Thai mechanic");
  assert.equal(pack.universalPrompt, "Keep same face.");
  assert.deepEqual(pack.triggerWords, ["MOTORBOY_BOY", "MOTORBOY_LOGO"]);
  assert.deepEqual(pack.brandColors, ["#A51931"]);
});
