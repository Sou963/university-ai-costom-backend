/**
 * AI service — Groq only.
 * Talks to the Groq API from the backend only. The API key never leaves the
 * server. When no key is configured the service returns a clearly-labelled
 * offline answer so the app remains usable.
 *
 * Embeddings are computed locally (deterministic hashing), so no external
 * embedding provider or key is required.
 */

const GROQ_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const LOCAL_EMBEDDING_MODEL = "local-hash-256-v1";

const MODEL_CATALOG = [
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
];

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_COMPLETION_TOKENS = 512;

async function groqResponseError(response) {
  const text = await response.text();

  if (response.status === 429) {
    const retryHeader = response.headers?.get("retry-after");
    const retryFromBody = text.match(/try again in\s+([\d.]+)\s*s/i)?.[1];
    const retryAfter = Number.parseFloat(retryHeader || retryFromBody);
    const retrySeconds = Number.isFinite(retryAfter)
      ? Math.max(1, Math.ceil(retryAfter))
      : null;
    const error = new Error(
      retrySeconds
        ? `Groq rate limit reached. Please try again in ${retrySeconds} seconds.`
        : "Groq rate limit reached. Please wait a moment and try again."
    );
    error.statusCode = 429;
    if (retrySeconds) error.retryAfter = retrySeconds;
    const tpmLimit = text.match(
      /(?:tokens per minute|\bTPM\b)[\s\S]*?Limit\s+(\d+)[\s\S]*?Used\s+(\d+)[\s\S]*?Requested\s+(\d+)/i
    );
    if (tpmLimit) {
      error.tpmLimit = {
        limit: Number(tpmLimit[1]),
        used: Number(tpmLimit[2]),
      };
    }
    return error;
  }

  const error = new Error(`Groq API error (${response.status}): ${text.slice(0, 300)}`);
  error.statusCode = response.status >= 400 ? response.status : 502;
  return error;
}

function shortenText(text, maxCharacters) {
  if (text.length <= maxCharacters) return text;
  if (maxCharacters <= 0) return "";
  const headLength = Math.floor(maxCharacters * 0.4);
  const tailLength = maxCharacters - headLength;
  return `${text.slice(0, headLength)}\n[Earlier context shortened]\n${text.slice(-tailLength)}`;
}

function compactPrompt(systemPrompt, messages, maxCharacters) {
  let lastUserIndex = messages.length - 1;
  while (lastUserIndex >= 0 && messages[lastUserIndex].role !== "user") {
    lastUserIndex--;
  }

  const currentUser = lastUserIndex >= 0 ? messages[lastUserIndex] : null;
  const userLimit = Math.floor(maxCharacters * 0.35);
  const compactUser = currentUser
    ? { ...currentUser, content: shortenText(String(currentUser.content || ""), userLimit) }
    : null;
  let remaining = maxCharacters - (compactUser?.content.length || 0);

  const systemLimit = Math.floor(remaining * 0.6);
  const compactSystem = shortenText(systemPrompt || "", systemLimit);
  remaining -= compactSystem.length;

  const history = [];
  for (let i = lastUserIndex - 1; i >= 0 && remaining > 0 && history.length < 4; i--) {
    const message = messages[i];
    const content = shortenText(String(message.content || ""), remaining);
    history.unshift({ role: message.role, content });
    remaining -= content.length;
  }

  const trailingMessages = lastUserIndex >= 0 ? messages.slice(lastUserIndex + 1) : [];
  return {
    systemPrompt: compactSystem,
    messages: [...history, ...(compactUser ? [compactUser] : []), ...trailingMessages],
  };
}

function promptCharacterCount(systemPrompt, messages) {
  return (
    (systemPrompt || "").length +
    messages.reduce((total, message) => total + String(message.content || "").length, 0)
  );
}

async function requestGroq({ model, systemPrompt, messages, temperature, stream }) {
  const send = (prompt, conversationMessages) =>
    fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${GROQ_KEY}`,
      },
      body: JSON.stringify({
        model: model.id,
        ...(stream ? { stream: true } : {}),
        messages: [
          ...(prompt ? [{ role: "system", content: prompt }] : []),
          ...conversationMessages.map((message) => ({
            role: message.role,
            content: message.content,
          })),
        ],
        max_tokens: MAX_COMPLETION_TOKENS,
        temperature: temperature ?? 0.6,
      }),
    });

  let response = await send(systemPrompt, messages);
  if (response.ok) return response;

  const error = await groqResponseError(response);
  if (!error.tpmLimit) throw error;

  const inputBudget =
    error.tpmLimit.limit - error.tpmLimit.used - MAX_COMPLETION_TOKENS - 128;
  const characterBudget = inputBudget;
  if (
    characterBudget <= 0 ||
    promptCharacterCount(systemPrompt, messages) <= characterBudget
  ) {
    throw error;
  }

  const compacted = compactPrompt(systemPrompt, messages, characterBudget);
  response = await send(compacted.systemPrompt, compacted.messages);
  if (!response.ok) throw await groqResponseError(response);
  return response;
}

function listModels() {
  return MODEL_CATALOG;
}

function resolveModel(modelId) {
  return (
    MODEL_CATALOG.find((item) => item.id === modelId) ||
    MODEL_CATALOG.find((item) => item.id === GROQ_MODEL) ||
    MODEL_CATALOG[0]
  );
}

async function generateAiReply({ messages, modelId, systemPrompt, temperature }) {
  const model = resolveModel(modelId);

  if (!GROQ_KEY) {
    return offlineReply(messages, model.name);
  }

  const response = await requestGroq({
    model,
    systemPrompt,
    messages,
    temperature,
  });

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

/**
 * Stream a reply token-by-token through the supplied callback.
 */
async function streamAiReply({ messages, modelId, systemPrompt, temperature, onToken }) {
  const model = resolveModel(modelId);

  if (!GROQ_KEY) {
    const text = offlineReply(messages, model.name);
    for (const word of text.split(" ")) {
      onToken(word + " ");
      await new Promise((r) => setTimeout(r, 12));
    }
    return text;
  }

  const response = await requestGroq({
    model,
    systemPrompt,
    messages,
    temperature,
    stream: true,
  });

  if (!response.body) throw new Error("Groq returned an empty streaming response.");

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

function offlineReply(messages, modelName) {
  const last = [...messages].reverse().find((m) => m.role === "user");
  const question = last ? last.content.slice(0, 400) : "your question";
  return [
    `I'm running in offline mode right now because no Groq API key is configured on the backend (${modelName}).`,
    "",
    `Your message: “${question}”`,
    "",
    "To enable real answers, add `GROQ_API_KEY` to `backend/.env` and restart the server.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Embeddings — local, deterministic (no external provider required)
// ---------------------------------------------------------------------------
const LOCAL_DIM = 256;

function getEmbeddingModel() {
  return LOCAL_EMBEDDING_MODEL;
}

function getLocalEmbeddingModel() {
  return LOCAL_EMBEDDING_MODEL;
}

/** Simple, stable bag-of-words embedding — good enough for a student project. */
function createLocalEmbedding(text) {
  return localEmbedding(String(text || "").slice(0, 8000));
}

async function createEmbedding(text) {
  return createLocalEmbedding(text);
}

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
  isConfigured: Boolean(GROQ_KEY),
};