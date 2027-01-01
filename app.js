





"use strict";

const tg = window.Telegram?.WebApp;
try { tg?.ready(); tg?.expand(); } catch (_) {}

const API = String(window.APP_CONFIG?.API_BASE || "").replace(/\/$/, "");
const $ = id => document.getElementById(id);

const esc = value => String(value ?? "—").replace(
  /[&<>"']/g,
  c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c])
);

let token = null;
let restoring = false;
let restoreController = null;

function rememberStorageKey() {
  const id = String(tg?.initDataUnsafe?.user?.id || "");
  return API && /^\d+$/.test(id) && tg?.initData ? `mco.resume.v1:${API}:${id}` : null;
}
function savedCredential() {
  try { const key = rememberStorageKey(); return key ? localStorage.getItem(key) : null; }
  catch (_) { return null; }
}
function saveCredential(value) {
  try { const key = rememberStorageKey(); if (key && typeof value === "string" && /^[A-Za-z0-9_-]{64}$/.test(value)) localStorage.setItem(key, value); }
  catch (_) { /* Telegram WebView storage may be unavailable. */ }
}
function clearCredential() {
  try { const key = rememberStorageKey(); if (key) localStorage.removeItem(key); }
  catch (_) {}
}
function clearSession() {
  token = null; user = null; keyPair = null; fingerprint = null; publicKeyB64 = null;
  clearCredential();
}
let user = null;
let keyPair = null;
let fingerprint = null;
let publicKeyB64 = null;

const DB_NAME = "mco-demo-sign-v2";
const STORE = "keys";

const isAdmin = () =>
  ["minister", "deputy"].includes(user?.role);
function updateAdminAccess() {
  const allowed = Boolean(isAdmin() && ready());
  ["adminAccessBtn", "adminTile"].forEach(id => $(id)?.classList.toggle("hidden", !allowed));
  if ($("sideAdmin")) $("sideAdmin").hidden = !allowed;
}

const ready = () =>
  user &&
  !user.password_change_required &&
  user.email_verified &&
  user.first_name &&
  user.last_name;

const roleName = r => ({
  minister: "Міністр цифрової освіти",
  deputy: "Заступник Міністра",
  user: "Користувач"
}[r] || r || "—");

const message = (id, content, error = false) => {
  const el = $(id);
  if (!el) return;

  el.classList.remove("hidden");
  el.innerHTML = `<div class="${error ? 'error' : 'success'}">${esc(content)}</div>`;
};

const render = (id, html) => {
  const el = $(id);
  if (el) {
    el.classList.remove("hidden");
    el.innerHTML = html;
  }
};

const formValues = form =>
  Object.fromEntries(new FormData(form).entries());

const setBusy = (form, busy) => {
  const b = form.querySelector('[type="submit"]');
  if (b) b.disabled = busy;
};

async function api(path, options = {}) {
  if (!API) {
    throw new Error("У config.js не вказано адресу API.");
  }

  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  const requestToken = token;
  if (requestToken) {
    headers.Authorization = `Bearer ${requestToken}`;
  }

  let response;

  try {
    response = await fetch(API + path, {
      ...options,
      headers
    });
  } catch (_) {
    throw new Error(
      "Не вдалося підключитися до сервера. Перевірте адресу API, мережу та CORS."
    );
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    let detail = data?.detail;

    if (Array.isArray(detail)) {
      detail = detail.map(x => x.msg).join("; ");
    }

    if (
      response.status === 401 &&
      !["/api/auth/login", "/api/auth/resume"].includes(path) &&
      requestToken && requestToken === token
    ) {
      clearSession();
      show("login");
    }

    const error = new Error(typeof detail === "string" ? detail : `Помилка сервера (${response.status}).`);
    error.status = response.status;
    throw error;
  }

  return data;
}

function show(id) {
  if (!user && !["login", "verify"].includes(id)) id = "login";
  if (user && !ready() && !["login", "verify", "profile"].includes(id)) id = "profile";
  if (["admin", "adminEdit"].includes(id) && !isAdmin()) id = "home";
  const screen = $(id);

  if (!screen) {
    console.warn("Сторінку не знайдено:", id);
    return;
  }

  document.querySelectorAll(".screen").forEach(el => {
    el.classList.toggle("active", el.id === id);
  });

  document.querySelectorAll("[data-go]").forEach(el => {
    el.classList.toggle("active", el.dataset.go === id);
  });

  const signedIn = Boolean(token && user);
  const fullNav = Boolean(signedIn && ready());
  document.querySelector(".app").classList.toggle("authenticated", fullNav);
  $("sideNav")?.classList.toggle("hidden", !fullNav);
  $("bottomNav")?.classList.toggle("hidden", !fullNav);
  $("topProfile")?.classList.toggle("hidden", !signedIn);
  $("topVerify")?.classList.toggle("hidden", id === "verify");
  $("publicLoginBtn")?.classList.toggle("hidden", signedIn);
  if ($("sideName")) $("sideName").textContent = signedIn ? [user.first_name, user.last_name].filter(Boolean).join(" ") || user.login : "";
  if ($("sideRole")) $("sideRole").textContent = signedIn ? roleName(user.role) : "";
  if ($("welcomeName")) $("welcomeName").textContent = signedIn ? [user.first_name, user.last_name].filter(Boolean).join(" ") || "Особистий кабінет" : "Особистий простір користувача";
  updateAdminAccess();
  window.scrollTo(0, 0);
  if (id === "home") refreshInboxCount();
  if (id === "login") {
    inboxGeneration++;
    const list = $("inboxList");
    if (list) list.replaceChildren();
    const count = $("inboxCount");
    if (count) count.textContent = "Вхідні документи";
  }
}

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    const page = button.dataset.go;

    if (!user && !["login", "verify"].includes(page)) {
      show("login");
      return;
    }

    if (user && !ready() && !["profile", "verify", "login"].includes(page)) {
      show("profile"); loadProfile(); return;
    }
    if (page === "admin" && !isAdmin()) {
      alert("Недостатньо прав.");
      return;
    }

    show(page);

    if (page === "history") loadHistory();
    if (page === "documents") loadDocuments();
    if (page === "inbox") loadSignInbox();
    if (page === "profile") loadProfile();
    if (page === "key") refreshKeyView();
    if (page === "admin") loadAdmin();
  });
});

function telegramInitData() {
  if (!tg?.initData) {
    throw new Error(
      "Для входу відкрийте застосунок через Telegram."
    );
  }

  return tg.initData;
}

async function loginWithTelegram() {
  const result = await api("/api/auth/telegram", {
    method: "POST",
    body: JSON.stringify({ init_data: telegramInitData() })
  });

  if (result.registration_required) {
    show("register");
    $("registrationResult")?.classList.add("hidden");
    return;
  }

  token = result.access_token;
  user = result.user;
  if (!token || !user) throw new Error("Сервер не повернув дані авторизації.");
  saveCredential(result.remember_token);
  updateAdminAccess();
  await afterLogin();
}

