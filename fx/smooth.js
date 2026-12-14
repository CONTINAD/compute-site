// 01 SMOOTH SCROLL: Lenis driven by GSAP's ticker so ScrollTrigger and Lenis share one clock.
// Needs: gsap.min.js, ScrollTrigger.min.js, lenis.min.js (globals). Usage: const lenis = smooth();
export function smooth({ lerp = 0.1, wheelMultiplier = 1 } = {}) {
  const { gsap, ScrollTrigger, Lenis } = window;
  gsap.registerPlugin(ScrollTrigger);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const lenis = new Lenis({ lerp, wheelMultiplier, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  // anchor links glide instead of jumping
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'); if (!a || a.getAttribute('href').length < 2) return;
    const t = document.querySelector(a.getAttribute('href')); if (!t) return;
    e.preventDefault(); lenis.scrollTo(t, { offset: -64, duration: 1.4 });
  });
  window.__lenis = lenis;
  return lenis;
}
