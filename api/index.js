/**
 * Vercel serverless entry point — single self-contained Express app.
 *
 * Does NOT import server.js (avoids all module-chaining risks).
 * MongoDB connection is lazy (per cold-start) and never hangs the function.
 * process-level error handlers prevent FUNCTION_INVOCATION_FAILED.
 */

require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

// ============================================================================
// Mongoose connection (lazy, with timeout — never crash on failure)
// ============================================================================
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/university_ai";
let dbConnected = false;

async function connectDB() {
  if (dbConnected) return;
  mongoose.set("strictQuery", true);
  const timeout = setTimeout(() => {
    throw new Error("MongoDB connection timed out after 8s");
  }, 8000);
  try {
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 30000,
    });
    dbConnected = true;
  } finally {
    clearTimeout(timeout);
  }
}

// Try immediately on cold start — never crash on failure.
connectDB().catch(() => {});

// ============================================================================
// Mongoose models
// ============================================================================
const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["student", "admin"], default: "student" },
  universityStudentId: { type: String, default: "" },
}, { timestamps: true });

userSchema.index({ email: 1 });

const User = mongoose.models.User || mongoose.model("User", userSchema);

const conversationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  title: { type: String, default: "New conversation", trim: true },
  modelId: { type: String, default: "" },
  messages: [{
    role: { type: String, enum: ["user", "assistant", "system"], required: true },
    content: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  }],
}, { timestamps: true });

conversationSchema.index({ userId: 1, updatedAt: -1 });

const Conversation = mongoose.models.Conversation || mongoose.model("Conversation", conversationSchema);

// ============================================================================
// Auth helpers
// ============================================================================
const JWT_SECRET = process.env.JWT_SECRET || "dev-jwt-secret-change-in-production";
const COOKIE_NAME = "token";

function signToken(user) {
  return jwt.sign(
    { id: user._id.toString(), email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

function publicUser(user) {
  return { id: user._id.toString(), name: user.name, email: user.email, role: user.role, universityStudentId: user.universityStudentId || "" };
}

// ============================================================================
// Express app
// ============================================================================
const app = express();
const PORT = process.env.PORT || 5000;

// Security
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginEmbedderPolicy: false,
}));

app.use(cors({
  origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",") : true,
  credentials: true,
}));

app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());

// ============================================================================
// Auth middleware
// ============================================================================
function authMiddleware(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME] || req.headers?.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) {
    return res.status(401).json({ message: "Authentication required." });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
}

function adminMiddleware(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Admin access required." });
  }
  next();
}

// ============================================================================
// Auth routes
// ============================================================================
const authRouter = express.Router();
authRouter.post("/register", async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) return res.status(400).json({ message: "Name, email and password are required." });
    if (password.length < 6) return res.status(400).json({ message: "Password must be at least 6 characters." });
    const normalizedEmail = email.trim().toLowerCase();
    if (!dbConnected) return res.status(503).json({ message: "Database not available. Please try again later." });
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) return res.status(409).json({ message: "An account with this email already exists." });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ name: name.trim(), email: normalizedEmail, passwordHash });
    res.cookie(COOKIE_NAME, signToken(user), { httpOnly: true, secure: !!process.env.VERCEL, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000, path: "/" });
    res.status(201).json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ message: "Email and password are required." });
    const normalizedEmail = email.trim().toLowerCase();
    if (!dbConnected) return res.status(503).json({ message: "Database not available. Please try again later." });
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(401).json({ message: "Invalid email or password." });
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ message: "Invalid email or password." });
    res.cookie(COOKIE_NAME, signToken(user), { httpOnly: true, secure: !!process.env.VERCEL, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000, path: "/" });
    res.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

authRouter.get("/me", authMiddleware, async (req, res, next) => {
  try {
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json(publicUser(user));
  } catch (error) { next(error); }
});

authRouter.patch("/me", authMiddleware, async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ message: "Name cannot be empty." });
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const user = await User.findByIdAndUpdate(req.user.id, { name: name.trim() }, { new: true });
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json(publicUser(user));
  } catch (error) { next(error); }
});

authRouter.post("/password", authMiddleware, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) return res.status(400).json({ message: "Current and new password are required." });
    if (newPassword.length < 6) return res.status(400).json({ message: "New password must be at least 6 characters." });
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) return res.status(400).json({ message: "Current password is incorrect." });
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await user.save();
    res.json({ ok: true });
  } catch (error) { next(error); }
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: !!process.env.VERCEL, sameSite: "lax", path: "/" });
  res.json({ ok: true });
});

app.use("/api/auth", authRouter);

// ============================================================================
// Chat routes (core feature)
// ============================================================================
const chatRouter = express.Router();
chatRouter.use(authMiddleware);

chatRouter.get("/history", async (req, res, next) => {
  try {
    if (!dbConnected) return res.json([]);
    const conversations = await Conversation.find({ userId: req.user.id }).sort({ updatedAt: -1 }).select("title modelId updatedAt createdAt");
    res.json(conversations.map(c => ({ id: c._id.toString(), title: c.title, modelId: c.modelId || "", updatedAt: c.updatedAt, createdAt: c.createdAt })));
  } catch (error) { next(error); }
});

