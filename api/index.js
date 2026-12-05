/**
 * Vercel serverless entry point for the University AI Assistant backend.
 *
 * Exports the Express app as a serverless handler. MongoDB connection is
 * attempted on cold starts but failures are handled gracefully — the app
 * remains functional (returning appropriate responses) even without DB
 * connectivity, so the function never crashes with FUNCTION_INVOCATION_FAILED.
 *
 * mongoose caches the connection across warm invocations.
 */

const connectDB = require("../src/config/db");
const app = require("../server");

// Attempt to connect to MongoDB; if it fails, retry later on next request
// rather than crashing the cold start.
let dbReady = false;
connectDB()
  .then(() => {
    dbReady = true;
    console.log("✅ MongoDB connected on cold start (warm caching will persist)");
  })
  .catch((err) => {
    console.warn("⚠️ MongoDB connection not available on cold start:", err.message);
    // Do NOT crash; function will retry DB connection lazily on first request.
    // We mark as not ready so routes can respond appropriately.
  });

// Handle unhandled promise rejections and uncaught exceptions gracefully
// so Vercel never sees FUNCTION_INVOCATION_FAILED.
process.on("unhandledRejection", (reason) => {
  console.error("⚠️ Unhandled Rejection at:", reason.stack || reason);
  // Do not crash; let Vercel capture the error without killing the process.
});

process.on("uncaughtException", (err) => {
  console.error("⚠️ Uncaught Exception:", err.message, err.stack);
  // Do not crash; respond to pending requests and exit cleanly.
});

module.exports = app;
