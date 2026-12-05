const mongoose = require("mongoose");

const MONGO_URI =
  process.env.MONGO_URI || "mongodb://127.0.0.1:27017/university_ai";

/**
 * Connect to MongoDB. Safe to call many times: if already connected it
 * returns immediately, and if a connection is in progress it waits for it.
 * Connection is cached by mongoose across warm serverless invocations.
 */
async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;

  if (mongoose.connection.readyState === 2) {
    // Connection in progress — wait for it.
    await mongoose.connection.asPromise();
    return mongoose.connection;
  }

  mongoose.set("strictQuery", true);

  await mongoose.connect(MONGO_URI, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
  });

  console.log(`✅ Connected to MongoDB (${mongoose.connection.name})`);
  return mongoose.connection;
}

module.exports = connectDB;
module.exports.isDbReady = () => mongoose.connection.readyState === 1;
module.exports.connection = mongoose.connection;