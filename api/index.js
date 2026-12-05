/**
 * Vercel serverless entry point for the University AI Assistant backend.
 *
 * Exports a proper (req, res) handler wrapping the Express app. MongoDB
 * connection is attempted with a timeout so a slow/unreachable DB never
 * hangs the cold start and never causes FUNCTION_INVOCATION_FAILED.
 *
 * mongoose caches the connection across warm invocations.
 */

const connectDB = require("../src/config/db");
const app = require("../server");

// Attempt to connect to MongoDB with a timeout so the cold start never hangs.
const DB_TIMEOUT_MS = parseInt(process.env.DB_CONNECT_TIMEOUT_MS || "5000", 10);
let dbReady = false;

const dbPromise = connectDB()
  .then(() => {
    dbReady = true;
    console.log("✅ MongoDB connected on cold start (warm caching will persist)");
  })
  .catch((err) => {
    console.warn("⚠️ MongoDB connection not available on cold start:", err.message);
  });

const dbTimeout = new Promise((_resolve) => {
  setTimeout(_resolve, DB_TIMEOUT_MS);
});

Promise.race([dbPromise, dbTimeout]).catch(() => {
  // Timeout or error — do not crash cold start.
});

// Wrap Express app in a Vercel-compatible handler so errors are caught
// and never surface as FUNCTION_INVOCATION_FAILED.
module.exports = (req, res) => {
  app(req, res, (err) => {
    if (err) {
      console.error("⚠️ Request error:", err.message, err.stack);
      res.status(err.statusCode || 500).json({
        message: err.message || "Internal server error",
        ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
      });
    }
  });
};

// Handle unhandled promise rejections and uncaught exceptions gracefully
// so Vercel never sees FUNCTION_INVOCATION_FAILED.
process.on("unhandledRejection", (reason) => {
  console.error("⚠️ Unhandled Rejection at:", reason.stack || reason);
});

process.on("uncaughtException", (err) => {
  console.error("⚠️ Uncaught Exception:", err.message, err.stack);
});
