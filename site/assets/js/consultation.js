// Request a private consultation: Private Jets / Helicopters choice, Interior / Exterior level dropdowns and the sent state.
// Sending: the form is posted to /api/consultation (functions/api/consultation.js), which checks
// the Turnstile spam check and emails the request through Resend.
(function () {
  var form = document.querySelector('form[data-act="submit"]');
  if (!form) return;
  var ACTIVE = '#6E1A2A', INK = '#2A1E20', LINE = 'rgba(42,30,32,.25)';

  function group(key) {
    var toggle = form.querySelector('[data-act="' + key + '.toggle"]');
    var list = document.getElementById('dd-' + key);
    var all = list ? list.querySelectorAll('[data-act="lv.pick"]') : [];
    var summary = toggle.lastElementChild.firstElementChild;
    var label = toggle.firstElementChild;
    var chevron = toggle.querySelector('svg');
    var field = document.createElement('input');
    field.type = 'hidden'; field.name = key === 'int' ? 'interior' : 'exterior';
    form.appendChild(field);

    var items = all;
    function visible() {
      var out = [];
      for (var i = 0; i < all.length; i++) if (!all[i].hidden) out.push(all[i]);
      return out;
    }
    function chosen(withNames) {
      var out = [];
      for (var i = 0; i < items.length; i++) if (items[i].getAttribute('aria-checked') === 'true') {
        var code = items[i].getAttribute('data-code');
        out.push(withNames ? code + ' ' + items[i].lastElementChild.firstElementChild.textContent : code);
      }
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
      field.value = chosen(true).join(', ');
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
    for (var i = 0; i < all.length; i++) all[i].addEventListener('click', function () {
      this.setAttribute('aria-checked', this.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
      paint();
    });
    // Show only the levels for the chosen aircraft; switching clears the other aircraft's picks.
    function setAircraft(kind) {
      for (var i = 0; i < all.length; i++) {
        var mine = all[i].getAttribute('data-aircraft') === kind;
        all[i].hidden = !mine;
        if (!mine) all[i].setAttribute('aria-checked', 'false');
      }
      items = visible();
      paint();
    }
    paint();
    return { setAircraft: setAircraft, reset: function () { for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-checked', 'false'); paint(); } };
  }
  var groups = [group('int'), group('ext')];

  // Private Jets / Helicopters: which set of levels the dropdowns show. Both dropdowns start closed.
  var aircraftField = document.createElement('input');
  aircraftField.type = 'hidden'; aircraftField.name = 'aircraft';
  form.appendChild(aircraftField);
  var picks = form.querySelectorAll('[data-aircraft-pick]');
  function chooseAircraft(kind) {
    for (var i = 0; i < picks.length; i++) {
      var on = picks[i].getAttribute('data-aircraft-pick') === kind;
      picks[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      picks[i].style.fontWeight = on ? '400' : '300';
      picks[i].style.opacity = on ? '1' : '.55';
      picks[i].style.borderBottomColor = on ? '#6E1A2A' : 'transparent';
    }
    aircraftField.value = kind === 'he' ? 'Helicopter' : 'Private jet';
    for (var g = 0; g < groups.length; g++) groups[g].setAircraft(kind);
  }
  for (var p = 0; p < picks.length; p++) picks[p].addEventListener('click', function () { chooseAircraft(this.getAttribute('data-aircraft-pick')); });
  var startKind = /[?&]aircraft=he\b/.test(location.search) ? 'he' : 'pj';
  chooseAircraft(startKind);

  function show(key) {
    var parts = document.querySelectorAll('[data-state]');
    for (var i = 0; i < parts.length; i++) parts[i].hidden = parts[i].getAttribute('data-state') !== key;
    // On phones the burgundy panel sits above the message, so going to the top of the
    // page would hide the "Thank you." Scroll to the message itself when it is lower down.
    var note = key === 'sent' && document.querySelector('[data-state="sent"] [role="status"]');
    var top = note ? note.getBoundingClientRect().top + window.pageYOffset : 0;
    window.scrollTo(0, top > window.innerHeight / 2 ? top - 24 : 0);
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
        for (var g = 0; g < groups.length; g++) groups[g].reset();
        chooseAircraft(startKind);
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
