// Makes saving the site's photos harder: no right-click menu, no dragging and no
// long-press "Save image" on images. Screenshots cannot be prevented by any website.
(function () {
  function onImage(event) {
    return event.target && event.target.closest && event.target.closest('img, picture, .win');
  }
  document.addEventListener('contextmenu', function (event) { if (onImage(event)) event.preventDefault(); });
  document.addEventListener('dragstart', function (event) { if (onImage(event)) event.preventDefault(); });
})();
