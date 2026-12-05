const express = require("express");
const router = express.Router();
const controller = require("../controllers/chat.controller");
const { authMiddleware } = require("../middleware/auth.middleware");

router.use(authMiddleware);

router.get("/history", controller.listConversations);
router.get("/models", controller.getModels);
router.get("/settings", controller.getGlobalSettings);
router.post("/stream", controller.streamMessage);

router.post("/", controller.createOrSend);
router.get("/:id", controller.getConversation);
router.patch("/:id/rename", controller.renameConversation);
router.delete("/:id", controller.deleteConversation);
router.post("/:id/regenerate", controller.regenerate);

module.exports = router;