async function restoreSession() {
  if (restoring || token || $("loginForm")?.querySelector('[type="submit"]')?.disabled) return;
  const credential = savedCredential();
  if (!credential || !tg?.initData) return;
  restoring = true;
  const controller = new AbortController();
  restoreController = controller;
  let timedOut = false;
  const form = $("loginForm");
  const retry = $("resumeBtn");
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 25000);
  if (form) setBusy(form, true);
  if (retry) { retry.hidden = false; retry.textContent = "Увійти через Telegram"; }
  message("loginResult", "Відновлення збереженого сеансу…");
  try {
    const result = await api("/api/auth/resume", {
      method: "POST", signal: controller.signal,
      body: JSON.stringify({remember_token: credential, init_data: telegramInitData()})
    });
    if (controller.signal.aborted) throw new Error("Відновлення перервано.");
    if (!result?.access_token || !result?.user) throw new Error("Сервер не повернув дані сеансу.");
    token = result.access_token; user = result.user;
    clearTimeout(timeout);
    restoreController = null;
    if (retry) retry.hidden = true;
    $("loginResult")?.classList.add("hidden");
    await afterLogin();
  } catch (error) {
    if (!token) {
      if (controller.signal.aborted) {
        message("loginResult", timedOut ? "Сервер не відповів за 25 секунд. Спробуйте увійти через Telegram або повторіть відновлення." : "Автоматичне відновлення перервано. Увійдіть через Telegram.", timedOut);
        if (retry) retry.hidden = false;
      } else if ([401, 403, 422].includes(error.status)) {
        clearSession();
        message("loginResult", "Сеанс завершено. Увійдіть повторно.", true);
        if (retry) retry.hidden = true;
      } else {
        message("loginResult", error.message + " Збережений сеанс не видалено.", true);
        if (retry) retry.hidden = false;
      }
    } else {
      console.warn("Помилка завантаження кабінету:", error.message);
    }
  } finally {
    clearTimeout(timeout);
    restoreController = null;
    restoring = false;
    if (retry) retry.textContent = "Повторити відновлення сеансу";
    if (form) setBusy(form, false);
  }
}

async function afterLogin() {
  if (user.password_change_required) {
    show("profile");
    await loadProfile();
    return;
  }

  if (!user.email_verified || !user.first_name || !user.last_name) {
    show("profile");
    if (typeof loadProfile === "function") loadProfile();
    return;
  }

  show("home");

  if (typeof refreshHome === "function") {
    await refreshHome();
  }
}

async function logoutAccount(all = false) {
  if (!token) {
    clearSession();
    show("login");
    return;
  }

  const endpoint = all
    ? "/api/auth/logout-all"
    : "/api/auth/logout";

  try {
    await api(endpoint, { method: "POST" });
  } catch (error) {
    if (error.status !== 401) {
      alert("Не вдалося завершити сеанс на сервері. Перевірте мережу та повторіть вихід.");
      return;
    }
  }
  clearSession();
  $("loginForm")?.reset();
  show("login");
}

const telegramLoginBtn = $("telegramLoginBtn");
telegramLoginBtn?.addEventListener("click", async () => {
  if (restoring) return;
  telegramLoginBtn.disabled = true;
  $("loginResult")?.classList.add("hidden");
  try {
    await loginWithTelegram();
    $("resumeBtn")?.setAttribute("hidden", "");
  } catch (error) {
    message("loginResult", error.message, true);
  } finally {
    telegramLoginBtn.disabled = false;
  }
});

const registrationForm = $("registrationForm");
registrationForm?.addEventListener("submit", async event => {
  event.preventDefault();
  setBusy(registrationForm, true);
  try {
    const fields = formValues(registrationForm);
    await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        init_data: telegramInitData(),
        first_name: String(fields.first_name || "").trim(),
        last_name: String(fields.last_name || "").trim(),
        email: String(fields.email || "").trim(),
        birth_date: fields.birth_date || null,
        position: String(fields.position || "").trim() || null
      })
    });
    registrationForm.reset();
    show("login");
    message("loginResult", "Заявку на реєстрацію надіслано. Дочекайтеся активації облікового запису адміністратором.");
  } catch (error) {
    message("registrationResult", error.message, true);
  } finally {
    setBusy(registrationForm, false);
  }
});

const logoutButton = $("logoutBtn");

if (logoutButton) {
  logoutButton.addEventListener("click", () => {
    logoutAccount();
  });
}

async function refreshUser() {
  user = await api("/api/me");
  updateAdminAccess();
  return user;
}

async function loadProfile() {
  if (!user) return;

  await refreshUser();

  const fields = {
    first_name: user.first_name || "",
    last_name: user.last_name || "",
    email: user.email || "",
    birth_date: user.birth_date || "",
    position: user.position || ""
  };

  const form = $("profileForm");

  if (form) {
    for (const [name, value] of Object.entries(fields)) {
      const input = form.elements.namedItem(name);
      if (input) input.value = value;
    }

    const locked = Boolean(user.email_verified);

    for (const input of form.elements) {
      if (input.name) input.disabled = locked;
    }
  }

  render("profileInfo", `
    <div class="data-row">
      <span>Telegram ID</span>
      <b>${esc(user.telegram_id)}</b>
    </div>
    <div class="data-row">
      <span>Логін</span>
      <b>${esc(user.login)}</b>
    </div>
    <div class="data-row">
      <span>Посада</span>
      <b>${esc(roleName(user.role))}</b>
    </div>
    <div class="data-row">
      <span>Електронна пошта</span>
      <b>${user.email_verified ? "Підтверджено" : "Не підтверджено"}</b>
    </div>
  `);
}

const profileForm = $("profileForm");

if (profileForm) {
  profileForm.addEventListener("submit", async event => {
    event.preventDefault();
    setBusy(profileForm, true);

    try {
      const f = formValues(profileForm);

      await api("/api/profile", {
        method: "POST",
        body: JSON.stringify({
          first_name: String(f.first_name || "").trim(),
          last_name: String(f.last_name || "").trim(),
          email: String(f.email || "").trim(),
          birth_date: f.birth_date || null,
          position: f.position || null
        })
      });

      await loadProfile();
      message("profileResult", "Профіль збережено.");
    } catch (error) {
      message("profileResult", error.message, true);
    } finally {
      setBusy(profileForm, false);
    }
  });
}

const sendEmailCodeBtn = $("sendEmailCodeBtn");

if (sendEmailCodeBtn) {
  sendEmailCodeBtn.addEventListener("click", async () => {
    sendEmailCodeBtn.disabled = true;

    try {
      const result = await api(
        "/api/profile/send-email-code",
        { method: "POST" }
      );

      message(
        "emailResult",
        result.message || "Код надіслано на електронну пошту."
      );
    } catch (error) {
      message("emailResult", error.message, true);
    } finally {
      sendEmailCodeBtn.disabled = false;
    }
  });
}

