(() => {
  'use strict';
  const EMBED = location.pathname.startsWith('/embed/');
  const LEVELS = { 4320: 'highres', 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', 240: 'small', 144: 'tiny' };
  const root = document.documentElement;
  const $ = (selector) => document.querySelector(selector);
  let settings, player, video, bar, toast, toastTimer;

  // YouTube refuses to play an embedded video that was opened straight from its own site. The pop-up window therefore stops
  // loading and shows the same video in a frame, where the player accepts it.
  if (EMBED && top === self && location.hash === '#yt-light') {
    stop();
    const frame = document.createElement('iframe');
    frame.src = location.href.split('#')[0];
    frame.allow = 'autoplay; fullscreen; picture-in-picture';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#000';
    const body = document.createElement('body');
    body.append(frame);
    root.replaceChildren(document.createElement('head'), body);
    document.title = 'YouTube';
    return;
  }

  // YouTube's player reads this saved preference before it loads a video, so the first segment already has the right quality.
  // The value 0 leaves the choice to YouTube.
  const quality = () => (EMBED ? settings.embedQuality : settings.quality);
  const saveQuality = () => {
    if (!quality()) return;
    const now = Date.now();
    try {
      localStorage.setItem('yt-player-quality', JSON.stringify({ data: JSON.stringify({ quality: quality(), previousQuality: quality() }), expiration: now + 2592e6, creation: now }));
    } catch { /* Storage can be blocked in an embedded player. */ }
  };
  const applyQuality = () => {
    const level = LEVELS[quality()];
    if (level && player.getPreferredQuality?.() !== level) player.setPlaybackQualityRange(level, level);
  };

  const say = (text) => {
    if (!toast) {
      toast = document.createElement('div');
      toast.style.cssText = 'position:absolute;top:10%;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:18px;background:rgba(0,0,0,.65);color:#fff;font:500 16px Roboto,Arial,sans-serif;pointer-events:none;z-index:60';
    }
    if (toast.parentNode !== player) player.append(toast);
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 900);
  };

  const setSpeed = (speed) => {
    video.playbackRate = Math.min(16, Math.max(0.07, Math.round(speed * 100) / 100));
    say(`${video.playbackRate}x`);
  };

  const onShorts = () => player?.id === 'shorts-player';
  const applySpeed = () => {
    if (player.getVideoData().isLive) return;
    if (video.defaultPlaybackRate !== settings.speed) video.defaultPlaybackRate = video.playbackRate = settings.speed;
  };

  // A Mac uses Command, because there Ctrl+click is a right-click and a pinch on the trackpad counts as Ctrl and the wheel.
  const MAC = navigator.platform.startsWith('Mac');
  const speedKey = (event) => (MAC ? event.metaKey : event.ctrlKey);
  // A mouse wheel sends 1 large event for each notch, and a trackpad sends many small ones. So the first event counts as a
  // step, and the next step comes when the small ones add up to a notch.
  let rolled = 0, rolledAt = 0;
  const isStep = (event) => {
    const amount = event.wheelDeltaY || event.wheelDeltaX;
    rolled = event.timeStamp - rolledAt > 200 ? Math.sign(amount) * 100 : rolled + amount;
    rolledAt = event.timeStamp;
    if (Math.abs(rolled) < 100) return false;
    rolled = 0;
    return true;
  };
  const onWheel = (event) => {
    // Browsers report the wheel as horizontal while Shift is held.
    const delta = event.deltaY || event.deltaX;
    if (!delta || event.target.closest('.ytp-popup, .ytp-playlist-menu, .ytp-fullscreen-grid')) return;
    if (MAC && event.ctrlKey) return;
    if (!(speedKey(event) ? settings.wheelSpeed : settings.wheelVolume)) return;
    // On Shorts the plain wheel moves to the next Short, so the volume needs Shift there unless the user chose otherwise.
    if (onShorts() && !speedKey(event) && !event.shiftKey && !settings.shortsWheel) return;
    event.preventDefault();
    event.stopPropagation();
    if (!isStep(event)) return;
    const sign = delta < 0 ? 1 : -1;
    if (speedKey(event)) return setSpeed(video.playbackRate + sign * settings.speedStep);
    const volume = Math.min(100, Math.max(0, player.getVolume() + sign * settings.volumeStep));
    if (sign > 0 && player.isMuted()) player.unMute();
    player.setVolume(volume);
    say(`${volume}%`);
  };

  const onClick = (event) => {
    if (!speedKey(event) || !event.target.closest('.html5-video-container, .ytp-cued-thumbnail-overlay, #player-control-overlay')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setSpeed(event.shiftKey ? 1 : settings.speed);
  };

  // Give the keyboard back to the player after the progress bar or the volume bar is used.
  const onPointerUp = (event) => {
    if (event.target.closest('.ytp-progress-bar-container, .ytp-volume-area')) player.focus({ preventScroll: true });
  };

  // Media events do not bubble, but a capturing listener on the document sees them.
  let source;
  const wired = new WeakSet();
  const attach = (target) => {
    const owner = target?.closest?.('#movie_player, #shorts-player');
    if (!owner?.setPlaybackQualityRange) return false;
    if (video && video !== target) setPart(null);
    video = target;
    player = owner;
    if (!wired.has(owner)) {
      wired.add(owner);
      // YouTube replaces this element's own addEventListener with one for player events, so call the browser's version.
      // An embedded video has its controls outside the player element, so there the whole small page listens.
      const listen = EventTarget.prototype.addEventListener.bind(EMBED ? root : player);
      listen('wheel', onWheel, { passive: false });
      listen('click', onClick, true);
      listen('pointerup', onPointerUp);
    }
    if (source !== target.src) {
      source = target.src;
      applyQuality();
      applySpeed();
      setFilters(settings.autoFilters);
    }
    if (onShorts()) watchShorts();
    return true;
  };
  // YouTube builds its first player outside the page and adds it after playback starts, so the first load and play events
  // are never seen. The first progress event after that is, and this listener then removes itself.
  let announce = () => {};
  const onFirstProgress = ({ target }) => {
    if (!attach(target)) return;
    document.removeEventListener('timeupdate', onFirstProgress, true);
    if (!target.paused) announce();
  };
  // Switch YouTube's own theme, which it stores in 2 bits of the PREF cookie. YouTube reloads the page for this too. The
  // reload here keeps the place in the video, and a tab in the background waits until the user comes back to it.
  const setDark = (on, changed) => {
    const pref = new URLSearchParams(document.cookie.match(/(?:^|; )PREF=([^;]*)/)?.[1]);
    const flags = parseInt(pref.get('f6') || '0', 16);
    const next = ((on ? (flags & ~0x80000) | 0x400 : (flags & ~0x400) | 0x80000) >>> 0);
    if (next !== flags) {
      pref.set('f6', next.toString(16));
      document.cookie = `PREF=${pref};domain=.youtube.com;path=/;max-age=63072000;secure`;
      changed ||= document.cookie.includes(`f6=${next.toString(16)}`);
    }
    if (!changed) return;
    const reload = () => {
      if (!video || location.pathname !== '/watch') return location.reload();
      const url = new URL(location.href);
      url.searchParams.set('t', `${Math.floor(video.currentTime)}s`);
      location.replace(url);
    };
    if (document.hidden && video) document.addEventListener('visibilitychange', reload, { once: true }); else reload();
  };

  // Starting a video pauses the ones in other tabs.
  const watchOthers = () => {
    const channel = new BroadcastChannel('yt-light');
    channel.onmessage = () => { if (settings.pauseOthers && video && !video.paused) player.pauseVideo(); };
    announce = () => { if (settings.pauseOthers) channel.postMessage(0); };
    document.addEventListener('play', ({ target }) => { if (target.closest?.('#movie_player, #shorts-player')) announce(); }, true);
  };

  // A video opened in a background tab gets the browser's own "autoplay is blocked" answer until the user clicks or types
  // on its page. The original function then goes back in place. Playlists are left alone.
  const holdBackground = () => {
    if (!settings.holdBackground || !document.hidden || new URLSearchParams(location.search).has('list')) return;
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      if (!navigator.userActivation.hasBeenActive) return Promise.reject(new DOMException('Autoplay is blocked in background tabs.', 'NotAllowedError'));
      HTMLMediaElement.prototype.play = play;
      return play.call(this);
    };
  };

  const save = (values) => document.dispatchEvent(new CustomEvent('yt-light-save', { detail: JSON.stringify(values) }));
  const filterText = () => Object.entries(settings.filters).map(([name, value]) => `${name}(${value}${name === 'blur' ? 'px' : name === 'hue-rotate' ? 'deg' : '%'})`).join(' ');
  const mark = (name, on) => bar?.querySelector(`[data-ytl="${name}"]`).classList.toggle('on', on);
  const setFilters = (on) => {
    video.style.filter = on ? filterText() : '';
    mark('filters', on);
  };

  let backdrop, panel, part, reversed;
  const gains = new WeakMap();
  const clock = (seconds) => new Date(seconds * 1000).toISOString().slice(seconds < 3600 ? 14 : 11, 19);

  // Looping a part keeps the browser's own loop on, and moves back to the start of the part when playback leaves it.
  const onPart = () => {
    const { currentTime } = video;
    if (currentTime >= (part.end ?? Infinity) || currentTime < part.start - 0.5) video.currentTime = part.start;
  };
  const setPart = (next) => {
    if (part) video.removeEventListener('timeupdate', onPart);
    part = next;
    if (part) video.addEventListener('timeupdate', onPart);
  };
  const setLoop = (on) => {
    setPart(null);
    video.loop = on;
    mark('loop', on);
  };

  const boosted = () => gains.get(video)?.gain.value > 1;
  const setBoost = (on) => {
    let gain = gains.get(video);
    if (on && !gain) {
      const audio = new AudioContext();
      gain = audio.createGain();
      audio.createMediaElementSource(video).connect(gain).connect(audio.destination);
      gains.set(video, gain);
    }
    if (gain) gain.gain.value = on ? settings.boost : 1;
    mark('boost', on);
  };
  const isOn = (name) => !!bar?.querySelector(`[data-ytl="${name}"]`).classList.contains('on');

  // Move an element from its old place on the screen to its new one. The browser only shifts the finished picture, so the
  // page is not laid out again while it moves.
  const glide = (element, from) => {
    if (!settings.animate || document.hidden || !element || !from?.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = element.getBoundingClientRect();
    if (!to.width) return;
    const start = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    element.animate([{ transformOrigin: '0 0', transform: start }, { transformOrigin: '0 0', transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  };
  const place = () => player.getBoundingClientRect();
  // Wait for the frame in which something becomes true, for at most 3 seconds after a click.
  const frameWhen = (test, done, until = performance.now() + 3000) => {
    if (test()) done(); else if (performance.now() < until) requestAnimationFrame(() => frameWhen(test, done, until));
  };

  // The sizes from 40 to 100 are percentages of YouTube's normal player. "wide" is YouTube's theater mode, and "full" makes
  // that as tall as the window, less the header and the buttons.
  const applySize = () => {
    const watch = $('ytd-watch-flexy');
    if (!watch || !player || location.pathname !== '/watch') return;
    const from = place();
    const big = isNaN(settings.size);
    root.dataset.ytlSize = big ? settings.size : settings.size === '100' ? 'normal' : 'small';
    root.style.setProperty('--ytl-size', big ? 1 : settings.size / 100);
    if (big !== watch.hasAttribute('theater')) $('#movie_player .ytp-size-button')?.click();
    dispatchEvent(new Event('resize'));
    frameWhen(() => Math.abs(place().width - from.width) > 2 || Math.abs(place().height - from.height) > 2, () => glide($('ytd-watch-flexy ytd-player'), from));
  };

  // YouTube removed the miniplayer's button but kept its keyboard shortcut, so the button presses that key for the user.
  const inMiniplayer = () => !!player?.closest('ytd-miniplayer');
  const toggleMiniplayer = () => {
    const from = place();
    const before = inMiniplayer();
    player.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', keyCode: 73, which: 73, bubbles: true, cancelable: true }));
    if (!before) frameWhen(inMiniplayer, () => glide(player.closest('ytd-miniplayer'), from));
  };
  const corner = {
    miniplayer: ['Miniplayer (i): keep watching in the corner', 'M3 4h18v7h-2V6H5v12h5v2H3zm9 9h9v7h-9z', toggleMiniplayer],
    window: ['Fill the window', 'M3 4h18v16H3zm2 4v10h14V8z', () => {
      settings.size = settings.size === 'full' && $('ytd-watch-flexy').hasAttribute('theater') ? '100' : 'full';
      applySize();
      save({ size: settings.size });
    }],
  };
  const buildCorner = () => {
    const theater = $('#movie_player .ytp-size-button');
    if (!theater || $('#movie_player .ytl-corner')) return;
    for (const [text, path, onclick] of Object.values(corner)) {
      const button = make('button', { type: 'button', className: 'ytp-button ytl-corner', onclick }, picture(path));
      tip(button, text);
      theater.before(button);
    }
  };

  const cinema = (on) => {
    if (on && !backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'ytl-backdrop';
      backdrop.onclick = () => cinema(false);
    }
    if (on) { backdrop.style.opacity = settings.cinema / 100; document.body.append(backdrop); } else backdrop?.remove();
    root.classList.toggle('ytl-cinema', on);
    mark('cinema', on);
    document[on ? 'addEventListener' : 'removeEventListener']('keydown', onEscape, true);
  };
  const onEscape = (event) => { if (event.key === 'Escape') cinema(false); };

  // Reverse the visible list, and also the separate record that YouTube uses to choose the next and previous videos.
  const reverse = () => {
    const manager = $('yt-playlist-manager');
    const list = manager?.getPlaylistData?.();
    if (!list?.contents?.length) return;
    const contents = [...list.contents].reverse();
    const current = contents.length - 1 - list.currentIndex;
    const link = (index) => contents[index]?.playlistPanelVideoRenderer?.navigationEndpoint;
    manager.setPlaylistData({ ...list, contents, currentIndex: current, localCurrentIndex: contents.length - 1 - list.localCurrentIndex });
    const next = link(current + 1);
    manager.setAutoplayRenderer({ sets: [{ mode: 'NORMAL', autoplayVideo: next, nextButtonVideo: next, previousButtonVideo: link(current - 1) }] });
  };

  const actions = {
    loop() { setLoop(!isOn('loop')); toggleOptions('loop', isOn('loop')); },
    reverse() {
      reversed = reversed ? null : new URLSearchParams(location.search).get('list');
      reverse();
      mark('reverse', !!reversed);
    },
    boost() { setBoost(!boosted()); toggleOptions('boost', boosted()); },
    cards() { save({ hideCards: !settings.hideCards }); },
    cinema() { cinema(!root.classList.contains('ytl-cinema')); },
    popup() {
      const { video_id: id } = player.getVideoData();
      const list = new URLSearchParams(location.search).get('list');
      const query = new URLSearchParams({ autoplay: 1, start: Math.floor(video.currentTime), ...(list && { list }) });
      const long = settings.popupWidth;
      const short = Math.round(long * 9 / 16);
      const [width, height] = video.videoHeight > video.videoWidth ? [short, long] : [long, short];
      player.pauseVideo();
      open(`https://www.youtube-nocookie.com/embed/${id}?${query}#yt-light`, 'yt-light-popup', `popup,width=${width},height=${height}`);
    },
    speed() { toggleOptions('speed'); },
    filters() {
      const on = !settings.autoFilters;
      save({ autoFilters: on });
      toggleOptions('filters', on);
    },
    settings() { document.dispatchEvent(new Event('yt-light-open')); },
    screenshot() {
      const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
      const context = canvas.getContext('2d');
      context.filter = video.style.filter || 'none';
      context.drawImage(video, 0, 0);
      const name = `${player.getVideoData().title} ${clock(video.currentTime)}`.replace(/[\\/:*?"<>|]/g, '-');
      canvas.convertToBlob().then((blob) => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${name}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      });
    },
  };

  const make = (tag, properties, ...children) => {
    const element = Object.assign(document.createElement(tag), properties);
    element.append(...children);
    return element;
  };
  const press = (text, onclick) => make('button', { type: 'button', textContent: text, onclick });
  const slide = (text, unit, properties, oninput, onchange) => {
    const output = make('output', {});
    const input = make('input', { type: 'range', ...properties });
    const show = () => { output.value = input.value + unit; };
    input.oninput = () => { show(); oninput(+input.value); };
    if (onchange) input.onchange = () => onchange(+input.value);
    show();
    return make('label', {}, make('span', {}, text, output), input);
  };

  const FILTERS = { brightness: ['Brightness', 300, '%', 100], contrast: ['Contrast', 300, '%', 100], saturate: ['Saturation', 300, '%', 100], grayscale: ['Grayscale', 100, '%', 0], sepia: ['Sepia', 100, '%', 0], invert: ['Inversion', 100, '%', 0], 'hue-rotate': ['Hue rotation', 360, '\u00b0', 0], blur: ['Blur', 20, ' px', 0] };

  // Each entry returns the title of the options and the controls in them.
  const options = {
    loop() {
      const status = make('p', {});
      const show = () => { status.textContent = part ? `Looping from ${clock(part.start)} to ${part.end ? clock(part.end) : 'the end'}.` : isOn('loop') ? 'Looping the whole video.' : 'The loop is off.'; };
      const change = (next) => () => {
        if (!isOn('loop')) setLoop(true);
        setPart(next(video.currentTime));
        show();
      };
      show();
      return ['Loop', make('div', {},
        press('Start the part here', change((now) => ({ start: now, end: part?.end > now ? part.end : null }))),
        press('End the part here', change((now) => ({ start: part?.start < now ? part.start : 0, end: now }))),
        press('Whole video', change(() => null))), status];
    },
    boost: () => ['Volume boost', slide('Loudness', 'x', { min: 1, max: 10, step: 0.5, value: settings.boost }, (value) => { settings.boost = value; setBoost(true); }, (boost) => save({ boost }))],
    speed() {
      const slider = slide('Speed', 'x', { min: 0.1, max: 4, step: 0.05, value: video.playbackRate }, setSpeed);
      const input = slider.querySelector('input');
      const row = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].map((speed) => press(`${speed}x`, () => { setSpeed(speed); input.value = speed; input.oninput(); }));
      return ['Speed of this video', make('div', {}, ...row), slider, ...(settings.wheelSpeed ? [make('p', {}, `You can also hold ${MAC ? 'Command' : 'Ctrl'} and use the mouse wheel over the video.${onShorts() && settings.wheelVolume && !settings.shortsWheel ? ' With Shift, the wheel changes the volume.' : ''}`)] : [])];
    },
    filters() {
      const keep = () => save({ filters: settings.filters, autoFilters: true });
      return ['Video filters', ...Object.entries(FILTERS).map(([name, [text, max, unit]]) => slide(text, unit, { min: 0, max, value: settings.filters[name] }, (value) => { settings.filters[name] = value; setFilters(true); }, keep)),
        make('div', {}, press('Set all to normal', () => {
          for (const name in FILTERS) settings.filters[name] = FILTERS[name][3];
          keep();
          setFilters(true);
          refreshPanel();
        }))];
    },
  };
  const refreshPanel = () => { if (panel.dataset.name === 'shorts') toggleShorts(true); else toggleOptions(panel.dataset.name, true); };
  const buildPanel = (name, title, controls) => {
    const onclick = () => (name === 'shorts' ? toggleShorts(false) : toggleOptions(name, false));
    const close = make('button', { type: 'button', className: 'ytl-close', textContent: '\u00d7', ariaLabel: 'Close', onclick });
    const element = make('div', { id: 'ytl-panel' }, make('header', {}, title, close), ...controls);
    element.dataset.name = name;
    return element;
  };
  const toggleOptions = (name, open = panel?.dataset.name !== name) => {
    panel?.remove();
    panel = null;
    if (open) {
      const [title, ...controls] = options[name]();
      panel = buildPanel(name, title, controls);
      bar.after(panel);
    }
    for (const more of bar?.querySelectorAll('[data-more]') ?? []) more.ariaExpanded = more.dataset.more === panel?.dataset.name;
  };

  // Shorts have no room for the row of buttons, so one button above the likes opens the same controls beside the video.
  let shortsButton, shortsWait;
  // YouTube has 2 versions of this page with different names inside, so look in all of it.
  const shortsColumn = () => $('ytd-shorts reel-action-bar-view-model');
  const placeShortsButton = () => {
    if (!settings.shortsButton) {
      shortsButton?.remove();
      return toggleShorts(false);
    }
    if (!shortsColumn()) return;
    if (!shortsButton) {
      shortsButton = make('button', { type: 'button', id: 'ytl-shorts', onclick: () => toggleShorts() }, picture(icons.filters[1]));
      tip(shortsButton, 'Speed, volume boost and filters');
    }
    if (shortsButton.parentNode !== shortsColumn()) shortsColumn().prepend(shortsButton);
  };
  // YouTube can add its column of buttons late, and can fill it again after a new Short starts. The style sheet gives the
  // column an animation that does nothing, so the browser reports a new column at any time. Then look for 6 more seconds.
  const watchShorts = (left = 15) => {
    clearTimeout(shortsWait);
    if (!location.pathname.startsWith('/shorts/')) return;
    if (onShorts()) placeShortsButton();
    if (left) shortsWait = setTimeout(watchShorts, 400, left - 1);
  };
  const toggleShorts = (open = panel?.dataset.name !== 'shorts') => {
    if (!open && panel?.dataset.name !== 'shorts') return;
    panel?.remove();
    panel = null;
    if (!open) return;
    const controls = ['speed', 'boost', 'filters'].flatMap((name) => options[name]().slice(1));
    panel = buildPanel('shorts', 'This Short', [make('div', {}, press('Pop-up window', actions.popup), press('Screenshot', actions.screenshot), press('All settings', actions.settings)), ...controls]);
    document.body.append(panel);
  };

  // Each entry holds the tooltip and the icon. The speed button shows the current speed instead of an icon.
  const icons = {
    loop: ['Loop', 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z'],
    reverse: ['Play the playlist in reverse', 'M7 21V7H4l4-5 4 5H9v14zm8-18v14h-3l4 5 4-5h-3V3z'],
    boost: ['Boost the volume above 100%', 'M3 9v6h4l5 5V4L7 9zm12-1v8a5 5 0 0 0 0-8zm0-5v2a7 7 0 0 1 0 14v2a9 9 0 0 0 0-18z'],
    cards: ['Hide cards and end screens', 'M3 4h18v7h-2V6H5v12h6v2H3zm10 9h8v7h-8zm2 2v3h4v-3z'],
    cinema: ['Cinema mode: darken the page around the video', 'M3 6l2-2 2 4h3L8 4h3l2 4h3l-2-4h3l2 4h2v12H3zm2 4v8h14v-8z'],
    popup: ['Open in a pop-up window', 'M3 4h18v8h-2V6H5v12h5v2H3zm9 10h9v6h-9z'],
    speed: ['Change the speed'],
    filters: ['Video filters: brightness, contrast and more', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2v16a8 8 0 0 1 0-16z'],
    screenshot: ['Save a screenshot', 'M9 4 7 6H3v14h18V6h-4l-2-2zm3 4a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
    settings: ['All settings', 'm10 2-.5 2.600-2 1L5 4.700 3 8.100l2 1.800v2.200l-2 1.800 2 3.400 2.500-.9 2 1L10 20h4l.5-2.600 2-1 2.500.9 2-3.400-2-1.800V9.900l2-1.800-2-3.400-2.500.9-2-1L14 2zm2 5.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7z'],
  };

  const svg = (name, attributes) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const key in attributes) element.setAttribute(key, attributes[key]);
    return element;
  };

  const picture = (path) => {
    const icon = svg('svg', { viewBox: '0 0 24 24' });
    icon.append(svg('path', { d: path }));
    return icon;
  };
  const tip = (button, text) => { button.dataset.tip = button.ariaLabel = text; };
  const showSpeed = () => { if (bar && video) bar.querySelector('[data-ytl="speed"]').textContent = `${+video.playbackRate.toFixed(2)}x`; };
  const buildBar = () => {
    bar = make('div', { id: 'ytl-bar' });
    for (const [name, [text, path]] of Object.entries(icons)) {
      const button = make('button', { type: 'button' });
      button.dataset.ytl = name;
      tip(button, text);
      if (path) button.append(picture(path));
      bar.append(button);
      if (options[name]) {
        const more = make('button', { type: 'button', ariaExpanded: false });
        more.dataset.more = name;
        tip(more, `${{ loop: 'Loop only a part', boost: 'How loud', speed: 'Speeds', filters: 'Adjust the filters' }[name]}`);
        bar.append(more);
      }
    }
    bar.addEventListener('click', ({ target }) => {
      const { ytl, more } = target.closest('button')?.dataset ?? {};
      if (!video) return;
      if (more) toggleOptions(more); else if (ytl) actions[ytl]();
    });
    bar.querySelector('[data-ytl="speed"]').addEventListener('wheel', (event) => {
      event.preventDefault();
      setSpeed(video.playbackRate + (event.deltaY < 0 ? settings.speedStep : -settings.speedStep));
    }, { passive: false });
    showSpeed();
  };

  // The mini player is one class that the browser's own visibility tracking switches, so scrolling runs no script of its own.
  const visible = new Set();
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) visible[isIntersecting ? 'add' : 'delete'](target);
    updateMini();
  });
  const updateMini = () => setMini(settings.mini && !!bar && !visible.size && location.pathname === '/watch' && !document.fullscreenElement);
  // The style sheet resizes the player. Then only the player measures itself again, so its progress bar seeks correctly.
  const setMini = (on) => {
    if (root.classList.contains('ytl-mini') === on) return;
    root.classList.toggle('ytl-mini', on);
    player?.setSize?.();
  };

  // YouTube fires an event after the first load and after each change of page.
  const onPage = () => {
    const watch = location.pathname === '/watch';
    const below = watch && $('ytd-watch-flexy #below');
    if (panel?.dataset.name === 'shorts') toggleShorts(false);
    if (location.pathname.startsWith('/shorts/')) attach($('#shorts-player video'));
    if (!below) { return setMini(false); }
    attach($('#movie_player video'));
    buildCorner();
    // On the way back from the miniplayer, the page changes first and the video moves a moment later.
    if (inMiniplayer()) {
      const from = place();
      frameWhen(() => !inMiniplayer(), () => glide($('ytd-watch-flexy ytd-player'), from));
    }
    if (!bar) { buildBar(); applyBar(); }
    if (bar.parentNode !== below) {
      below.prepend(bar);
      observer.disconnect();
      visible.clear();
      if (settings.size !== '100') applySize();
      for (const id of ['#player', '#full-bleed-container']) { const box = $(`ytd-watch-flexy ${id}`); if (box) observer.observe(box); }
    }
    if (part) { setLoop(false); toggleOptions('loop', false); }
    const list = new URLSearchParams(location.search).get('list');
    bar.classList.toggle('ytl-list', !!list);
    if (reversed && reversed === list) reverse(); else if (reversed) { reversed = null; mark('reverse', false); }
  };

  const applyBar = () => {
    if (!bar) return;
    for (const button of bar.children) {
      const name = button.dataset.ytl ?? button.dataset.more;
      button.hidden = name !== 'settings' && !settings.buttons.includes(name);
    }
    mark('cards', settings.hideCards);
  };

  const start = () => {
    document.addEventListener('loadstart', (event) => attach(event.target), true);
    document.addEventListener('timeupdate', onFirstProgress, true);
    if (EMBED) return;
    watchOthers();
    holdBackground();
    document.addEventListener('ratechange', ({ target }) => { if (target === video) showSpeed(); }, true);
    document.addEventListener('yt-navigate-finish', onPage);
    document.addEventListener('animationstart', (event) => { if (event.animationName === 'ytl-column') watchShorts(); });
  };

  // Settings arrive as text from the copy of the last visit, and from bridge.js after a load and after each change.
  let last;
  const receive = (text) => {
    if (!text || text === last) return;
    const before = settings;
    last = text;
    settings = JSON.parse(text);
    if (!before) start();
    saveQuality();
    if (video) {
      if (before && quality() !== (EMBED ? before.embedQuality : before.quality)) applyQuality();
      if (before && settings.speed !== before.speed) applySpeed();
      setFilters(settings.autoFilters);
    }
    if (EMBED) return;
    setDark(settings.dark, before && before.dark !== settings.dark);
    root.classList.toggle('ytl-no-cards', settings.hideCards);
    root.style.setProperty('--ytl-mini', `${settings.miniWidth}px`);
    root.dataset.ytlCorner = settings.miniCorner;
    if (backdrop) backdrop.style.opacity = settings.cinema / 100;
    applyBar();
    if (before && settings.size !== before.size) applySize();
    if (video && boosted()) setBoost(true);
    if (onShorts()) placeShortsButton();
    root.classList.toggle('ytl-no-corner', !settings.buttons.includes('size'));
    root.classList.toggle('ytl-animate', settings.animate);
    if (root.classList.contains('ytl-mini')) player?.setSize?.();
    updateMini();
    // Show changes made on the settings page, unless the user is moving a slider here.
    if (panel && !panel.contains(document.activeElement)) refreshPanel();
  };
  document.addEventListener('yt-light', (event) => receive(event.detail));
  try { receive(localStorage.getItem('yt-light-settings')); } catch { /* bridge.js sends the settings a moment later. */ }
})();
