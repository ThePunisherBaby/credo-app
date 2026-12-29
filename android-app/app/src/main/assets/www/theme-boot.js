(function () {
  try {
    var savedScheme = localStorage.getItem('credo-color-scheme');
    var metaScheme = document.querySelector('meta[name="color-scheme"]');
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    var osDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var isDark = savedScheme === 'dark' ? true : savedScheme === 'light' ? false : osDark;
    if (savedScheme === 'dark' || savedScheme === 'light') {
      if (metaScheme) metaScheme.content = savedScheme;
      document.documentElement.style.colorScheme = savedScheme;
      document.documentElement.dataset.theme = savedScheme;
    } else {
      document.documentElement.style.colorScheme = 'light dark';
    }
    if (metaTheme) metaTheme.content = isDark ? '#0C0C0C' : '#FFFFFF';
    if (window.CredoNative && window.CredoNative.setSystemTheme) {
      window.CredoNative.setSystemTheme(isDark);
    }
  } catch (e) {}
})();
