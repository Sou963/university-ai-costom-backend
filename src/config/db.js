const mongoose = require("mongoose");

const MONGO_URI =
  process.env.MONGO_URI || "mongodb://127.0.0.1:27017/university_ai";

async function connectDB() {
  mongoose.set("strictQuery", true);
  await mongoose.connect(MONGO_URI);
  console.log(`✅ Connected to MongoDB (${mongoose.connection.name})`);
}

module.exports = connectDB;
