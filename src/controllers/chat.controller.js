const Conversation = require("../models/Conversation");
const Memory = require("../models/Memory");
const Setting = require("../models/Setting");
const { isDbReady } = require("../config/db");
const memoryConversations = require("../utils/memoryConversations");
const {
  listModels,
  generateAiReply,
  streamAiReply,
  DEFAULT_GROQ_MODEL,
} = require("../services/ai.service");
const { retrieveContext, formatContext } = require("../services/rag.service");
const { getUniversitySnapshot } = require("../services/university.service");

function recentHistory(messages, excludedMessageId) {
  const candidates = messages.filter(
    (message) => !excludedMessageId || message._id.toString() !== excludedMessageId
  );
  const history = [];
  let remainingCharacters = 2000;

  for (let i = candidates.length - 1; i >= 0 && history.length < 4; i--) {
    if (remainingCharacters <= 0) break;
    const message = candidates[i];
    const content = String(message.content || "");
    const keptContent =
      content.length > remainingCharacters
        ? content.slice(-remainingCharacters)
        : content;
    history.unshift({ role: message.role, content: keptContent });
    remainingCharacters -= keptContent.length;
  }

  return history;
}

function addMessage(conversation, message) {
  // A mongoose document has a `$__` internal property; a plain in-memory
  // conversation does not. Use that to decide how to add a message.
  if (conversation.$__) {
    conversation.messages.push(message);
  } else {
    conversation.messages.push(memoryConversations.makeMessage(message));
  }
}

function publicConversation(conversation, includeMessages = true) {  return {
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

function buildSystemPrompt(personality = {}, extras = {}) {
  const p = personality || {};
  const tone = p.tone || "friendly";
  const length = p.responseLength || "balanced";
  const language = p.language || "en";

  const sections = [
    p.systemInstructions ||
      `You are ${p.assistantName || "Nova"}, the University AI Assistant. Help students with academic and campus questions.`,
    `Personality: ${p.personality || "Helpful, thoughtful and concise."}`,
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
      "=== UNVERIFIED DEVELOPMENT SAMPLE DATA ===\n" +
        JSON.stringify(extras.university, null, 2)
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
  // Without a database, skip RAG/memory queries (they would buffer and time out).
  if (!isDbReady()) {
    return {
      systemPrompt: buildSystemPrompt(personality, {}),
      sources: [],
    };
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
        title: item.isDemo
          ? `[Development sample] ${item.documentName}`
          : item.documentName,
        page: item.pageNumber || undefined,
        url: item.sourceUrl || undefined,
        score: Number(item.score.toFixed(3)),
      })),
      ...(university.demo ? [] : university.sources),
    ],
  };
}

async function findOrCreateConversation(req, model) {
  const { conversationId } = req.body || {};

  if (!isDbReady()) {
    if (conversationId) {
      const existing = memoryConversations.findOne(req.user.id, conversationId);
      if (existing) return existing;
    }
    return memoryConversations.makeConversation({
      userId: req.user.id,
      title: "New chat",
      modelId: model || DEFAULT_GROQ_MODEL,
    });
  }

  if (conversationId) {
    const existing = await Conversation.findOne({ _id: conversationId, userId: req.user.id });
    if (existing) return existing;
  }
  return Conversation.create({
    userId: req.user.id,
    title: "New chat",
    modelId: model || DEFAULT_GROQ_MODEL,
  });
}

async function listConversations(req, res, next) {
  try {
    if (!isDbReady()) {
      return res.json(
        memoryConversations.list(req.user.id).map((conversation) =>
          publicConversation(conversation, false)
        )
      );
    }
    const conversations = await Conversation.find({ userId: req.user.id }).sort({
      updatedAt: -1,
    });
    res.json(conversations.map((conversation) => publicConversation(conversation, false)));
  } catch (error) {
    next(error);
  }
}