const emailVerifyForm = $("emailVerifyForm");

if (emailVerifyForm) {
  emailVerifyForm.addEventListener("submit", async event => {
    event.preventDefault();
    setBusy(emailVerifyForm, true);

    try {
      const f = formValues(emailVerifyForm);

      await api("/api/profile/verify-email", {
        method: "POST",
        body: JSON.stringify({
          code: String(f.code || "").trim()
        })
      });

      await refreshUser();

      message("emailResult", "Електронну пошту підтверджено.");

      await afterLogin();
    } catch (error) {
      message("emailResult", error.message, true);
    } finally {
      setBusy(emailVerifyForm, false);
    }
  });
}

const changePasswordForm = $("passwordForm");

if (changePasswordForm) {
  changePasswordForm.addEventListener("submit", async event => {
    event.preventDefault();
    setBusy(changePasswordForm, true);


    try {
      const f = formValues(changePasswordForm);

      const result = await api("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: String(f.current_password || ""),
          new_password: String(f.new_password || "")
        })
      });

      clearSession();
      changePasswordForm.reset();

      show("login");

      message(
        "loginResult",
        result.message || "Пароль змінено. Увійдіть повторно."
      );
    } catch (error) {
      message("changePasswordResult", error.message, true);
    } finally {
      setBusy(changePasswordForm, false);
    }
  });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function storeKey(pair) {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(pair, user.telegram_id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function readKey() {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(user.telegram_id);

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

function b64(buffer) {
  const bytes = new Uint8Array(buffer);
  let result = "";

  for (const byte of bytes) {
    result += String.fromCharCode(byte);
  }

  return btoa(result);
}

function hex(buffer) {
  return [...new Uint8Array(buffer)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function loadLocalKey() {
  if (!crypto?.subtle) {
    throw new Error(
      "Браузер не підтримує Web Crypto. Потрібен HTTPS."
    );
  }

  keyPair = await readKey();

  if (!keyPair) {
    fingerprint = null;
    publicKeyB64 = null;
    return false;
  }

  const publicKey = await crypto.subtle.exportKey(
    "spki",
    keyPair.publicKey
  );

  publicKeyB64 = b64(publicKey);

  fingerprint = hex(
    await crypto.subtle.digest("SHA-256", publicKey)
  );

  return true;
}

async function createPersonalKey() {
  if (!ready()) {
    throw new Error(
      "Спочатку заповніть профіль і підтвердьте email."
    );
  }

  const server = await api("/api/my/key");

  if (server.found) {
    throw new Error(
      "Активний ключ уже зареєстрований. Повторне створення заборонено."
    );
  }

  if (!crypto?.subtle) {
    throw new Error("Web Crypto недоступний.");
  }

  const pair = await crypto.subtle.generateKey(
    {
      name: "ECDSA",
      namedCurve: "P-256"
    },
    false,
    ["sign", "verify"]
  );

  const exported = await crypto.subtle.exportKey(
    "spki",
    pair.publicKey
  );

  const encoded = b64(exported);

  const hash = hex(
    await crypto.subtle.digest("SHA-256", exported)
  );

  await api("/api/key/register", {
    method: "POST",
    body: JSON.stringify({
      public_key: encoded,
      fingerprint: hash
    })
  });

  await storeKey(pair);

  keyPair = pair;
  publicKeyB64 = encoded;
  fingerprint = hash;

  await refreshKeyView();
}


async function refreshKeyView() {
  if (!user) return;

  try {
    const server = await api("/api/my/key");
    const local = await loadLocalKey();

    if (!server.found || !server.key) {
      render("keyStatusDetail", "Ключ ще не створено.");
      render("fingerprintFull", "—");
      return;
    }

    const serverFingerprint = server.key.fingerprint || "";
    const available = Boolean(
      local && fingerprint === serverFingerprint
    );

    render(
      "keyStatusDetail",
      available
        ? "Активний ключ ECDSA P-256"
        : "Ключ зареєстрований. Приватна частина недоступна на цьому пристрої."
    );

    render(
      "fingerprintFull",
      esc(serverFingerprint || "—")
    );

    const createButton = $("createKeyBtn2");
    if (createButton) {
      createButton.classList.add("hidden");
    }

  } catch (error) {
    render(
      "keyStatusDetail",
      `<span class="error">${esc(error.message)}</span>`
    );
  }
}


async function refreshHome() {
  if (!user) return;

  try {
    const server = await api("/api/my/key");
    const local = await loadLocalKey();

    const active = server.found &&
      local &&
      fingerprint === server.key.fingerprint;

    render(
      "keyStatus",
      active
        ? "Особистий ключ активний"
        : server.found
          ? "Приватний ключ недоступний на цьому пристрої"
          : "Особистий ключ ще не створено"
    );

    render(
      "fingerprintShort",
      active
        ? "SHA-256 · " + fingerprint.slice(0, 24) + "…"
        : "Ключ потребує налаштування"
    );
  } catch (error) {
    render("keyStatus", esc(error.message));
  }
}

async function handleCreateKey() {
  try {
    await createPersonalKey();
    alert("Особистий ключ створено.");
  } catch (error) {
    alert(error.message);
  }
}

["createKeyBtn", "createKeyBtn2"].forEach(id => {
  const button = $(id);

  if (button) {
    button.addEventListener("click", handleCreateKey);
  }
});

function canonicalPayload(obj) {
  const sorted = Object.fromEntries(
    Object.keys(obj).sort().map(key => [key, obj[key]])
  );

  return JSON.stringify(sorted);
}

function verificationUrl(identifier) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("verify", identifier);
  return url.toString();
}

function drawQR(element, value) {
  if (!element) return;

  element.innerHTML = "";

  if (typeof QRCode === "undefined") {
    element.textContent = "Бібліотека QR-кодів недоступна.";
    return;
  }

  new QRCode(element, {
    text: value,
    width: 180,
    height: 180
  });
}

async function signDocument(form) {
  if (!ready()) {
    throw new Error(
      "Спочатку завершіть налаштування профілю."
    );
  }

  const serverKey = await api("/api/my/key");
  const hasLocalKey = await loadLocalKey();

  if (!serverKey.found) {
    throw new Error("Спочатку створіть особистий ключ.");
  }

  if (
    !hasLocalKey ||
    fingerprint !== serverKey.key.fingerprint
  ) {
    throw new Error(
      "Приватний ключ недоступний на цьому пристрої."
    );
  }

  const fields = formValues(form);

  const payload = {
    document_number: String(
      fields.document_number || ""
    ).trim(),
    title: String(fields.title || "").trim(),
    description: String(fields.description || "").trim(),
    signer_name: (
      user.first_name + " " + user.last_name
    ).trim(),
    signer_position: user.position || roleName(user.role),
    issued_at: new Date().toISOString(),
    key_fingerprint: fingerprint
  };

  if (!payload.document_number || !payload.title) {
    throw new Error(
      "Укажіть номер і назву документа."
    );
  }

  const bytes = new TextEncoder().encode(
    canonicalPayload(payload)
  );

  const signed = await crypto.subtle.sign(
    {
      name: "ECDSA",
      hash: "SHA-256"
    },
    keyPair.privateKey,
    bytes
  );

  const result = await api("/api/signatures", {
    method: "POST",
    body: JSON.stringify({
      payload,
      signature: b64(signed)
    })
  });

  const identifier = result.registration_number || result.id;
  const url = verificationUrl(identifier);

  render("signResult", `
    <div class="success">Підпис успішно створено</div>

    <div class="data-row">
      <span>Реєстраційний номер</span>
      <b>${esc(identifier)}</b>
    </div>

    <div class="data-row">
      <span>Номер документа</span>
      <b>${esc(payload.document_number)}</b>
    </div>

    <div class="data-row">
      <span>Назва документа</span>
      <b>${esc(payload.title)}</b>
    </div>

    <div class="data-row">
      <span>Статус</span>
      <b>Дійсний підпис</b>
    </div>

    <div class="qr" id="qrBox"></div>

    <p class="muted">
      QR-код відкриває сторінку перевірки підпису.
    </p>

    <button class="btn" id="printBtn" type="button">
      Друкувати картку
    </button>
  `);

  drawQR($("qrBox"), url);

  const printButton = $("printBtn");

  if (printButton) {
    printButton.onclick = () => {
      printSignatureCard(payload, result, url);
    };
  }

  form.reset();
}

const signForm = $("signForm");

if (signForm) {
  signForm.addEventListener("submit", async event => {
    event.preventDefault();
    setBusy(signForm, true);

    render("signResult", "Створюємо підпис…");

    try {
      await signDocument(signForm);
    } catch (error) {
      message("signResult", error.message, true);
    } finally {
      setBusy(signForm, false);
    }
  });
}

function printSignatureCard(payload, result, url) {
  const win = window.open("", "_blank");

  if (!win) {
    alert("Дозвольте відкривати вікна для друку.");
    return;
  }

  const rows = [
    ["Реєстраційний номер", result.registration_number],
    ["Номер документа", payload.document_number],
    ["Назва документа", payload.title],
    ["Підписувач", payload.signer_name],
    ["Посада", payload.signer_position],
    ["Дата створення", payload.issued_at],
    ["Відбиток ключа", result.fingerprint]
  ];

  win.document.write(`
    <!doctype html>
    <html lang="uk">
    <head>
      <meta charset="utf-8">
      <title>Картка підпису</title>
      <style>
        body {
          font: 15px Arial, sans-serif;
          max-width: 700px;
          margin: 30px auto;
          padding: 20px;
          color: #17314b;
        }
        h1 { font-size: 25px; }
        .row {
          padding: 12px 0;
          border-bottom: 1px solid #ddd;
        }
        .label {
          color: #65768a;
          font-size: 12px;
          margin-bottom: 5px;
        }
        #printQR { margin: 25px 0; }
        footer {
          margin-top: 30px;
          color: #876315;
        }
      </style>
    </head>
    <body>
      <h1>МЦО — Е-ПІДПИС</h1>
      <p>Картка електронного підпису</p>

      ${rows.map(([label, value]) => `
        <div class="row">
          <div class="label">${esc(label)}</div>
          <strong>${esc(value)}</strong>
        </div>
      `).join("")}

      <div id="printQR"></div>
      <p>Перевірка: ${esc(url)}</p>

      <footer>
        МІНІСТЕРСТВО ЦИФРОВОЇ ОСВІТИ Не є державним КЕП.
      </footer>

      <script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"><\/script>
      <script>
        window.onload = function() {
          if (window.QRCode) {
            new QRCode(document.getElementById("printQR"), {
              text: ${JSON.stringify(url)},
              width: 180,
              height: 180
            });
          }
          setTimeout(() => window.print(), 400);
        };
      <\/script>
    </body>
    </html>
  `);

  win.document.close();
}

async function verifyById(identifier) {
  const id = String(identifier || "").trim();

  if (!id) {
    message("verifyResult", "Укажіть номер підпису.", true);
    return;
  }

  render("verifyResult", "<p>Перевіряємо підпис…</p>");

  try {
    const r = await api(
      "/api/signatures/" + encodeURIComponent(id)
    );

    const valid = r.valid === true;

    render("verifyResult", `
      <div class="${valid ? "success" : "error"}">
        ${valid ? "ПІДПИС ДІЙСНИЙ" : "ПІДПИС НЕДІЙСНИЙ"}
      </div>

      <div class="data-row">
        <span>Реєстраційний номер</span>
        <b>${esc(r.registration_number)}</b>
      </div>

      <div class="data-row">
        <span>Статус</span>
        <b>${esc(r.message)}</b>
      </div>

      <div class="data-row">
        <span>Дата створення</span>
        <b>${esc(r.created_at)}</b>
      </div>

      <div class="data-row">
        <span>Відбиток ключа</span>
        <b>${esc(r.fingerprint)}</b>
      </div>

      ${r.annulled_at ? `
        <div class="data-row">
          <span>Дата анулювання</span>
          <b>${esc(r.annulled_at)}</b>
        </div>
      ` : ""}

      <p class="muted">${esc(r.disclaimer)}</p>
    `);
  } catch (error) {
    message("verifyResult", error.message, true);
  }
}

const verifyForm = $("verifyForm");

if (verifyForm) {
  verifyForm.addEventListener("submit", event => {
    event.preventDefault();
    verifyById($("verifyId")?.value);
  });
}

async function loadHistory() {
  render("historyList", "<p>Завантаження історії…</p>");

  try {
    const rows = await api("/api/my/signatures");

    if (!rows.length) {
      render(
        "historyList",
        "<p class='muted'>Підписів поки немає.</p>"
      );
      return;
    }

    render("historyList", rows.map(r => `
      <div class="list-item" data-qr-history="${esc(r.id)}">
        <b>${esc(r.payload?.title)}</b>

        <p>Документ: ${esc(r.payload?.document_number)}</p>
        <p>Номер: ${esc(r.registration_number)}</p>
        <p>Статус: ${
          r.status === "valid" ? "Дійсний" : "Анульований"
        }</p>

        <button
          type="button"
          data-check="${esc(r.registration_number)}">
          Перевірити
        </button>

        ${r.status === "valid" ? `
          <button
            type="button"
            data-annul="${esc(r.id)}">
            Анулювати
          </button>
        ` : ""}
      </div>
    `).join(""));

    const byId = new Map(rows.map(r => [r.id, r]));
    $("historyList").querySelectorAll("[data-qr-history]").forEach(card => {
      const r = byId.get(card.dataset.qrHistory);
      if (r) attachRegisteredQR(card, {
        id: r.id, registration_number: r.registration_number, status: r.status,
        title: r.payload?.title, document_number: r.payload?.document_number,
        signed_at: r.created_at, document_hash: r.payload?.document_hash
      });
    });

    $("historyList")
      .querySelectorAll("[data-check]")
      .forEach(button => {
        button.addEventListener("click", () => {
          const id = button.dataset.check;

          if ($("verifyId")) $("verifyId").value = id;

          show("verify");
          verifyById(id);
        });
      });

    $("historyList")
      .querySelectorAll("[data-annul]")
      .forEach(button => {
        button.addEventListener("click", () => {
          annulSignature(button.dataset.annul);
        });
      });
  } catch (error) {
    message("historyList", error.message, true);
  }
}

async function annulSignature(id) {
  const reason = prompt(
    "Укажіть причину анулювання підпису (не менше 5 символів):"
  );

  if (reason === null) return;

  if (reason.trim().length < 5) {
    alert("Причина повинна містити не менше 5 символів.");
    return;
  }

  if (!confirm("Підтвердити анулювання підпису?")) {
    return;
  }

  try {
    const result = await api(
      "/api/signatures/" + encodeURIComponent(id) + "/annul",
      {
        method: "POST",
        body: JSON.stringify({
          reason: reason.trim()
        })
      }
    );

    alert(
      "Підпис " + result.registration_number + " анульовано."
    );

    await loadHistory();
  } catch (error) {
    alert("Помилка анулювання: " + error.message);
  }
}

async function loadDocuments() {
  render(
    "documentsList",
    "<p class='muted'>Завантаження документів…</p>"
  );

  try {
    const documents = await api("/api/my/documents");

    if (!documents.length) {
      render(
        "documentsList",
        "<p class='muted'>Збережених документів поки немає.</p>"
      );
      return;
    }

    render(
      "documentsList",
      documents.map(doc => `
        <div class="list-item">
          <b>${esc(doc.title)}</b>

          <p class="muted">
            Додано: ${esc(doc.created_at)}
          </p>

          <p>
            <a
              href="${esc(doc.document_url)}"
              target="_blank"
              rel="noopener noreferrer">
              Відкрити документ у Google Drive
            </a>
          </p>

          <button
            type="button"
            data-delete-document="${esc(doc.id)}">
            Видалити з реєстру
          </button>
        </div>
      `).join("")
    );

    $("documentsList")
      .querySelectorAll("[data-delete-document]")
      .forEach(button => {
        button.addEventListener("click", () => {
          deleteDocument(button.dataset.deleteDocument);
        });
      });
  } catch (error) {
    message("documentsList", error.message, true);
  }
}

const documentForm = $("documentForm");

if (documentForm) {
  documentForm.addEventListener("submit", async event => {
    event.preventDefault();

    setBusy(documentForm, true);

    try {
      const fields = formValues(documentForm);

      const title = String(fields.title || "").trim();
      const documentUrl = String(
        fields.document_url || ""
      ).trim();

      if (!title || !documentUrl) {
        throw new Error(
          "Заповніть назву документа та посилання."
        );
      }

      const parsed = new URL(documentUrl);

      if (
        parsed.protocol !== "https:" ||
        !["drive.google.com", "docs.google.com"]
          .includes(parsed.hostname)
      ) {
        throw new Error(
          "Дозволені лише HTTPS-посилання Google Drive."
        );
      }

      await api("/api/my/documents", {
        method: "POST",
        body: JSON.stringify({
          title,
          document_url: documentUrl
        })
      });

      documentForm.reset();

      message(
        "documentResult",
        "Посилання на документ збережено."
      );

      await loadDocuments();
    } catch (error) {
      message("documentResult", error.message, true);
    } finally {
      setBusy(documentForm, false);
    }
  });
}

async function deleteDocument(documentId) {
  const confirmed = confirm(
    "Видалити посилання з реєстру МЦО? " +
    "Сам файл у Google Drive залишиться."
  );

  if (!confirmed) return;

  try {
    await api(
      "/api/my/documents/" +
      encodeURIComponent(documentId),
      { method: "DELETE" }
    );

    await loadDocuments();
  } catch (error) {
    alert(
      "Не вдалося видалити документ: " +
      error.message
    );
  }
}

const createUserForm = $("createUserForm");

if (createUserForm) {
  createUserForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!isAdmin()) {
      alert("Недостатньо прав для створення користувачів.");
      return;
    }

    setBusy(createUserForm, true);

    try {
      const body = formValues(createUserForm);

      if (user.role !== "minister") {
        body.role = "user";
      }

      await api("/api/admin/users", {
        method: "POST",
        body: JSON.stringify(body)
      });

      createUserForm.reset();

      message(
        "createUserResult",
        "Користувача створено. Передайте тимчасовий пароль безпечним способом."
      );

      await loadAdmin();
    } catch (error) {
      message("createUserResult", error.message, true);
    } finally {
      setBusy(createUserForm, false);
    }
  });
}

async function loadAdmin() {
  if (!isAdmin()) return;

  try {
    const [stats, users, audit] = await Promise.all([
      api("/api/admin/stats"),
      api("/api/admin/users"),
      api("/api/admin/audit")
    ]);

    render("adminStats", `
      <b>Статистика МЦО</b>

      <p>Користувачі: ${esc(stats.users)}</p>
      <p>Підписи: ${esc(stats.signatures)}</p>
      <p>Документи: ${esc(stats.documents)}</p>
      <p>Анульовані підписи: ${esc(stats.annulled_signatures)}</p>
    `);

    render(
      "adminUsers",
      users.length
        ? users.map(u => `
          <div class="list-item">
            <b>${esc(
              [u.first_name, u.last_name]
                .filter(Boolean)
                .join(" ") || u.login
            )}</b>

            <p>Telegram ID: ${esc(u.telegram_id)}</p>
            <p>Роль: ${esc(roleName(u.role))}</p>
            <p>Статус: ${esc(u.status)}</p>
            <p>Email: ${esc(u.email)}</p>

            <button
              type="button"
              data-edit="${esc(u.telegram_id)}">
              Редагувати
            </button>

            <button
              type="button"
              data-reset="${esc(u.telegram_id)}">
              Скинути пароль
            </button>
          </div>
        `).join("")
        : "<p class='muted'>Користувачів немає.</p>"
    );

    $("adminUsers")
      .querySelectorAll("[data-edit]")
      .forEach(button => {
        button.addEventListener("click", () => {
          editUser(button.dataset.edit, users);
        });
      });

    $("adminUsers")
      .querySelectorAll("[data-reset]")
      .forEach(button => {
        button.addEventListener("click", () => {
          resetUserPassword(button.dataset.reset);
        });
      });

    render(
      "adminAudit",
      audit.length
        ? audit.slice(0, 50).map(a => `
          <div class="list-item">
            <b>${esc(a.action)}</b>
            <p>${esc(a.created_at)}</p>
            <p>Виконавець: ${esc(a.actor_telegram_id)}</p>
            <p>Користувач: ${esc(a.target_telegram_id)}</p>
          </div>
        `).join("")
        : "<p class='muted'>Записів журналу немає.</p>"
    );
  } catch (error) {
    message("adminStats", error.message, true);
  }
}


async function editUser(id, users) {
  const target = users.find(
    u => String(u.telegram_id) === String(id)
  );

  if (!target) {
    alert("Користувача не знайдено.");
    return;
  }

  if (target.role === "minister") {
    alert("Профіль Міністра захищено.");
    return;
  }

  const form = $("adminEditForm");

  if (!form) {
    alert("Сторінку редагування не знайдено.");
    return;
  }

  $("editUserTelegramId").textContent = target.telegram_id;
  $("editUserLogin").textContent = target.login;

  const fields = [
    "first_name",
    "last_name",
    "email",
    "birth_date",
    "position",
    "role",
    "status"
  ];

  fields.forEach(name => {
    const input = form.elements.namedItem(name);

    if (input) {
      input.value = target[name] || "";
    }
  });

  form.dataset.telegramId = target.telegram_id;
  form.dataset.originalEmail = target.email || "";

  const roleInput = form.elements.namedItem("role");

  if (roleInput) {
    roleInput.disabled = user.role !== "minister";
  }

  form.dataset.originalFields = JSON.stringify(formValues(form));

  const result = $("adminEditResult");
  if (result) {
    result.classList.add("hidden");
    result.textContent = "";
  }

  show("adminEdit");
}

// Збереження змін адміністратора. Звичайний користувач не може викликати цей API.
$("adminEditForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!isAdmin() || !ready()) {
    message("adminEditResult", "Недостатньо прав.", true);
    return;
  }
  const id = form.dataset.telegramId;
  if (!id || !/^\d{1,20}$/.test(id)) {
    message("adminEditResult", "Спочатку виберіть користувача.", true);
    return;
  }
  const original = JSON.parse(form.dataset.originalFields || "{}");
  const values = formValues(form);
  const changes = {};
  for (const field of ["first_name", "last_name", "email", "birth_date", "position", "role", "status"]) {
    if (!(field in values) || (field === "role" && user.role !== "minister")) continue;
    let value = String(values[field] || "").trim();
    if (field === "email") value = value.toLowerCase();
    const previous = String(original[field] || "").trim();
    if (value !== previous) changes[field] = value || null;
  }
  if (!Object.keys(changes).length) {
    message("adminEditResult", "Немає змін.");
    return;
  }
  if ("email" in changes) {
    if (!changes.email) {
      message("adminEditResult", "Електронна пошта обов'язкова.", true);
      return;
    }
    if (!confirm("Змінити адресу пошти? Користувач повинен буде повторно увійти та підтвердити нову адресу.")) return;
  }
  const session = token;
  setBusy(form, true);
  try {
    const result = await api("/api/admin/users/" + encodeURIComponent(id), {
      method: "PATCH", body: JSON.stringify(changes)
    });
    if (session !== token || form.dataset.telegramId !== id) return;
    if (result?.ok !== true) throw new Error("Сервер не підтвердив збереження.");
    for (const [field, value] of Object.entries(changes)) {
      const input = form.elements.namedItem(field);
      if (input) input.value = value ?? "";
    }
    form.dataset.originalFields = JSON.stringify(formValues(form));
    form.dataset.originalEmail = form.elements.namedItem("email").value;
    message("adminEditResult", result.email_changed ? "Зміни збережено. Користувач повинен підтвердити нову пошту після повторного входу." : "Зміни збережено.");
  } catch (error) {
    if (session === token && form.dataset.telegramId === id) message("adminEditResult", error.message, true);
  } finally {
    setBusy(form, false);
  }
});

