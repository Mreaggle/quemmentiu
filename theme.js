'use strict';
// Aplica o tema antes do CSS para evitar "piscar".
let saved = null;
try { saved = localStorage.getItem('em-contexto-theme'); } catch {}
document.documentElement.dataset.theme = saved === 'dark' || saved === 'light' ? saved : 'dark';
const themeColor = document.querySelector('meta[name="theme-color"]');
if (themeColor) themeColor.setAttribute('content', document.documentElement.dataset.theme === 'dark' ? '#000000' : '#ffffff');
