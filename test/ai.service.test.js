const assert = require("node:assert/strict");
const { test, after } = require("node:test");

process.env.GEMINI_API_KEY = "test-gemini-key";
process.env.GEMINI_MODEL = "gemini-test-model";
process.env.GEMINI_EMBEDDING_MODEL = "gemini-test-embedding";

const originalFetch = global.fetch;
const aiService = require("../src/services/ai.service");

after(() => {
  global.fetch = originalFetch;
});

test("Gemini generation, streaming, and embeddings use the configured server key", async () => {
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), options });

    if (String(url).includes(":streamGenerateContent")) {
      const event = `data: ${JSON.stringify({
        candidates: [{ content: { parts: [{ text: "streamed answer" }] } }],
      })}\n\n`;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(event));
          controller.close();
        },
      });
      return { ok: true, body };
    }

    return {
      ok: true,
      json: async () =>
        String(url).includes(":embedContent")
          ? { embedding: { values: [0.25, 0.75] } }
          : { candidates: [{ content: { parts: [{ text: "grounded answer" }] } }] },
    };
  };

  const reply = await aiService.generateAiReply({
    messages: [{ role: "user", content: "Where is the library?" }],
    modelId: "gemini-test-model",
    systemPrompt: "Use supplied sources.",
  });
  assert.equal(reply, "grounded answer");
  assert.match(requests[0].url, /:generateContent$/);
  assert.equal(requests[0].options.headers["x-goog-api-key"], "test-gemini-key");

  const tokens = [];
  const streamed = await aiService.streamAiReply({
    messages: [{ role: "user", content: "Where is the library?" }],
    modelId: "gemini-test-model",
    onToken: (token) => tokens.push(token),
  });
  assert.equal(streamed, "streamed answer");
  assert.deepEqual(tokens, ["streamed answer"]);
  assert.match(requests[1].url, /:streamGenerateContent\?alt=sse$/);

  const embedding = await aiService.createEmbedding(
    "library location",
    "RETRIEVAL_QUERY"
  );
  assert.deepEqual(embedding, [0.25, 0.75]);
  assert.match(requests[2].url, /models\/gemini-test-embedding:embedContent$/);
  assert.equal(requests[2].options.headers["x-goog-api-key"], "test-gemini-key");
  assert.equal(JSON.parse(requests[2].options.body).taskType, "RETRIEVAL_QUERY");
});
