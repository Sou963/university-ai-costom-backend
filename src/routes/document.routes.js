const express = require("express");
const router = express.Router();
const controller = require("../controllers/document.controller");
const { authMiddleware } = require("../middleware/auth.middleware");
const { getUploader } = require("../middleware/upload.middleware");

router.use(authMiddleware);

// Accept the file under any field name (file, document, upload, etc.) so the
// frontend does not fail with "Unexpected field".
function acceptAnyFile(req, res, next) {
  getUploader().any()(req, res, (err) => {
    if (err) {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({
        message:
          err.code === "LIMIT_FILE_SIZE"
            ? `File is too large. Maximum size is ${process.env.MAX_UPLOAD_MB || "15"} MB.`
            : err.message || "Upload failed.",
      });
    }
    if (Array.isArray(req.files) && req.files.length > 0) {
      req.file = req.files[0];
    }
    next();
  });
}

router.get("/", controller.listDocuments);
router.post("/upload", acceptAnyFile, controller.uploadDocument);
router.get("/:id", controller.getDocument);
router.delete("/:id", controller.deleteDocument);
router.post("/:id/ask", controller.askDocument);

module.exports = router;