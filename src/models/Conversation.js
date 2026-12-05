const mongoose = require("mongoose");

const sourceSchema = new mongoose.Schema(
  {
    sourceType: String,
    documentId: String,
    title: String,
    page: Number,
    url: String,
    score: Number,
    type: String,
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema({
  role: { type: String, enum: ["user", "assistant", "system"], required: true },
  content: { type: String, required: true },
  model: { type: String },
  sources: { type: [sourceSchema], default: [] },
  timestamp: { type: Date, default: Date.now },
});

const conversationSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  title: { type: String, default: "New conversation" },
  modelId: {
    type: String,
    default: () => process.env.GROQ_MODEL || "openai/gpt-oss-120b",
  },
  personality: { type: String },
  messages: { type: [messageSchema], default: [] },
});

module.exports = mongoose.model("Conversation", conversationSchema);