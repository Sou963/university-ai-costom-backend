/**
 * MCP (Model Context Protocol) server for the University AI Assistant.
 *
 * Exposes the backend's capabilities (chat, RAG document search, university
 * data, memories, conversations) as MCP tools so AI assistants such as Claude
 * Desktop, Cursor, or any MCP-compatible client can connect to this backend.
 *
 * Transport: StreamableHTTP (stateless, JSON responses), mounted at /mcp in
 * server.js before express.json() so the transport can read the raw body.
 * Stateless = a fresh server+transport per request, which works on long-lived
 * servers (Render/local) and serverless (Vercel/Netlify) alike, and supports
 * any number of concurrent clients.
 *
 * Auth: pass a JWT either as the `token` tool argument or as an
 * `Authorization: Bearer <token>` header. When omitted, requests fall back to
 * a guest identity (matching /api behaviour, which is optional unless
 * REQUIRE_AUTH=true).
 *
 * Note: @modelcontextprotocol/sdk@1.32 has no root entry file; use the
 * subpath exports: /server/index.js, /server/streamableHttp.js, /types.js.
 * The SDK is ESM, so it is loaded via a cached lazy dynamic import.
 */

const jwt = require("jsonwebtoken");

const { GUEST_USER } = require("../middleware/auth.middleware");

const { generateAiReply, listModels } = require("../services/ai.service");
const { retrieveContext, formatContext } = require("../services/rag.service");
const { getUniversitySnapshot, getUniversityData } = require("../services/university.service");

const Conversation = require("../models/Conversation");
const Memory = require("../models/Memory");
const Setting = require("../models/Setting");
const { ensureDbConnection, isDbReady } = require("../config/db");
const memoryConversations = require("../utils/memoryConversations");

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function resolveUser(token) {
  if (!token) return { ...GUEST_USER };
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "change-me");
    return {
      id: decoded.userId,
      email: decoded.email,
      role: decoded.role,
      isGuest: false,
    };
  } catch {
    return { ...GUEST_USER };
  }
}

function bearerToken(req) {
  const header = req.headers && req.headers.authorization;
  return header && header.startsWith("Bearer ") ? header.split(" ")[1] : null;
}

// ---------------------------------------------------------------------------
// Context / prompt building (mirrors chat.controller behaviour)
// ---------------------------------------------------------------------------

const TONE_BY_LENGTH = {
  short: "concise and to the point.",
  balanced: "helpful, thoughtful and concise.",
  long: "thorough and detailed.",
};

function buildSystemPrompt(personality = {}, extras = {}) {
  const p = personality || {};
  const tone = p.tone || "friendly";
  const length = p.responseLength || "balanced";
  const language = p.language || "en";

  const sections = [
    p.systemInstructions ||
      `You are ${p.assistantName || "Nova"}, the University AI Assistant. Help students with academic and campus questions.`,
    `Personality: ${p.personality || TONE_BY_LENGTH[length] || "Helpful, thoughtful and concise."}`,
    `Tone: ${tone}. Response length: ${length}.`,
    language === "bn"
      ? "Reply in Bangla (বাংলা) unless the student writes in English."
      : "Reply in the same language the student uses. Bangla and English are both supported.",
    "Use the university data below when it is relevant. Never invent notices, results, schedules or registration rules. If the data does not contain the answer, say so and point the student to the admin office.",
    "Respect privacy: only discuss the signed-in student's own records.",
  ];

  if (extras.university?.demo) {
    sections.push(
      "The following university records are development-only sample data, not official information. Never present them as verified facts. Tell the student that live university data is unavailable."
    );
    sections.push(
      "=== UNVERIFIED DEVELOPMENT SAMPLE DATA ===\n" + JSON.stringify(extras.university, null, 2)
    );
  } else if (extras.university?.available) {
    sections.push(
      "=== VERIFIED UNIVERSITY DATA ===\n" +
        JSON.stringify(extras.university, null, 2) +
        "\nCite the relevant source titles from this data in your answer."
    );
  } else if (extras.university) {
    sections.push(
      "No verified University Admin Panel data is currently available. Do not invent university-specific facts; tell the student the information is unavailable."
    );
  }

  if (extras.documentContext) {
    if (extras.documentContextIsDemo) {
      sections.push(
        "Some retrieved document excerpts are development-only sample data, not official information. Never present those samples as verified university facts."
      );
    }
    sections.push(
      "=== RELEVANT DOCUMENT EXCERPTS ===\n" +
        extras.documentContext +
        "\n\nWhen you use these excerpts, cite the source document name and page number when one is available."
    );
  }

  if (extras.memories && extras.memories.length) {
    sections.push(
      "=== THINGS YOU REMEMBER ABOUT THIS STUDENT ===\n" +
        extras.memories.map((m) => `- ${m.title}: ${m.content}`).join("\n")
    );
  }

  return sections.join("\n\n");
}

