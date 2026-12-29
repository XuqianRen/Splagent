(() => {
  'use strict';
  const byId = id => document.getElementById('so-' + id);
  const figure = byId('comparison');
  const play = byId('play');
  const slider = byId('time');
  const expand = byId('expand');
  const tabs = [...byId('examples').querySelectorAll('button')];
  const method = byId('method'), zoomButton = byId('zoom');
  const titles = tabs.map(tab => tab.textContent);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const duration = Number(slider.max) / 100;

  // Coordinates use the unmarked images. Each row applies one crop to every method.
  // The two portrait views start with a 4:3 window at the indicated vertical offset.
  const scenes = [
    { name: 'dining',     w: 960, h: 720, top: 0,   x: 529, y: 68,  width: 280 },
    { name: 'desk',       w: 640, h: 480, top: 0,   x: 320, y: 14,  width: 320 },
    { name: 'stationery', w: 640, h: 480, top: 0,   x: 138, y: 172, width: 364 },
    { name: 'shelf',      w: 540, h: 720, top: 0,   x: 288, y: 235, width: 164 },
    { name: 'console',    w: 540, h: 720, top: 192, x: 157, y: 367, width: 258 }
  ];
  for (const scene of scenes) {
    scene.row = figure.querySelector('[data-scene="' + scene.name + '"]');
    scene.row.style.setProperty('--offset', -100 * scene.top / (scene.w * .75) + '%');
  }

  const pct = n => (n * 100).toFixed(5) + '%';
  function ease(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  const interval = duration / scenes.length;
  let previousZoom, previousAlpha, active = -1;
  function paint(elapsed) {
    const index = Math.min(scenes.length - 1, Math.floor(elapsed / interval));
    if (active !== index) {
      scenes.forEach(({row}, i) => { row.hidden = i !== index; });
      tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
      slider.setAttribute('aria-valuetext', titles[index] + ', ' + (index + 1) + ' of 5');
      active = index;
    }
    const time = (elapsed - index * interval) * 11.2 / interval;
    const zoom = ease((time - 3.75) / 1.5) - ease((time - 9.92) / 1.28);
    const alpha = ease((time - 2) / .56) * (1 - ease((time - 4.34) / .82));
    // Keep the images still while the reader is comparing crops.
    if (zoom !== previousZoom || alpha !== previousAlpha) {
      for (const {row, w, h, top, x, y, width} of scenes) {
        const end = w / width;
        const scale = Math.pow(end, zoom);
        const progress = (scale - 1) / (end - 1);
        const style = row.style;
        style.setProperty('--scale', scale);
        style.setProperty('--dx', pct(-x / width * progress));
        style.setProperty('--dy', pct(-((y - top) * end * progress + top * (scale - 1)) / h));
        style.setProperty('--x', pct(x / w * (1 - progress)));
        style.setProperty('--y', pct((y - top) / (w * .75) * (1 - progress)));
        style.setProperty('--size', pct(scale / end));
      }
      figure.style.setProperty('--alpha', alpha);
      zoomButton.setAttribute('aria-pressed', String(zoom >= .5));
      zoomButton.textContent = zoom >= .5 ? 'Overview' : 'Close-up';
      previousZoom = zoom;
      previousAlpha = alpha;
    }

    slider.value = Math.round(elapsed * 100);
    slider.style.setProperty('--progress', pct(elapsed / duration));
  }

  let time = 0, frame = 0, last = 0;
  let inView = false, searchRunning = false, paused = reduced.matches;
  function tick(now) {
    if (last) time = (time + Math.min(.1, (now - last) / 1000)) % duration;
    last = now;
    paint(time);
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    const run = !paused && inView && !document.hidden && !searchRunning;
    play.title = run ? 'Pause comparison' : 'Play comparison';
    play.setAttribute('aria-label', play.title);
    play.querySelector('path').setAttribute('d', run ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 4L20 12 6 20Z');
    frame = run ? requestAnimationFrame(tick) : 0;
  }
  function seek(t) {
    paused = true;
    document.dispatchEvent(new Event('splagent:stop-search'));
    time = t;
    paint(time);
    sync();
  }
  slider.addEventListener('input', () => seek(Number(slider.value) / 100));
  play.addEventListener('click', () => {
    paused = !!frame;
    document.dispatchEvent(new Event('splagent:stop-search'));
    sync();
  });

  const jump = (index, close) => seek(interval * (index + (close ? .5 : 0)));
  tabs.forEach((tab, i) => tab.addEventListener('click', () => jump(i, previousZoom >= .5)));
  zoomButton.addEventListener('click', () => jump(active, previousZoom < .5));
  function chooseMethods() {
    const solo = method.value !== 'all';
    figure.classList.toggle('so-solo', solo);
    for (const row of figure.querySelectorAll('tr')) {
      for (let i = 2; i < row.cells.length; i++) {
        row.cells[i].hidden = solo && i !== Number(method.value);
      }
    }
  }
  method.addEventListener('change', () => {
    chooseMethods();
    jump(active, previousZoom >= .5);
  });
  chooseMethods();

  expand.hidden = !document.fullscreenEnabled;
  expand.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await figure.requestFullscreen();
    } catch { expand.hidden = true; }
  });
  document.addEventListener('fullscreenchange', () => {
    expand.title = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
    expand.setAttribute('aria-label', expand.title);
  });

  // Keep the two demonstrations from playing over one another.
  document.addEventListener('splagent:search-motion', event => {
    searchRunning = event.detail;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => { if (reduced.matches) seek(0); });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    observer.observe(figure);
  } else inView = true;

  for (const img of figure.querySelectorAll('img')) img.loading = 'eager';
  figure.querySelector('.so-tools').hidden = false;
  paint(0);
  sync();
})();
