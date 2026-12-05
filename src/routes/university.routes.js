const express = require("express");
const router = express.Router();
const controller = require("../controllers/university.controller");
const { authMiddleware } = require("../middleware/auth.middleware");

router.use(authMiddleware);

router.get("/status", controller.status);
router.get("/notices", controller.notices);
router.get("/courses", controller.courses);
router.get("/schedule", controller.schedule);
router.get("/results", controller.results);
router.get("/registration", controller.registration);

module.exports = router;
