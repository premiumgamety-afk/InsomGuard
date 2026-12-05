(function () {
  "use strict";
  var IG = window.IG;
  var btn = document.getElementById("discord-login");
  var warn = document.getElementById("setup-warning");
  var uri = document.getElementById("redirect-uri");

  if (uri) uri.textContent = IG.redirectUri();

  if (!IG.cfg.clientId) {
    btn.setAttribute("aria-disabled", "true");
    btn.classList.add("is-disabled");
    warn.hidden = false;
  }
  if (IG.getToken()) {
    location.replace("dashboard.html");
    return;
  }
  btn.addEventListener("click", function () {
    if (btn.getAttribute("aria-disabled") === "true") return;
    IG.startLogin(false);
  });
})();