async function resetUserPassword(id) {
  const password = prompt(
    "Новий тимчасовий пароль (мінімум 12 символів):"
  );

  if (password === null) return;

  if (password.length < 12) {
    alert("Пароль надто короткий.");
    return;
  }

  if (!confirm(
    "Скинути пароль користувача? Усі його сеанси завершаться."
  )) {
    return;
  }

  try {
    await api(
      "/api/admin/users/" +
      encodeURIComponent(id) +
      "/reset-password",
      {
        method: "POST",
        body: JSON.stringify({
          temporary_password: password
        })
      }
    );

    alert("Пароль користувача скинуто.");
  } catch (error) {
    alert(error.message);
  }
}

// ОСУО: вхідні документи (читання та локальна перевірка версії).
let inboxGeneration = 0;

function inboxDriveUrl(value) {
  try {
    const u = new URL(String(value || ""));
    return u.protocol === "https:" && !u.username && !u.password && !u.port &&
      ["drive.google.com", "docs.google.com"].includes(u.hostname) ? u.href : null;
  } catch (_) { return null; }
}

async function fetchSignInbox() {
  if (!token || !ready()) throw new Error("Спочатку завершіть налаштування профілю.");
  const rows = await api("/api/my/sign-requests");
  if (!Array.isArray(rows)) throw new Error("Сервер повернув некоректний список запитів.");
  return rows;
}

