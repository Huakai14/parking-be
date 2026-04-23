const axios = require("axios");

const LINE_PUSH_URL = "https://api.line.me/v2/bot/message/push";

async function pushLineMessage(to, text) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || !to || !text) {
    return;
  }

  await axios.post(
    LINE_PUSH_URL,
    {
      to,
      messages: [{ type: "text", text }],
    },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      timeout: 10000,
    }
  );
}

module.exports = {
  pushLineMessage,
};
