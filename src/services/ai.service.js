/**
 * AI service.
 * Talks to Gemini, Groq or OpenAI from the backend only.
 * API keys never leave the server. When no key is configured the service
 * returns a clearly-labelled offline answer so the app remains usable.
 */

const GROQ_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const OPENAI_KEY = process.env.OPENAI_API_KEY || "";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const GEMINI_EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const LOCAL_EMBEDDING_MODEL = "local-hash-256-v1";

const MODEL_CATALOG = [
  {
    id: GEMINI_MODEL,
    name: GEMINI_MODEL,
    provider: "Gemini",
    description: "Grounded answers in Bangla and English.",
    contextWindow: "1M",
    enabled: Boolean(GEMINI_KEY),
    badge: "Recommended",
  },
  {
    id: GROQ_MODEL,
    name: "Llama 3.3 70B",
    provider: "Groq",
    description: "Fast, capable answers for everyday academic tasks.",
    contextWindow: "128K",
    enabled: Boolean(GROQ_KEY),
    badge: "Recommended",
  },
  {
    id: "openai/gpt-oss-20b",
    name: "GPT OSS 20B",
    provider: "Groq",
    description: "Advanced reasoning for complex questions.",
    contextWindow: "128K",
    enabled: Boolean(GROQ_KEY),
    badge: "Pro",
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o mini",
    provider: "OpenAI",
    description: "Quick and cost-effective.",
    contextWindow: "128K",
    enabled: Boolean(OPENAI_KEY),
    badge: null,
  },
  {
    id: "gpt-4o",
    name: "GPT-4o",
    provider: "OpenAI",
    description: "Versatile multimodal model.",
    contextWindow: "128K",
    enabled: Boolean(OPENAI_KEY),
    badge: null,
  },
];

function listModels() {
  return MODEL_CATALOG;
}

function resolveProvider(modelId) {
  const model =
    MODEL_CATALOG.find((item) => item.id === modelId) ||
    MODEL_CATALOG.find((item) => item.id === GROQ_MODEL) ||
    MODEL_CATALOG[0];
  const provider = model.provider.toLowerCase();
  return {
    model,
    provider,
    hasKey:
      provider === "gemini"
        ? Boolean(GEMINI_KEY)
        : provider === "openai"
          ? Boolean(OPENAI_KEY)
          : Boolean(GROQ_KEY),
  };
}

async function generateAiReply({ messages, modelId, systemPrompt, temperature }) {
  const { provider, model, hasKey } = resolveProvider(modelId);

  if (!hasKey) {
    return offlineReply(messages, model.name);
  }

  if (provider === "gemini") {
    const response = await requestGemini(model.id, "generateContent", {
      contents: toGeminiContents(messages),
      ...(systemPrompt
        ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
        : {}),
      generationConfig: { temperature: temperature ?? 0.6 },
    });
    const data = await response.json();
    const text = geminiText(data);
    if (!text) throw new Error("Gemini returned no text candidate.");
    return text;
  }

  if (provider === "openai" || provider === "groq") {
    const baseUrl = provider === "groq"
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
    const apiKey = provider === "groq" ? GROQ_KEY : OPENAI_KEY;
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model.id,
        messages: [
          ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: temperature ?? 0.6,
      }),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${provider === "groq" ? "Groq" : "OpenAI"} API error (${response.status}): ${text.slice(0, 300)}`);
    }
    const data = await response.json();
    return data.choices?.[0]?.message?.content || "";
  }

  throw new Error(`Unsupported AI provider: ${provider}`);
}

/**
 * Stream a reply token-by-token through the supplied callback.
 * Falls back to a single callback for providers without streaming support.
 */
async function streamAiReply({ messages, modelId, systemPrompt, temperature, onToken }) {
  const { provider, model, hasKey } = resolveProvider(modelId);

  if (!hasKey) {
    const text = offlineReply(messages, model.name);
    for (const word of text.split(" ")) {
      onToken(word + " ");
      await new Promise((r) => setTimeout(r, 12));
    }
    return text;
  }

  if (provider === "gemini") {
    return streamGeminiReply({
      modelId: model.id,
      messages,
      systemPrompt,
      temperature,
      onToken,
    });
  }

  if (provider === "openai" || provider === "groq") {
    const baseUrl = provider === "groq"
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
    const apiKey = provider === "groq" ? GROQ_KEY : OPENAI_KEY;
    const response = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model.id,
        stream: true,
        messages: [
          ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: temperature ?? 0.6,
      }),
    });
    if (!response.ok || !response.body) {
      const text = await response.text().catch(() => "");
      throw new Error(`${provider === "groq" ? "Groq" : "OpenAI"} API error (${response.status}): ${text.slice(0, 300)}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const raw = trimmed.slice(5).trim();
        if (raw === "[DONE]") continue;
        try {
          const json = JSON.parse(raw);
          const token = json.choices?.[0]?.delta?.content || "";
          if (token) {
            full += token;
            onToken(token);
          }
        } catch {
          /* ignore malformed keep-alive lines */
        }
      }
    }
    return full;
  }

  throw new Error(`Unsupported AI provider: ${provider}`);
}

