"use strict";

const { DEFAULT_ALLOWLIST } = require("./allowlist");
const { fetchStudyPage } = require("./fetch-page");
const { compileKnowledge } = require("./summarize");

async function studyUrl(rawUrl, {
  allowlist = DEFAULT_ALLOWLIST,
  provider = null,
  fetchImpl,
  timeoutMs,
  dnsLookup
} = {}) {
  const page = await fetchStudyPage(rawUrl, { allowlist, fetchImpl, timeoutMs, dnsLookup });
  if (!page.ok) return page;
  const knowledge = await compileKnowledge({ page, provider });
  return { ok: true, page, knowledge };
}

module.exports = {
  studyUrl
};
