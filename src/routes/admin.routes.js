const express = require("express");
const router = express.Router();
const controller = require("../controllers/admin.controller");
const { adminMiddleware } = require("../middleware/auth.middleware");

router.use(adminMiddleware);

router.get("/dashboard", controller.getDashboard);
router.get("/users", controller.getUsers);
router.patch("/users/:id", controller.updateUser);
router.delete("/users/:id", controller.deleteUser);
router.get("/models", controller.getModels);
router.patch("/models/:id", controller.updateModel);
router.get("/documents", controller.getDocuments);
router.post("/knowledge", controller.createKnowledge);
router.delete("/documents/:id", controller.deleteDocument);
router.get("/settings", controller.getSettings);
router.put("/settings", controller.updateSettings);
router.get("/analytics", controller.getAnalytics);

module.exports = router;
