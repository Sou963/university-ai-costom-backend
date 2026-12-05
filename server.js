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
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", "https://*.googleapis.com", "https://*.groq.com", "https://api.openai.com"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      frameAncestors: ["'self'"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
    },
  },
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

// Rate limiting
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

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, message: "University AI Assistant backend is running", time: new Date().toISOString() });
});

// 404
app.use("/api", (_req, res) => {
  res.status(404).json({ message: "API route not found" });
});

// Error handler
app.use(errorMiddleware);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
if (process.env.VERCEL !== "1") {
  connectDB()
    .then(() => {
      app.listen(PORT, () => console.log(`Backend running at http://localhost:${PORT}`));
    })
    .catch((err) => {
      console.error("Database connection failed, exiting:", err.message);
      process.exit(1);
    });
}

module.exports = app;