async function refreshInboxCount() {
  const el = $("inboxCount");
  if (!el) return;
  el.textContent = "Запити на підписання";
  if (!token || !ready()) return;
  const session = token;
  try {
    const rows = await fetchSignInbox();
    if (token !== session) return;
    const count = rows.filter(r => r.status === "pending").length;
    el.textContent = (rows.length >= 100 ? "Очікують (останні 100): " : "Очікують: ") + count;
  } catch (_) {
    if (token === session) el.textContent = "Перевірити вхідні документи";
  }
}

function inboxText(parent, tag, value, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = String(value ?? "—");
  parent.append(el);
  return el;
}

// QR-картка вже зареєстрованого підпису. Не створює нового підпису.
function attachRegisteredQR(parent, record) {
  if (!record.id || typeof record.id !== 'string') return;
  const url = verificationUrl(record.id);
  const button = inboxText(parent, 'button', 'QR-код та друк', 'btn');
  button.type = 'button';
  const panel = document.createElement('div');
  panel.hidden = true;
  parent.append(panel);
  let png = null;
  button.addEventListener('click', () => {
    if (!panel.hidden) { panel.hidden = true; return; }
    panel.hidden = false;
    if (png) return;
    panel.replaceChildren();
    const link = inboxText(panel, 'a', 'Відкрити публічну перевірку підпису');
    link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    inboxText(panel, 'p', 'Номер: ' + (record.registration_number || record.id));
    inboxText(panel, 'p', 'Внутрішній підпис МЦО, не державний КЕП. QR-код веде до запису перевірки, а не підтверджує незмінність друкованої копії.', 'muted small');
    if (record.status === 'annulled') inboxText(panel, 'p', 'Підпис анульовано. QR-код лише для перевірки.', 'error');
    const source = document.createElement('div');
    try {
      if (typeof QRCode !== 'function') throw new Error('Бібліотека QR-кодів не завантажилася. Перевідкрийте застосунок.');
      new QRCode(source, {text: url, width: 400, height: 400, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M});
      const original = source.querySelector('canvas');
      if (!original) throw new Error('Цей браузер не підтримує збереження QR-коду як PNG.');
      const canvas = document.createElement('canvas');
      // Біле поле для надійного сканування після друку.
      const margin = 80;
      canvas.width = original.width + margin * 2;
      canvas.height = original.height + margin * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Не вдалося створити зображення.');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(original, margin, margin);
      const generated = canvas.toDataURL('image/png');
      if (!generated.startsWith('data:image/png;base64,')) throw new Error('Не вдалося сформувати PNG.');
      png = generated;
      const img = document.createElement('img');
      img.src = png; img.alt = 'QR-код публічної перевірки підпису';
      img.style.cssText = 'display:block;width:220px;max-width:100%;height:auto;margin:12px 0;background:white';
      panel.append(img);
      const download = inboxText(panel, 'a', 'Завантажити QR-код (PNG)', 'btn');
      download.href = png; download.download = 'MCO-QR-' + record.id.replace(/[^A-Za-z0-9_-]/g,'_') + '.png';
      inboxText(panel, 'p', 'Якщо завантаження у Telegram недоступне, спробуйте зберегти зображення довгим натисканням або скористатися друком.', 'muted small');
      const print = inboxText(panel, 'button', 'Друкувати картку підпису', 'btn'); print.type = 'button';
      print.addEventListener('click', () => printRegisteredQR(record, url, png));
    } catch (err) { inboxText(panel, 'p', err.message, 'error'); }
  });
}
function printRegisteredQR(record, url, png) {
  const win = window.open('', '_blank');
  if (!win) { alert('Вікно друку заблоковано. Збережіть QR-код як PNG.'); return; }
  try { win.opener = null; } catch (_) {}
  const d = win.document;
  d.open();
  d.write('<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>Картка перевірки підпису</title><style>body{font:15px Arial,sans-serif;color:#111;margin:24px;max-width:650px}img{display:block;width:45mm;height:45mm}p{overflow-wrap:anywhere}button{padding:10px}@media print{button{display:none}}</style></head><body><h1>МЦО — Е-ПІДПИС</h1><h2>Картка перевірки внутрішнього підпису</h2></body></html>');
  d.close();
  const rows = [['Номер підпису',record.registration_number || record.id],['Номер документа',record.document_number],['Назва документа',record.title],['Дата підписання (UTC)',record.signed_at],['SHA-256 підписаної версії',record.document_hash]];
  for (const [label,value] of rows) { if (!value) continue; const p=d.createElement('p'); p.textContent=label+': '+value; d.body.append(p); }
  if(record.status==='annulled'){const p=d.createElement('p');p.textContent='Підпис анульовано.';d.body.append(p);}
  const img=d.createElement('img');img.alt='QR-код перевірки';img.src=png;d.body.append(img);
  const link=d.createElement('p');link.textContent=url;d.body.append(link);
  const note=d.createElement('p');note.textContent='Незалежний демонстраційний сервіс. Не є державним КЕП. Актуальний статус перевіряється онлайн. QR-код не підтверджує незмінність паперової копії.';d.body.append(note);
  const print=d.createElement('button');print.textContent='Друкувати / зберегти PDF';print.disabled=true;d.body.append(print);print.onclick=()=>win.print();
  if(img.complete && img.naturalWidth)print.disabled=false;else img.addEventListener('load',()=>{print.disabled=false;},{once:true});
}

