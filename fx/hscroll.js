// 08 PINNED HORIZONTAL: vertical scroll drives a horizontal strip. Children can parallax via containerAnimation.
// Usage: hscroll(section) where section > .hs-track holds the panels. Falls back to vertical under 800px.
export function hscroll(section, { minWidth = 800 } = {}) {
  const { gsap, ScrollTrigger } = window;
  const track = section.querySelector('.hs-track');
  const mm = gsap.matchMedia();
  let tween;
  mm.add(`(min-width:${minWidth}px)`, () => {
    tween = gsap.to(track, { x: () => -(track.scrollWidth - innerWidth), ease: 'none',
      scrollTrigger: { trigger: section, pin: true, scrub: 1, end: () => '+=' + (track.scrollWidth - innerWidth), invalidateOnRefresh: true } });
    section.querySelectorAll('[data-hs-speed]').forEach(e => gsap.fromTo(e, { xPercent: 0 }, { xPercent: +e.dataset.hsSpeed * 100, ease: 'none',
      scrollTrigger: { trigger: e, containerAnimation: tween, start: 'left right', end: 'right left', scrub: true } }));
  });
  return () => tween;
}
