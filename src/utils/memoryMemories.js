const { randomUUID } = require("crypto");

/**
 * In-memory fallback stores for memories, memory suggestions and per-user
 * memory settings. Used when MongoDB is unavailable so the API keeps working
 * instead of stalling on a 10s Mongoose buffering timeout. Data is not
 * persisted across restarts — configure MONGO_URI for durable storage.
 */

const memories = new Map(); // id -> memory
const suggestions = new Map(); // id -> suggestion
const settings = new Map(); // `memoryEnabled:<userId>` -> boolean
const personalities = new Map(); // userId -> personality object

function now() {
  return new Date();
}

function createMemory({ userId, content, category, title, tags, source }) {
  const memory = {
    _id: randomUUID(),
    userId,
    content,
    category: category || "other",
    title: title || String(content).trim().slice(0, 60),
    tags: tags || [],
    enabled: true,
    source: source || "manual",
    createdAt: now(),
    updatedAt: now(),
  };
  memories.set(memory._id, memory);
  return memory;
}

function listMemories(userId) {
  return [...memories.values()]
    .filter((memory) => memory.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function findMemory(userId, id) {
  const memory = memories.get(id);
  if (!memory || memory.userId !== userId) return null;
  return memory;
}

function updateMemory(userId, id, updates) {
  const memory = findMemory(userId, id);
  if (!memory) return null;
  Object.assign(memory, updates, { updatedAt: now() });
  return memory;
}

function removeMemory(userId, id) {
  const memory = findMemory(userId, id);
  if (memory) memories.delete(id);
  return memory;
}

function createSuggestion({ userId, content, category }) {
  const suggestion = {
    _id: randomUUID(),
    userId,
    content,
    category: category || "other",
    status: "pending",
    createdAt: now(),
    updatedAt: now(),
  };
  suggestions.set(suggestion._id, suggestion);
  return suggestion;
}

function listPendingSuggestions(userId) {
  return [...suggestions.values()].filter(
    (suggestion) => suggestion.userId === userId && suggestion.status === "pending"
  );
}

function updateSuggestion(userId, id, status) {
  const suggestion = suggestions.get(id);
  if (!suggestion || suggestion.userId !== userId || suggestion.status !== "pending") {
    return null;
  }
  suggestion.status = status;
  suggestion.updatedAt = now();
  return suggestion;
}

function getMemoryEnabled(userId) {
  const key = `memoryEnabled:${userId}`;
  return settings.has(key) ? settings.get(key) : true;
}

function setMemoryEnabled(userId, enabled) {
  const value = Boolean(enabled);
  settings.set(`memoryEnabled:${userId}`, value);
  return value;
}

function getPersonality(userId) {
  return personalities.get(userId) || {};
}

function setPersonality(userId, values) {
  const next = { ...getPersonality(userId), ...values };
  personalities.set(userId, next);
  return next;
}

module.exports = {
  getPersonality,
  setPersonality,
  createMemory,
  listMemories,
  findMemory,
  updateMemory,
  removeMemory,
  createSuggestion,
  listPendingSuggestions,
  updateSuggestion,
  getMemoryEnabled,
  setMemoryEnabled,
};