function inboxJoinCard(row) {
  const card = document.createElement("div");
  card.className = "list-item";
  const statuses = {pending: "Очікує підписання", signed: "Підписано", cancelled: "Скасовано"};
  inboxText(card, "b", "Приєднання школи до ОСУО");
  inboxText(card, "p", "Школа: " + String(row.school_name || "—"));
  inboxText(card, "p", "Статус: " + (statuses[row.status] || "Невідомий"));
  inboxText(card, "p", "Отримано: " + String(row.created_at || "—"), "muted");
  if (row.registration_number) inboxText(card, "p", "Номер підпису: " + String(row.registration_number));
  if (row.status !== "pending") return card;

  const result = inboxText(card, "p", "Підтвердіть приєднання школи.", "muted");
  result.setAttribute("role", "status");
  const sign = inboxText(card, "button", "Підписати приєднання", "btn");
  sign.type = "button";
  let busy = false;
  const session = token;
  sign.addEventListener("click", async () => {
    if (busy || token !== session || !ready() || !card.isConnected) return;
    if (!confirm("Підтвердити приєднання школи «" + String(row.school_name || "") + "» до ОСУО?")) return;
    busy = true;
    sign.disabled = true;
    result.className = "muted";
    result.textContent = "Перевіряємо ключ і запит…";
    try {
      const data = await api("/api/my/join-requests/" + encodeURIComponent(row.id) + "/signing-data");
      if (token !== session || !card.isConnected) return;
      const payload = data?.payload;
      const expected = {
        purpose: "MCO_OSUO_SCHOOL_JOIN_V1",
        request_id: row.id,
        external_request_id: row.external_request_id,
        school_id: row.school_id,
        school_name: row.school_name,
        signer_telegram_id: String(user.telegram_id)
      };
      if (!payload || Object.keys(expected).some(k => payload[k] !== expected[k]) ||
          typeof data.canonical !== "string" ||
          canonicalPayload(JSON.parse(data.canonical)) !== canonicalPayload(payload)) {
        throw new Error("Дані запиту змінилися. Оновіть список.");
      }
      if (!await loadLocalKey() || fingerprint !== payload.key_fingerprint) {
        throw new Error("Активний особистий ключ недоступний на цьому пристрої.");
      }
      if (token !== session || !card.isConnected) return;
      const signed = await crypto.subtle.sign(
        {name: "ECDSA", hash: "SHA-256"},
        keyPair.privateKey,
        new TextEncoder().encode(data.canonical)
      );
      const completed = await api("/api/my/join-requests/" + encodeURIComponent(row.id) + "/sign", {
        method: "POST",
        body: JSON.stringify({signature: b64(signed), fingerprint: payload.key_fingerprint})
      });
      if (token !== session) return;
      if (completed.status !== "signed" || !completed.registration_number) {
        throw new Error("Не вдалося підтвердити підпис. Оновіть список.");
      }
      alert("Приєднання підписано. Номер: " + completed.registration_number);
      await loadSignInbox();
      await refreshInboxCount();
    } catch (error) {
      if (token === session && card.isConnected) {
        result.className = "error";
        result.textContent = error.message;
      }
    } finally {
      busy = false;
      if (card.isConnected) sign.disabled = false;
    }
  });
  return card;
}

