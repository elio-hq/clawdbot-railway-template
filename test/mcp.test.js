import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { createMcpHandler } from "../src/mcp/server.js";

async function withServer(opts, fn) {
  const app = express();
  app.use(express.json());
  app.use("/mcp", createMcpHandler(opts));
  const srv = app.listen(0);
  const url = `http://127.0.0.1:${srv.address().port}/mcp`;
  try { await fn(url); } finally { srv.close(); }
}
const rpc = (url, body, headers = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("mcp is off without token", async () => {
  await withServer({ token: "" }, async (url) => {
    assert.equal((await rpc(url, { jsonrpc: "2.0", id: 1, method: "ping" })).status, 404);
  });
});

test("mcp auth, list, call", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-"));
  fs.mkdirSync(path.join(dir, "career"));
  fs.writeFileSync(path.join(dir, "career", "direction.md"), "# 방향");
  await withServer({ token: "t0k", exportDir: dir }, async (url) => {
    assert.equal((await rpc(url, { jsonrpc: "2.0", id: 1, method: "ping" })).status, 401);
    assert.equal((await rpc(url, { jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: "Bearer bad" })).status, 401);
    const auth = { authorization: "Bearer t0k" };
    const init = await (await rpc(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, auth)).json();
    assert.equal(init.result.protocolVersion, "2025-06-18");
    assert.equal((await rpc(url, { jsonrpc: "2.0", method: "notifications/initialized" }, auth)).status, 202);
    const list = await (await rpc(url, { jsonrpc: "2.0", id: 2, method: "tools/list" }, auth)).json();
    assert.deepEqual(list.result.tools.map((t) => t.name), ["career_get_direction", "career_get_plan"]);
    const call = await (await rpc(`${url}/t0k`, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "career_get_direction" } })).json();
    assert.equal(call.result.content[0].text, "# 방향");
    const missing = await (await rpc(url, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "career_get_plan" } }, auth)).json();
    assert.match(missing.result.content[0].text, /아직 공개된 내용이 없습니다/);
  });
});