async function getConversation(req, res, next) {
  try {
    if (!isDbReady()) {
      const conversation = memoryConversations.findOne(req.user.id, req.params.id);
      if (!conversation) return res.status(404).json({ message: "Conversation not found." });
      return res.json(publicConversation(conversation));
    }
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    res.json(publicConversation(conversation));
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/chat
 * With `content` → send a message and return the assistant reply.
 * Without `content` → create a new empty conversation.
 */
async function createOrSend(req, res, next) {
  try {
    const { content, model, personality } = req.body || {};

    if (!content) {
      if (!isDbReady()) {
        const conversation = memoryConversations.makeConversation({
          userId: req.user.id,
          title: req.body.title || "New chat",
          modelId: model || DEFAULT_GROQ_MODEL,
        });
        return res.status(201).json(publicConversation(conversation));
      }
      const conversation = await Conversation.create({
        userId: req.user.id,
        title: req.body.title || "New chat",
        modelId: model || DEFAULT_GROQ_MODEL,
      });
      return res.status(201).json(publicConversation(conversation));
    }

    const conversation = await findOrCreateConversation(req, model);

    const history = recentHistory(conversation.messages);

    const { systemPrompt, sources } = await buildContext(req.user, content, personality);

    const messages = [...history, { role: "user", content }];
    const replyText = await generateAiReply({
      messages,
      modelId: model || conversation.modelId,
      systemPrompt,
      temperature: personality?.creativity ?? 0.6,
    });

    addMessage(conversation, { role: "user", content, model: model || conversation.modelId });
    addMessage(conversation, {
      role: "assistant",
      content: replyText,
      model: model || conversation.modelId,
      sources,
    });

    if (!conversation.title || conversation.title === "New chat") {
      conversation.title = content.slice(0, 48);
    }
    conversation.modelId = model || conversation.modelId;
    await conversation.save();

    const saved = conversation.messages;
    const userMessage = saved[saved.length - 2];
    const assistantMessage = saved[saved.length - 1];

    res.json({
      userMessage: {
        id: userMessage._id.toString(),
        role: "user",
        content: userMessage.content,
        createdAt: userMessage.timestamp,
      },
      assistantMessage: {
        id: assistantMessage._id.toString(),
        role: "assistant",
        content: assistantMessage.content,
        model: assistantMessage.model,
        createdAt: assistantMessage.timestamp,
        sources,
      },
      conversation: publicConversation(conversation, false),
    });
  } catch (error) {
    next(error);
  }
}

/** POST /api/chat/stream — Server-Sent Events. */
async function streamMessage(req, res, next) {
  try {
    const { content, model, personality } = req.body || {};
    if (!content) return res.status(400).json({ message: "Message content is required." });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const conversation = await findOrCreateConversation(req, model);
    const history = recentHistory(conversation.messages);
    const { systemPrompt, sources } = await buildContext(req.user, content, personality);
    const messages = [...history, { role: "user", content }];

    let full = "";
    try {
      full = await streamAiReply({
        messages,
        modelId: model || conversation.modelId,
        systemPrompt,
        temperature: personality?.creativity ?? 0.6,
        onToken: (token) => {
          res.write(`data: ${JSON.stringify({ token })}\n\n`);
        },
      });
    } catch (error) {
      res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    addMessage(conversation, { role: "user", content, model: model || conversation.modelId });
    addMessage(conversation, {
      role: "assistant",
      content: full,
      model: model || conversation.modelId,
      sources,
    });
    if (!conversation.title || conversation.title === "New chat") {
      conversation.title = content.slice(0, 48);
    }
    conversation.modelId = model || conversation.modelId;
    await conversation.save();

    res.write(`data: ${JSON.stringify({ done: true, sources, conversationId: conversation._id.toString() })}\n\n`);
    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error) {
    if (!res.headersSent) return next(error);
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
  }
}

async function renameConversation(req, res, next) {
  try {
    const { title } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: "A title is required." });
    }
    if (!isDbReady()) {
      const conversation = memoryConversations.findOne(req.user.id, req.params.id);
      if (!conversation) return res.status(404).json({ message: "Conversation not found." });
      conversation.title = String(title).trim().slice(0, 120);
      await conversation.save();
      return res.json(publicConversation(conversation, false));
    }
    const conversation = await Conversation.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { title: String(title).trim().slice(0, 120) },
      { new: true }
    );
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    res.json(publicConversation(conversation, false));
  } catch (error) {
    next(error);
  }
}

