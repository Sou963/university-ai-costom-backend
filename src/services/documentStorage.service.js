const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { UPLOAD_DIR } = require("../middleware/upload.middleware");

function getBucket() {
  const database = mongoose.connection.db;
  if (!database) throw new Error("MongoDB is not connected; document storage is unavailable.");
  return new mongoose.mongo.GridFSBucket(database, { bucketName: "uploadedDocuments" });
}

function storeDocumentFile(filePath, fileName, mimeType) {
  const bucket = getBucket();
  const upload = bucket.openUploadStream(fileName, { metadata: { mimeType } });
  const input = fs.createReadStream(filePath);

  return new Promise((resolve, reject) => {
    input.on("error", (error) => upload.destroy(error));
    upload.on("error", reject);
    upload.on("finish", () => resolve(upload.id.toString()));
    input.pipe(upload);
  });
}

async function deleteDocumentFile(storageKey) {
  if (mongoose.isValidObjectId(storageKey)) {
    const bucket = getBucket();
    const fileId = new mongoose.Types.ObjectId(storageKey);
    const file = await bucket.find({ _id: fileId }).next();
    if (file) await bucket.delete(fileId);
    return;
  }

  const legacyPath = path.join(UPLOAD_DIR, storageKey);
  try {
    await fs.promises.unlink(legacyPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

module.exports = { storeDocumentFile, deleteDocumentFile };
