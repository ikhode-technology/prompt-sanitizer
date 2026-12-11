// Apply the saved theme before first paint (default: light). External file so the CSP can forbid inline scripts.
try { document.documentElement.dataset.theme = JSON.parse(localStorage.getItem("ps.theme.v2")) || "light"; }
catch { document.documentElement.dataset.theme = "light"; }
