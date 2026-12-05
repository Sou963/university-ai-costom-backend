const User = require("../models/User");
const Conversation = require("../models/Conversation");
const Document = require("../models/Document");
const DocumentChunk = require("../models/DocumentChunk");
const Setting = require("../models/Setting");
const { listModels } = require("../services/ai.service");
const { indexDocument } = require("../services/rag.service");
const { deleteDocumentFile } = require("../services/documentStorage.service");

const DEFAULT_SETTINGS = {
  defaultPersonality: "Helpful, thoughtful and concise.",
  defaultSystemPrompt:
    "You are Nova, the University AI Assistant. Answer clearly and never invent university records.",
  defaultLanguage: "en",
  maintenanceMode: false,
  allowRegistrations: true,
  maxUploadMB: 15,
};

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

async function getDashboard(req, res, next) {
  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86400000);

    const [totalUsers, totalConversations, conversations, documentsProcessed, activeUsersToday] =
      await Promise.all([
        User.countDocuments(),
        Conversation.countDocuments(),
        Conversation.find({ updatedAt: { $gte: weekAgo } }).select("messages updatedAt modelId"),
        Document.countDocuments({ status: "ready" }),
        Conversation.distinct("userId", { updatedAt: { $gte: new Date(dayKey(now)) } }),
      ]);

    const totalMessages = conversations.reduce((sum, c) => sum + c.messages.length, 0);

    const modelCounts = {};
    for (const conversation of conversations) {
      for (const message of conversation.messages) {
        if (message.role !== "assistant") continue;
        const name = message.model || conversation.modelId || "Unknown";
        modelCounts[name] = (modelCounts[name] || 0) + 1;
      }
    }

    const recentActivity = [];
    const documentStats = [];
    for (let i = 6; i >= 0; i--) {
      const day = new Date(now.getTime() - i * 86400000);
      const key = dayKey(day);
      const label = day.toLocaleDateString("en-US", { weekday: "short" });

      let messages = 0;
      const users = new Set();
      for (const conversation of conversations) {
        for (const message of conversation.messages) {
          if (dayKey(new Date(message.timestamp)) === key) messages++;
        }
        if (dayKey(new Date(conversation.updatedAt)) === key) {
          users.add(conversation.userId.toString());
        }
      }
      recentActivity.push({ date: label, messages, users: users.size });

      const uploads = await Document.countDocuments({
        createdAt: {
          $gte: new Date(`${key}T00:00:00.000Z`),
          $lt: new Date(`${key}T23:59:59.999Z`),
        },
      });
      documentStats.push({ date: label, uploads });
    }

    res.json({
      totalUsers,
      totalConversations,
      totalMessages,
      aiRequests: totalMessages,
      activeUsersToday: activeUsersToday.length,
      documentsProcessed,
      modelUsage: Object.entries(modelCounts).map(([name, value]) => ({ name, value })),
      recentActivity,
      documentStats,
    });
  } catch (error) {
    next(error);
  }
}

async function getUsers(req, res, next) {
  try {
    const users = await User.find().sort({ createdAt: -1 });
    const enriched = await Promise.all(
      users.map(async (user) => {
        const conversations = await Conversation.find({ userId: user._id.toString() });
        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          active: user.active,
          conversations: conversations.length,
          messages: conversations.reduce((sum, c) => sum + c.messages.length, 0),
          createdAt: user.createdAt,
        };
      })
    );
    res.json(enriched);
  } catch (error) {
    next(error);
  }
}

async function updateUser(req, res, next) {
  try {
    const allowed = ["name", "role", "active"];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    const user = await User.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json({
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      createdAt: user.createdAt,
    });
  } catch (error) {
    next(error);
  }
}

async function deleteUser(req, res, next) {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ message: "You cannot delete your own admin account." });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    const documents = await Document.find({ userId: req.params.id }).select("_id storageKey");
    for (const document of documents) {
      if (document.storageKey) await deleteDocumentFile(document.storageKey);
    }
    await DocumentChunk.deleteMany({
      documentId: { $in: documents.map((document) => document._id.toString()) },
    });
    await Conversation.deleteMany({ userId: req.params.id });
    await Document.deleteMany({ userId: req.params.id });
    await user.deleteOne();
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function getModels(req, res, next) {
  try {
    const rows = await Setting.find({ key: /^modelEnabled:/ });
    const overrides = rows.reduce((acc, row) => {
      acc[row.key.replace("modelEnabled:", "")] = row.value === "true";
      return acc;
    }, {});
    res.json(
      listModels().map((model) => ({
        ...model,
        enabled: overrides[model.id] !== undefined ? overrides[model.id] : model.enabled,
      }))
    );
  } catch (error) {
    next(error);
  }
}

async function updateModel(req, res, next) {
  try {
    const { enabled } = req.body || {};
    if (enabled === undefined) {
      return res.status(400).json({ message: "enabled is required." });
    }
    await Setting.findOneAndUpdate(
      { key: `modelEnabled:${req.params.id}` },
      { value: String(Boolean(enabled)), updatedAt: new Date() },
      { upsert: true }
    );
    const models = listModels().map((model) =>
      model.id === req.params.id ? { ...model, enabled: Boolean(enabled) } : model
    );
    res.json(models.find((model) => model.id === req.params.id));
  } catch (error) {
    next(error);
  }
}

