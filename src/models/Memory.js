const mongoose = require("mongoose");

const memorySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    category: {
      type: String,
      enum: ["personal", "preference", "work", "study", "project", "other"],
      default: "other",
    },
    title: { type: String, default: "" },
    content: { type: String, required: true },
    tags: [{ type: String }],
    enabled: { type: Boolean, default: true },
    source: { type: String, enum: ["manual", "ai"], default: "manual" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Memory", memorySchema);
