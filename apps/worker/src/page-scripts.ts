// Scripts the recorder runs in the page. Plain strings, not functions: tsx adds helpers to
// compiled functions that don't exist in the browser.

/**
 * The option an open page-drawn list has highlighted (what Enter would pick): the focused
 * field's aria-activedescendant, else an option marked active by the usual libraries' attributes
 * or classes, else the only option showing. Its name, or null.
 */
export const HIGHLIGHTED_OPTION = String.raw`(function () {
  function clean(t) { return (t || "").replace(/\s+/g, " ").trim(); }
  function shown(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  var active = document.activeElement;
  var el = null;
  var id = active && active.getAttribute && active.getAttribute("aria-activedescendant");
  if (id) el = document.getElementById(id);
  if (!el && active && active.getAttribute && active.getAttribute("role") === "option") el = active;
  var options = Array.prototype.filter.call(document.querySelectorAll("[role=option]"), shown);
  if (!el) {
    el = options.filter(function (o) {
      return o.matches('[data-highlighted],[data-focus],[data-focused],[data-active="true"],[data-selected="true"],[data-headlessui-state~="active"],.highlighted,.active,.focused,[class*="--is-focused"],[class*="highlight"]');
    })[0] || null;
  }
  if (!el) el = options.filter(function (o) { return o.getAttribute("aria-selected") === "true"; })[0] || null;
  if (!el && options.length === 1) el = options[0];
  if (!el) return null;
  var name = clean(el.getAttribute("aria-label") || el.innerText || el.textContent);
  return name && name.length <= 80 ? name : null;
})()`;
