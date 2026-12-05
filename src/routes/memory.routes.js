const express = require("express");
const router = express.Router();
const controller = require("../controllers/memory.controller");
const { authMiddleware } = require("../middleware/auth.middleware");

router.use(authMiddleware);

router.get("/", controller.listMemories);
router.post("/", controller.createMemory);
router.get("/suggestions", controller.listSuggestions);
router.post("/suggestions/:id/approve", controller.approveSuggestion);
router.post("/suggestions/:id/reject", controller.rejectSuggestion);
router.get("/settings", controller.getMemorySettings);
router.patch("/settings", controller.setMemorySettings);
router.patch("/:id/toggle", controller.toggleMemory);
router.patch("/:id", controller.updateMemory);
router.delete("/:id", controller.deleteMemory);

module.exports = router;
