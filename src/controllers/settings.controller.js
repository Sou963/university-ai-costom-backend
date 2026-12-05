const Setting = require("../models/Setting");
const { isDbReady } = require("../config/db");
const memoryStore = require("../utils/memoryMemories");

const DEFAULT_PERSONALITY = {
  assistantName: "Nova",
  personality: "Helpful, thoughtful and concise.",
  systemInstructions:
    "You are Nova, the University AI Assistant. Help students with academic and campus questions, be honest about uncertainty, and never invent university records.",
  language: "en",
  tone: "friendly",
  responseLength: "balanced",
  creativity: 0.6,
};

async function getPersonality(req, res, next) {
  try {
    if (!isDbReady()) {
      return res.json({
        ...DEFAULT_PERSONALITY,
        ...memoryStore.getPersonality(req.user.id),
      });
    }
    const row = await Setting.findOne({ key: `personality:${req.user.id}` });
    const saved = row ? JSON.parse(row.value) : {};
    res.json({ ...DEFAULT_PERSONALITY, ...saved });
  } catch (error) {
    next(error);
  }
}

async function savePersonality(req, res, next) {
  try {
    const allowed = [
      "assistantName",
      "personality",
      "systemInstructions",
      "language",
      "tone",
      "responseLength",
      "creativity",
    ];
    const values = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) values[key] = req.body[key];
    }

    if (!isDbReady()) {
      const saved = memoryStore.setPersonality(req.user.id, values);
      return res.json({ ...DEFAULT_PERSONALITY, ...saved });
    }

    await Setting.findOneAndUpdate(
      { key: `personality:${req.user.id}` },
      { value: JSON.stringify(values), updatedAt: new Date() },
      { upsert: true }
    );

    const saved = await Setting.findOne({ key: `personality:${req.user.id}` });
    res.json({ ...DEFAULT_PERSONALITY, ...JSON.parse(saved.value) });
  } catch (error) {
    next(error);
  }
}

module.exports = { getPersonality, savePersonality, DEFAULT_PERSONALITY };
