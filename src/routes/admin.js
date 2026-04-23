const express = require("express");
const auth = require("../middleware/auth");
const {
  login,
  listSessions,
  getDashboardSummary,
  lockSession,
  unlockSession,
  listPendingPayments,
  confirmPayment,
  getSettings,
  updateSettings,
} = require("../controllers/admin");

const router = express.Router();

router.post("/login", login);

router.use(auth);
router.get("/dashboard", getDashboardSummary);
router.get("/sessions", listSessions);
router.post("/sessions/:id/lock", lockSession);
router.post("/sessions/:id/unlock", unlockSession);
router.get("/payments", listPendingPayments);
router.put("/payments/:id/confirm", confirmPayment);
router.get("/settings", getSettings);
router.put("/settings", updateSettings);

module.exports = router;
