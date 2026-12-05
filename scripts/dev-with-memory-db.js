// Dev-only helper: run the API with an in-memory MongoDB so you can try the
// app without installing MongoDB. Production and normal development should use
// a real MONGO_URI from .env instead (`npm run dev`).
const { MongoMemoryServer } = require("mongodb-memory-server");

async function main() {
  const mongo = await MongoMemoryServer.create({
    instance: { port: 27017, dbName: "university_ai" },
  });

  // Set MONGO_URI before loading the app so dotenv keeps this value.
  process.env.MONGO_URI = mongo.getUri("university_ai");
  console.log("In-memory MongoDB running at", process.env.MONGO_URI);

  // Boot the real server (it reads MONGO_URI from the env above).
  require("../server.js");

  const shutdown = async () => {
    await mongo.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Could not start in-memory MongoDB:", err.message);
  process.exit(1);
});