async function buildContext(user, content, personality) {
  if (!isDbReady()) {
    return { systemPrompt: buildSystemPrompt(personality, {}), sources: [] };
  }

  const [university, retrieved, memorySetting] = await Promise.all([
    getUniversitySnapshot(user),
    retrieveContext({ userId: user.id, query: content }),
    Setting.findOne({ key: `memoryEnabled:${user.id}` }),
  ]);
  const memories =
    memorySetting?.value === "false"
      ? []
      : await Memory.find({ userId: user.id, enabled: { $ne: false } })
          .sort({ updatedAt: -1 })
          .limit(10);

  return {
    systemPrompt: buildSystemPrompt(personality, {
      university,
      documentContext: formatContext(retrieved),
      documentContextIsDemo: retrieved.some((item) => item.isDemo),
      memories,
    }),
    sources: [
      ...retrieved.map((item) => ({
        sourceType: "document",
        documentId: item.documentId,
        title: item.isDemo ? `[Development sample] ${item.documentName}` : item.documentName,
        page: item.pageNumber || undefined,
        url: item.sourceUrl || undefined,
        score: Number(item.score.toFixed(3)),
      })),
      ...(university.demo ? [] : university.sources),
    ],
  };
}

// ---------------------------------------------------------------------------
// Conversation helpers (mirror chat.controller behaviour)
// ---------------------------------------------------------------------------

function recentHistory(messages) {
  const history = [];
  let remainingCharacters = 2000;
  for (let i = messages.length - 1; i >= 0 && history.length < 4; i--) {
    if (remainingCharacters <= 0) break;
    const message = messages[i];
    const content = String(message.content || "");
    const keptContent =
      content.length > remainingCharacters ? content.slice(-remainingCharacters) : content;
    history.unshift({ role: message.role, content: keptContent });
    remainingCharacters -= keptContent.length;
  }
  return history;
}

function addMessage(conversation, message) {
  if (conversation.$__) {
    conversation.messages.push(message);
  } else {
    conversation.messages.push(memoryConversations.makeMessage(message));
  }
}

function publicConversation(conversation, includeMessages = true) {
  return {
    id: conversation._id.toString(),
    title: conversation.title,
    model: conversation.modelId,
    updatedAt: conversation.updatedAt,
    createdAt: conversation.createdAt,
    ...(includeMessages
      ? {
          messages: conversation.messages.map((message) => ({
            id: message._id.toString(),
            role: message.role,
            content: message.content,
            model: message.model,
            createdAt: message.timestamp,
            sources: message.sources || [],
          })),
        }
      : {}),
  };
}

const DEFAULT_MODEL = () => process.env.GROQ_MODEL || "openai/gpt-oss-120b";

async function findConversation(userId, conversationId) {
  if (!isDbReady()) {
    return memoryConversations.findOne(userId, conversationId);
  }
  return Conversation.findOne({ _id: conversationId, userId });
}

async function findOrCreateConversation(userId, model, conversationId) {
  if (conversationId) {
    const existing = await findConversation(userId, conversationId);
    if (existing) return existing;
    throw new Error("Conversation not found.");
  }
  if (!isDbReady()) {
    return memoryConversations.makeConversation({
      userId,
      title: "New chat",
      modelId: model || DEFAULT_MODEL(),
    });
  }
  return Conversation.create({
    userId,
    title: "New chat",
    modelId: model || DEFAULT_MODEL(),
  });
}

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------

const textResult = (text) => ({ content: [{ type: "text", text }] });
const errorResult = (message) => ({
  isError: true,
  content: [{ type: "text", text: String(message) }],
});
const jsonResult = (value) => textResult(JSON.stringify(value, null, 2));

