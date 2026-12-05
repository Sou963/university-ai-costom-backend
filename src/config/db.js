const mongoose = require("mongoose");

const DEFAULT_LOCAL_URI = "mongodb://127.0.0.1:27017/university_ai";
const configuredMongoUri = process.env.MONGO_URI;
const uriConfigured = Boolean(configuredMongoUri && configuredMongoUri.trim());
const MONGO_URI = uriConfigured ? configuredMongoUri.trim() : DEFAULT_LOCAL_URI;

const isServerless =
  process.env.VERCEL === "1" ||
  process.env.NETLIFY === "true" ||
  process.env.NETLIFY === "1";
const requiresConfiguredUri = process.env.NODE_ENV === "production" || isServerless;

let connectPromise = null;
let lastError = uriConfigured ? null : "MONGO_URI is not set";
let lastAttemptAt = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Connect to MongoDB. Safe to call many times: if already connected it
 * returns immediately, and if a connection is in progress it waits for it.
 * Connection is cached by mongoose across warm serverless invocations.
 */
async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;

  if (mongoose.connection.readyState === 2) {
    await mongoose.connection.asPromise();
    return mongoose.connection;
  }

  if (!uriConfigured && requiresConfiguredUri) {
    throw new Error(
      "MONGO_URI is not set. Configure a persistent MongoDB connection in your hosting environment."
    );
  }

  if (connectPromise) return connectPromise;

  mongoose.set("strictQuery", true);
  lastAttemptAt = new Date();

  connectPromise = mongoose
    .connect(MONGO_URI, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
    })
    .then((connection) => {
      lastError = null;
      console.log(`✅ Connected to MongoDB (${connection.connection.name})`);
      return connection;
    })
    .catch((error) => {
      lastError = error.message;
      console.error("Database connection failed:", error.message);
      throw error;
    })
    .finally(() => {
      connectPromise = null;
    });

  return connectPromise;
}

/**
 * Wait for the database for at most `timeoutMs`. Returns true if a usable
 * connection exists; request handling decides whether temporary storage is allowed.
 */
async function ensureDbConnection(timeoutMs = 4000) {
  if (mongoose.connection.readyState === 1) return true;
  if (!uriConfigured && requiresConfiguredUri) return false;

  // Avoid retrying a failing connection on every single request.
  const recentlyFailed =
    lastError && lastAttemptAt && Date.now() - new Date(lastAttemptAt).getTime() < 30000;
  if (recentlyFailed && mongoose.connection.readyState === 0) return false;

  const attempt = connectDB()
    .then(() => mongoose.connection.readyState === 1)
    .catch(() => false);

  const result = await Promise.race([attempt, sleep(timeoutMs).then(() => false)]);
  return result || mongoose.connection.readyState === 1;
}

function dbStatus() {
  return {
    ready: mongoose.connection.readyState === 1,
    state:
      ["disconnected", "connected", "connecting", "disconnecting"][
        mongoose.connection.readyState
      ] || "unknown",
    uriConfigured,
    error: lastError,
    lastAttemptAt,
  };
}

module.exports = connectDB;
module.exports.isDbReady = () => mongoose.connection.readyState === 1;
module.exports.ensureDbConnection = ensureDbConnection;
module.exports.dbStatus = dbStatus;
module.exports.connection = mongoose.connection;
