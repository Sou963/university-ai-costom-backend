const multer = require("multer");
const path = require("path");
const fs = require("fs");

/** Returns a configured multer instance, creating the upload dir lazily. */
function getUploader() {
  const UPLOAD_DIR = process.env.UPLOAD_DIR || "/tmp/uploads";
  const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || "15", 10);

  // Create the directory lazily when first needed, not at module load time.
  // On Vercel, /tmp is the only writable path and is reset per cold start.
  try {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  } catch {
    // Cold start — /tmp is available; if not, uploads will fail on request.
  }

  const storage = multer.diskStorage({
    destination: function (_req, _file, cb) {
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
      "text/plain",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Invalid file type. Only PDF, TXT, and DOCX are allowed."), false);
    }
  };

  return multer({ storage, fileFilter, limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 } });
}

// Pre-create the uploader lazily — will be initialised on first route use.
let uploader;

function getCachedUploader() {
  if (!uploader) uploader = getUploader();
  return uploader;
}

module.exports = { getUploader: getCachedUploader, UPLOAD_DIR: process.env.UPLOAD_DIR || "/tmp/uploads", MAX_UPLOAD_MB: parseInt(process.env.MAX_UPLOAD_MB || "15", 10) };