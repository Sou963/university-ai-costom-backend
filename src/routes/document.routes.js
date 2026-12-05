const express = require("express");
const router = express.Router();
const controller = require("../controllers/document.controller");
const { authMiddleware } = require("../middleware/auth.middleware");
const { upload } = require("../middleware/upload.middleware");

router.use(authMiddleware);

router.get("/", controller.listDocuments);
router.post("/upload", upload.single("file"), controller.uploadDocument);
router.get("/:id", controller.getDocument);
router.delete("/:id", controller.deleteDocument);
router.post("/:id/ask", controller.askDocument);

module.exports = router;
