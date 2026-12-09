// ========================================== 
// 1. КЛЮЧИ И НАСТРОЙКИ FIREBASE
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyD9qC7dTYFeuy7JwKAiCDwq1jFdVwSSzPY",
  authDomain: "blocko-pro.firebaseapp.com",
  projectId: "blocko-pro",
  storageBucket: "blocko-pro.firebasestorage.app",
  messagingSenderId: "624610548711",
  appId: "1:624610548711:web:338aa1cb69a887447b7b42",
  measurementId: "G-YQTHGKRLJJ"
};

// ==========================================
// 2. ИНИЦИАЛИЗАЦИЯ БАЗЫ ДАННЫХ И АВТОРИЗАЦИИ (OFFLINE-FIRST ENTERPRISE)
// ==========================================
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

const db = firebase.firestore();

// Включаем агрессивное локальное кэширование (IndexedDB)
// Это обеспечит Zero-Latency загрузку данных и бесшовную работу без интернета
db.enablePersistence({ synchronizeTabs: true }).catch(() => {
    // Молчаливый фоллбэк, если браузер (например, режим инкогнито) не поддерживает локальное хранилище
});

const auth = firebase.auth();
const googleProvider = new firebase.auth.GoogleAuthProvider();

// ==========================================
// БЛОКИРОВКА АККАУНТА
// Заблокированному показываем причину и выходим из аккаунта. Устройство запоминает блокировку:
// вход с него в другой аккаунт тоже закрыт и попадает в «Логи системы» админки.
// ==========================================
(function () {
  const KEY = 'blocko_blocked';
  const readMark = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  function showBlocked(reason) {
    if (document.getElementById('blockoBanned')) return;
    const box = document.createElement('div');
    box.id = 'blockoBanned';
    box.setAttribute('role', 'alertdialog');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;background:#030712;color:#e5e7eb;font:15px/1.5 system-ui,sans-serif;text-align:center';
    const inner = document.createElement('div');
    inner.style.maxWidth = '420px';
    const h = document.createElement('h2'); h.textContent = 'Аккаунт заблокирован'; h.style.cssText = 'font-size:22px;margin:0 0 12px;color:#f87171';
    const p = document.createElement('p'); p.textContent = reason ? 'Причина: ' + reason : 'Доступ к Blocko закрыт за нарушение правил.';
    const c = document.createElement('p'); c.style.color = '#9ca3af'; c.textContent = 'Если это ошибка, напишите на legal@blocko.cloud.';
    inner.append(h, p, c); box.append(inner);
    (document.body || document.documentElement).append(box);
  }
  auth.onAuthStateChanged(async (user) => {
    if (!user) return;
    let rec = null;
    try {
      const a = await db.collection('banned').doc(user.uid).get();
      if (a.exists) rec = a.data();
      else if (user.email) {
        const b = await db.collection('banned_emails').doc(user.email.toLowerCase()).get();
        if (b.exists) rec = b.data();
      }
    } catch (e) { return; }
    const mark = readMark();
    if (rec) {
      try { localStorage.setItem(KEY, JSON.stringify({ uid: rec.uid || user.uid, at: Date.now() })); } catch (e) {}
    } else if (mark && mark.uid && mark.uid !== user.uid) {
      try {
        if (!sessionStorage.getItem(KEY)) {
          sessionStorage.setItem(KEY, '1');
          db.collection('system_logs').add({ type: 'ban_evasion', message: 'Вход с устройства заблокированного аккаунта', uid: user.uid, user: user.email || user.uid, target: mark.uid, createdAt: new Date().toISOString() }).catch(() => {});
        }
      } catch (e) {}
      rec = { reason: 'вход с устройства заблокированного аккаунта' };
    } else {
      if (mark && mark.uid === user.uid) { try { localStorage.removeItem(KEY); } catch (e) {} } // блокировку сняли
      return;
    }
    const show = () => showBlocked(rec.reason);
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
    auth.signOut().catch(() => {});
  });
})();

