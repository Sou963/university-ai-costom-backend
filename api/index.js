/**
 * Vercel serverless entry point for the University AI Assistant backend.
 *
 * Exports the Express app as a serverless handler. MongoDB is connected via
 * mongoose, which caches the connection across warm invocations.
 */

const connectDB = require("../src/config/db");
const app = require("../server");

// Connect MongoDB on cold start; mongoose reuses it on warm invocations.
connectDB().catch((err) => {
  console.error("⚠️ MongoDB connection failed:", err.message);
});

module.exports = app;
