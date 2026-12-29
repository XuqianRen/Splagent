(() => {
  const tabs = document.querySelectorAll('#tdtabs button');
  const layouts = document.querySelectorAll('#tdgrid img');
  const player = document.querySelector('#tour-player');
  const video = player.querySelector('video');
  const panels = Array.from(player.querySelectorAll('canvas'), c => c.getContext('2d'));
  const play = player.querySelector('#tour-play');
  const seek = player.querySelector('#tour-seek');
  const time = player.querySelector('output');
  const expand = player.querySelector('#tour-expand');
  const error = player.querySelector('#tour-error');
  const reel = document.querySelector('#tour-reel');
  const fullVideo = reel.querySelector('video');
  const playAll = document.querySelector('#tour-all');
  const fps = 24;
  let scene = tabs[0], inView = false, paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let animation;

  function clock(seconds) {
    return '0:' + String(Math.floor(seconds)).padStart(2, '0');
  }

  // Each MP4 is a strip of four matched views. One decoder keeps every panel on the same frame.
  function draw() {
    if (video.readyState < 2) return;
    const width = video.videoWidth / panels.length;
    const height = video.videoHeight;
    panels.forEach((ctx, i) => ctx.drawImage(video, i * width, 0, width, height, 0, 0, width, height));
    seek.value = Math.floor(video.currentTime * fps);
    time.textContent = clock(video.currentTime) + ' / ' + clock(Math.ceil(video.duration));
    seek.setAttribute('aria-valuetext', time.textContent);
  }

  function tick() {
    draw();
    if (!video.paused) animation = requestAnimationFrame(tick);
  }

  function syncPlay() {
    const playing = !video.paused;
    play.classList.toggle('active', playing);
    play.title = playing ? 'Pause' : 'Play';
    play.setAttribute('aria-label', play.title + ' room tour');
    cancelAnimationFrame(animation);
    if (playing) tick();
  }

  function updatePlayback() {
    if (reel.open || !inView || document.hidden) return video.pause();
    const src = 'assets/room-tours/' + scene.dataset.tour + '.mp4';
    if (video.getAttribute('src') !== src) {
      video.pause();
      error.hidden = true;
      error.querySelector('a').href = src;
      seek.disabled = true;
      seek.value = 0;
      time.textContent = '0:00 / –:––';
      video.preload = 'auto';
      video.src = src;
    }
    if (paused) video.pause();
    else video.play().catch(syncPlay);
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      if (scene === tab) return;
      scene = tab;
      if (tab.parentElement.scrollWidth > tab.parentElement.clientWidth) {
        tab.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
      panels.forEach(({canvas}) => {
        canvas.width = 384;
        canvas.height = tab.hasAttribute('data-wide') ? 216 : 384;
      });
      tabs.forEach(t => t.setAttribute('aria-pressed', t === tab));
      layouts.forEach(img => {
        img.src = 'assets/topdown_case' + scene.dataset.case + '_' + img.dataset.k + '.jpg';
      });
      updatePlayback();
    });
  }

  video.addEventListener('loadedmetadata', () => {
    for (const {canvas} of panels) {
      canvas.width = video.videoWidth / panels.length;
      canvas.height = video.videoHeight;
    }
    seek.max = Math.round(video.duration * fps) - 1;
    seek.disabled = false;
  });
  video.addEventListener('loadeddata', draw);
  video.addEventListener('seeked', draw);
  video.addEventListener('play', syncPlay);
  video.addEventListener('pause', syncPlay);
  video.addEventListener('error', () => {
    error.hidden = false;
    seek.disabled = true;
  });
  function toggle() {
    paused = !video.paused;
    updatePlayback();
  }
  play.addEventListener('click', toggle);
  player.querySelector('#tour-grid').addEventListener('click', toggle);
  seek.addEventListener('input', () => {
    paused = true;
    video.pause();
    video.currentTime = (+seek.value + 0.1) / fps;
  });
  if (document.fullscreenEnabled) {
    expand.hidden = false;
    expand.addEventListener('click', () => {
      if (document.fullscreenElement === player) document.exitFullscreen();
      else player.requestFullscreen();
    });
    document.addEventListener('fullscreenchange', () => {
      const active = document.fullscreenElement === player;
      expand.classList.toggle('active', active);
      expand.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
      expand.setAttribute('aria-label', expand.title);
    });
  }

  playAll.addEventListener('click', event => {
    if (!reel.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    video.pause();
    reel.showModal();
    if (!fullVideo.hasAttribute('src')) fullVideo.src = playAll.href;
    fullVideo.play().catch(() => { /* Native controls remain available. */ });
  });
  reel.querySelector('button').addEventListener('click', () => reel.close());
  reel.addEventListener('click', event => {
    if (event.target === reel) reel.close();
  });
  reel.addEventListener('close', () => {
    fullVideo.pause();
    updatePlayback();
  });

  video.muted = true;
  document.addEventListener('visibilitychange', updatePlayback);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }).observe(player);
})();
