const mongoose = require("mongoose");

const documentSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    name: { type: String, required: true },
    fileName: { type: String, required: true },
    mimeType: { type: String },
    fileSize: { type: Number, default: 0 },
    pages: { type: Number, default: null },
    chunks: { type: Number, default: 0 },
    status: { type: String, enum: ["processing", "ready", "failed"], default: "processing" },
    error: { type: String, default: "" },
    storageKey: { type: String, default: "" },
    ownerName: { type: String, default: "" },
    source: { type: String, default: "personal" },
    sourceUrl: { type: String, default: "" },
    universityDocId: { type: String, default: "" },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Document", documentSchema);