function inboxCard(row) {
  const card = document.createElement("div");
  card.className = "list-item";
  const statuses = {pending: "Очікує підписання", signed: "Підписано", cancelled: "Скасовано"};
  inboxText(card, "b", row.title);
  inboxText(card, "p", "Відправник: " + String(row.source_system || "ОСУО"));
  inboxText(card, "p", "Номер документа: " + String(row.document_number || "—"));
  inboxText(card, "p", "Статус: " + (statuses[row.status] || "Невідомий"));
  inboxText(card, "p", "Отримано: " + String(row.created_at || "—"), "muted");
  if (row.registration_number) inboxText(card, "p", "Номер підпису: " + String(row.registration_number));
  if (row.signature_status === "annulled") inboxText(card, "p", "Підпис анульовано.", "error");
  if (!row.registration_number && row.signature_id) inboxText(card, "p", "ID підпису: " + String(row.signature_id));
  const link = inboxDriveUrl(row.document_url);
  if (link) {
    const a = inboxText(card, "a", "Відкрити документ у Google Drive");
    a.href = link; a.target = "_blank"; a.rel = "noopener noreferrer";
  } else inboxText(card, "p", "Некоректне посилання на документ.", "error");
  if (row.status !== "pending") {
    if (row.status === "signed" && row.signature_id) attachRegisteredQR(card, {
      id: row.signature_id, registration_number: row.registration_number,
      status: row.signature_status, title: row.title, document_number: row.document_number,
      signed_at: row.signed_at, document_hash: row.document_hash
    });
    return card;
  }
  const hash = String(row.document_hash || "");
  inboxText(card, "p", "SHA-256 очікуваної версії:", "muted small");
  const code = inboxText(card, "code", hash); code.style.overflowWrap = "anywhere";
  const result = inboxText(card, "p", "Відкрийте документ у Drive та перевірте його версію.", "muted"); result.setAttribute("role", "status");
  let selection = 0;
  let verified = false;
  let busy = false;
  const session = token;
  const check = inboxText(card, "button", "Перевірити версію PDF", "btn"); check.type = "button";
  const sign = inboxText(card, "button", "Підписати", "btn");
  sign.type = "button"; sign.disabled = true;
  inboxText(card, "p", "Перевірка SHA-256 виконується через ОСУО та Google Drive. Ознайомтеся з документом перед підписанням. Внутрішній підпис МЦО, не КЕП.", "muted small");
  let signingData = null;
  check.addEventListener("click", async () => {
    const attempt = ++selection; verified = false; sign.disabled = true; check.disabled = true;
    result.className = "muted"; result.textContent = "Перевіряємо версію через ОСУО…";
    try {
      signingData = await api("/api/my/sign-requests/"+encodeURIComponent(row.id)+"/signing-data");
      if (attempt !== selection || token !== session || !card.isConnected) return;
      if (signingData?.payload?.document_hash !== hash) throw new Error("Версія PDF не підтверджена.");
      verified = true; sign.disabled = false; result.className = "success"; result.textContent = "SHA-256 підтверджено через Google Drive. Перед підписанням сервер перевірить версію ще раз.";
    } catch(error){if(token===session&&card.isConnected){result.className="error";result.textContent=error.message;}}
    finally {check.disabled = false;}
  });
  sign.addEventListener("click", async () => {
    if (!verified || busy || token !== session || !ready() || !card.isConnected) return;
    if (!confirm("Підписати перевірену версію документа «" + row.title + "»? Це внутрішній підпис МЦО, не КЕП.")) return;
    busy = true; sign.disabled = true; check.disabled = true;
    const attempt = selection;
    const stillCurrent = () => token === session && attempt === selection && verified && card.isConnected && $("inbox")?.classList.contains("active");
    const path = "/api/my/sign-requests/" + encodeURIComponent(row.id);
    result.className = "muted"; result.textContent = "Перевіряємо ключ і запит…";
    try {
      const data = signingData;
      if (!stillCurrent()) throw new Error("Сеанс або вибір змінився.");
      const payload = data.payload;
      const expected = {
        purpose: "MCO_OSUO_SIGN_REQUEST_V1", source_system: "OSUO", request_id: row.id,
        external_document_id: row.external_document_id, document_number: row.document_number,
        title: row.title, document_url: row.document_url, document_hash: hash,
        signer_telegram_id: String(user.telegram_id)
      };
      if (!payload || Object.keys(expected).some(k => payload[k] !== expected[k]) ||
          typeof data.canonical !== "string" || canonicalPayload(JSON.parse(data.canonical)) !== canonicalPayload(payload)) {
        throw new Error("Дані запиту змінилися. Оновіть список.");
      }
      if (!await loadLocalKey() || fingerprint !== payload.key_fingerprint) throw new Error("Активний особистий ключ недоступний на цьому пристрої.");
      if (!stillCurrent()) throw new Error("Сеанс або вибір змінився.");
      const privateKey = keyPair.privateKey;
      const signed = await crypto.subtle.sign({name: "ECDSA", hash: "SHA-256"}, privateKey, new TextEncoder().encode(data.canonical));
      if (!stillCurrent()) throw new Error("Сеанс або вибір змінився.");
      const completed = await api(path + "/sign", {method: "POST", body: JSON.stringify({signature: b64(signed), fingerprint: payload.key_fingerprint})});
      if (token !== session) return;
      if (completed.request_status !== "signed" || !completed.registration_number) throw new Error("Невідома відповідь сервера. Оновіть список.");
      verified = false;
      alert("Запит підписано. Номер: " + completed.registration_number);
      await loadSignInbox();
      await refreshInboxCount();
    } catch (error) {
      if (token === session && card.isConnected) { result.className = "error"; result.textContent = error.message; }
    } finally {
      busy = false; check.disabled = false; verified = false; sign.disabled = true;
    }
  });
  return card;
}

