const { randomUUID } = require("crypto");

/**
 * In-memory document metadata store used when MongoDB is unavailable.
 * Lets uploads succeed (instead of failing with a buffering timeout) when
 * the deployment has no database configured. Not persisted across restarts.
 */

const documents = new Map(); // id -> document

function create({ userId, name, fileName, mimeType, fileSize }) {
  const now = new Date();
  const document = {
    _id: randomUUID(),
    userId,
    name,
    fileName,
    mimeType,
    fileSize,
    status: "ready",
    pages: null,
    chunks: 0,
    createdAt: now,
    updatedAt: now,
    source: "personal",
    storageKey: fileName || "",
  };
  documents.set(document._id, document);
  return document;
}

function list(userId) {
  return [...documents.values()]
    .filter((doc) => doc.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function findOne(userId, id) {
  const document = documents.get(id);
  if (!document || document.userId !== userId) return null;
  return document;
}

function remove(userId, id) {
  const document = findOne(userId, id);
  if (document) documents.delete(id);
  return document;
}

module.exports = { create, list, findOne, remove };