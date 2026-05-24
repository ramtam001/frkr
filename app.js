// ═══════════════════════════════════════════
//  ЗАМЕТКИ PWA — app.js
//  Практические занятия 13–17
// ═══════════════════════════════════════════

// ── DOM refs ────────────────────────────────
const contentDiv = document.getElementById('app-content');
const homeBtn    = document.getElementById('home-btn');
const aboutBtn   = document.getElementById('about-btn');
const statusDot  = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');

// ── Offline banner ───────────────────────────
window.addEventListener('online',  () => document.getElementById('offline-banner').classList.remove('show'));
window.addEventListener('offline', () => document.getElementById('offline-banner').classList.add('show'));

// ── Socket.IO ────────────────────────────────
// Подключаемся к серверу (для работы без сервера — отключится без ошибки)
let socket;
try {
  socket = io(window.location.origin, { timeout: 3000, reconnectionAttempts: 3 });

  socket.on('connect', () => {
    statusDot.classList.add('online');
    statusText.textContent = 'ws: онлайн';
  });

  socket.on('disconnect', () => {
    statusDot.classList.remove('online');
    statusText.textContent = 'ws: офлайн';
  });

  socket.on('connect_error', () => {
    statusText.textContent = 'ws: нет сервера';
  });

  // Получаем событие от другого клиента
  socket.on('taskAdded', (task) => {
    showToast(`📡 Новая задача от другого клиента: ${task.text}`);
  });

} catch (e) {
  statusText.textContent = 'ws: н/д';
}

// ── Navigation ───────────────────────────────
function setActive(id) {
  [homeBtn, aboutBtn].forEach(b => b.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

async function loadContent(page) {
  try {
    const res  = await fetch(`/content/${page}.html`);
    const html = await res.text();
    contentDiv.innerHTML = html;
    if (page === 'home') initNotes();
  } catch (err) {
    contentDiv.innerHTML = `
      <div style="text-align:center;padding:3rem 1rem;color:var(--text2)">
        <div style="font-size:2.5rem;margin-bottom:.75rem">📵</div>
        <p>Страница недоступна офлайн</p>
      </div>`;
  }
}

homeBtn.addEventListener('click',  () => { setActive('home-btn');  loadContent('home'); });
aboutBtn.addEventListener('click', () => { setActive('about-btn'); loadContent('about'); });

// ── Notes (localStorage) ─────────────────────
function initNotes() {
  const form          = document.getElementById('note-form');
  const input         = document.getElementById('note-input');
  const reminderForm  = document.getElementById('reminder-form');
  const reminderText  = document.getElementById('reminder-text');
  const reminderTime  = document.getElementById('reminder-time');
  const list          = document.getElementById('notes-list');

  function loadNotes() {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    if (!notes.length) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="emoji">📋</div>
          <p>Заметок пока нет.<br>Добавьте первую!</p>
        </div>`;
      return;
    }
    list.innerHTML = notes.map(note => {
      let reminderInfo = '';
      if (note.reminder) {
        const d = new Date(note.reminder);
        reminderInfo = `<div class="note-reminder">⏰ ${d.toLocaleString('ru-RU')}</div>`;
      }
      return `
        <li class="note-item">
          <span class="note-icon">${note.reminder ? '⏰' : '📝'}</span>
          <div class="note-body">
            <div class="note-text">${escapeHtml(note.text)}</div>
            ${reminderInfo}
          </div>
          <button class="note-del" onclick="deleteNote(${note.id})" title="Удалить">✕</button>
        </li>`;
    }).join('');
  }

  function addNote(text, reminderTimestamp = null) {
    const notes   = JSON.parse(localStorage.getItem('notes') || '[]');
    const newNote = { id: Date.now(), text, reminder: reminderTimestamp };
    notes.push(newNote);
    localStorage.setItem('notes', JSON.stringify(notes));
    loadNotes();

    // WebSocket emit
    if (socket && socket.connected) {
      if (reminderTimestamp) {
        socket.emit('newReminder', { id: newNote.id, text, reminderTime: reminderTimestamp });
      } else {
        socket.emit('newTask', { text, timestamp: Date.now() });
      }
    }
  }

  // Удаление заметки (глобальная функция для onclick)
  window.deleteNote = function(id) {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    localStorage.setItem('notes', JSON.stringify(notes.filter(n => n.id !== id)));
    loadNotes();
  };

  // Обычная заметка
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text) { addNote(text); input.value = ''; }
  });

  // Заметка с напоминанием
  reminderForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text     = reminderText.value.trim();
    const datetime = reminderTime.value;
    if (!text || !datetime) return;
    const ts = new Date(datetime).getTime();
    if (ts <= Date.now()) {
      alert('Укажите дату в будущем');
      return;
    }
    addNote(text, ts);
    reminderText.value = '';
    reminderTime.value = '';
  });

  loadNotes();
}

// ── Utils ─────────────────────────────────────
function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function showToast(msg) {
  const el = document.createElement('div');
  el.className = 'ws-toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// ── VAPID util ────────────────────────────────
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw     = window.atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

// ── Push subscribe/unsubscribe ────────────────
async function subscribeToPush(reg) {
  try {
    // Публичный VAPID-ключ (должен совпадать с server.js)
    const VAPID_PUBLIC = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qByu5GLkVqLV43nJI4Ko';
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC)
    });
    await fetch('/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub)
    });
    console.log('Push-подписка оформлена');
    return true;
  } catch (err) {
    console.error('Ошибка подписки:', err);
    return false;
  }
}

async function unsubscribeFromPush(reg) {
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  await fetch('/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint })
  });
  await sub.unsubscribe();
}

// ── Service Worker + Push buttons ─────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      console.log('SW зарегистрирован:', reg.scope);

      const enableBtn  = document.getElementById('enable-push');
      const disableBtn = document.getElementById('disable-push');

      // Проверяем текущую подписку
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        enableBtn.style.display  = 'none';
        disableBtn.style.display = 'inline-block';
      }

      enableBtn.addEventListener('click', async () => {
        if (Notification.permission === 'denied') {
          alert('Уведомления заблокированы. Разрешите их в настройках браузера.');
          return;
        }
        if (Notification.permission === 'default') {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') { alert('Необходимо разрешить уведомления.'); return; }
        }
        const ok = await subscribeToPush(reg);
        if (ok) {
          enableBtn.style.display  = 'none';
          disableBtn.style.display = 'inline-block';
        }
      });

      disableBtn.addEventListener('click', async () => {
        await unsubscribeFromPush(reg);
        disableBtn.style.display = 'none';
        enableBtn.style.display  = 'inline-block';
      });

    } catch (err) {
      console.error('SW ошибка:', err);
    }
  });
}

// ── Initial page load ─────────────────────────
loadContent('home');