// ==========================================
// 3. API КЛЮЧИ И ВНЕШНИЕ СЕРВИСЫ
// ==========================================
const IMGBB_KEY = "22de10db6eb1f3ec3fca012dcc566961";

// ==========================================
// 5. ДИЗАЙН-СИСТЕМА
// ==========================================
const COL_COLORS = {
  default: { bg: 'bg-gray-100 dark:bg-gray-800/60', border: 'border-gray-200 dark:border-gray-700/50', hex: '#64748b' },
  blue:    { bg: 'bg-blue-50 dark:bg-indigo-900/30', border: 'border-blue-200 dark:border-indigo-500/30', hex: '#3b82f6' },
  green:   { bg: 'bg-emerald-50 dark:bg-emerald-900/30', border: 'border-emerald-200 dark:border-emerald-500/30', hex: '#10b981' },
  rose:    { bg: 'bg-rose-50 dark:bg-rose-900/30', border: 'border-rose-200 dark:border-rose-500/30', hex: '#f43f5e' },
  amber:   { bg: 'bg-amber-50 dark:bg-amber-900/30', border: 'border-amber-200 dark:border-amber-500/30', hex: '#f59e0b' }
};

const AVAILABLE_TAGS = [
  { id: 'bug', name: 'Bug', color: 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400 border-red-200 dark:border-red-800' },
  { id: 'feature', name: 'Feature', color: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400 border-blue-200 dark:border-blue-800' },
  { id: 'urgent', name: 'Urgent', color: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400 border-amber-200 dark:border-amber-800' },
  { id: 'design', name: 'Design', color: 'bg-purple-100 text-purple-600 dark:bg-purple-900/40 dark:text-purple-400 border-purple-200 dark:border-purple-800' }
];

// ==========================================
// ОПЛАТА И ДОНАТЫ (monobank)
// promoJar — банка «For seat reservation»: от 13 000 ₴ monobank показывает ссылку благодарности
//            (её создаёт админка → «Тарифы» → «Ссылка благодарности»).
// tariffJar — банка «BlockoPro» для обычных оплат тарифа: от 180 ₴ показывает ссылку благодарности.
// donateJar — отдельная банка «На поддержку проекта» (донаты, цель 9 000 ₴).
// ==========================================
window.BLOCKO_PAY = {
  promoJar: 'https://send.monobank.ua/jar/34xjYXsEV5',
  promoCard: '4874 1000 2330 6734',
  tariffJar: 'https://send.monobank.ua/jar/5tg8raJMWa',
  tariffCard: '4874 1000 2337 2371',
  donateJar: 'https://send.monobank.ua/jar/r7jWtZfHL',
  donateCard: '4874 1000 2358 9347',
  usdRate: 45.11, // ориентир для подписи «≈ ₴» (НБУ, 7.12.2026)
  // Полоса сбора банки «На поддержку проекта» (mono-widget.js): внизу главной и в окне «Поддержать проект».
  // jar — длинный id именно этой банки (longJarId в конструкторе виджетов monobank); сумму и цель берём
  //       из открытого API api.monobank.ua/bank/jar/<jar>. sendId — короткий id банки: полоса показывается, только
  //       если API вернул эту банку (иначе были бы чужие цифры — например, банки оплат тарифа).
  // goalUah — запасная цель, если в банке её нет. Виджеты send.monobank.ua встроить на сайт нельзя (X-Frame-Options).
    // id — из конструктора виджетов банки: send.monobank.ua/widget/builder.html?longJarId=…&sendId=r7jWtZfHL
  // goalNote — мелкая подпись под полосой: что значит цель.
  jarWidget: {
    jar: 'ohoZdpcikMBsvXRjU4gTEHUF7oPYxs', sendId: 'r7jWtZfHL', goalUah: 9000,
    goalNote: 'Цель — содержание Blocko на 1 месяц: сервер, домен, хранилище, налоги, бухгалтер и техподдержка. Каждый донат продлевает работу сервиса для всех.',
  },
};
