// Request a private consultation: Interior / Exterior level dropdowns and the sent state.
// Sending the request by email is added in a later step (form email + spam protection).
(function () {
  var form = document.querySelector('form[data-act="submit"]');
  if (!form) return;
  var ACTIVE = '#6E1A2A', INK = '#2A1E20', LINE = 'rgba(42,30,32,.25)';

  function group(key) {
    var toggle = form.querySelector('[data-act="' + key + '.toggle"]');
    var list = document.getElementById('dd-' + key);
    var items = list ? list.querySelectorAll('[data-act="lv.pick"]') : [];
    var summary = toggle.lastElementChild.firstElementChild;
    var label = toggle.firstElementChild;
    var chevron = toggle.querySelector('svg');
    var field = document.createElement('input');
    field.type = 'hidden'; field.name = key === 'int' ? 'interior' : 'exterior';
    form.appendChild(field);

    function chosen() {
      var out = [];
      for (var i = 0; i < items.length; i++) if (items[i].getAttribute('aria-checked') === 'true') out.push(items[i].getAttribute('data-code'));
      return out;
    }
    function paint() {
      var open = toggle.getAttribute('aria-expanded') === 'true';
      var picked = chosen(), n = picked.length;
      list.hidden = !open;
      chevron.style.transform = 'rotate(' + (open ? '180deg' : '0deg') + ')';
      toggle.style.borderBottomColor = open || n ? ACTIVE : LINE;
      label.style.color = n ? ACTIVE : INK;
      summary.textContent = n === 0 ? 'Select levels' : (n === 1 ? picked[0] + ' selected' : n + ' levels selected');
      field.value = picked.join(', ');
      for (var i = 0; i < items.length; i++) {
        var on = items[i].getAttribute('aria-checked') === 'true';
        items[i].firstElementChild.style.background = on ? ACTIVE : 'transparent';
        items[i].lastElementChild.firstElementChild.style.color = on ? ACTIVE : INK;
      }
    }
    toggle.addEventListener('click', function () {
      toggle.setAttribute('aria-expanded', toggle.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
      paint();
    });
    for (var i = 0; i < items.length; i++) items[i].addEventListener('click', function () {
      this.setAttribute('aria-checked', this.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
      paint();
    });
    paint();
  }
  group('int');
  group('ext');
  // Interior starts open and Exterior closed, as on the design.
  form.querySelector('[data-act="ext.toggle"]').click();

  function show(key) {
    var parts = document.querySelectorAll('[data-state]');
    for (var i = 0; i < parts.length; i++) parts[i].hidden = parts[i].getAttribute('data-state') !== key;
    window.scrollTo(0, 0);
  }
  // The consent box can only be ticked after the Privacy Policy has been opened.
  // It stays required, so the browser still asks for it before sending.
  var consent = document.getElementById('consent');
  var privacy = form.querySelector('[data-privacy-link]');
  if (consent && privacy) {
    var unlock = function () { consent.removeAttribute('data-locked'); };
    privacy.addEventListener('click', unlock);
    privacy.addEventListener('auxclick', unlock);
    consent.addEventListener('click', function (event) {
      if (consent.hasAttribute('data-locked')) { event.preventDefault(); privacy.focus(); }
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    show('sent');
  });
  // Phone: size the country menu to the country that is selected (not its widest entry),
  // so the number box gets the rest of the row and the whole number stays visible.
  var cc = document.getElementById('ph-cc');
  if (cc) {
    var ruler = document.createElement('canvas').getContext('2d');
    var fitCountry = function () {
      var st = getComputedStyle(cc), opt = cc.options[cc.selectedIndex];
      if (!opt) return;
      ruler.font = st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
      var pad = parseFloat(st.paddingLeft) + parseFloat(st.paddingRight);
      cc.style.width = Math.ceil(ruler.measureText(opt.text).width + pad + 2) + 'px';
    };
    cc.addEventListener('change', fitCountry);
    fitCountry();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitCountry);
  }

  document.addEventListener('click', function (event) {
    var back = event.target.closest('[data-set="form"]');
    if (back) { event.preventDefault(); show('form'); }
  });
})();
