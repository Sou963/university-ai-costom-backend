require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");

const connectDB = require("./src/config/db");
const authRoutes = require("./src/routes/auth.routes");
const chatRoutes = require("./src/routes/chat.routes");
const documentRoutes = require("./src/routes/document.routes");
const memoryRoutes = require("./src/routes/memory.routes");
const settingsRoutes = require("./src/routes/settings.routes");
const adminRoutes = require("./src/routes/admin.routes");
const universityRoutes = require("./src/routes/university.routes");
const errorMiddleware = require("./src/middleware/error.middleware");

const app = express();
const PORT = process.env.PORT || 5000;

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------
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

if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
}));

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.use("/api/auth", authRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/memory", memoryRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/university", universityRoutes);

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    message: "University AI Assistant backend is running",
    health: "/api/health",
    time: new Date().toISOString(),
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    message: "University AI Assistant backend is running",
    time: new Date().toISOString(),
    db: ["disconnected", "connected", "connecting", "disconnecting"][require("mongoose").connection.readyState] || "unknown",
  });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ message: "API route not found" });
});

app.use(errorMiddleware);

// ---------------------------------------------------------------------------
// Start / Export
// ---------------------------------------------------------------------------
const isVercel = process.env.VERCEL === "1";
const isNetlify = process.env.NETLIFY === "true" || process.env.NETLIFY === "1";
const isServerless = isVercel || isNetlify;

// In serverless mode there is no long-running process, so connect MongoDB
// at cold start. mongoose caches the connection across warm invocations,
// making the /api routes work instead of buffering and timing out.
if (isServerless) {
  connectDB().catch((err) => {
    console.error("Database connection failed:", err.message);
  });
}

// Only start a real HTTP listener when run directly (`node server.js`,
// local dev, Render). On Vercel/Netlify the platform invokes the export.
if (require.main === module) {
  connectDB()
    .then(() => app.listen(PORT, () => console.log(`Backend running at http://localhost:${PORT}`)))
    .catch((err) => { console.error("Database connection failed:", err.message); process.exit(1); });
}

// Vercel wrapper: catch everything so the function NEVER returns
// FUNCTION_INVOCATION_FAILED. If something throws synchronously we
// still return a valid HTTP response.
if (isVercel) {
  module.exports = (req, res) => {
    try {
      app(req, res, (err) => {
        if (err) {
          console.error("Unhandled error:", err.message);
          if (!res.headersSent) res.status(500).json({ message: "Internal server error" });
        }
      });
    } catch (err) {
      console.error("Fatal handler error:", err.message, err.stack?.slice(0, 300));
      try {
        if (!res.headersSent) res.status(500).json({ message: "Internal server error" });
      } catch {}
    }
  };
} else {
  module.exports = app;
}