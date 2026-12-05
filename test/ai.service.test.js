const assert = require("node:assert/strict");
const { test, after } = require("node:test");

process.env.GROQ_API_KEY = "test-groq-key";
process.env.GROQ_MODEL = "test-groq-model";

const originalFetch = global.fetch;
const aiService = require("../src/services/ai.service");

after(() => {
  global.fetch = originalFetch;
});

test("Groq generation and streaming use the configured server key", async () => {
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), options });

    if (JSON.parse(options.body).stream) {
      const event = `data: ${JSON.stringify({
        choices: [{ delta: { content: "streamed answer" } }],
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
      json: async () => ({
        choices: [{ message: { content: "grounded answer" } }],
      }),
    };
  };

  const reply = await aiService.generateAiReply({
    messages: [{ role: "user", content: "Where is the library?" }],
    modelId: "test-groq-model",
    systemPrompt: "Use supplied sources.",
  });
  assert.equal(reply, "grounded answer");
  assert.equal(requests[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(
    requests[0].options.headers.Authorization,
    "Bearer test-groq-key"
  );
  assert.equal(JSON.parse(requests[0].options.body).model, "test-groq-model");
  assert.equal(JSON.parse(requests[0].options.body).max_tokens, 512);

  const tokens = [];
  const streamed = await aiService.streamAiReply({
    messages: [{ role: "user", content: "Where is the library?" }],
    modelId: "test-groq-model",
    onToken: (token) => tokens.push(token),
  });
  assert.equal(streamed, "streamed answer");
  assert.deepEqual(tokens, ["streamed answer"]);
});

test("Groq rate limits return a retryable 429 error", async () => {
  global.fetch = async () => ({
    ok: false,
    status: 429,
    headers: { get: () => null },
    text: async () =>
      JSON.stringify({
        error: {
          message: "Rate limit reached. Please try again in 32.9s.",
        },
      }),
  });

  await assert.rejects(
    aiService.generateAiReply({
      messages: [{ role: "user", content: "Question" }],
      modelId: "test-groq-model",
    }),
    (error) => {
      assert.equal(error.statusCode, 429);
      assert.equal(error.retryAfter, 33);
      assert.match(error.message, /try again in 33 seconds/i);
      return true;
    }
  );
});

test("TPM rate limits retry once with a compacted prompt", async () => {
  const requests = [];
  global.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) {
      return {
        ok: false,
        status: 429,
        headers: { get: () => null },
        text: async () =>
          JSON.stringify({
            error: {
              message:
                "Rate limit reached for tokens per minute (TPM): Limit 8000, Used 4802, Requested 7588. Please try again in 32.9s.",
            },
          }),
      };
    }

    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "compact answer" } }],
      }),
    };
  };

  const reply = await aiService.generateAiReply({
    systemPrompt: "Relevant document context ".repeat(600),
    messages: [
      { role: "user", content: "An earlier question ".repeat(400) },
      { role: "assistant", content: "An earlier answer ".repeat(400) },
      { role: "user", content: "What is the key date?" },
    ],
    modelId: "test-groq-model",
  });

  assert.equal(reply, "compact answer");
  assert.equal(requests.length, 2);
  const requestSize = (request) =>
    request.messages.reduce((total, message) => total + message.content.length, 0);
  assert.ok(requestSize(requests[1]) < requestSize(requests[0]));
  assert.ok(
    requests[1].messages.some((message) => message.content.includes("What is the key date?"))
  );
});

test("embeddings are local and deterministic (no API key/provider used)", async () => {
  global.fetch = async () => {
    throw new Error("fetch should not be called for local embeddings");
  };

  const a = await aiService.createEmbedding("library location");
  const b = await aiService.createEmbedding("library location");
  assert.deepEqual(a, b);
  assert.equal(a.length, 256);
  assert.equal(aiService.getEmbeddingModel(), "local-hash-256-v1");
});
