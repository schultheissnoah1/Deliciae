// Switches between the page states drawn in the design (tabs and filters).
// Each state's version of a section carries data-state; buttons carry data-set.
(function () {
  var sections = document.querySelectorAll('[data-state]');
  if (!sections.length) return;
  function show(key) {
    for (var i = 0; i < sections.length; i++) sections[i].hidden = sections[i].getAttribute('data-state') !== key;
  }
  // ?tab=<state> opens a page on that state (e.g. /legal/?tab=privacy).
  var tab = new URLSearchParams(window.location.search).get('tab');
  // Compare values directly (not via a selector) so an odd ?tab= value can't break the page.
  if (tab) for (var j = 0; j < sections.length; j++) if (sections[j].getAttribute('data-state') === tab) { show(tab); break; }
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-set]');
    if (!button) return;
    event.preventDefault();
    var key = button.getAttribute('data-set');
    show(key);
    var next = document.querySelector('[data-state="' + key + '"] [data-set="' + key + '"]');
    if (next) next.focus();
  });
})();