async function deleteConversation(req, res, next) {
  try {
    if (!isDbReady()) {
      const conversation = memoryConversations.remove(req.user.id, req.params.id);
      if (!conversation) return res.status(404).json({ message: "Conversation not found." });
      return res.json({ ok: true });
    }
    const conversation = await Conversation.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function regenerateInMemory(req, res, conversation, model, messageId) {
  if (messageId) {
    conversation.messages = conversation.messages.filter(
      (message) => message._id.toString() !== messageId
    );
  }

  const lastUser = [...conversation.messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return res.status(400).json({ message: "No user message to regenerate." });

  const history = recentHistory(conversation.messages, lastUser._id.toString());

  const { systemPrompt, sources } = await buildContext(
    req.user,
    lastUser.content,
    req.body.personality
  );

  const replyText = await generateAiReply({
    messages: [...history, { role: "user", content: lastUser.content }],
    modelId: model || conversation.modelId,
    systemPrompt,
  });

  addMessage(conversation, {
    role: "assistant",
    content: replyText,
    model: model || conversation.modelId,
    sources,
  });
  await conversation.save();

  const saved = conversation.messages[conversation.messages.length - 1];
  return res.json({
    id: saved._id.toString(),
    role: "assistant",
    content: saved.content,
    model: saved.model,
    createdAt: saved.timestamp,
    sources,
  });
}

async function regenerate(req, res, next) {
  try {
    const { messageId, model } = req.body || {};
    if (!isDbReady()) {
      const memoryConversation = memoryConversations.findOne(req.user.id, req.params.id);
      if (!memoryConversation) {
        return res.status(404).json({ message: "Conversation not found." });
      }
      return regenerateInMemory(req, res, memoryConversation, model, messageId);
    }
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });

    // Remove the assistant message being regenerated.
    if (messageId) {
      conversation.messages = conversation.messages.filter(
        (message) => message._id.toString() !== messageId
      );
    }

    const lastUser = [...conversation.messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return res.status(400).json({ message: "No user message to regenerate." });

    const history = recentHistory(conversation.messages, lastUser._id.toString());

    const { systemPrompt, sources } = await buildContext(
      req.user,
      lastUser.content,
      req.body.personality
    );

    const replyText = await generateAiReply({
      messages: [...history, { role: "user", content: lastUser.content }],
      modelId: model || conversation.modelId,
      systemPrompt,
    });

    addMessage(conversation, {
      role: "assistant",
      content: replyText,
      model: model || conversation.modelId,
      sources,
    });
    await conversation.save();

    const saved = conversation.messages[conversation.messages.length - 1];
    res.json({
      id: saved._id.toString(),
      role: "assistant",
      content: saved.content,
      model: saved.model,
      createdAt: saved.timestamp,
      sources,
    });
  } catch (error) {
    next(error);
  }
}

async function getModels(req, res) {
  res.json(listModels());
}

/** GET /api/chat/settings — current global AI personality (admin managed). */
async function getGlobalSettings(req, res, next) {
  try {
    if (!isDbReady()) return res.json({});
    const rows = await Setting.find({});
    const values = rows.reduce((acc, row) => ({ ...acc, [row.key]: row.value }), {});
    res.json(values);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listConversations,
  getConversation,
  createOrSend,
  streamMessage,
  renameConversation,
  deleteConversation,
  regenerate,
  getModels,
  getGlobalSettings,
};
