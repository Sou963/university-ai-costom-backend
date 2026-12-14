const assert = require("node:assert/strict");
const { test } = require("node:test");

// Force offline AI + dev mode before the app (and ai.service) is loaded, so
// send_message exercises the labelled offline reply without network or keys.
process.env.GROQ_API_KEY = "";
process.env.GROQ_MODEL = "openai/gpt-oss-120b";
process.env.NODE_ENV = "development";
delete process.env.REQUIRE_AUTH;
delete process.env.MCP_ENABLED;

const app = require("../server");

async function withServer(fn) {
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function rpc(port, method, params, id = 1) {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function callTool(port, name, args, id = 2) {
  return rpc(port, "tools/call", { name, arguments: args }, id);
}

test("MCP initialize, tools/list and conversation flow", async () => {
  await withServer(async (port) => {
    // initialize -----------------------------------------------------------
    const init = await rpc(
      port,
      "initialize",
      {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "node-test", version: "1.0.0" },
      },
      1
    );
    assert.equal(init.status, 200);
    assert.equal(init.body.result.serverInfo.name, "university-ai-assistant");

    // tools/list -------------------------------------------------------------
    const listed = await rpc(port, "tools/list", {}, 2);
    const toolNames = listed.body.result.tools.map((t) => t.name);
    for (const expected of [
      "send_message",
      "list_conversations",
      "get_conversation",
      "create_conversation",
      "search_documents",
      "get_university_data",
      "get_memories",
      "list_models",
    ]) {
      assert.ok(toolNames.includes(expected), `missing tool ${expected}`);
    }

    // list_models ------------------------------------------------------------
    const models = await callTool(port, "list_models", {}, 3);
    const modelList = JSON.parse(models.body.result.content[0].text);
    assert.ok(Array.isArray(modelList) && modelList.length >= 1);
    assert.equal(modelList[0].enabled, false); // no Groq key in test env

    // send_message (offline reply, new conversation) --------------------------
    const first = await callTool(port, "send_message", { content: "Hello, who are you?" }, 4);
    assert.ok(!first.body.result.isError);
    assert.match(first.body.result.content[0].text, /offline mode/);
    const conversationId = first.body.result.content[1].text.match(
      /Conversation id: (\S+)/
    )[1];
    assert.ok(conversationId);

    // send_message (continues the same conversation) --------------------------
    const second = await callTool(
      port,
      "send_message",
      { content: "And what can you do?", conversationId },
      5
    );
    assert.match(second.body.result.content[1].text, new RegExp(`Conversation id: ${conversationId}`));

    // get_conversation ---------------------------------------------------------
    const fetched = await callTool(port, "get_conversation", { id: conversationId }, 6);
    const conversation = JSON.parse(fetched.body.result.content[0].text);
    assert.equal(conversation.messages.length, 4);
    assert.equal(conversation.messages[0].role, "user");
    assert.equal(conversation.messages[3].role, "assistant");

    // unknown tool + missing conversation --------------------------------------
    const unknown = await callTool(port, "nope", {}, 7);
    assert.equal(unknown.body.result.isError, true);

    const missing = await callTool(
      port,
      "send_message",
      { content: "hi", conversationId: "does-not-exist" },
      8
    );
    assert.equal(missing.body.result.isError, true);
    assert.match(missing.body.result.content[0].text, /not found/);
  });
});

test("MCP stateless endpoint rejects GET with 405", async () => {
  await withServer(async (port) => {
    const response = await fetch(`http://127.0.0.1:${port}/mcp`);
    assert.equal(response.status, 405);
    const body = await response.json();
    assert.equal(body.jsonrpc, "2.0");
    assert.ok(body.error);
  });
});
