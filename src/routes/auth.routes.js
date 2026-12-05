const express = require("express");
const router = express.Router();
const controller = require("../controllers/auth.controller");
const { authMiddleware } = require("../middleware/auth.middleware");

router.post("/register", controller.register);
router.post("/login", controller.login);
router.post("/logout", authMiddleware, controller.logout);
router.get("/me", authMiddleware, controller.me);
router.patch("/me", authMiddleware, controller.updateProfile);
router.post("/password", authMiddleware, controller.changePassword);

module.exports = router;
