// 05 MAGNETIC: element leans toward the cursor, its label leans further (two layers = depth).
// Usage: magnetic('[data-magnetic]')  · put the label in a child .mg-in
export function magnetic(sel = '[data-magnetic]', { strength = 0.35, inner = 0.2 } = {}) {
  if (matchMedia('(hover: none)').matches) return;
  const { gsap } = window;
  document.querySelectorAll(sel).forEach(el => {
    const kid = el.querySelector('.mg-in');
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'elastic.out(1,0.4)' }), yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'elastic.out(1,0.4)' });
    const kx = kid && gsap.quickTo(kid, 'x', { duration: 0.6, ease: 'power3.out' }), ky = kid && gsap.quickTo(kid, 'y', { duration: 0.6, ease: 'power3.out' });
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      xTo(dx * strength); yTo(dy * strength); if (kid) { kx(dx * inner); ky(dy * inner); }
    });
    el.addEventListener('pointerleave', () => { xTo(0); yTo(0); if (kid) { kx(0); ky(0); } });
  });
}
