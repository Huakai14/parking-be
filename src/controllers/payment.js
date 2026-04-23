const prisma = require("../lib/prisma");

async function createPayment(req, res) {
  try {
    const { session_id, amount, type } = req.body;

    if (!session_id || !amount || !type) {
      return res
        .status(400)
        .json({ error: "session_id, amount, and type are required" });
    }

    const session = await prisma.session.findUnique({ where: { session_id } });
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    const payment = await prisma.payment.create({
      data: {
        session_id,
        amount: Number(amount),
        type,
        status: "pending",
      },
    });

    return res.status(201).json(payment);
  } catch (error) {
    return res
      .status(500)
      .json({ error: "Failed to create payment", detail: error.message });
  }
}

module.exports = {
  createPayment,
};
