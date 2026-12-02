(function () {
  try {
    var raw = localStorage.getItem('philgeps_triage_workspace_v1');
    var mode = raw ? JSON.parse(raw).theme || 'system' : 'system';
    var dark =
      mode === 'dark' ||
      (mode === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
