const cron = require("node-cron");
const { pushLineMessage } = require("../lib/line");

function createWarningMessage(minutes, link) {
  return `Your parking expires in ${minutes} minutes. Tap here to extend: ${link || ""}`;
}

function createOverdueMessage() {
  return "Your parking time has expired. Please extend or vacate immediately or your vehicle will be wheel-locked.";
}

function startParkingJob(prisma) {
  cron.schedule("* * * * *", async () => {
    try {
      const now = new Date();
      const setting = await prisma.setting.findFirst();
      const warningMinutes = setting?.warning_minutes ?? 10;

      // Notify only once in a 1-minute window around configured threshold.
      const warningStart = new Date(now.getTime() + (warningMinutes - 1) * 60 * 1000);
      const warningEnd = new Date(now.getTime() + warningMinutes * 60 * 1000);

      const warningSessions = await prisma.session.findMany({
        where: {
          status: "active",
          end_time: {
            gt: warningStart,
            lte: warningEnd,
          },
        },
        include: {
          user: true,
        },
      });

      await Promise.all(
        warningSessions.map((session) =>
          pushLineMessage(
            session.user.line_user_id,
            createWarningMessage(warningMinutes, process.env.LIFF_EXTEND_URL)
          )
        )
      );

      const overdueSessions = await prisma.session.findMany({
        where: {
          status: "active",
          end_time: {
            lte: now,
          },
        },
        include: {
          user: true,
          slot: true,
        },
      });

      if (overdueSessions.length > 0) {
        await prisma.session.updateMany({
          where: {
            session_id: {
              in: overdueSessions.map((session) => session.session_id),
            },
          },
          data: {
            status: "overdue",
          },
        });
      }

      await Promise.all(
        overdueSessions.map((session) => pushLineMessage(session.user.line_user_id, createOverdueMessage()))
      );

      if (process.env.ADMIN_LINE_USER_ID && overdueSessions.length > 0) {
        const summary = overdueSessions
          .map((session) => `${session.slot.name} (${session.user.display_name})`)
          .join(", ");
        await pushLineMessage(
          process.env.ADMIN_LINE_USER_ID,
          `Overdue sessions detected: ${summary}`
        );
      }
    } catch (error) {
      console.error("Parking cron job error:", error.message);
    }
  });
}

module.exports = {
  startParkingJob,
};
