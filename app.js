const STORAGE_KEY = "practice13_notes";
const VAPID_PUBLIC_KEY =
  "BOJNdcgPUUn_N42cTZ1Q6bQ0pJgaj9ciUP7ymkyturAgYiCMwxwS64b0zgWjfSwkz1jBRwM-AJOs1aPP5HHmrRk";

const contentDiv = document.getElementById("app-content");
const homeBtn = document.getElementById("home-btn");
const aboutBtn = document.getElementById("about-btn");
const swStatus = document.getElementById("sw-status");

const socket = typeof io !== "undefined" ? io({ transports: ["websocket", "polling"] }) : null;

if (socket) {
  socket.on("taskAdded", (task) => {
    const text = typeof task === "string" ? task : task?.text || "";
    showTaskToast(text);
  });
}

function showTaskToast(text) {
  const notification = document.createElement("div");
  notification.textContent = `Новая задача: ${text}`;
  notification.style.cssText = [
    "position:fixed",
    "top:16px",
    "right:16px",
    "max-width:min(320px,90vw)",
    "background:#4f46e5",
    "color:#fff",
    "padding:12px 16px",
    "border-radius:12px",
    "z-index:9999",
    "box-shadow:0 8px 24px rgba(15,23,42,.2)",
    "font:600 14px/1.4 system-ui,sans-serif"
  ].join(";");
  document.body.appendChild(notification);
  setTimeout(() => notification.remove(), 3000);
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function apiUrl(pathname) {
  return new URL(pathname, window.location.origin).href;
}

async function subscribeToPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
    await fetch(apiUrl("/subscribe"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription)
    });
    console.log("Подписка на push отправлена");
  } catch (err) {
    console.error("Ошибка подписки на push:", err);
  }
}

async function unsubscribeFromPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    return;
  }
  await fetch(apiUrl("/unsubscribe"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint })
  });
  await subscription.unsubscribe();
  console.log("Отписка выполнена");
}

function setActiveButton(activeBtn) {
  [homeBtn, aboutBtn].forEach((btn) => btn.classList.remove("active"));
  activeBtn.classList.add("active");
}

function contentUrl(page) {
  return new URL(`content/${page}.html`, window.location.href).href;
}

async function loadContent(page) {
  try {
    const response = await fetch(contentUrl(page));
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const html = await response.text();
    contentDiv.innerHTML = html;
    if (page === "home") {
      initNotes();
    }
  } catch (err) {
    contentDiv.innerHTML =
      '<p class="content-error">Ошибка загрузки страницы. Проверьте сеть или обновите после офлайн-кэша.</p>';
    console.error(err);
  }
}

function normalizeNotes(raw) {
  const parsed = JSON.parse(raw || "[]");
  return parsed.map((item) => {
    if (typeof item === "string") {
      return {
        id: Date.now() + Math.random(),
        text: item,
        datetime: "",
        reminder: null
      };
    }
    const reminder =
      item.reminder == null || item.reminder === "" ? null : Number(item.reminder);
    return {
      id: item.id ?? Date.now(),
      text: item.text ?? "",
      datetime: item.datetime ?? "",
      reminder: Number.isFinite(reminder) ? reminder : null
    };
  });
}

function initNotes() {
  const shell = contentDiv.querySelector(".home-content");
  const form = document.getElementById("note-form");
  const input = document.getElementById("note-input");
  const reminderForm = document.getElementById("reminder-form");
  const reminderText = document.getElementById("reminder-text");
  const reminderTime = document.getElementById("reminder-time");
  const list = document.getElementById("notes-list");
  if (!shell || !form || !input || !list || !reminderForm || !reminderText || !reminderTime) {
    return;
  }
  if (shell.dataset.notesInit === "1") {
    return;
  }
  shell.dataset.notesInit = "1";

  function getNotes() {
    return normalizeNotes(localStorage.getItem(STORAGE_KEY));
  }

  function saveNotes(notes) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  }

  function renderNotes() {
    const notes = getNotes();
    list.innerHTML = "";

    if (notes.length === 0) {
      const emptyState = document.createElement("li");
      emptyState.className = "empty-state";
      emptyState.textContent = "Список заметок пуст. Добавьте первую заметку.";
      list.append(emptyState);
      return;
    }

    notes.forEach((note) => {
      const item = document.createElement("li");
      item.className = "note-item";
      const main = document.createElement("div");
      main.textContent = note.text;
      item.append(main);
      if (note.reminder) {
        const line = document.createElement("div");
        line.className = "note-reminder";
        line.textContent = `Напоминание: ${new Date(note.reminder).toLocaleString()}`;
        item.append(line);
      }
      list.append(item);
    });
  }

  function addNote(text, reminderTimestamp) {
    const notes = getNotes();
    const id = Date.now();
    const task = {
      id,
      text,
      datetime: new Date().toISOString(),
      reminder: reminderTimestamp == null ? null : reminderTimestamp
    };
    notes.push(task);
    saveNotes(notes);
    renderNotes();

    if (!socket?.connected) {
      return;
    }
    if (reminderTimestamp != null) {
      socket.emit("newReminder", {
        id,
        text,
        reminderTime: reminderTimestamp
      });
    } else {
      socket.emit("newTask", { text, timestamp: id });
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      return;
    }
    addNote(text, null);
    input.value = "";
    input.focus();
  });

  reminderForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = reminderText.value.trim();
    const datetime = reminderTime.value;
    if (!text || !datetime) {
      return;
    }
    const timestamp = new Date(datetime).getTime();
    if (timestamp <= Date.now()) {
      window.alert("Дата напоминания должна быть в будущем");
      return;
    }
    addNote(text, timestamp);
    reminderText.value = "";
    reminderTime.value = "";
  });

  renderNotes();
}

homeBtn.addEventListener("click", () => {
  setActiveButton(homeBtn);
  loadContent("home");
});

aboutBtn.addEventListener("click", () => {
  setActiveButton(aboutBtn);
  loadContent("about");
});

loadContent("home");

if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js");
      swStatus.textContent = `Service Worker: активен (scope: ${registration.scope})`;

      const enableBtn = document.getElementById("enable-push");
      const disableBtn = document.getElementById("disable-push");
      if (enableBtn && disableBtn) {
        const existing = await registration.pushManager.getSubscription();
        if (existing) {
          enableBtn.hidden = true;
          disableBtn.hidden = false;
        }

        enableBtn.addEventListener("click", async () => {
          if (Notification.permission === "denied") {
            window.alert("Уведомления запрещены. Разрешите их в настройках браузера.");
            return;
          }
          if (Notification.permission === "default") {
            const permission = await Notification.requestPermission();
            if (permission !== "granted") {
              window.alert("Необходимо разрешить уведомления.");
              return;
            }
          }
          await subscribeToPush();
          enableBtn.hidden = true;
          disableBtn.hidden = false;
        });

        disableBtn.addEventListener("click", async () => {
          await unsubscribeFromPush();
          disableBtn.hidden = true;
          enableBtn.hidden = false;
        });
      }
    } catch (error) {
      swStatus.textContent = "Service Worker: ошибка регистрации (нужен HTTPS или localhost)";
      console.error("Service Worker registration failed:", error);
    }
  });
} else {
  swStatus.textContent = "Service Worker: не поддерживается браузером";
}
