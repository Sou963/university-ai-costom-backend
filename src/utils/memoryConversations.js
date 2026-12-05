const { randomUUID } = require("crypto");

/**
 * In-memory conversation store used when MongoDB is unavailable.
 * This keeps the chat API working (instead of a 10s buffering timeout)
 * during demos or when MONGO_URI is not configured. Data is not persisted
 * across cold starts / restarts — set MONGO_URI for durable storage.
 */

const conversations = new Map(); // id -> conversation

function now() {
  return new Date();
}

function makeMessage({ role, content, model, sources }) {
  return {
    _id: randomUUID(),
    role,
    content,
    model: model || "",
    sources: sources || [],
    timestamp: now(),
  };
}

function makeConversation({ userId, title, modelId }) {
  const conversation = {
    _id: randomUUID(),
    userId,
    title: title || "New chat",
    modelId: modelId || "",
    messages: [],
    createdAt: now(),
    updatedAt: now(),
    async save() {
      this.updatedAt = now();
      conversations.set(this._id, this);
      return this;
    },
  };
  conversations.set(conversation._id, conversation);
  return conversation;
}

function list(userId) {
  return [...conversations.values()]
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function findOne(userId, id) {
  const conversation = conversations.get(id);
  if (!conversation || conversation.userId !== userId) return null;
  return conversation;
}

function remove(userId, id) {
  const conversation = findOne(userId, id);
  if (conversation) conversations.delete(id);
  return conversation;
}

module.exports = { makeConversation, makeMessage, list, findOne, remove };