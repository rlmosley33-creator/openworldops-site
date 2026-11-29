/* Shared mobile menu (hamburger) for every page. */
(function () {
  var burger = document.getElementById("burger"), nav = document.getElementById("site-nav");
  if (!burger || !nav) return;
  function set(open) {
    nav.classList.toggle("is-open", open);
    burger.setAttribute("aria-expanded", open ? "true" : "false");
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  burger.addEventListener("click", function () { set(burger.getAttribute("aria-expanded") !== "true"); });
  nav.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { set(false); burger.focus(); } });
  document.addEventListener("click", function (e) { if (!e.target.closest(".hud-bar")) set(false); });
  window.matchMedia("(min-width:960px)").addEventListener("change", function () { set(false); });
})();
