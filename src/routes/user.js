const express = require("express");
const {
  startSession,
  getSessionStatus,
  extendSession,
} = require("../controllers/session");
const { createPayment } = require("../controllers/payment");

const router = express.Router();

router.post("/sessions", startSession);
router.get("/sessions/:id", getSessionStatus);
router.post("/sessions/:id/extend", extendSession);
router.post("/payments", createPayment);

module.exports = router;
