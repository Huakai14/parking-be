require("dotenv").config();
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const adminPassword = await bcrypt.hash("admin1234", 10);

  await prisma.admin.upsert({
    where: { username: "admin" },
    update: {
      name: "System Admin",
      password: adminPassword,
    },
    create: {
      username: "admin",
      name: "System Admin",
      password: adminPassword,
    },
  });

  await prisma.setting.upsert({
    where: { id: 1 },
    update: {
      price_per_hour: 20,
      lock_fee: 200,
      warning_minutes: 10,
    },
    create: {
      id: 1,
      price_per_hour: 20,
      lock_fee: 200,
      warning_minutes: 10,
    },
  });

  const slots = [
    { name: "A1", zone: "A" },
    { name: "A2", zone: "A" },
    { name: "B1", zone: "B" },
    { name: "B2", zone: "B" },
  ];

  for (const slot of slots) {
    const existing = await prisma.slot.findFirst({
      where: { name: slot.name, zone: slot.zone },
    });
    if (!existing) {
      await prisma.slot.create({ data: slot });
    }
  }

  const user = await prisma.user.upsert({
    where: { line_user_id: "U_TEST_LINE_001" },
    update: {
      display_name: "Test User",
      picture_url: null,
    },
    create: {
      line_user_id: "U_TEST_LINE_001",
      display_name: "Test User",
      picture_url: null,
    },
  });

  const availableSlot = await prisma.slot.findFirst({
    where: { status: "available" },
    orderBy: { name: "asc" },
  });

  if (availableSlot) {
    const hasSession = await prisma.session.findFirst({
      where: {
        user_id: user.user_id,
        slot_id: availableSlot.slot_id,
        status: { in: ["pending_payment", "active", "overdue"] },
      },
    });

    if (!hasSession) {
      const now = new Date();
      const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);

      const session = await prisma.session.create({
        data: {
          user_id: user.user_id,
          slot_id: availableSlot.slot_id,
          start_time: now,
          end_time: end,
          hours_paid: 2,
          status: "pending_payment",
        },
      });

      await prisma.payment.create({
        data: {
          session_id: session.session_id,
          amount: 40,
          type: "parking",
          status: "pending",
        },
      });
    }
  }

  console.log("Seed completed.");
  console.log("Admin login: username=admin, password=admin1234");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
