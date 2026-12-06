(function () {
  "use strict";
  var IG = window.IG;
  var $ = function (id) { return document.getElementById(id); };

  var loading = $("loading");
  var failBox = $("fail");
  var content = $("content");

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // только textContent: названия серверов не попадают в HTML
    return n;
  }
  function initials(name) {
    var w = String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 3);
    return (w.map(function (x) { return Array.from(x)[0]; }).join("") || "?").toUpperCase();
  }
  var isId = function (s) { return /^[0-9]+$/.test(String(s)); };
  var isHash = function (s) { return /^[A-Za-z0-9_]+$/.test(String(s)); };

  function fail(title, text, withLogin) {
    loading.hidden = true;
    content.hidden = true;
    $("fail-title").textContent = title;
    $("fail-text").textContent = text;
    $("fail-login").hidden = !withLogin;
    failBox.hidden = false;
  }

  /* ---------- 1. возврат из Discord: токен приходит во фрагменте адреса ---------- */
  function consumeRedirect() {
    var hash = location.hash.replace(/^#/, "");
    var query = new URLSearchParams(location.search);

    if (hash.indexOf("access_token=") !== -1) {
      var p = new URLSearchParams(hash);
      var expected = sessionStorage.getItem(IG.KEY.state);
      sessionStorage.removeItem(IG.KEY.state);
      history.replaceState(null, "", location.pathname);        // убираем токен из адресной строки
      if (!expected || p.get("state") !== expected) {
        return { title: "Не удалось подтвердить вход", text: "Запрос не прошёл проверку. Нажмите «Войти через Discord» ещё раз." };
      }
      IG.setToken(p.get("access_token"), Number(p.get("expires_in")) || 3600);
      IG.refreshNav();                                           // шапка сразу показывает «Личный кабинет»
      return null;
    }

    var err = query.get("error");
    if (err) {
      history.replaceState(null, "", location.pathname);
      sessionStorage.removeItem(IG.KEY.state);
      if (err === "access_denied") {
        return { title: "Вход отменён", text: "Вы отказались выдавать доступ. Без него сайт не увидит ваши серверы." };
      }
      if (/required$/.test(err)) {
        return { title: "Нужно подтвердить доступ", text: "Discord просит снова подтвердить доступ. Войдите ещё раз." };
      }
      return { title: "Discord вернул ошибку", text: "Код ошибки: " + err.slice(0, 60) + "." };
    }
    return null;
  }

  /* ---------- 2. запросы к Discord ---------- */
  function api(path, token) {
    return fetch(IG.API + path, { headers: { Authorization: "Bearer " + token } }).then(function (r) {
      if (r.status === 401) { var e = new Error("auth"); e.code = 401; throw e; }
      if (r.status === 429) { var e2 = new Error("rate"); e2.code = 429; throw e2; }
      if (!r.ok) { var e3 = new Error("http"); e3.code = r.status; throw e3; }
      return r.json();
    });
  }

  function normalize(raw) {
    return raw.map(function (g) {
      var perms = 0n;
      try { perms = BigInt(g.permissions || "0"); } catch (e) { /* пусто */ }
      var owner = !!g.owner;
      return {
        id: String(g.id), name: String(g.name || ""), icon: g.icon || null, owner: owner,
        // ADMINISTRATOR (0x8) или MANAGE_GUILD (0x20): без них Discord не даст добавить бота
        canManage: owner || (perms & 0x8n) !== 0n || (perms & 0x20n) !== 0n
      };
    }).filter(function (g) { return isId(g.id); })
      .sort(function (a, b) {
        if (a.canManage !== b.canManage) return a.canManage ? -1 : 1;
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "ru");
      });
  }

  /* ---------- 3. отрисовка ---------- */
  function renderUser(me) {
    var box = $("dc-ava");
    box.textContent = "";
    if (isId(me.id) && me.avatar && isHash(me.avatar)) {
      var img = el("img", "dc-ava");
      img.src = "https://cdn.discordapp.com/avatars/" + me.id + "/" + me.avatar + ".png?size=64";
      img.alt = ""; img.width = 40; img.height = 40;
      box.replaceWith(img);
      img.id = "dc-ava";
    } else {
      box.className = "dc-ava dc-ava-empty";
      box.textContent = initials(me.global_name || me.username);
    }
    $("dc-name").textContent = me.global_name || me.username || "Discord";
    $("hello").textContent = me.global_name || me.username || "";
  }

  function renderGuilds(guilds, botSet) {
    var grid = $("srv-grid");
    grid.textContent = "";
    var known = botSet !== null;

    guilds.forEach(function (g) {
      g.hasBot = known ? botSet.has(g.id) : false;
      var statusKnown = known && (g.hasBot || g.canManage || botSet.full);   // у чужих серверов статус известен не всегда
      var card = el("article", "srv");
      card.dataset.name = g.name.toLowerCase();
      card.dataset.bot = g.hasBot ? "1" : "0";

      var head = el("div", "srv-head");
      if (g.icon && isHash(g.icon)) {
        var icon = el("img", "srv-icon");
        icon.src = "https://cdn.discordapp.com/icons/" + g.id + "/" + g.icon + ".png?size=128";
        icon.alt = ""; icon.width = 52; icon.height = 52; icon.loading = "lazy";
        head.appendChild(icon);
      } else {
        head.appendChild(el("span", "srv-icon srv-icon-empty", initials(g.name)));
      }
      var title = el("div", "srv-title");
      title.appendChild(el("h3", null, g.name));
      title.appendChild(el("p", "small muted",
        g.owner ? "Вы владелец" : g.canManage ? "Вы управляете сервером" : "Нет права «Управление сервером»"));
      head.appendChild(title);
      card.appendChild(head);

      if (g.hasBot) {
        card.appendChild(el("p", "chip chip-ok", "Бот уже на сервере"));
        if (g.canManage && IG.cfg.apiUrl) {
          var set = el("a", "btn btn-block", "Настроить бота");
          set.href = "settings.html?guild=" + encodeURIComponent(g.id);   // пороги, правила и наказания этого сервера
          card.appendChild(set);
        } else {
          var done = el("span", "btn btn-block is-disabled", "Бот добавлен");
          done.setAttribute("aria-disabled", "true");
          card.appendChild(done);
        }
      } else {
        if (statusKnown) card.appendChild(el("p", "chip", "Бота ещё нет"));
        if (g.canManage && IG.cfg.clientId) {
          var add = el("a", "btn btn-block", "Добавить бота");
          add.href = IG.inviteUrl(g.id);          // Discord откроется сразу на этом сервере
          card.appendChild(add);
        } else {
          var off = el("span", "btn btn-block is-disabled", "Добавить бота");
          off.setAttribute("aria-disabled", "true");
          card.appendChild(off);
          card.appendChild(el("p", "hint", g.canManage
            ? "Не указан Application ID в config.js."
            : "Попросите владельца добавить бота или выдать вам право «Управление сервером»."));
        }
      }
      grid.appendChild(card);
    });

    var nBot = guilds.filter(function (g) { return g.hasBot; }).length;
    $("cnt-all").textContent = guilds.length;
    $("cnt-bot").textContent = nBot;
    $("cnt-nobot").textContent = guilds.length - nBot;
    document.querySelectorAll("[data-filter=bot],[data-filter=nobot]").forEach(function (b) { b.hidden = !known; });
    $("bot-unknown").hidden = known;
    $("no-guilds").hidden = guilds.length > 0;
    $("toolbar").hidden = guilds.length === 0;
    bindFilters();
  }

  var bound = false;
  function bindFilters() {
    if (bound) return;
    bound = true;
    var grid = $("srv-grid"), search = $("srv-search"), empty = $("srv-empty");
    var buttons = document.querySelectorAll("[data-filter]");
    var filter = "all";
    function apply() {
      var q = search.value.trim().toLowerCase(), visible = 0;
      Array.prototype.forEach.call(grid.children, function (c) {
        var okF = filter === "all" || (filter === "bot" ? c.dataset.bot === "1" : c.dataset.bot === "0");
        var okN = !q || c.dataset.name.indexOf(q) !== -1;
        c.hidden = !(okF && okN);
        if (!c.hidden) visible += 1;
      });
      empty.hidden = visible !== 0;
    }
    buttons.forEach(function (b) {
      b.addEventListener("click", function () {
        filter = b.dataset.filter;
        buttons.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        apply();
      });
    });
    search.addEventListener("input", apply);
  }

  /* ---------- запуск ---------- */
  var problem = consumeRedirect();
  if (problem) { fail(problem.title, problem.text, true); return; }

  var token = IG.getToken();
  if (!token) { location.replace("login.html"); return; }

  $("refresh").addEventListener("click", function () {
    if (!IG.startLogin(true)) fail("Сайт не настроен", "В config.js не указан Application ID бота.", false);
  });

  var REASONS = {
    "no-api": "адрес API бота не задан (apiUrl в config.js)",
    "net": "бот по адресу API не отвечает",
    "http-401": "бот не принял вход через Discord",
    "http-403": "бот не принял вход через Discord",
    "http-429": "бот просит подождать"
  };

  Promise.all([api("/users/@me", token), api("/users/@me/guilds", token), IG.fetchBotGuilds(), IG.fetchApiGuilds(token)])
    .then(function (r) {
      var json = r[2], viaApi = r[3];
      var ids = new Set();
      if (json) json.guilds.forEach(function (x) { ids.add(String(x)); });
      if (viaApi.ok) viaApi.ids.forEach(function (x) { ids.add(x); });
      var known = !!json || viaApi.ok;
      var botSet = known ? ids : null;
      if (botSet) botSet.full = !!json;      // bot-guilds.json покрывает все серверы, API только те, где вы управляете

      var source;
      if (viaApi.ok) {
        source = "Серверы бота получены у самого бота." + (json ? "" : " Для чужих серверов (где у вас нет прав) статус бота не показывается.");
      } else if (json) {
        source = "Серверы бота взяты из файла bot-guilds.json, обновлён " + new Date(json.updated * 1000).toLocaleString("ru-RU") + "."
          + (IG.cfg.apiUrl ? " Бот по адресу API не ответил (" + (REASONS[viaApi.reason] || viaApi.reason) + "), поэтому настройка недоступна." : "");
      } else {
        source = "Сайт пока не видит, где стоит бот: " + (REASONS[viaApi.reason] || viaApi.reason)
          + ", а файл bot-guilds.json пуст (его заполняет GitHub Actions, запустите workflow «Обновить список серверов бота»).";
      }
      $("bot-source").textContent = source;

      renderUser(r[0]);
      renderGuilds(normalize(r[1]), botSet);
      $("updated").textContent = "";
      loading.hidden = true;
      content.hidden = false;
    })
    .catch(function (e) {
      if (e && e.code === 401) {
        IG.clearToken();
        fail("Сессия закончилась", "Войдите через Discord ещё раз.", true);
      } else if (e && e.code === 429) {
        fail("Discord просит подождать", "Слишком много запросов. Подождите минуту и обновите страницу.", false);
      } else {
        fail("Не получилось связаться с Discord", "Проверьте интернет и обновите страницу.", false);
      }
    });
})();
