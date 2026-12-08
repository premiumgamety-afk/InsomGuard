/* Общие помощники: вход через Discord (implicit grant), состояние шапки, список серверов бота. */
(function () {
  "use strict";

  var cfg = window.INSOMGUARD || {};
  var API = "https://discord.com/api/v10";
  var KEY = { token: "ig_token", exp: "ig_exp", state: "ig_state" };

  function baseUrl() {
    return location.origin + location.pathname.replace(/[^\/]*$/, "");
  }
  function redirectUri() {
    return baseUrl() + "dashboard.html";
  }

  function clearToken() {
    sessionStorage.removeItem(KEY.token);
    sessionStorage.removeItem(KEY.exp);
  }
  function setToken(token, expiresIn) {
    sessionStorage.setItem(KEY.token, token);
    sessionStorage.setItem(KEY.exp, String(Date.now() + expiresIn * 1000));
  }
  function getToken() {
    var t = sessionStorage.getItem(KEY.token);
    var e = Number(sessionStorage.getItem(KEY.exp) || 0);
    if (t && Date.now() < e - 60000) return t;
    clearToken();
    return null;
  }

  function randomState() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }

  /* silent=true: Discord не показывает окно, если доступ уже выдавали (так обновляется список серверов) */
  function startLogin(silent) {
    if (!cfg.clientId) return false;
    var state = randomState();
    sessionStorage.setItem(KEY.state, state);
    var p = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: "token",
      redirect_uri: redirectUri(),
      scope: "identify guilds",
      state: state
    });
    if (silent) p.set("prompt", "none");
    location.href = "https://discord.com/oauth2/authorize?" + p.toString();
    return true;
  }

  /* Ссылка добавления бота: сервер выбран заранее и менять его нельзя */
  function inviteUrl(guildId) {
    var p = new URLSearchParams({
      client_id: cfg.clientId,
      scope: "bot applications.commands",
      permissions: String(cfg.botPermissions || "8"),
      guild_id: guildId,
      disable_guild_select: "true"
    });
    return "https://discord.com/oauth2/authorize?" + p.toString();
  }

  /* Список серверов, где есть бот: файл bot-guilds.json обновляет GitHub Actions */
  function fetchBotGuilds() {
    return fetch("bot-guilds.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && Array.isArray(j.guilds) && j.updated ? j : null; })
      .catch(function () { return null; });
  }

  /* Серверы, где есть бот и где у пользователя есть право управлять: спрашиваем у самого бота, это мгновенно */
  function fetchApiGuilds(token) {
    if (!cfg.apiUrl) return Promise.resolve({ ok: false, reason: "no-api" });
    var base = String(cfg.apiUrl).replace(/\/+$/, "");
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 7000);
    return fetch(base + "/api/guilds", { headers: { Authorization: "Bearer " + token, "ngrok-skip-browser-warning": "1" }, cache: "no-store", signal: ctl.signal })
      .then(function (r) {
        clearTimeout(timer);
        if (!r.ok) return { ok: false, reason: "http-" + r.status };
        return r.json().then(function (j) {
          return { ok: true, ids: (j.guilds || []).map(function (g) { return String(g.id); }) };
        });
      })
      .catch(function () { clearTimeout(timer); return { ok: false, reason: "net" }; });
  }

  window.IG = {
    cfg: cfg, API: API, KEY: KEY,
    redirectUri: redirectUri, getToken: getToken, setToken: setToken, clearToken: clearToken,
    startLogin: startLogin, inviteUrl: inviteUrl, fetchBotGuilds: fetchBotGuilds, fetchApiGuilds: fetchApiGuilds
  };

  /* ---------- шапка: вошёл или нет ---------- */
  function refreshNav() {
    var on = !!getToken();
    document.querySelectorAll("[data-auth-only]").forEach(function (el) { el.hidden = !on; });
    document.querySelectorAll("[data-guest-only]").forEach(function (el) { el.hidden = on; });
  }
  window.IG.refreshNav = refreshNav;
  refreshNav();
  var logged = !!getToken();
  document.querySelectorAll("[data-logout]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      clearToken();
      location.href = "index.html";
    });
  });

  /* ---------- главная: счётчик серверов ---------- */
  var count = document.getElementById("bot-count");
  if (count) {
    fetchBotGuilds().then(function (j) {
      if (j) {
        count.textContent = "Сейчас бот охраняет серверов: " + j.guilds.length + ".";
        count.hidden = false;
      }
    });
  }
  var cta = document.getElementById("hero-cta");
  if (cta && logged) {
    cta.textContent = "Личный кабинет";
    cta.setAttribute("href", "dashboard.html");
  }
})();
