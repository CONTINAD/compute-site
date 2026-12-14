// 09 STICKY STACK: cards pin one over another; the one underneath shrinks and dims.
// Usage: stack('.stack-card') — cards are siblings, each position:sticky via this function.
export function stack(sel = '.stack-card', { top = 90, gap = 18 } = {}) {
  const { gsap } = window;
  const cards = [...document.querySelectorAll(sel)];
  cards.forEach((c, i) => {
    c.style.position = 'sticky'; c.style.top = top + i * gap + 'px'; c.style.transformOrigin = '50% 0';
    const next = cards[i + 1]; if (!next) return;
    gsap.fromTo(c, { scale: 1, filter: 'brightness(1)' }, { scale: 1 - (cards.length - i) * 0.03, filter: 'brightness(.72)', ease: 'none',
      scrollTrigger: { trigger: next, start: 'top 70%', end: `top ${top + (i + 1) * gap}px`, scrub: true } });
  });
}
