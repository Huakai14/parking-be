require("dotenv").config();
const express = require("express");
const cors = require("cors");
const prisma = require("./lib/prisma");
const userRoutes = require("./routes/user");
const adminRoutes = require("./routes/admin");
const { startParkingJob } = require("./jobs/parking");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ status: "ok", database: "connected" });
  } catch (error) {
    return res.status(500).json({ status: "error", detail: error.message });
  }
});

app.use("/api", userRoutes);
app.use("/api/admin", adminRoutes);

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  return res.status(500).json({
    error: "Internal server error",
    detail: error.message,
  });
});

async function ensureDefaultSetting() {
  const exists = await prisma.setting.findFirst();
  if (!exists) {
    await prisma.setting.create({
      data: {
        price_per_hour: 20,
        lock_fee: 200,
        warning_minutes: 10,
      },
    });
  }
}

async function bootstrap() {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "0.0.0.0";

  try {
    await prisma.$connect();
    await ensureDefaultSetting();
    startParkingJob(prisma);

    app.listen(port, host, () => {
      console.log(`Server running on http://${host}:${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
}

bootstrap();
