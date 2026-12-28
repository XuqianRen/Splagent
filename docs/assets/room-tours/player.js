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
  const fps = 24;
  let scene = tabs[0], inView = false, paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let animation;

  function clock(seconds) {
    return '0:' + String(Math.floor(seconds)).padStart(2, '0');
  }

  // Each MP4 is a strip of four matched views. One decoder keeps every panel on the same frame.
  function draw() {
    if (video.readyState < 2) return;
    const size = video.videoHeight;
    panels.forEach((ctx, i) => ctx.drawImage(video, i * size, 0, size, size, 0, 0, 384, 384));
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
    if (!inView || document.hidden) return video.pause();
    const src = 'assets/room-tours/' + scene.dataset.tour + '.mp4';
    if (video.getAttribute('src') !== src) {
      video.pause();
      panels.forEach(ctx => ctx.clearRect(0, 0, 384, 384));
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
      tabs.forEach(t => t.setAttribute('aria-pressed', t === tab));
      layouts.forEach(img => {
        img.src = 'assets/topdown_case' + scene.dataset.case + '_' + img.dataset.k + '.jpg';
      });
      updatePlayback();
    });
  }

  video.addEventListener('loadedmetadata', () => {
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

  video.muted = true;
  document.addEventListener('visibilitychange', updatePlayback);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }).observe(player);
})();
