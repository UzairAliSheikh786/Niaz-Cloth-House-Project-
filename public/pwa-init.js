(function () {
  var fontsLink = document.getElementById('google-fonts-stylesheet');
  if (fontsLink) {
    if (fontsLink.sheet) {
      fontsLink.media = 'all';
    } else {
      fontsLink.addEventListener('load', function () {
        fontsLink.media = 'all';
      });
    }
  }

  window.__nchDeferredInstallPrompt = null;
  window.__nchAppInstalled = false;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.__nchDeferredInstallPrompt = e;
    window.dispatchEvent(new CustomEvent('nch:install-prompt-ready'));
  });

  window.addEventListener('appinstalled', function () {
    window.__nchDeferredInstallPrompt = null;
    window.__nchAppInstalled = true;
    window.dispatchEvent(new CustomEvent('nch:app-installed'));
  });
})();
