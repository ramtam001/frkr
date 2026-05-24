// ═══════════════════════════════════════════
//  ЗАМЕТКИ PWA — server.js
//  Express + Socket.IO + Web Push
//  Практические занятия 16–17
// ═══════════════════════════════════════════

const express    = require('express');
const http       = require('http');
const socketIo   = require('socket.io');
const webpush    = require('web-push');
const bodyParser = require('body-parser');
const cors       = require('cors');
const path       = require('path');

// ── VAPID Keys ────────────────────────────────
// Сгенерированы командой: npx web-push generate-vapid-keys
// ЗАМЕНИТЕ на свои ключи в продакшне!
const vapidKeys = {
  publicKey:  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qByu5GLkVqLV43nJI4Ko',
  privateKey: 'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgevZzL1gdAFr88hb2OF_tf-1qgOfKRf2f6YEA9M3jkc-hRANCAASEl2'
};

// Для продакшна используйте реальные ключи:
// const { publicKey, privateKey } = require('./vapid-keys.json');

webpush.setVapidDetails(
  'mailto:notes-pwa@example.com',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

// ── App setup ─────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = socketIo(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, './')));

// ── State ─────────────────────────────────────
let subscriptions = [];              // push-подписки
const reminders   = new Map();       // активные напоминания

// ── Push subscription endpoints ───────────────
app.post('/subscribe', (req, res) => {
  const sub = req.body;
  const exists = subscriptions.some(s => s.endpoint === sub.endpoint);
  if (!exists) subscriptions.push(sub);
  console.log(`[push] Подписка добавлена, всего: ${subscriptions.length}`);
  res.status(201).json({ message: 'Подписка сохранена' });
});

app.post('/unsubscribe', (req, res) => {
  const { endpoint } = req.body;
  subscriptions = subscriptions.filter(s => s.endpoint !== endpoint);
  console.log(`[push] Подписка удалена, всего: ${subscriptions.length}`);
  res.status(200).json({ message: 'Подписка удалена' });
});

// ── Snooze endpoint (практика 17) ─────────────
app.post('/snooze', (req, res) => {
  const reminderId = parseInt(req.query.reminderId, 10);

  if (!reminderId || !reminders.has(reminderId)) {
    return res.status(404).json({ error: 'Напоминание не найдено' });
  }

  const reminder = reminders.get(reminderId);
  clearTimeout(reminder.timeoutId);

  const SNOOZE_MS = 5 * 60 * 1000; // 5 минут
  const newTimeoutId = setTimeout(() => {
    sendPushNotification('⏰ Отложенное напоминание', reminder.text, reminderId);
    reminders.delete(reminderId);
  }, SNOOZE_MS);

  reminders.set(reminderId, {
    ...reminder,
    timeoutId:    newTimeoutId,
    reminderTime: Date.now() + SNOOZE_MS
  });

  console.log(`[reminder] ID ${reminderId} отложено на 5 минут`);
  res.status(200).json({ message: 'Напоминание отложено на 5 минут' });
});

// ── Helper: отправить push всем подписчикам ───
function sendPushNotification(title, body, reminderId = null) {
  const payload = JSON.stringify({ title, body, reminderId });
  subscriptions.forEach(sub => {
    webpush.sendNotification(sub, payload).catch(err => {
      console.error('[push] Ошибка отправки:', err.statusCode || err.message);
      // Удаляем протухшие подписки
      if (err.statusCode === 410) {
        subscriptions = subscriptions.filter(s => s.endpoint !== sub.endpoint);
      }
    });
  });
}

// ── Socket.IO ─────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[ws] Клиент подключён: ${socket.id}`);

  // Практика 16: новая задача — рассылаем всем + push
  socket.on('newTask', (task) => {
    console.log(`[ws] newTask: "${task.text}"`);
    io.emit('taskAdded', task);
    sendPushNotification('📝 Новая задача', task.text);
  });

  // Практика 17: задача с напоминанием
  socket.on('newReminder', (reminder) => {
    const { id, text, reminderTime } = reminder;
    const delay = reminderTime - Date.now();

    if (delay <= 0) {
      console.warn(`[reminder] Время уже прошло для ID ${id}`);
      return;
    }

    console.log(`[reminder] Запланировано через ${Math.round(delay/1000)}с: "${text}"`);

    const timeoutId = setTimeout(() => {
      sendPushNotification('⏰ Напоминание', text, id);
      reminders.delete(id);
    }, delay);

    reminders.set(id, { timeoutId, text, reminderTime });

    // Подтверждаем отправителю
    socket.emit('reminderScheduled', { id, reminderTime });
  });

  socket.on('disconnect', () => {
    console.log(`[ws] Клиент отключён: ${socket.id}`);
  });
});

// ── SPA fallback ──────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Start ─────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`\n✦  Заметки PWA сервер запущен`);
  console.log(`   http://localhost:${PORT}\n`);
  console.log(`   VAPID публичный ключ:`);
  console.log(`   ${vapidKeys.publicKey}\n`);
  console.log(`   Обновите тот же ключ в app.js → subscribeToPush()\n`);
});
