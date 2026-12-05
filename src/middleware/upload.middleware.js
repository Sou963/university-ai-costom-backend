const multer = require("multer");
const path = require("path");
const fs = require("fs");

const isServerless =
  process.env.VERCEL === "1" ||
  process.env.NETLIFY === "true" ||
  process.env.NETLIFY === "1";

// On serverless platforms only /tmp is writable.
const UPLOAD_DIR = isServerless
  ? "/tmp/uploads"
  : process.env.UPLOAD_DIR || "uploads";
const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || "15", 10);

function ensureUploadDir() {
  try {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  } catch (err) {
    console.error("Could not create upload dir:", UPLOAD_DIR, err.message);
  }
}

/** Create the upload directory lazily (not at module load time). */
function getUploader() {
  ensureUploadDir();

  const storage = multer.diskStorage({
    destination: function (_req, _file, cb) {
      ensureUploadDir();
      cb(null, UPLOAD_DIR);
    },
    filename: function (_req, file, cb) {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      const ext = path.extname(file.originalname);
      cb(null, file.fieldname + "-" + uniqueSuffix + ext);
    },
  });

  const fileFilter = (_req, file, cb) => {
    const allowedMimes = [
      "application/pdf",
      "application/octet-stream",
      "text/plain",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    const allowedExt = [".pdf", ".txt", ".docx", ".doc"];
    const ext = path.extname(file.originalname || "").toLowerCase();

    if (allowedMimes.includes(file.mimetype) || allowedExt.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Invalid file type. Only PDF, TXT, and DOCX are allowed."), false);
    }
  };

  return multer({ storage, fileFilter, limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 } });
}

let uploader;

function getCachedUploader() {
  if (!uploader) uploader = getUploader();
  return uploader;
}

module.exports = {
  getUploader: getCachedUploader,
  UPLOAD_DIR,
  MAX_UPLOAD_MB,
};