// 02 SPLIT REVEAL: lines rise out of a mask as they enter. One easing, short stagger.
// Usage: splitReveal('[data-split]')  · attribute value "chars" for a char stagger on big display type.
export function splitReveal(sel = '[data-split]', { start = 'top 85%' } = {}) {
  const { gsap, SplitText, ScrollTrigger } = window;
  gsap.registerPlugin(SplitText, ScrollTrigger);
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll(sel).forEach(el => {
    const chars = el.dataset.split === 'chars';
    document.fonts.ready.then(() => {
      const s = SplitText.create(el, { type: chars ? 'lines,chars' : 'lines', mask: 'lines', autoSplit: true,
        onSplit(self) {
          if (RM) return;
          return gsap.from(chars ? self.chars : self.lines, {
            yPercent: 110, rotate: chars ? 4 : 0, duration: chars ? 1 : 1.1, ease: 'expo.out',
            stagger: chars ? 0.018 : 0.08,
            scrollTrigger: { trigger: el, start, once: true },
          });
        } });
    });
  });
}
