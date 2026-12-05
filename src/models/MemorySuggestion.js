const mongoose = require("mongoose");

const suggestionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    content: { type: String, required: true },
    category: {
      type: String,
      enum: ["personal", "preference", "work", "study", "project", "other"],
      default: "other",
    },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("MemorySuggestion", suggestionSchema);