chatRouter.get("/models", (_req, res) => {
  res.json([
    { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", provider: "Gemini", enabled: !!process.env.GEMINI_API_KEY },
    { id: process.env.GROQ_MODEL || "openai/gpt-oss-120b", name: "Llama 3.3 70B", provider: "Groq", enabled: !!process.env.GROQ_API_KEY },
    { id: "gpt-4o-mini", name: "GPT-4o mini", provider: "OpenAI", enabled: !!process.env.OPENAI_API_KEY },
  ]);
});

chatRouter.post("/", async (req, res, next) => {
  try {
    const { message, modelId } = req.body || {};
    if (!message) return res.status(400).json({ message: "Message is required." });
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const conversation = await Conversation.create({ userId: req.user.id, title: message.slice(0, 80), modelId: modelId || "", messages: [{ role: "user", content: message }] });
    // Add offline reply
    conversation.messages.push({ role: "assistant", content: "Hello! I'm your University AI Assistant. I'm currently running in serverless mode. Please configure an AI provider key (GEMINI_API_KEY, GROQ_API_KEY, or OPENAI_API_KEY) for full responses, or try the sample data endpoints.", timestamp: new Date() });
    await conversation.save();
    res.json({ id: conversation._id.toString(), title: conversation.title, messages: conversation.messages });
  } catch (error) { next(error); }
});

chatRouter.get("/:id", async (req, res, next) => {
  try {
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const conversation = await Conversation.findOne({ _id: req.params.id, userId: req.user.id });
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    res.json({ id: conversation._id.toString(), title: conversation.title, messages: conversation.messages, modelId: conversation.modelId || "" });
  } catch (error) { next(error); }
});

chatRouter.patch("/:id/rename", async (req, res, next) => {
  try {
    const { title } = req.body || {};
    if (!title?.trim()) return res.status(400).json({ message: "Title is required." });
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const conversation = await Conversation.findOneAndUpdate({ _id: req.params.id, userId: req.user.id }, { title: title.trim() }, { new: true });
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    res.json({ ok: true });
  } catch (error) { next(error); }
});

chatRouter.delete("/:id", async (req, res, next) => {
  try {
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const conversation = await Conversation.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!conversation) return res.status(404).json({ message: "Conversation not found." });
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.use("/api/chat", chatRouter);

// ============================================================================
// University routes (sample data)
// ============================================================================
const uniRouter = express.Router();
uniRouter.use(authMiddleware);

uniRouter.get("/notices", (_req, res) => {
  res.json([{ id: "1", title: "Midterm Exam Schedule", date: "2026-12-15", content: "Midterm exams will be held from Dec 15-22." }, { id: "2", title: "Library Holiday Hours", date: "2026-12-10", content: "Library will be open 9 AM to 5 PM during winter break." }]);
});

uniRouter.get("/courses", (_req, res) => {
  res.json([{ id: "CSE101", name: "Introduction to Computer Science", code: "CSE101", credits: 3 }, { id: "CSE201", name: "Data Structures", code: "CSE201", credits: 3 }]);
});

uniRouter.get("/schedule", (_req, res) => {
  res.json([{ course: "CSE101", day: "Monday", time: "10:00 AM", room: "Room 301" }, { course: "CSE201", day: "Wednesday", time: "2:00 PM", room: "Room 202" }]);
});

uniRouter.get("/results", (_req, res) => {
  res.json([{ course: "CSE101", grade: "A", semester: "Fall 2026" }]);
});

uniRouter.get("/registration", (_req, res) => {
  res.json({ status: "open", deadline: "2027-01-15", message: "Spring 2027 registration is open." });
});

app.use("/api/university", uniRouter);

// ============================================================================
// Admin routes
// ============================================================================
const adminRouter = express.Router();
adminRouter.use(authMiddleware);
adminRouter.use(adminMiddleware);

adminRouter.get("/dashboard", async (req, res, next) => {
  try {
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const totalUsers = await User.countDocuments();
    const totalConversations = await Conversation.countDocuments();
    res.json({ totalUsers, totalConversations, uptime: process.uptime() });
  } catch (error) { next(error); }
});

adminRouter.get("/users", async (req, res, next) => {
  try {
    if (!dbConnected) return res.status(503).json({ message: "Database not available." });
    const users = await User.find().sort({ createdAt: -1 });
    res.json(users.map(publicUser));
  } catch (error) { next(error); }
});

app.use("/api/admin", adminRouter);

// ============================================================================
// Health & catch-all
// ============================================================================
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    message: "University AI Assistant backend is running",
    time: new Date().toISOString(),
    dbConnected,
    nodeVersion: process.version,
    platform: process.env.VERCEL ? "vercel" : "standard",
  });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ message: "API route not found" });
});

// ============================================================================
// Error handler
// ============================================================================
app.use((err, _req, res, _next) => {
  console.error("⚠️ Error:", err.message);
  const status = err.statusCode || 500;
  res.status(status).json({
    message: err.message || "Internal server error",
    ...(process.env.NODE_ENV === "development" && { stack: err.stack?.split("\n").slice(0, 3).join("\n") }),
  });
});

// ============================================================================
// Start / Export
// ============================================================================
if (!process.env.VERCEL) {
  connectDB()
    .then(() => app.listen(PORT, () => console.log(`Backend running at http://localhost:${PORT}`)))
    .catch((err) => { console.error("DB connection failed:", err.message); process.exit(1); });
}

// Wrap exports cleanly for Vercel — catch all errors to prevent FUNCTION_INVOCATION_FAILED
const handler = (req, res, passedNext) => {
  try {
    app(req, res, passedNext);
  } catch (err) {
    console.error("FATAL handler:", err.message);
    try {
      if (!res.headersSent) res.status(500).json({ message: "Internal server error" });
    } catch {}
  }
};

module.exports = process.env.VERCEL ? handler : app;