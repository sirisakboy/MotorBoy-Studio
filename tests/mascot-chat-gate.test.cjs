"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { quotaAuthorized } = require("../api/mascot/chat");

const LONG_TOKEN = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd";

test("mascot chat stays open when no quota token is configured", () => {
  const previous = process.env.MOTORBOY_AGENT_API_TOKEN;
  delete process.env.MOTORBOY_AGENT_API_TOKEN;
  try {
    assert.equal(quotaAuthorized({ headers: {} }), true);
  } finally {
    if (previous === undefined) delete process.env.MOTORBOY_AGENT_API_TOKEN;
    else process.env.MOTORBOY_AGENT_API_TOKEN = previous;
  }
});

test("mascot chat requires a Bearer token once configured", () => {
  const previous = process.env.MOTORBOY_AGENT_API_TOKEN;
  process.env.MOTORBOY_AGENT_API_TOKEN = LONG_TOKEN;
  try {
    assert.equal(quotaAuthorized({ headers: {} }), false);
    assert.equal(quotaAuthorized({ headers: { authorization: `Bearer ${LONG_TOKEN}` } }), true);
    assert.equal(quotaAuthorized({ headers: { authorization: "Bearer nope" } }), false);
  } finally {
    if (previous === undefined) delete process.env.MOTORBOY_AGENT_API_TOKEN;
    else process.env.MOTORBOY_AGENT_API_TOKEN = previous;
  }
});
