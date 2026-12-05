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

// Security hardening
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", "https://*.google.com", "https://*.groq.cloud", "https://*.openai.com", "wss://*.gemini.dev"],
      fontSrc: ["'self'", "data:"],
      mediaSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://*.google.com", "https://*.groq.cloud", "https://*.openai.com", "https://*.openai.com", "https://*.openai.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://fonts.gstatic.com", "https://unpkg.com"]
    }
  },
  crossOriginResourcePolicy: false,
  crossOriginEmbedderPolicy: "require-corp",
  crossOriginOpenerPolicy: "same-origin",
  frameAncestors: ["'self'"]
}));

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",") : true,
    credentials: true,
  })
);
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use(morgan("dev"));

// Rate limiting
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: false,
  })
);

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/memory", memoryRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/university", universityRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    message: "University AI Assistant backend is running",
    time: new Date().toISOString(),
  });
});

// 404 handler
app.use("/api", (req, res) => {
  res.status(404).json({ message: "API route not found" });
});

// Error handling
app.use(errorMiddleware);

// Database connection and server startup
if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
  // Vercel serverless function - just export app
  module.exports = app;
} else {
  // Traditional server (Render, local, etc.)
  connectDB()
    .then(() => {
      const server = app.listen(PORT, () => {
        console.log(`Backend running at http://localhost:${PORT}`);
      });
      server.on("error", (err) => {
        if (err.code === "EADDRINUSE") {
          console.error(
            `Port ${PORT} is already in use. The backend may already be running; stop the existing process or set PORT to another available port.`
          );
        } else {
          console.error("Backend server failed to start:", err.message);
        }
        process.exit(1);
      });
    })
    .catch((err) => {
      console.error("Database connection failed, exiting:", err.message);
      process.exit(1);
    });
}