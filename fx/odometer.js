// 10 ODOMETER: each digit is a vertical strip of 0-9 that rolls to its value. Tabular numerals required.
// Usage: const o = odometer(el); o.set(12840.5, {decimals:1, prefix:'$'})
export function odometer(el, { duration = 1.2 } = {}) {
  const { gsap } = window;
  el.style.display = 'inline-flex'; el.style.fontVariantNumeric = 'tabular-nums';
  let cols = [];
  function build(str) {
    el.innerHTML = ''; cols = [];
    for (const ch of str) {
      if (/\d/.test(ch)) {
        const w = document.createElement('span'); Object.assign(w.style, { display: 'inline-block', height: '1em', overflow: 'hidden', lineHeight: 1, position: 'relative' });
        const s = document.createElement('span'); Object.assign(s.style, { display: 'flex', flexDirection: 'column' });
        s.innerHTML = '0123456789'.split('').map(d => `<span style="height:1em;line-height:1">${d}</span>`).join('');
        w.appendChild(s); el.appendChild(w); cols.push(s);
      } else { const t = document.createElement('span'); t.textContent = ch; t.style.lineHeight = 1; el.appendChild(t); cols.push(null); }
    }
  }
  let last = '';
  return {
    set(n, { decimals = 0, prefix = '', suffix = '' } = {}) {
      const str = prefix + n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
      if (str.length !== last.length || str.replace(/\d/g, '') !== last.replace(/\d/g, '')) build(str);
      [...str].forEach((ch, i) => { if (cols[i]) gsap.to(cols[i], { yPercent: -10 * +ch, duration, ease: 'expo.out', delay: (str.length - i) * 0.02 }); });
      last = str;
    }
  };
}