function toGeminiContents(messages) {
  return messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: String(message.content || "") }],
    }));
}

function geminiText(data) {
  return (data.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || "")
    .join("");
}

async function requestGemini(model, method, body, query = "") {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${method}${query}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_KEY,
      },
      body: JSON.stringify(body),
    }
  );
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${text.slice(0, 300)}`);
  }
  return response;
}

async function streamGeminiReply({
  modelId,
  messages,
  systemPrompt,
  temperature,
  onToken,
}) {
  const response = await requestGemini(
    modelId,
    "streamGenerateContent",
    {
      contents: toGeminiContents(messages),
      ...(systemPrompt
        ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
        : {}),
      generationConfig: { temperature: temperature ?? 0.6 },
    },
    "?alt=sse"
  );
  if (!response.body) throw new Error("Gemini returned an empty stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  const consumeLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;
    const text = geminiText(JSON.parse(data));
    if (!text) return;
    full += text;
    onToken(text);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    lines.forEach(consumeLine);
  }
  if (buffer.trim()) consumeLine(buffer);
  return full;
}

function offlineReply(messages, modelName) {
  const last = [...messages].reverse().find((m) => m.role === "user");
  const question = last ? last.content.slice(0, 400) : "your question";
  return [
    `I'm running in offline mode right now because no AI API key is configured on the backend (${modelName}).`,
    "",
    `Your message: “${question}”`,
    "",
    "To enable real answers, add `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENAI_API_KEY` to `backend/.env` and restart the server.",
  ].join("\n");
}

/** Use Gemini embeddings when configured and deterministic local vectors otherwise. */
function getEmbeddingModel() {
  return GEMINI_KEY ? GEMINI_EMBEDDING_MODEL : LOCAL_EMBEDDING_MODEL;
}

async function createEmbedding(
  text,
  taskType = "RETRIEVAL_DOCUMENT",
  model = getEmbeddingModel()
) {
  const input = String(text || "").slice(0, 8000);

  if (model === LOCAL_EMBEDDING_MODEL) return localEmbedding(input);
  if (!GEMINI_KEY) {
    throw new Error("GEMINI_API_KEY is required to use Gemini embeddings.");
  }

  const response = await requestGemini(
    model,
    "embedContent",
    {
      model: `models/${model}`,
      content: { parts: [{ text: input }] },
      taskType,
    }
  );
  const data = await response.json();
  if (!Array.isArray(data.embedding?.values) || !data.embedding.values.length) {
    throw new Error("Gemini returned no embedding values.");
  }
  return data.embedding.values;
}

function getLocalEmbeddingModel() {
  return LOCAL_EMBEDDING_MODEL;
}

function createLocalEmbedding(text) {
  return localEmbedding(String(text || "").slice(0, 8000));
}

const LOCAL_DIM = 256;

/** Simple, stable bag-of-words embedding — good enough for a student project. */
function localEmbedding(text) {
  const vector = new Array(LOCAL_DIM).fill(0);
  const words = text.toLowerCase().match(/[a-z0-9\u0980-\u09FF]+/g) || [];
  for (const word of words) {
    let hash = 0;
    for (let i = 0; i < word.length; i++) {
      hash = (hash * 31 + word.charCodeAt(i)) % 1000003;
    }
    vector[hash % LOCAL_DIM] += 1;
  }
  // Normalise so cosine similarity is meaningful.
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

module.exports = {
  listModels,
  generateAiReply,
  streamAiReply,
  createEmbedding,
  getEmbeddingModel,
  getLocalEmbeddingModel,
  createLocalEmbedding,
  MODEL_CATALOG,
  DEFAULT_GROQ_MODEL: GROQ_MODEL,
  isConfigured: Boolean(GROQ_KEY || OPENAI_KEY || GEMINI_KEY),
};
