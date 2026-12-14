// 14 GRAIN: an animated film-grain layer. 8 pre-rendered noise frames cycled at 12fps = near-zero cost.
export function grain({ opacity = 0.08, blend = 'overlay', size = 160 } = {}) {
  const frames = [];
  for (let f = 0; f < 8; f++) {
    const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'), d = x.createImageData(size, size);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0); frames.push(c.toDataURL());
  }
  const el = document.createElement('div');
  Object.assign(el.style, { position: 'fixed', inset: '-50%', width: '200%', height: '200%', pointerEvents: 'none', zIndex: 9998, opacity, mixBlendMode: blend, backgroundSize: size + 'px' });
  document.body.appendChild(el);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.style.backgroundImage = `url(${frames[0]})`; return el; }
  let k = 0; setInterval(() => { el.style.backgroundImage = `url(${frames[k++ % 8]})`; }, 83);
  return el;
}
