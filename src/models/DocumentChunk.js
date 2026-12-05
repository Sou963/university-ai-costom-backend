const mongoose = require("mongoose");

const chunkSchema = new mongoose.Schema({
  documentId: { type: String, required: true },
  content: { type: String, required: true },
  embedding: { type: [Number] },
  embeddingModel: {
    type: String,
    default: "local-hash-256-v1",
  },
  chunkIndex: { type: Number, default: 0 },
  pageNumber: { type: Number, default: null },
});

module.exports = mongoose.model("DocumentChunk", chunkSchema);