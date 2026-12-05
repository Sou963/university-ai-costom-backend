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

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",") : true,
    credentials: true,
  })
);
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use(morgan("dev"));

// Basic rate limiting so the Groq quota cannot be spammed by accident.
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.use("/api/auth", authRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/memory", memoryRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/university", universityRoutes);

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    message: "University AI Assistant backend is running",
    time: new Date().toISOString(),
  });
});

// 404 for unknown API routes.
app.use("/api", (req, res) => {
  res.status(404).json({ message: "API route not found" });
});

app.use(errorMiddleware);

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
