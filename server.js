const http = require("http");
const path = require("path");
const express = require("express");
const cors = require("cors");
const { Server } = require("socket.io");
const webpush = require("web-push");

const vapidKeys = {
  publicKey:
    "BOJNdcgPUUn_N42cTZ1Q6bQ0pJgaj9ciUP7ymkyturAgYiCMwxwS64b0zgWjfSwkz1jBRwM-AJOs1aPP5HHmrRk",
  privateKey: "XnQUnWXXu-CEHV0PxpT5OeQ71HhlW26_Gbl4H1-Agmk"
};

webpush.setVapidDetails("mailto:notes-pwa@localhost", vapidKeys.publicKey, vapidKeys.privateKey);

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

let subscriptions = [];
const reminders = new Map();

app.post("/subscribe", (req, res) => {
  const body = req.body;
  if (body?.endpoint) {
    subscriptions = subscriptions.filter((sub) => sub.endpoint !== body.endpoint);
  }
  subscriptions.push(body);
  res.status(201).json({ message: "Подписка сохранена" });
});

app.post("/unsubscribe", (req, res) => {
  const { endpoint } = req.body;
  subscriptions = subscriptions.filter((sub) => sub.endpoint !== endpoint);
  res.status(200).json({ message: "Подписка удалена" });
});

app.post("/snooze", (req, res) => {
  const reminderId = parseInt(req.query.reminderId, 10);
  if (!reminderId || !reminders.has(reminderId)) {
    return res.status(404).json({ error: "Reminder not found" });
  }
  const reminder = reminders.get(reminderId);
  clearTimeout(reminder.timeoutId);

  const newDelay = 5 * 60 * 1000;
  const newTimeoutId = setTimeout(() => {
    const payload = JSON.stringify({
      title: "Напоминание отложено",
      body: reminder.text,
      reminderId
    });
    subscriptions.forEach((sub) => {
      webpush.sendNotification(sub, payload).catch((err) => console.error("Push error:", err.message));
    });
    reminders.delete(reminderId);
  }, newDelay);

  reminders.set(reminderId, {
    timeoutId: newTimeoutId,
    text: reminder.text,
    reminderTime: Date.now() + newDelay
  });
  res.status(200).json({ message: "Reminder snoozed for 5 minutes" });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

function scheduleReminderPush(id, text, reminderTime) {
  if (reminders.has(id)) {
    clearTimeout(reminders.get(id).timeoutId);
  }
  const delay = reminderTime - Date.now();
  if (delay <= 0) {
    return;
  }
  const timeoutId = setTimeout(() => {
    const payload = JSON.stringify({
      title: "!!! Напоминание",
      body: text,
      reminderId: id
    });
    subscriptions.forEach((sub) => {
      webpush.sendNotification(sub, payload).catch((err) => console.error("Push error:", err.message));
    });
    reminders.delete(id);
  }, delay);
  reminders.set(id, { timeoutId, text, reminderTime });
}

io.on("connection", (socket) => {
  console.log("Клиент подключён:", socket.id);

  socket.on("newTask", (task) => {
    io.emit("taskAdded", task);

    const payload = JSON.stringify({
      title: "Новая задача",
      body: task.text || ""
    });

    subscriptions.forEach((sub) => {
      webpush.sendNotification(sub, payload).catch((err) => console.error("Push error:", err.message));
    });
  });

  socket.on("newReminder", (reminder) => {
    const { id, text, reminderTime } = reminder;
    if (id == null || !text || reminderTime == null) {
      return;
    }
    scheduleReminderPush(Number(id), String(text), Number(reminderTime));
  });

  socket.on("disconnect", () => {
    console.log("Клиент отключён:", socket.id);
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Сервер: http://localhost:${PORT}`);
  console.log("VAPID public (для клиента):", vapidKeys.publicKey);
});
