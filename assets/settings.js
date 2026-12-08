(function () {
  "use strict";
  var IG = window.IG;
  var $ = function (id) { return document.getElementById(id); };

  var guildId = new URLSearchParams(location.search).get("guild") || "";
  var API = String(IG.cfg.apiUrl || "").replace(/\/+$/, "");
  var schema = null, channels = [], config = null, rules = [];

  var STEP_LABELS = {
    mute: "Мут, минут", warn: "Предупреждения, штук", kick: "Кик",
    ban: "Бан навсегда", tempban: "Бан на, дней"
  };
  var STEP_DEFAULT = { mute: 60, warn: 1, kick: 0, ban: 0, tempban: 3 };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;        // только textContent: ничего из данных не попадает в HTML
    return n;
  }
  function getPath(o, path) {
    return path.split(".").reduce(function (a, k) { return a == null ? a : a[k]; }, o);
  }
  function setPath(o, path, v) {
    var parts = path.split(".");
    for (var i = 0; i < parts.length - 1; i++) { o = o[parts[i]] = o[parts[i]] || {}; }
    o[parts[parts.length - 1]] = v;
  }
  function fid(path) { return "f-" + path.replace(/\./g, "-"); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  /* ---------- экраны ---------- */
  function showOnly(which) {
    $("loading").hidden = which !== "loading";
    $("fail").hidden = which !== "fail";
    $("content").hidden = which !== "content";
  }
  function fail(title, text, opts) {
    opts = opts || {};
    $("fail-title").textContent = title;
    $("fail-text").textContent = text;
    $("fail-login").hidden = !opts.login;
    $("fail-back").hidden = !opts.back;
    showOnly("fail");
  }

  /* ---------- запросы к API бота ---------- */
  function api(method, path, body) {
    var token = IG.getToken();
    if (!token) { location.replace("login.html"); return Promise.reject(new Error("redirect")); }
    var headers = { Authorization: "Bearer " + token, "ngrok-skip-browser-warning": "1" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return fetch(API + path, {
      method: method, headers: headers, cache: "no-store",
      body: body !== undefined ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error(j.error || "Ошибка " + r.status);
          e.status = r.status; e.details = j.details || [];
          throw e;
        }
        return j;
      });
    });
  }

  function explain(e) {
    if (e.message === "redirect") return;
    if (e.status === 401) {
      IG.clearToken();
      fail("Сессия закончилась", "Войдите через Discord ещё раз.", { login: true });
    } else if (e.status === 403) {
      fail("Нет доступа", e.message, { back: true });
    } else if (e.status === 404) {
      fail("Сервер не найден", e.message, { back: true });
    } else if (e.status) {
      fail("Не получилось", e.message, { back: true });
    } else {
      fail("Бот не отвечает",
        "Не удалось подключиться к боту. Проверьте, что бот запущен, а apiUrl в config.js указан верно.", { back: true });
    }
  }

  /* ---------- поля формы ---------- */
  function labelBox(f, forId) {
    var box = el("div", "field-label");
    var lab = el("label", null, f.label);
    lab.htmlFor = forId;
    box.appendChild(lab);
    if (f.help) box.appendChild(el("small", "help", f.help));
    return box;
  }

  function renderField(f) {
    var row = el("div", "field");
    var id = fid(f.path);
    var value = getPath(config, f.path);
    var control;

    if (f.type === "rules") {
      row.className = "field field-wide";
      var box = el("div", "field-label");
      box.appendChild(el("span", "field-title", f.label));
      if (f.help) box.appendChild(el("small", "help", f.help));
      row.appendChild(box);
      var wrap = el("div", "rules");
      wrap.id = "rules-wrap";
      row.appendChild(wrap);          // содержимое рисуем в render(), когда форма уже на странице
      return row;
    }

    if (f.type === "bool") {
      control = el("input", "switch");
      control.type = "checkbox";
      control.checked = !!value;
    } else if (f.type === "int") {
      control = el("input", "num");
      control.type = "number"; control.min = f.min; control.max = f.max; control.step = 1;
      control.value = value;
    } else if (f.type === "select") {
      control = el("select");
      f.options.forEach(function (o) {
        var opt = el("option", null, o[1]); opt.value = o[0];
        if (o[0] === value) opt.selected = true;
        control.appendChild(opt);
      });
    } else if (f.type === "channel") {
      control = el("select");
      var none = el("option", null, "Не задан"); none.value = "";
      control.appendChild(none);
      channels.forEach(function (c) {
        var opt = el("option", null, "# " + c.name); opt.value = c.id;
        control.appendChild(opt);
      });
      control.value = value || "";
    } else if (f.type === "rule_select") {
      control = el("select");
      control.dataset.kind = "rule";
      control.dataset.initial = value || "";
    } else if (f.type === "domains") {
      control = el("textarea");
      control.rows = 5; control.spellcheck = false;
      control.value = (value || []).join("\n");
    } else if (f.type === "text") {
      control = el("textarea");
      control.rows = 3; control.maxLength = f.max;
      control.value = value || "";
    } else {
      control = el("span", "muted", "Не поддерживается этой версией сайта");
    }
    control.id = id;
    if (f.type === "domains" || f.type === "text") row.classList.add("field-wide");
    row.appendChild(labelBox(f, id));
    row.appendChild(control);
    return row;
  }

  function readField(f) {
    if (f.type === "rules") return clone(rules);
    var c = $(fid(f.path));
    if (f.type === "bool") return c.checked;
    if (f.type === "int") { var n = parseInt(c.value, 10); return isNaN(n) ? null : n; }
    if (f.type === "domains") {
      return c.value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    return c.value;
  }

  function collect() {
    var out = {};
    schema.sections.forEach(function (sec) {
      sec.fields.forEach(function (f) { setPath(out, f.path, readField(f)); });
    });
    return out;
  }

  /* ---------- редактор пунктов правил ---------- */
  function refreshRuleSelects() {
    document.querySelectorAll("select[data-kind=rule]").forEach(function (sel) {
      var wanted = sel.value || sel.dataset.initial || "";
      sel.textContent = "";
      var none = el("option", null, "Только удалять сообщение"); none.value = "";
      sel.appendChild(none);
      rules.forEach(function (r) {
        var o = el("option", null, r.id + " " + r.name); o.value = r.id;
        sel.appendChild(o);
      });
      sel.value = rules.some(function (r) { return r.id === wanted; }) ? wanted : "";
      sel.dataset.initial = "";
    });
  }

  function labeled(text, input) {
    var l = el("label", "mini");
    l.appendChild(el("span", null, text));
    l.appendChild(input);
    return l;
  }

  function drawRules() {
    var wrap = $("rules-wrap");
    if (!wrap) return;
    var limits = schema.step_limits;
    wrap.textContent = "";
    if (!rules.length) wrap.appendChild(el("p", "muted", "Пунктов пока нет. Добавьте первый."));

    rules.forEach(function (r, i) {
      var card = el("div", "rule");
      var top = el("div", "rule-top");

      var idIn = el("input"); idIn.type = "text"; idIn.maxLength = 12; idIn.value = r.id; idIn.size = 6;
      idIn.addEventListener("input", function () { r.id = idIn.value.trim(); refreshRuleSelects(); });
      var nameIn = el("input"); nameIn.type = "text"; nameIn.maxLength = 60; nameIn.value = r.name;
      nameIn.addEventListener("input", function () { r.name = nameIn.value; refreshRuleSelects(); });
      var del = el("button", "btn btn-ghost btn-sm", "Удалить пункт"); del.type = "button";
      del.addEventListener("click", function () { rules.splice(i, 1); drawRules(); refreshRuleSelects(); markDirty(); });
      top.appendChild(labeled("Номер", idIn));
      top.appendChild(labeled("Название", nameIn));
      top.appendChild(del);
      card.appendChild(top);

      var list = el("ol", "step-list");
      r.steps.forEach(function (st, j) {
        var li = el("li", "step-row");
        li.appendChild(el("span", "step-n", "Нарушение №" + (j + 1)));
        var type = el("select");
        Object.keys(STEP_LABELS).forEach(function (k) {
          var o = el("option", null, STEP_LABELS[k]); o.value = k;
          if (k === st.type) o.selected = true;
          type.appendChild(o);
        });
        type.addEventListener("change", function () {
          st.type = type.value; st.value = STEP_DEFAULT[st.type]; drawRules(); markDirty();
        });
        li.appendChild(type);
        if (st.type !== "kick" && st.type !== "ban") {
          var val = el("input", "num"); val.type = "number"; val.step = 1;
          val.min = limits[st.type][0]; val.max = limits[st.type][1]; val.value = st.value;
          val.addEventListener("input", function () { var n = parseInt(val.value, 10); st.value = isNaN(n) ? null : n; });
          li.appendChild(val);
        }
        var rm = el("button", "btn btn-ghost btn-sm", "Убрать"); rm.type = "button";
        rm.disabled = r.steps.length <= 1;
        rm.addEventListener("click", function () { r.steps.splice(j, 1); drawRules(); markDirty(); });
        li.appendChild(rm);
        list.appendChild(li);
      });
      card.appendChild(list);

      var addStep = el("button", "btn btn-ghost btn-sm", "Добавить шаг"); addStep.type = "button";
      addStep.disabled = r.steps.length >= 6;
      addStep.addEventListener("click", function () { r.steps.push({ type: "mute", value: 60 }); drawRules(); markDirty(); });
      card.appendChild(addStep);
      wrap.appendChild(card);
    });

    var add = el("button", "btn btn-ghost", "Добавить пункт"); add.type = "button";
    add.disabled = rules.length >= 30;
    add.addEventListener("click", function () {
      var n = 1;
      while (rules.some(function (r) { return r.id === String(n); })) n += 1;
      rules.push({ id: String(n), name: "", steps: [{ type: "mute", value: 60 }] });
      drawRules(); refreshRuleSelects(); markDirty();
    });
    wrap.appendChild(add);
  }

  /* ---------- вся форма ---------- */
  function render() {
    var form = $("set-form"), nav = $("set-nav");
    form.textContent = ""; nav.textContent = "";
    schema.sections.forEach(function (sec) {
      var a = el("a", null, sec.title); a.href = "#sec-" + sec.id; nav.appendChild(a);
      var panel = el("section", "panel"); panel.id = "sec-" + sec.id;
      panel.appendChild(el("h2", null, sec.title));
      sec.fields.forEach(function (f) { panel.appendChild(renderField(f)); });
      form.appendChild(panel);
    });
    drawRules();
    refreshRuleSelects();
  }

  function setMsg(text) { $("save-msg").textContent = text || ""; }
  function showErrors(list) {
    var ul = $("save-errors");
    ul.textContent = "";
    (list || []).forEach(function (t) { ul.appendChild(el("li", null, t)); });
    ul.hidden = !list || !list.length;
  }
  function markDirty() { setMsg("Есть несохранённые изменения."); }

  function load(cfgResponse) {
    config = cfgResponse.config;
    rules = clone(config.punish_rules || []);
    render();
  }

  function busy(on) { $("save").disabled = on; $("reset").disabled = on; }

  function save() {
    showErrors(null); setMsg("Сохраняем…"); busy(true);
    api("PUT", "/api/guilds/" + guildId + "/config", collect()).then(function (j) {
      config = j.config; rules = clone(config.punish_rules || []);
      render();
      setMsg(j.changed.length ? "Сохранено. Изменено: " + j.changed.join(", ") + "." : "Сохранено. Изменений не было.");
    }).catch(function (e) {
      if (e.status === 422) { setMsg("Не сохранено, исправьте ошибки ниже."); showErrors(e.details); $("save-errors").focus && 0; }
      else if (e.status === 401 || e.status === 403 || e.status === 404) explain(e);
      else { setMsg(""); showErrors([e.status ? e.message : "Бот не отвечает. Попробуйте ещё раз."]); }
    }).then(function () { busy(false); });
  }

  var resetArmed = null;
  function resetDefaults() {
    var btn = $("reset");
    if (!resetArmed) {
      btn.textContent = "Точно сбросить?";
      resetArmed = setTimeout(function () { resetArmed = null; btn.textContent = "Сбросить к стандартным"; }, 4000);
      return;
    }
    clearTimeout(resetArmed); resetArmed = null; btn.textContent = "Сбросить к стандартным";
    showErrors(null); setMsg("Сбрасываем…"); busy(true);
    api("POST", "/api/guilds/" + guildId + "/reset").then(function (j) {
      config = j.config; rules = clone(config.punish_rules || []); render();
      setMsg("Настройки сброшены к стандартным. Канал логов сохранён.");
    }).catch(function (e) { setMsg(""); showErrors([e.message]); }).then(function () { busy(false); });
  }

  /* ---------- запуск ---------- */
  if (!/^[0-9]{1,25}$/.test(guildId)) {
    fail("Не выбран сервер", "Откройте настройки из личного кабинета: кнопка «Настроить» под нужным сервером.", { back: true });
    return;
  }
  if (!API) {
    fail("Настройка с сайта не подключена",
      "Владельцу бота нужно указать адрес API (apiUrl) в config.js и запустить бота с переменной SITE_ORIGIN.", { back: true });
    return;
  }
  if (location.protocol === "https:" && /^http:/i.test(API)) {
    fail("Адрес API без шифрования",
      "Сайт открыт по https, а apiUrl начинается с http, поэтому браузер блокирует запросы. Нужен адрес API с https.", { back: true });
    return;
  }
  if (!IG.getToken()) { location.replace("login.html"); return; }

  $("save").addEventListener("click", save);
  $("reset").addEventListener("click", resetDefaults);
  $("set-form").addEventListener("input", markDirty);
  $("set-form").addEventListener("change", markDirty);

  Promise.all([
    fetch(API + "/api/schema", { cache: "no-store", headers: { "ngrok-skip-browser-warning": "1" } }).then(function (r) { if (!r.ok) throw new Error("schema"); return r.json(); }),
    api("GET", "/api/guilds/" + guildId + "/config")
  ]).then(function (r) {
    schema = r[0]; channels = r[1].channels;
    $("guild-name").textContent = r[1].guild.name;
    document.title = "Настройки: " + r[1].guild.name + " | InsomGuard";
    load(r[1]);
    setMsg("");
    showOnly("content");
  }).catch(function (e) { explain(e.status !== undefined || e.message === "redirect" ? e : new Error("net")); });
})();