async function handleToolCall(name, args, headerToken) {
  const token = args?.token || headerToken;
  const user = resolveUser(token);

  if (process.env.REQUIRE_AUTH === "true" && !token) {
    return errorResult(
      "Authentication required. Provide a valid JWT as the `token` argument or an Authorization: Bearer header (obtain one from POST /api/auth/login)."
    );
  }

  switch (name) {
    case "send_message": {
      if (!args?.content) return errorResult("Message content is required.");

      const conversation = await findOrCreateConversation(
        user.id,
        args.model,
        args.conversationId
      );
      const history = recentHistory(conversation.messages);
      const { systemPrompt, sources } = await buildContext(user, args.content, args.personality);
      const messages = [...history, { role: "user", content: args.content }];

      const replyText = await generateAiReply({
        messages,
        modelId: args.model || conversation.modelId,
        systemPrompt,
        temperature: args.personality?.creativity ?? 0.6,
      });

      addMessage(conversation, {
        role: "user",
        content: args.content,
        model: args.model || conversation.modelId,
      });
      addMessage(conversation, {
        role: "assistant",
        content: replyText,
        model: args.model || conversation.modelId,
        sources,
      });

      if (!conversation.title || conversation.title === "New chat") {
        conversation.title = args.content.slice(0, 48);
      }
      conversation.modelId = args.model || conversation.modelId;
      if (conversation.save) await conversation.save();

      const assistantMessage = conversation.messages[conversation.messages.length - 1];

      return {
        content: [
          { type: "text", text: replyText },
          {
            type: "text",
            text: `\n\n---\nConversation id: ${conversation._id.toString()}\nMessage id: ${assistantMessage._id.toString()}\nModel: ${assistantMessage.model}\nSources: ${JSON.stringify(sources || [])}`,
          },
        ],
      };
    }

    case "list_conversations": {
      const conversations = isDbReady()
        ? await Conversation.find({ userId: user.id }).sort({ updatedAt: -1 })
        : memoryConversations.list(user.id);
      return jsonResult(conversations.map((c) => publicConversation(c, false)));
    }

    case "get_conversation": {
      if (!args?.id) return errorResult("Conversation id is required.");
      const conversation = await findConversation(user.id, args.id);
      if (!conversation) return errorResult("Conversation not found.");
      return jsonResult(publicConversation(conversation));
    }

    case "create_conversation": {
      const conversation = await findOrCreateConversation(user.id, args?.model);
      if (args?.title) {
        conversation.title = args.title.slice(0, 120);
        if (conversation.save) await conversation.save();
      }
      return jsonResult(publicConversation(conversation, false));
    }

    case "search_documents": {
      if (!args?.query) return errorResult("Search query is required.");
      if (!isDbReady())
        return errorResult("Document search requires a database connection.");
      const results = await retrieveContext({
        userId: user.id,
        query: args.query,
        topK: args.topK || 5,
      });
      if (!results.length) return textResult("No relevant documents found.");
      return textResult(
        formatContext(results) +
          "\n\n---\n" +
          JSON.stringify(
            results.map((r) => ({
              document: r.documentName,
              page: r.pageNumber,
              source: r.sourceType,
              score: r.score,
              isDemo: r.isDemo,
            })),
            null,
            2
          )
      );
    }

    case "get_university_data": {
      if (!args?.type) return errorResult("Data type is required.");
      return jsonResult(await getUniversityData(args.type, user));
    }

    case "get_memories": {
      if (!isDbReady()) return errorResult("Memories require a database connection.");
      const memorySetting = await Setting.findOne({ key: `memoryEnabled:${user.id}` });
      const memories =
        memorySetting?.value === "false"
          ? []
          : await Memory.find({ userId: user.id, enabled: { $ne: false } })
              .sort({ updatedAt: -1 })
              .limit(20);
      return jsonResult(
        memories.map((m) => ({
          id: m._id.toString(),
          title: m.title,
          content: m.content,
          updatedAt: m.updatedAt,
        }))
      );
    }

    case "list_models":
      return jsonResult(
        listModels().map((m) => ({
          id: m.id,
          name: m.name,
          provider: m.provider,
          enabled: m.enabled,
        }))
      );

    default:
      return errorResult(`Unknown tool: ${name}`);
  }
}

// ---------------------------------------------------------------------------
// MCP server factory (stateless: one server+transport per request)
// ---------------------------------------------------------------------------

const TOKEN_PROP = {
  type: "string",
  description:
    "JWT access token (from /api/auth/login). Optional unless REQUIRE_AUTH=true; may also be sent as an Authorization: Bearer header.",
};