async function getDocuments(req, res, next) {
  try {
    const documents = await Document.find().sort({ createdAt: -1 }).limit(200);
    const users = await User.find().select("name email");
    const userMap = new Map(users.map((user) => [user._id.toString(), user]));
    res.json(
      documents.map((doc) => {
        const owner = userMap.get(doc.userId);
        return {
          id: doc._id.toString(),
          name: doc.name,
          size: doc.fileSize,
          type: doc.mimeType,
          status: doc.status,
          pages: doc.pages,
          chunks: doc.chunks,
          uploadedAt: doc.createdAt,
          ownerName:
            owner?.name ||
            owner?.email ||
            (doc.source === "university" ? "University knowledge base" : "Unknown"),
          ownerEmail: owner?.email || "",
          source: doc.source,
        };
      })
    );
  } catch (error) {
    next(error);
  }
}

async function createKnowledge(req, res, next) {
  try {
    const title = String(req.body?.title || "").trim();
    const content = String(req.body?.content || "").trim();
    const sourceUrl = String(req.body?.sourceUrl || "").trim();

    if (!title || title.length > 200) {
      return res.status(400).json({ message: "Title is required and must be 200 characters or fewer." });
    }
    if (content.length < 31 || Buffer.byteLength(content, "utf8") > 80000) {
      return res.status(400).json({ message: "Content must be at least 31 characters and no more than 80 KB." });
    }

    let citationUrl = "";
    if (sourceUrl) {
      if (sourceUrl.length > 2048) {
        return res.status(400).json({ message: "Citation URL must be 2048 characters or fewer." });
      }
      let parsedUrl;
      try {
        parsedUrl = new URL(sourceUrl);
      } catch {
        return res.status(400).json({ message: "Citation URL must be a valid HTTPS URL." });
      }
      if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
        return res.status(400).json({ message: "Citation URL must be a valid HTTPS URL." });
      }
      citationUrl = parsedUrl.toString();
    }

    const document = await Document.create({
      userId: "university",
      name: title,
      fileName: "manual-knowledge.txt",
      mimeType: "text/plain",
      fileSize: Buffer.byteLength(content, "utf8"),
      status: "processing",
      ownerName: "University",
      source: "university",
      sourceUrl: citationUrl,
    });

    try {
      document.chunks = await indexDocument(document._id.toString(), content);
      document.status = "ready";
      await document.save();
    } catch (error) {
      document.status = "failed";
      document.error = error.message;
      await document.save();
      throw error;
    }

    res.status(201).json({
      id: document._id.toString(),
      name: document.name,
      size: document.fileSize,
      type: document.mimeType,
      status: document.status,
      pages: document.pages,
      chunks: document.chunks,
      uploadedAt: document.createdAt,
      ownerName: document.ownerName,
      ownerEmail: "",
      source: document.source,
    });
  } catch (error) {
    next(error);
  }
}

async function deleteDocument(req, res, next) {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Document not found." });
    if (doc.storageKey) await deleteDocumentFile(doc.storageKey);
    await DocumentChunk.deleteMany({ documentId: req.params.id });
    await doc.deleteOne();
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function getSettings(req, res, next) {
  try {
    const rows = await Setting.find({ key: /^global:/ });
    const values = rows.reduce((acc, row) => {
      const key = row.key.replace("global:", "");
      try {
        acc[key] = JSON.parse(row.value);
      } catch {
        acc[key] = row.value;
      }
      return acc;
    }, {});
    res.json({ ...DEFAULT_SETTINGS, ...values });
  } catch (error) {
    next(error);
  }
}

async function updateSettings(req, res, next) {
  try {
    const keys = Object.keys(req.body || {});
    for (const key of keys) {
      await Setting.findOneAndUpdate(
        { key: `global:${key}` },
        { value: JSON.stringify(req.body[key]), updatedAt: new Date() },
        { upsert: true }
      );
    }
    const saved = await getSettingsRows();
    res.json({ ...DEFAULT_SETTINGS, ...saved });
  } catch (error) {
    next(error);
  }
}

async function getSettingsRows() {
  const rows = await Setting.find({ key: /^global:/ });
  return rows.reduce((acc, row) => {
    const key = row.key.replace("global:", "");
    try {
      acc[key] = JSON.parse(row.value);
    } catch {
      acc[key] = row.value;
    }
    return acc;
  }, {});
}

async function getAnalytics(req, res, next) {
  try {
    const range = req.query.range || "7d";
    const days = range === "30d" ? 30 : range === "90d" ? 90 : 7;
    const since = new Date(Date.now() - days * 86400000);

    const conversations = await Conversation.find({ updatedAt: { $gte: since } });
    const messages = conversations.flatMap((c) => c.messages);

    const byDay = {};
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(Date.now() - i * 86400000);
      byDay[dayKey(date)] = { date: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }), messages: 0, users: new Set() };
    }

    for (const conversation of conversations) {
      const key = dayKey(new Date(conversation.updatedAt));
      if (byDay[key]) byDay[key].users.add(conversation.userId.toString());
      for (const message of conversation.messages) {
        const messageKey = dayKey(new Date(message.timestamp));
        if (byDay[messageKey]) byDay[messageKey].messages++;
      }
    }

    res.json({
      range,
      totalMessages: messages.length,
      totalConversations: conversations.length,
      activeUsers: new Set(conversations.map((c) => c.userId.toString())).size,
      activity: Object.values(byDay).map((entry) => ({
        date: entry.date,
        messages: entry.messages,
        users: entry.users.size,
      })),
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getDashboard,
  getUsers,
  updateUser,
  deleteUser,
  getModels,
  updateModel,
  getDocuments,
  createKnowledge,
  deleteDocument,
  getSettings,
  updateSettings,
  getAnalytics,
};
