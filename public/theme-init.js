// Apply saved theme before first paint to avoid a flash.
try {
  var s = JSON.parse(localStorage.getItem('penny-settings') || '{}').state || {};
  var t = s.theme || 'system';
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
  document.documentElement.dataset.accent = s.accent || 'ink';
} catch (e) {}
