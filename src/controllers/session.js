const prisma = require("../lib/prisma");

function addHours(date, hours) {
  const result = new Date(date);
  result.setHours(result.getHours() + hours);
  return result;
}

function toPositiveInt(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    return null;
  }
  return number;
}

async function startSession(req, res) {
  try {
    const { line_user_id, slot_id, hours_paid, display_name, picture_url } = req.body;
    const paidHours = toPositiveInt(hours_paid);

    if (!line_user_id || !slot_id || !paidHours) {
      return res
        .status(400)
        .json({ error: "line_user_id, slot_id and hours_paid are required" });
    }

    const slot = await prisma.slot.findUnique({ where: { slot_id } });
    if (!slot) {
      return res.status(404).json({ error: "Slot not found" });
    }

    const occupiedSession = await prisma.session.findFirst({
      where: {
        slot_id,
        status: {
          in: ["active", "overdue", "locked"],
        },
      },
      select: { session_id: true },
    });
    if (occupiedSession) {
      return res.status(400).json({ error: "Slot is already occupied" });
    }

    if (slot.status !== "available") {
      return res.status(400).json({ error: "Slot is not available" });
    }

    const setting = await prisma.setting.findFirst();
    if (!setting) {
      return res
        .status(500)
        .json({ error: "Setting not configured. Please configure setting first." });
    }

    const now = new Date();
    const endTime = addHours(now, paidHours);
    const amount = setting.price_per_hour * paidHours;

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { line_user_id },
        update: {
          display_name: display_name || line_user_id,
          picture_url: picture_url || null,
        },
        create: {
          line_user_id,
          display_name: display_name || line_user_id,
          picture_url: picture_url || null,
        },
      });

      const session = await tx.session.create({
        data: {
          slot_id,
          user_id: user.user_id,
          start_time: now,
          end_time: endTime,
          hours_paid: paidHours,
          status: "pending_payment",
        },
      });

      await tx.slot.update({
        where: { slot_id },
        data: { status: "occupied" },
      });

      const payment = await tx.payment.create({
        data: {
          session_id: session.session_id,
          amount,
          type: "parking",
          status: "pending",
        },
      });

      return { user, session, payment };
    });

    return res.status(201).json(result);
  } catch (error) {
    return res.status(500).json({ error: "Failed to start session", detail: error.message });
  }
}

async function getSessionStatus(req, res) {
  try {
    const { id } = req.params;
    const session = await prisma.session.findUnique({
      where: { session_id: id },
      include: {
        slot: true,
        user: true,
        payments: true,
      },
    });

    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    return res.json(session);
  } catch (error) {
    return res.status(500).json({ error: "Failed to get session", detail: error.message });
  }
}

async function extendSession(req, res) {
  try {
    const { id } = req.params;
    const { hours_paid } = req.body;
    const paidHours = toPositiveInt(hours_paid);

    if (!paidHours) {
      return res.status(400).json({ error: "hours_paid is required" });
    }

    const session = await prisma.session.findUnique({ where: { session_id: id } });
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }
    if (session.status === "completed" || session.status === "locked") {
      return res.status(400).json({ error: "Session cannot be extended" });
    }

    const setting = await prisma.setting.findFirst();
    if (!setting) {
      return res
        .status(500)
        .json({ error: "Setting not configured. Please configure setting first." });
    }

    const amount = setting.price_per_hour * paidHours;
    const payment = await prisma.payment.create({
      data: {
        session_id: session.session_id,
        amount,
        type: "extension",
        status: "pending",
      },
    });

    return res.status(201).json({
      message: "Extension request created and pending admin confirmation",
      payment,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ error: "Failed to extend session", detail: error.message });
  }
}

module.exports = {
  startSession,
  getSessionStatus,
  extendSession,
};