const TOOLS = [
  {
    name: "send_message",
    description:
      "Send a message to the University AI Assistant and get an AI reply. Uses RAG over uploaded documents, university data, and student memories.",
    inputSchema: {
      type: "object",
      properties: {
        token: TOKEN_PROP,
        content: { type: "string", description: "The student's message or question." },
        conversationId: {
          type: "string",
          description:
            "Existing conversation id to continue (full multi-turn history is used). If omitted, a new conversation is created.",
        },
        model: { type: "string", description: "Model id (e.g. openai/gpt-oss-120b). Optional." },
        personality: {
          type: "object",
          description:
            "Optional personality overrides: { tone, responseLength, language, assistantName, systemInstructions, creativity }.",
          properties: {
            tone: { type: "string" },
            responseLength: { type: "string" },
            language: { type: "string" },
            assistantName: { type: "string" },
            systemInstructions: { type: "string" },
            creativity: { type: "number" },
          },
          additionalProperties: true,
        },
      },
      required: ["content"],
      additionalProperties: false,
    },
  },
  {
    name: "list_conversations",
    description: "List the current user's conversations (most recent first).",
    inputSchema: {
      type: "object",
      properties: { token: TOKEN_PROP },
      additionalProperties: false,
    },
  },
  {
    name: "get_conversation",
    description: "Get a specific conversation with all its messages.",
    inputSchema: {
      type: "object",
      properties: {
        token: TOKEN_PROP,
        id: { type: "string", description: "Conversation id." },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_conversation",
    description: "Create a new empty conversation.",
    inputSchema: {
      type: "object",
      properties: {
        token: TOKEN_PROP,
        title: { type: "string", description: "Initial title (default: 'New chat')." },
        model: { type: "string", description: "Model id to use for this conversation." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_documents",
    description:
      "Search the student's uploaded documents and shared university documents using RAG (local embeddings). Returns the most relevant chunks with sources.",
    inputSchema: {
      type: "object",
      properties: {
        token: TOKEN_PROP,
        query: { type: "string", description: "Search query." },
        topK: {
          type: "number",
          description: "Maximum number of results (default 5).",
          minimum: 1,
          maximum: 20,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_university_data",
    description:
      "Get verified university data for the current student: notices, courses, schedule, results, or registration. Falls back to labelled sample data in development when the Admin Panel is not configured.",
    inputSchema: {
      type: "object",
      properties: {
        token: TOKEN_PROP,
        type: {
          type: "string",
          description: "One of: notices, courses, schedule, results, registration.",
          enum: ["notices", "courses", "schedule", "results", "registration"],
        },
      },
      required: ["type"],
      additionalProperties: false,
    },
  },
  {
    name: "get_memories",
    description: "Get memories (things the assistant remembers) about the current student.",
    inputSchema: {
      type: "object",
      properties: { token: TOKEN_PROP },
      additionalProperties: false,
    },
  },
  {
    name: "list_models",
    description: "List available AI models and their configuration status.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

let sdkPromise = null;

function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import("@modelcontextprotocol/sdk/server/index.js"),
      import("@modelcontextprotocol/sdk/server/streamableHttp.js"),
      import("@modelcontextprotocol/sdk/types.js"),
    ]).then(([serverModule, transportModule, typesModule]) => ({
      Server: serverModule.Server,
      StreamableHTTPServerTransport: transportModule.StreamableHTTPServerTransport,
      ListToolsRequestSchema: typesModule.ListToolsRequestSchema,
      CallToolRequestSchema: typesModule.CallToolRequestSchema,
    }));
  }
  return sdkPromise;
}

function createMcpServer(sdk, headerToken) {
  const server = new sdk.Server(
    { name: "university-ai-assistant", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(sdk.ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(sdk.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      return await handleToolCall(name, args, headerToken);
    } catch (err) {
      console.error(`MCP tool "${name}" failed:`, err.message);
      return errorResult(err.message);
    }
  });

  return server;
}

// ---------------------------------------------------------------------------
// Express handler
// ---------------------------------------------------------------------------

function rpcError(res, status, code, message) {
  if (res.headersSent) return;
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });
}

/**
 * Express middleware for the MCP StreamableHTTP endpoint (stateless).
 * POST handles JSON-RPC; GET/DELETE return 405 (no server-initiated SSE
 * stream or sessions in stateless mode).
 */
async function mcpHandler(req, res) {
  if (process.env.MCP_ENABLED === "false") {
    return rpcError(res, 503, -32000, "MCP server is disabled (MCP_ENABLED=false).");
  }

  if (req.method !== "POST") {
    return rpcError(res, 405, -32000, "Method not allowed. This MCP server is stateless; send POST JSON-RPC requests.");
  }

  // Same invariant as the REST API: in production/serverless, never silently
  // fall back to the temporary in-memory store when MongoDB is unavailable.
  const isServerless =
    process.env.VERCEL === "1" || process.env.NETLIFY === "true" || process.env.NETLIFY === "1";
  if (process.env.NODE_ENV === "production" || isServerless) {
    const connected = await ensureDbConnection(3500);
    if (!connected) {
      return rpcError(
        res,
        503,
        -32000,
        "Persistent database unavailable. Configure MONGO_URI; data cannot be saved until the database reconnects."
      );
    }
  }

  let server = null;
  let transport = null;
  try {
    const sdk = await loadSdk();
    server = createMcpServer(sdk, bearerToken(req));
    transport = new sdk.StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless
      enableJsonResponse: true,
    });
    await server.connect(transport);
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    // Raw request stream (mounted before express.json() in server.js).
    await transport.handleRequest(req, res);
  } catch (err) {
    console.error("MCP transport error:", err);
    rpcError(res, 500, -32603, String(err.message).slice(0, 200));
  }
}

module.exports = { mcpHandler };
