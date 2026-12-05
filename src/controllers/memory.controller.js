const Memory = require("../models/Memory");
const MemorySuggestion = require("../models/MemorySuggestion");
const Conversation = require("../models/Conversation");
const Setting = require("../models/Setting");
const { isDbReady } = require("../config/db");
const memoryStore = require("../utils/memoryMemories");
const memoryConversations = require("../utils/memoryConversations");

function publicMemory(memory) {
  return {
    id: memory._id.toString(),
    title: memory.title,
    content: memory.content,
    category: memory.category,
    tags: memory.tags,
    enabled: memory.enabled,
    source: memory.source,
    createdAt: memory.createdAt,
  };
}

function publicSuggestion(suggestion) {
  return {
    id: suggestion._id.toString(),
    content: suggestion.content,
    category: suggestion.category,
    status: suggestion.status,
    createdAt: suggestion.createdAt,
  };
}

async function listMemories(req, res, next) {
  try {
    if (!isDbReady()) {
      return res.json(memoryStore.listMemories(req.user.id).map(publicMemory));
    }
    const memories = await Memory.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.json(memories.map(publicMemory));
  } catch (error) {
    next(error);
  }
}

async function createMemory(req, res, next) {
  try {
    const { content, category, title, tags } = req.body || {};
    if (!content || !String(content).trim()) {
      return res.status(400).json({ message: "Memory content is required." });
    }
    if (!isDbReady()) {
      const memory = memoryStore.createMemory({
        userId: req.user.id,
        content: String(content).trim(),
        category: category || "other",
        title: title || String(content).trim().slice(0, 60),
        tags: tags || [],
        source: "manual",
      });
      return res.status(201).json(publicMemory(memory));
    }
    const memory = await Memory.create({
      userId: req.user.id,
      content: String(content).trim(),
      category: category || "other",
      title: title || String(content).trim().slice(0, 60),
      tags: tags || [],
      source: "manual",
    });
    res.status(201).json(publicMemory(memory));
  } catch (error) {
    next(error);
  }
}

async function updateMemory(req, res, next) {
  try {
    const updates = {};
    ["content", "category", "title", "tags", "enabled"].forEach((key) => {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    });
    if (!isDbReady()) {
      const memory = memoryStore.updateMemory(req.user.id, req.params.id, updates);
      if (!memory) return res.status(404).json({ message: "Memory not found." });
      return res.json(publicMemory(memory));
    }
    const memory = await Memory.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      updates,
      { new: true }
    );
    if (!memory) return res.status(404).json({ message: "Memory not found." });
    res.json(publicMemory(memory));
  } catch (error) {
    next(error);
  }
}

async function deleteMemory(req, res, next) {
  try {
    if (!isDbReady()) {
      const memory = memoryStore.removeMemory(req.user.id, req.params.id);
      if (!memory) return res.status(404).json({ message: "Memory not found." });
      return res.json({ ok: true });
    }
    const memory = await Memory.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!memory) return res.status(404).json({ message: "Memory not found." });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function toggleMemory(req, res, next) {
  try {
    const { enabled } = req.body || {};
    if (!isDbReady()) {
      const memory = memoryStore.updateMemory(req.user.id, req.params.id, {
        enabled: Boolean(enabled),
      });
      if (!memory) return res.status(404).json({ message: "Memory not found." });
      return res.json({ id: memory._id.toString(), enabled: memory.enabled });
    }
    const memory = await Memory.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { enabled: Boolean(enabled) },
      { new: true }
    );
    if (!memory) return res.status(404).json({ message: "Memory not found." });
    res.json({ id: memory._id.toString(), enabled: memory.enabled });
  } catch (error) {
    next(error);
  }
}

async function getMemorySettings(req, res, next) {
  try {
    if (!isDbReady()) {
      return res.json({ enabled: memoryStore.getMemoryEnabled(req.user.id) });
    }
    const row = await Setting.findOne({ key: `memoryEnabled:${req.user.id}` });
    res.json({ enabled: row ? row.value === "true" : true });
  } catch (error) {
    next(error);
  }
}

