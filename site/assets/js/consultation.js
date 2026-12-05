// Request a private consultation: Interior / Exterior level dropdowns and the sent state.
// Sending: the form is posted to /api/consultation (functions/api/consultation.js), which checks
// the Turnstile spam check and emails the request through Resend.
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
  var button = form.querySelector('button[type="submit"]');
  var status = document.getElementById('form-status');
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true; button.style.opacity = '.5';
    status.textContent = 'Sending…';
    fetch(form.getAttribute('action'), { method: 'POST', body: new FormData(form) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; }); })
      .then(function (result) {
        if (!result.ok) throw new Error(result.data.message || 'Your request could not be sent.');
        status.textContent = '';
        form.reset();
        show('sent');
      })
      .catch(function (error) {
        status.textContent = (error && error.message ? error.message : 'Your request could not be sent.') + ' You can also email contact@deliciae-detailing.com.';
      })
      .then(function () {
        button.disabled = false; button.style.opacity = '';
        if (window.turnstile) window.turnstile.reset();
      });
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
