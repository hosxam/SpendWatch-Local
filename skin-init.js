// Applies the saved skin before first paint so the page never flashes the wrong colours.
(function () {
  try {
    var skin = window.localStorage.getItem('spendwatch-skin');
    if (skin && /^(auto|light|dark|ocean|aurora|emerald)$/.test(skin)) {
      document.documentElement.setAttribute('data-skin', skin);
    }
  } catch (e) {
    /* storage blocked: the default skin is used */
  }
})();
