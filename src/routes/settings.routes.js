const express = require("express");
const router = express.Router();
const controller = require("../controllers/settings.controller");
const { authMiddleware } = require("../middleware/auth.middleware");

router.use(authMiddleware);

router.get("/personality", controller.getPersonality);
router.put("/personality", controller.savePersonality);

module.exports = router;