async function loadSignInbox() {
  const list = $("inboxList");
  if (!list) return;
  const generation = ++inboxGeneration;
  const session = token;
  list.replaceChildren();
  inboxText(list, "p", "Завантаження запитів на підписання…", "muted");
  try {
    const rows = await fetchSignInbox();
    if (generation !== inboxGeneration || token !== session) return;
    list.replaceChildren();
    if (!rows.length) inboxText(list, "p", "Запитів на підписання поки немає.", "muted");
    else rows.forEach(row => list.append(inboxCard(row)));
    if (rows.length >= 100) inboxText(list, "p", "Показано до 100 останніх запитів.", "muted");
  } catch (error) {
    if (generation !== inboxGeneration || token !== session) return;
    list.replaceChildren(); inboxText(list, "p", error.message, "error");
  }
}

$("refreshInboxBtn")?.addEventListener("click", loadSignInbox);

$("resumeBtn")?.addEventListener("click", () => {
  if (restoreController) restoreController.abort();
  else if (!restoring) restoreSession();
});

const verifyFromUrl = new URLSearchParams(location.search).get("verify");

if (verifyFromUrl) {
  $("verifyId").value = verifyFromUrl;
  show("verify");
  verifyById(verifyFromUrl);
} else {
  show("login");
  restoreSession();
}

