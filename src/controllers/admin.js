const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { pushLineMessage } = require("../lib/line");

async function login(req, res) {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "username and password are required" });
    }

    const admin = await prisma.admin.findUnique({ where: { username } });
    if (!admin) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const isHash = admin.password.startsWith("$2");
    const matched = isHash ? await bcrypt.compare(password, admin.password) : password === admin.password;

    if (!matched) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign(
      { admin_id: admin.admin_id, username: admin.username, name: admin.name },
      process.env.JWT_SECRET,
      { expiresIn: "12h" }
    );

    return res.json({
      token,
      admin: {
        admin_id: admin.admin_id,
        username: admin.username,
        name: admin.name,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: "Login failed", detail: error.message });
  }
}

async function listSessions(req, res) {
  try {
    const sessions = await prisma.session.findMany({
      include: {
        user: true,
        slot: true,
        payments: true,
      },
      orderBy: {
        start_time: "desc",
      },
    });

    return res.json(sessions);
  } catch (error) {
    return res.status(500).json({ error: "Failed to list sessions", detail: error.message });
  }
}

async function lockSession(req, res) {
  try {
    const { id } = req.params;

    const session = await prisma.session.findUnique({
      where: { session_id: id },
      include: { user: true },
    });
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    const updated = await prisma.session.update({
      where: { session_id: id },
      data: { status: "locked" },
    });

    await pushLineMessage(
      session.user.line_user_id,
      `Your vehicle has been wheel-locked. Please pay the fine to release it: ${
        process.env.LIFF_LOCK_PAYMENT_URL || ""
      }`
    );

    return res.json(updated);
  } catch (error) {
    return res.status(500).json({ error: "Failed to lock session", detail: error.message });
  }
}

async function unlockSession(req, res) {
  try {
    const { id } = req.params;

    const session = await prisma.session.findUnique({ where: { session_id: id } });
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const completed = await tx.session.update({
        where: { session_id: id },
        data: { status: "completed" },
      });

      await tx.slot.update({
        where: { slot_id: session.slot_id },
        data: { status: "available" },
      });

      return completed;
    });

    return res.json(updated);
  } catch (error) {
    return res.status(500).json({ error: "Failed to unlock session", detail: error.message });
  }
}

async function listPendingPayments(req, res) {
  try {
    const payments = await prisma.payment.findMany({
      where: { status: "pending" },
      include: {
        session: {
          include: {
            user: true,
            slot: true,
          },
        },
      },
      orderBy: {
        session: {
          start_time: "desc",
        },
      },
    });

    return res.json(payments);
  } catch (error) {
    return res
      .status(500)
      .json({ error: "Failed to list pending payments", detail: error.message });
  }
}

async function getDashboardSummary(req, res) {
  try {
    const [totalSlots, availableSlots, occupiedSlots, pendingPayments, overdueSlots, lockedSlots] =
      await Promise.all([
        prisma.slot.count(),
        prisma.slot.count({ where: { status: "available" } }),
        prisma.slot.count({ where: { status: "occupied" } }),
        prisma.payment.count({ where: { status: "pending" } }),
        prisma.session.groupBy({
          by: ["slot_id"],
          where: { status: "overdue" },
        }),
        prisma.session.groupBy({
          by: ["slot_id"],
          where: { status: "locked" },
        }),
      ]);

    return res.json({
      slots: {
        total: totalSlots,
        available: availableSlots,
        occupied: occupiedSlots,
        overdue: overdueSlots.length,
        locked: lockedSlots.length,
      },
      pendingPayments,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ error: "Failed to get dashboard summary", detail: error.message });
  }
}

async function confirmPayment(req, res) {
  try {
    const { id } = req.params;

    const updatedPayment = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { payment_id: id },
        include: { session: true },
      });

      if (!payment) {
        throw new Error("Payment not found");
      }
      if (payment.status === "confirmed") {
        throw new Error("Payment already confirmed");
      }

      const confirmed = await tx.payment.update({
        where: { payment_id: id },
        data: {
          status: "confirmed",
          confirmed_by: req.admin.admin_id,
          confirmed_at: new Date(),
        },
      });

      if (payment.type === "parking") {
        await tx.session.update({
          where: { session_id: payment.session_id },
          data: { status: "active" },
        });
      } else if (payment.type === "extension") {
        const setting = await tx.setting.findFirst();
        if (!setting || setting.price_per_hour <= 0) {
          throw new Error("Invalid setting for extension calculation");
        }

        const extendHours = Math.max(1, Math.round(payment.amount / setting.price_per_hour));
        const nextEndTime = new Date(payment.session.end_time);
        nextEndTime.setHours(nextEndTime.getHours() + extendHours);

        await tx.session.update({
          where: { session_id: payment.session_id },
          data: {
            end_time: nextEndTime,
            hours_paid: payment.session.hours_paid + extendHours,
            status: "active",
          },
        });
      }

      return confirmed;
    });

    return res.json(updatedPayment);
  } catch (error) {
    if (error.message === "Payment not found") {
      return res.status(404).json({ error: error.message });
    }
    if (error.message === "Payment already confirmed") {
      return res.status(400).json({ error: error.message });
    }

    return res
      .status(500)
      .json({ error: "Failed to confirm payment", detail: error.message });
  }
}

async function getSettings(req, res) {
  try {
    const setting = await prisma.setting.findFirst();
    if (!setting) {
      return res.status(404).json({ error: "Settings not found" });
    }
    return res.json(setting);
  } catch (error) {
    return res.status(500).json({ error: "Failed to get settings", detail: error.message });
  }
}

async function updateSettings(req, res) {
  try {
    const { price_per_hour, lock_fee, warning_minutes } = req.body;
    if (
      price_per_hour === undefined ||
      lock_fee === undefined ||
      warning_minutes === undefined
    ) {
      return res
        .status(400)
        .json({ error: "price_per_hour, lock_fee, warning_minutes are required" });
    }

    const setting = await prisma.setting.upsert({
      where: { id: 1 },
      update: {
        price_per_hour: Number(price_per_hour),
        lock_fee: Number(lock_fee),
        warning_minutes: Number(warning_minutes),
      },
      create: {
        id: 1,
        price_per_hour: Number(price_per_hour),
        lock_fee: Number(lock_fee),
        warning_minutes: Number(warning_minutes),
      },
    });

    return res.json(setting);
  } catch (error) {
    return res
      .status(500)
      .json({ error: "Failed to update settings", detail: error.message });
  }
}

module.exports = {
  login,
  listSessions,
  getDashboardSummary,
  lockSession,
  unlockSession,
  listPendingPayments,
  confirmPayment,
  getSettings,
  updateSettings,
};