async function setMemorySettings(req, res, next) {
  try {
    const enabled = Boolean(req.body?.enabled);
    if (!isDbReady()) {
      memoryStore.setMemoryEnabled(req.user.id, enabled);
      return res.json({ enabled });
    }
    await Setting.findOneAndUpdate(
      { key: `memoryEnabled:${req.user.id}` },
      { value: String(enabled), updatedAt: new Date() },
      { upsert: true }
    );
    res.json({ enabled });
  } catch (error) {
    next(error);
  }
}

/**
 * Look at recent messages and suggest facts worth remembering.
 * Suggestions stay pending until the student approves them.
 */
async function listSuggestions(req, res, next) {
  try {
    if (!isDbReady()) {
      const pending = memoryStore.listPendingSuggestions(req.user.id);
      if (pending.length) return res.json(pending.map(publicSuggestion));
    } else {
      const existing = await MemorySuggestion.find({ userId: req.user.id, status: "pending" });
      if (existing.length) return res.json(existing.map(publicSuggestion));
    }

    const conversations = !isDbReady()
      ? memoryConversations.list(req.user.id).slice(0, 5)
      : await Conversation.find({ userId: req.user.id })
          .sort({ updatedAt: -1 })
          .limit(5);

    const texts = conversations
      .flatMap((conversation) => conversation.messages)
      .filter((message) => message.role === "user")
      .map((message) => message.content)
      .slice(-30);

    const candidates = [];
    for (const text of texts) {
      const match = String(text).match(
        /(?:^|[.!?]\s+)((?:i am|i'm|my|i prefer|i study|i work|i like|i need|i'm studying|i am studying)[^.!?]{4,140})/i
      );
      if (!match) continue;
      const content = match[1].trim();
      if (candidates.some((c) => c.content.toLowerCase() === content.toLowerCase())) continue;

      let category = "other";
      if (/prefer|like/i.test(content)) category = "preference";
      else if (/study|exam|course|class/i.test(content)) category = "study";
      else if (/work|job|intern/i.test(content)) category = "work";
      else if (/project/i.test(content)) category = "project";
      else if (/i am|i'm|my/i.test(content)) category = "personal";

      candidates.push({ content, category });
    }

    const saved = [];
    for (const candidate of candidates.slice(0, 3)) {
      const suggestion = !isDbReady()
        ? memoryStore.createSuggestion({
            userId: req.user.id,
            content: candidate.content,
            category: candidate.category,
          })
        : await MemorySuggestion.create({
            userId: req.user.id,
            content: candidate.content,
            category: candidate.category,
          });
      saved.push(suggestion);
    }

    res.json(saved.map(publicSuggestion));
  } catch (error) {
    next(error);
  }
}

async function approveSuggestion(req, res, next) {
  try {
    if (!isDbReady()) {
      const suggestion = memoryStore.updateSuggestion(req.user.id, req.params.id, "approved");
      if (!suggestion) return res.status(404).json({ message: "Suggestion not found." });
      memoryStore.createMemory({
        userId: req.user.id,
        title: suggestion.content.slice(0, 60),
        content: suggestion.content,
        category: suggestion.category,
        source: "ai",
      });
      return res.json({ ok: true });
    }

    const suggestion = await MemorySuggestion.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id, status: "pending" },
      { status: "approved" },
      { new: true }
    );
    if (!suggestion) return res.status(404).json({ message: "Suggestion not found." });

    await Memory.create({
      userId: req.user.id,
      title: suggestion.content.slice(0, 60),
      content: suggestion.content,
      category: suggestion.category,
      source: "ai",
    });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function rejectSuggestion(req, res, next) {
  try {
    if (!isDbReady()) {
      const suggestion = memoryStore.updateSuggestion(req.user.id, req.params.id, "rejected");
      if (!suggestion) return res.status(404).json({ message: "Suggestion not found." });
      return res.json({ ok: true });
    }
    const suggestion = await MemorySuggestion.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id, status: "pending" },
      { status: "rejected" },
      { new: true }
    );
    if (!suggestion) return res.status(404).json({ message: "Suggestion not found." });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listMemories,
  createMemory,
  updateMemory,
  deleteMemory,
  toggleMemory,
  getMemorySettings,
  setMemorySettings,
  listSuggestions,
  approveSuggestion,
  rejectSuggestion,
};
