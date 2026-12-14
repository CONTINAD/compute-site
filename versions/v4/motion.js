// Compute v4 motion layer (web-cooker effects): Lenis, split reveals, magnetic buy, hourly snapshot countdown.
import { smooth } from '../../fx/smooth.js';
import { splitReveal } from '../../fx/split-reveal.js';
import { magnetic } from '../../fx/magnetic.js';
const { ScrollTrigger } = window;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  smooth();
  await document.fonts.ready;
  splitReveal('[data-split]');
  magnetic('[data-magnetic]');
}
const snap = document.querySelector('[data-snap]');
const tick = () => { const d = new Date(), s = 3600 - (d.getMinutes() * 60 + d.getSeconds()); snap.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
tick(); setInterval(tick, 1000);
addEventListener('load', () => ScrollTrigger.refresh());
