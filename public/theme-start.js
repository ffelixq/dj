// Runs before the page is drawn, so the chosen colours never flash.
try { document.documentElement.dataset.theme = localStorage.getItem('dj-colours') || 'neon'; } catch { document.documentElement.dataset.theme = 'neon'; }
