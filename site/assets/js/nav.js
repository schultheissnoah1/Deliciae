// Mobile menu: opens the full-screen menu from the header button.
(function () {
  var menu = document.getElementById('mobile-menu');
  var open = document.querySelector('.nav-open');
  if (!menu || !open) return;
  var close = menu.querySelector('.nav-close');
  function set(isOpen) {
    menu.hidden = !isOpen;
    open.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    document.documentElement.style.overflow = isOpen ? 'hidden' : '';
    (isOpen ? close : open).focus();
  }
  open.addEventListener('click', function () { set(true); });
  close.addEventListener('click', function () { set(false); });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && !menu.hidden) set(false); });
  // Close if the window grows back to desktop width.
  window.matchMedia('(min-width: 1101px)').addEventListener('change', function (m) { if (m.matches && !menu.hidden) set(false); });
})();
