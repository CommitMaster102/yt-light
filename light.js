(() => {
  'use strict';
  const EMBED = location.pathname.startsWith('/embed/');
  const MUSIC = location.hostname === 'music.youtube.com';
  const SITE = 'https://www.youtube.com', MUSIC_SITE = 'https://music.youtube.com', PLAYER_SITE = 'https://www.youtube-nocookie.com';
  const LEVELS = { 4320: 'highres', 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', 240: 'small', 144: 'tiny' };
  const root = document.documentElement;
  const $ = (selector) => document.querySelector(selector);
  let settings, player, video, bar, toast, toastTimer;

  // The texts in the language of the browser. A script inside the page cannot get them from there, so bridge.js leaves a copy in
  // the site's storage. A fresh copy starts with settings.texts. Without one, bridge.js is asked, and answers before the next
  // line runs.
  const readTexts = () => {
    let copy, found;
    const read = (text) => { try { found = JSON.parse(text.slice(text.indexOf('{'))); } catch { /* A damaged copy does not count. */ } };
    try { copy = localStorage.getItem('yt-light-texts'); } catch { /* Storage can be blocked. */ }
    if (settings.texts && copy?.startsWith(settings.texts)) read(copy);
    if (!found) {
      document.addEventListener('yt-light-texts', ({ detail }) => read(detail), { once: true });
      document.dispatchEvent(new Event('yt-light-want-texts'));
    }
    if (!found && copy) read(copy); // After an update, an old page gets no answer and takes the old copy.
    return found ?? {};
  };
  let texts;
  /** The text with this name. $1 and $2 in it stand for the values. */
  const t = (name, ...values) => {
    texts ??= readTexts();
    const text = texts[name] ?? name;
    return values.length ? text.replace(/\$(\d)/g, (_, number) => values[number - 1]) : text;
  };

  // The pop-up window has 3 layers. The window itself is on YouTube's own site, because browsers start a video with sound only
  // on a site where the user often plays some. YouTube's player refuses to run in a page of that site, so a frame of
  // youtube-nocookie.com is around the player. Both of these pages are emptied and only hold the next layer. The number after
  // "#yt-light=" is the volume of the page that opened the window, and the player gets it in the name of its frame.
  if (EMBED && location.hash.startsWith('#yt-light=')) {
    // This also ends the loading. After stop() the page would never be complete, and the browser would draw nothing in it.
    document.open();
    document.close();
    const frame = document.createElement('iframe');
    if (top === self) {
      frame.src = location.href.replace(SITE, PLAYER_SITE);
      // The player is on another site than YouTube's tabs, so the window passes on when a video starts on either side.
      const tabs = new BroadcastChannel('yt-light');
      const toPlayer = (began) => frame.contentWindow?.frames[0]?.postMessage(began, PLAYER_SITE);
      const fromMusic = document.referrer.startsWith(MUSIC_SITE);
      tabs.onmessage = ({ data }) => toPlayer(data);
      addEventListener('message', ({ origin, data }) => {
        if (typeof data !== 'number') return;
        if (origin === MUSIC_SITE) toPlayer(data);
        if (origin !== PLAYER_SITE) return;
        tabs.postMessage(data);
        if (fromMusic) opener?.postMessage(data, MUSIC_SITE);
      });
    } else {
      frame.src = location.href.split('#')[0];
      frame.name = location.hash.slice(1);
    }
    frame.allow = 'autoplay; fullscreen; picture-in-picture';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#000';
    document.body.append(frame);
    document.title = 'YouTube';
    return;
  }

  // The volume for the player in the pop-up window, and undefined everywhere else.
  const popupVolume = EMBED ? /^yt-light=(\d+)$/.exec(window.name)?.[1] : undefined;
  const POPUP = popupVolume !== undefined;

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
      toast.style.cssText = `position:${MUSIC ? 'fixed;bottom:88px' : 'absolute;top:10%'};left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:18px;background:rgba(0,0,0,.65);color:#fff;font:500 16px Roboto,Arial,sans-serif;pointer-events:none;z-index:60`;
    }
    // The player of YouTube Music is hidden while a song plays, because a song has no picture.
    const home = MUSIC ? onTop() : player;
    if (toast.parentNode !== home) home.append(toast);
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 900);
  };

  // Where something shows above the page, also in full screen.
  const onTop = () => document.fullscreenElement ?? document.body;

  // YouTube Music has 2 versions of the bar below, and some users get the new one. A new volume has to go through the volume
  // bar in it, because a change of the player alone does not show there. The old one also turns its number into a lower one
  // for the player, so there the bar holds the volume.
  const oldBar = () => $('ytmusic-player-bar #volume-slider');
  const getVolume = () => (MUSIC && oldBar() ? oldBar().value : player.getVolume());
  const setVolume = (volume) => {
    if (!MUSIC || !oldBar()) player.setVolume(volume);
    const slider = MUSIC && (oldBar() ?? $('ytmusic-miniplayer input#slider'));
    if (!slider) return;
    slider.value = volume;
    for (const type of ['input', 'change']) slider.dispatchEvent(new Event(type, { bubbles: true }));
  };

  // Only the user's own changes of speed come through here, so the channel can remember them.
  const setSpeed = (speed) => {
    video.playbackRate = Math.min(16, Math.max(0.07, Math.round(speed * 100) / 100));
    say(`${video.playbackRate}x`);
    remember('speed', video.playbackRate);
  };

  // The speed and volume of each channel. The channel of the open video is in the player's answer about that video.
  const remembering = () => settings.rememberSpeed || settings.rememberVolume;
  const channel = () => {
    const details = player.getPlayerResponse?.()?.videoDetails;
    // A player without a video yet, as on a Short that is loading, has neither.
    return details && details.videoId === player.getVideoData().video_id ? details.channelId : undefined;
  };
  // Songs are not for another speed, so "Speed of every video" does not count on YouTube Music.
  const usualSpeed = () => (MUSIC ? 1 : settings.speed);
  const ownSpeed = (from) => (from.rememberSpeed ? from.channels?.[channel()]?.speed : undefined);
  const ownVolume = (from) => (from.rememberVolume ? from.channels?.[channel()]?.volume : undefined);
  const speedHere = () => ownSpeed(settings) ?? usualSpeed();
  // A channel without a volume of its own gets the volume from before a channel changed it. Each tab knows its own. The site's
  // storage has the one for the next page, because YouTube starts that page with the volume of the channel.
  const USUAL = 'yt-light-volume';
  let kept;
  const usual = () => {
    if (kept === undefined) {
      kept = null;
      try { const text = localStorage.getItem(USUAL); if (text && text >= 0 && text <= 100) kept = +text; } catch { /* Storage can be blocked in an embedded player. */ }
    }
    return kept;
  };
  const keepUsual = (volume) => {
    kept = volume === null ? null : usual() ?? volume;
    try { if (kept === null) localStorage.removeItem(USUAL); else localStorage.setItem(USUAL, kept); } catch { /* The tab still knows it. */ }
  };
  const applyVolume = () => {
    const own = ownVolume(settings);
    if (own !== undefined) { keepUsual(getVolume()); setVolume(own); } else if (usual() !== null) { setVolume(usual()); keepUsual(null); }
  };
  // As soon as the player knows the channel of a new video, and the speed once more when it first plays. YouTube can carry
  // the speed from its own menu over to the next video, which can be of another channel.
  let done, played;
  const applyChannel = (playing) => {
    // A usual volume that is still kept has to go back, also after the memory was turned off while YouTube was closed.
    if (!(remembering() || usual() !== null) || !channel()) return;
    const first = done !== current;
    if (first) {
      done = current;
      gesture = null;
      applyVolume();
    }
    if (settings.rememberSpeed && (first || (playing && played !== current))) applySpeed(true);
    // An ad before the video plays in the same element, so the speed is set again after it.
    if (playing && !inAd()) played = current;
  };
  // The first change is saved at once, because Firefox can lose one that a page sends while it closes. The wheel sends many in a
  // row, so the next ones wait for each other.
  let learned = {}, learnedTimer;
  const flush = () => {
    clearTimeout(learnedTimer);
    learnedTimer = null;
    if (!Object.keys(learned).length) return;
    save({ channels: learned });
    learned = {};
    learnedTimer = setTimeout(flush, 400);
  };
  // `before` is the volume before the change.
  const remember = (kind, value, before) => {
    if (!settings[kind === 'speed' ? 'rememberSpeed' : 'rememberVolume'] || (kind === 'speed' && player.getVideoData().isLive)) return;
    const id = channel();
    if (!id) return;
    if (kind === 'volume') keepUsual(before);
    settings.channels = { ...settings.channels, [id]: { ...settings.channels?.[id], [kind]: value } };
    learned[id] = { ...learned[id], [kind]: value };
    if (!learnedTimer) flush();
  };
  // YouTube's own speed menu, volume bar and keys. Compare the speed and volume before a press with those after it. So
  // holding the button for double speed is not remembered, and neither is anything that YouTube changes by itself.
  let gesture;
  const beforeInput = (event) => {
    if (event.isTrusted && !event.repeat && !gesture && video) gesture = { id: current, rate: video.playbackRate, volume: getVolume() };
  };
  const afterInput = () => {
    const before = gesture;
    gesture = null;
    if (before) setTimeout(() => {
      if (before.id !== current || player.getVideoData().video_id !== before.id || inAd()) return;
      if (video.playbackRate !== before.rate) remember('speed', video.playbackRate);
      if (getVolume() !== before.volume) remember('volume', getVolume(), before.volume);
    }, 300);
  };
  const watchInput = () => {
    const listen = remembering() ? addEventListener : removeEventListener;
    for (const type of ['pointerdown', 'keydown']) listen(type, beforeInput, true);
    for (const type of ['pointerup', 'keyup']) listen(type, afterInput, true);
  };

  const onShorts = () => player?.id === 'shorts-player';
  // The pages where 1 button opens all controls.
  const isSingle = () => MUSIC || location.pathname.startsWith('/shorts/');
  // `again` also replaces a speed that the user chose for the open video.
  const applySpeed = (again) => {
    if (player.getVideoData().isLive) return;
    const speed = speedHere();
    if (again || video.defaultPlaybackRate !== speed) video.defaultPlaybackRate = video.playbackRate = speed;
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
    const before = getVolume();
    const volume = Math.min(100, Math.max(0, before + sign * settings.volumeStep));
    if (sign > 0 && player.isMuted()) player.unMute();
    setVolume(volume);
    say(`${volume}%`);
    if (volume !== before) remember('volume', volume, before);
  };

  const onClick = (event) => {
    if (!speedKey(event) || !event.target.closest('.html5-video-container, .ytp-cued-thumbnail-overlay, #player-control-overlay, #song-media-window')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setSpeed(event.shiftKey ? 1 : usualSpeed());
  };

  // Give the keyboard back to the player after the progress bar or the volume bar is used.
  const onPointerUp = (event) => {
    if (event.target.closest('.ytp-progress-bar-container, .ytp-volume-area')) player.focus({ preventScroll: true });
  };

  // An ad plays in the same video element. The player itself keeps reporting the id, time and length of the real video.
  const inAd = () => player.classList.contains('ad-showing');
  const timeNow = () => (inAd() ? player.getCurrentTime() : video.currentTime);

  // The loop, a part of it and the suggested filters belong to one video. YouTube turns the browser's loop off for a new
  // video by itself, and also when it loads the same video again. A loop that starts just after that has to end here.
  let current, looping = false;
  const checkVideo = () => {
    const { video_id: id } = player.getVideoData();
    if (id === current) { if (looping && !inAd()) video.loop = true; return; }
    current = id;
    look = null;
    setPart(null);
    if (looping) video.loop = looping = false;
    mark('loop', false);
  };

  // Media events do not bubble, but a capturing listener on the document sees them.
  let source;
  const wired = new WeakSet();
  const attach = (target) => {
    const owner = target?.closest?.('#movie_player, #shorts-player');
    if (!owner?.setPlaybackQualityRange) return false;
    if (video && video !== target) setPart(null);
    video = target;
    const isNew = player !== owner;
    player = owner;
    if (isNew && POPUP) player.setVolume(+popupVolume);
    // An embedded video has its controls outside the player element, so there the whole small page listens. YouTube Music
    // shows the cover of a song instead of the player, and only the bar below while the user looks for other music.
    for (const area of EMBED ? [root] : MUSIC ? document.querySelectorAll('ytmusic-player, ytmusic-player-bar, ytmusic-miniplayer') : [player]) {
      if (wired.has(area)) continue;
      wired.add(area);
      // YouTube replaces the player's own addEventListener with one for player events, so call the browser's version.
      const listen = EventTarget.prototype.addEventListener.bind(area);
      // The old volume bar of YouTube Music listens to the wheel too, with a step of its own, so this has to come first.
      listen('wheel', onWheel, { passive: false, capture: MUSIC });
      listen('click', onClick, true);
      listen('pointerup', onPointerUp);
    }
    if (source !== target.src) {
      source = target.src;
      checkVideo();
      applyQuality();
      applySpeed();
      // A video whose first events were never seen is playing by now.
      applyChannel(!video.paused && video.readyState > 2);
      setFilters(!!look || settings.autoFilters);
    }
    if (onShorts()) watchShorts(); else if (MUSIC) placeButton(); else if (isNew) fitPlayer();
    return true;
  };
  // YouTube's event for the page can come before its player is there. Then the size and the buttons in the corner are still to do.
  const fitPlayer = () => {
    if (!bar?.isConnected || onShorts()) return;
    buildCorner();
    const big = isNaN(settings.size);
    if (settings.size !== '100' && (!root.dataset.ytlSize || big !== $('ytd-watch-flexy').hasAttribute('theater'))) applySize();
  };
  // YouTube builds its first player outside the page and adds it after playback starts, so the first load and play events
  // are never seen. The first progress event after that is, and this listener then removes itself.
  let announce = () => {};
  const onFirstProgress = ({ target }) => {
    if (!attach(target)) return;
    document.removeEventListener('timeupdate', onFirstProgress, true);
    if (!target.paused) announce();
    fitPlayer();
  };
  // Load the page again at the same place in the video. A tab in the background waits until the user comes back to it.
  const reload = (allowed = () => true) => {
    const go = () => {
      if (!allowed()) return;
      const watch = location.pathname === '/watch';
      if (!video || !(watch || MUSIC)) return location.reload();
      // YouTube Music plays on while another of its pages is open, so there this opens the page of the song.
      const url = new URL(watch ? location.href : `/watch?v=${current}`, location.href);
      url.searchParams.set('t', `${Math.floor(timeNow())}s`);
      location.replace(url);
    };
    if (document.hidden && video) document.addEventListener('visibilitychange', go, { once: true }); else go();
  };
  // Switch YouTube's own theme, which it stores in 2 bits of the PREF cookie. YouTube reloads the page for this too.
  const setDark = (on, changed) => {
    const pref = new URLSearchParams(document.cookie.match(/(?:^|; )PREF=([^;]*)/)?.[1]);
    const flags = parseInt(pref.get('f6') || '0', 16);
    const next = ((on ? (flags & ~0x80000) | 0x400 : (flags & ~0x400) | 0x80000) >>> 0);
    if (next !== flags) {
      pref.set('f6', next.toString(16));
      document.cookie = `PREF=${pref};domain=.youtube.com;path=/;max-age=63072000;secure`;
      changed ||= document.cookie.includes(`f6=${next.toString(16)}`);
    }
    if (changed) reload();
  };

  // Starting a video pauses the ones in other tabs and in the pop-up window. When 2 start within a second, they would pause
  // each other, so there the later one plays on. And one that was paused before its event came says nothing.
  let popup;
  const watchOthers = () => {
    const channel = POPUP ? null : new BroadcastChannel('yt-light');
    let began = 0;
    const hear = (data) => {
      const later = began - data;
      if (settings.pauseOthers && video && !video.paused && !(later > 0 && later < 1000)) player.pauseVideo();
    };
    if (channel) channel.onmessage = ({ data }) => hear(data);
    // The channel stays within one site. The player in the pop-up window and YouTube Music are on others, so they talk to the
    // window itself. After a reload, YouTube Music knows its window again from the first message.
    if (POPUP || MUSIC) addEventListener('message', ({ origin, data, source }) => {
      if (origin !== SITE || typeof data !== 'number') return;
      popup = source;
      hear(data);
    });
    announce = () => {
      began = Date.now() + Math.random();
      if (!settings.pauseOthers) return;
      channel?.postMessage(began);
      if (POPUP) top.postMessage(began, SITE); else if (MUSIC) popup?.postMessage(began, SITE);
    };
    document.addEventListener('play', ({ target }) => { if (!target.paused && target.closest?.('#movie_player, #shorts-player')) announce(); }, true);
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
  let look = null;
  const filterText = () => Object.entries(look ?? settings.filters).map(([name, value]) => `${name}(${value}${name === 'blur' ? 'px' : name === 'hue-rotate' ? 'deg' : '%'})`).join(' ');
  const mark = (name, on) => bar?.querySelector(`[data-ytl="${name}"]`).classList.toggle('on', on);
  const setFilters = (on) => {
    video.style.filter = on ? filterText() : '';
    mark('filters', on);
  };

  let backdrop, panel, part, reversed;
  const gains = new WeakMap();
  // A live stream can run for days, so the hours are not cut off after 24.
  const clock = (seconds) => (seconds < 3600 ? '' : `${Math.floor(seconds / 3600)}:`.padStart(3, '0')) + new Date(seconds * 1000).toISOString().slice(14, 19);

  // Looping a part keeps the browser's own loop on, and moves back to the start of the part when playback leaves it.
  const onPart = () => {
    const { currentTime } = video;
    if (inAd()) return;
    if (currentTime >= (part.end ?? Infinity) || currentTime < part.start - 0.5) video.currentTime = part.start;
  };
  const setPart = (next) => {
    if (part) video.removeEventListener('timeupdate', onPart);
    part = next;
    if (part) video.addEventListener('timeupdate', onPart);
  };
  const setLoop = (on) => {
    setPart(null);
    looping = on;
    // During an ad this would repeat the ad. checkVideo turns the loop on after it.
    video.loop = on && !inAd();
    mark('loop', on);
  };

  const boosted = () => gains.get(video)?.gain.value > 1;
  const setBoost = (on, level = settings.boost) => {
    let gain = gains.get(video);
    if (on && !gain) {
      const audio = new AudioContext();
      gain = audio.createGain();
      audio.createMediaElementSource(video).connect(gain).connect(audio.destination);
      gains.set(video, gain);
    }
    if (gain) gain.gain.value = on ? level : 1;
    mark('boost', on);
  };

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
  const frameWhen = (test, done, late, until = performance.now() + 3000) => {
    if (test()) done(); else if (performance.now() < until) requestAnimationFrame(() => frameWhen(test, done, late, until)); else late?.();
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
    miniplayer: ['tipMiniplayer', 'M3 4h18v7h-2V6H5v12h5v2H3zm9 9h9v7h-9z', toggleMiniplayer],
    window: ['name_window', 'M3 4h18v16H3zm2 4v10h14V8z', () => {
      settings.size = settings.size === 'full' && $('ytd-watch-flexy').hasAttribute('theater') ? '100' : 'full';
      applySize();
      save({ size: settings.size });
    }],
  };
  const buildCorner = () => {
    const theater = $('#movie_player .ytp-size-button');
    if (!theater || $('#movie_player .ytl-corner')) return;
    for (const [name, path, onclick] of Object.values(corner)) {
      const button = make('button', { type: 'button', className: 'ytp-button ytl-corner', onclick }, picture(path));
      tip(button, t(name));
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

  // The videos after this one in the playlist, or in the queue of YouTube Music. The player in the pop-up window is not signed
  // in, so it cannot open a private playlist, such as the liked videos. It can play the videos in it. One that is gone would
  // stop it, so those are left out. YouTube Music can have a song and its video as 2 versions of one entry.
  const upNext = (id) => {
    const list = MUSIC
      ? [...document.querySelectorAll('ytmusic-player-queue-item')].map((song) => ({ id: song.data?.videoId, skip: song.closest('#counterpart-renderer') }))
      : ((location.pathname === '/watch' && new URLSearchParams(location.search).has('list') && $('yt-playlist-manager')?.getPlaylistData?.()?.contents) || [])
        .map(({ playlistPanelVideoRenderer: item }) => ({ id: item?.videoId, skip: item?.unplayableText }));
    const at = list.findIndex((item) => item.id === id);
    return at < 0 ? [] : list.slice(at + 1).filter((item) => item.id && !item.skip).map((item) => item.id);
  };

  // A button only switches, and the arrow beside it opens the options. Options that are open show the new state.
  const showIn = (name) => { if (panel?.dataset.name === name) toggleOptions(name, true); };
  const actions = {
    loop() { setLoop(!looping); showIn('loop'); },
    reverse() {
      reversed = reversed ? null : new URLSearchParams(location.search).get('list');
      reverse();
      mark('reverse', !!reversed);
    },
    boost() { setBoost(!boosted()); showIn('boost'); },
    cards() { save({ hideCards: !settings.hideCards }); },
    cinema() { cinema(!root.classList.contains('ytl-cinema')); },
    popup([width, height] = popupSize(settings.popupWidth)) {
      const { video_id: id } = player.getVideoData();
      const next = upNext(id);
      // The player starts with the first video of the list, so that has to be this one.
      const query = new URLSearchParams({ autoplay: 1, start: Math.floor(timeNow()), ...(next.length && { playlist: [id, ...next].join() }) });
      const volume = player.isMuted() ? 0 : Math.round(player.getVolume());
      player.pauseVideo();
      popup = open(`${SITE}/embed/${id}?${query}#yt-light=${volume}`, 'yt-light-popup', `popup,width=${width},height=${height}`);
    },
    speed() { toggleOptions('speed'); },
    filters() {
      const on = !video.style.filter;
      look = null;
      setFilters(on);
      save({ autoFilters: on });
      showIn('filters');
    },
    settings() { document.dispatchEvent(new Event('yt-light-open')); },
    screenshot(how = settings.screenshot ?? 'save') {
      if (!video.videoWidth) return say(t('noPicture'));
      const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
      const context = canvas.getContext('2d');
      context.filter = video.style.filter || 'none';
      context.drawImage(video, 0, 0);
      const name = `${player.getVideoData().title} ${clock(timeNow())}`.replace(/[\\/:*?"<>|]/g, '-');
      const image = canvas.convertToBlob();
      // The clipboard takes the picture while it is still being made, so the browser still sees the click that asked for it.
      if (how !== 'save') {
        const failed = () => say(t('copyFailed'));
        try { navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]).then(() => say(t('copied')), failed); } catch { failed(); }
      }
      if (how !== 'copy') image.then((blob) => {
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

  // Suggested options for the video that is open. All of it comes from what the page already holds, and it is read only when
  // the options open. Each function returns a sentence and a list with the text, the reason and the action of each button.
  const about = () => player.getPlayerResponse?.() ?? {};
  const between = (value, low, high) => Math.min(high, Math.max(low, value));
  const shape = () => (video?.videoWidth / video?.videoHeight) || 16 / 9;
  // A song on YouTube Music is only sound.
  const hasPicture = () => !MUSIC || video.videoWidth > 0;
  const TALK = ['Education', 'Howto & Style', 'News & Politics', 'Nonprofits & Activism', 'People & Blogs', 'Science & Technology'];

  const speedPicks = () => {
    const left = player.getDuration() - player.getCurrentTime();
    if (player.getVideoData().isLive || !Number.isFinite(left)) return [t('liveSpeed'), []];
    const { playerMicroformatRenderer, microformatDataRenderer } = about().microformat ?? {};
    const kind = (playerMicroformatRenderer ?? microformatDataRenderer)?.category;
    if (kind === 'Music') return [t('musicSpeed'), video.playbackRate === 1 ? [] : [['1x', t('asRecorded'), 1]]];
    const minutes = left / 60;
    if (minutes < 2) return [t('littleLeft'), []];
    const speeds = TALK.includes(kind) ? [1.25, 1.5, 1.75, 2].slice(0, minutes < 5 ? 1 : minutes < 20 ? 2 : minutes < 60 ? 3 : 4) : [1.25, 1.5].slice(0, minutes < 10 ? 1 : 2);
    const list = speeds.map((speed) => [`${speed}x`, t('endsIn', clock(left / speed)), speed]);
    // The speed at which the rest fits in a round number of minutes.
    const goal = [120, 90, 60, 45, 30, 20, 15, 10, 5].find((time) => minutes / time >= 1.1);
    const exact = Math.ceil(minutes / goal * 100) / 100;
    if (exact <= 2 && !speeds.some((speed) => Math.abs(speed - exact) < 0.05)) list.push([`${exact}x`, t('endsInMinutes', goal), exact]);
    return [t('timeLeft', clock(left)), list.sort((a, b) => a[2] - b[2])];
  };

  // YouTube turns loud videos down to one level and leaves quiet ones as they are. It tells the player the difference in dB.
  const boostPicks = () => {
    const level = about().playerConfig?.audioConfig?.loudnessDb;
    if (!Number.isFinite(level)) return [t('noLoudness'), []];
    if (level > -1.5) return [t('loudAlready'), []];
    const same = between(Math.round(10 ** (-level / 20) * 10) / 10, 1.1, 10);
    const more = between(Math.round(same * 15) / 10, 1.1, 10);
    return [t('quieter', Math.round(-level)), [[`${same}x`, t('normalLoudness'), same], ...(more > same ? [[`${more}x`, t('louder'), more]] : [])]];
  };

  // The chapters of this video, each with its title, start and end.
  const chapters = () => {
    const data = $('ytd-watch-flexy')?.data;
    if (data?.currentVideoEndpoint?.watchEndpoint?.videoId !== current) return [];
    const map = data.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer?.decoratedPlayerBarRenderer?.playerBar?.multiMarkersPlayerBarRenderer?.markersMap ?? [];
    const list = (map.find((entry) => entry.value?.chapters)?.value.chapters ?? []).map(({ chapterRenderer: chapter }) => ({ title: chapter?.title?.simpleText ?? '', start: chapter?.timeRangeStartMillis / 1000 }));
    return list.map((chapter, index) => ({ ...chapter, end: list[index + 1]?.start ?? null }));
  };

  // YouTube draws a graph of the parts that people replay, with one curve for each chapter. Take its highest peak and the
  // time around it that stays above 60% of the peak. The first 5% are left out, because every video has a peak there.
  const mostReplayed = () => {
    const boxes = [...player.querySelectorAll('.ytp-heat-map-chapter')].map((box) => ({ left: parseFloat(box.style.left) || 0, width: parseFloat(box.style.width) || 0, curve: [...box.querySelectorAll('path')].map((path) => path.getAttribute('d')).find(Boolean) ?? '' }));
    const total = Math.max(0, ...boxes.map((box) => box.left + box.width));
    const length = player.getDuration();
    if (!total || !Number.isFinite(length)) return null;
    const points = boxes.flatMap(({ left, width, curve }) => curve.split('C').slice(1, -1).map((piece) => {
      const [x, y] = piece.trim().split(/[\s,]+/).slice(-2).map(Number);
      return { time: (left + x / 1000 * width) / total * length, heat: 100 - y };
    })).filter(({ time }) => time > length * 0.05);
    if (points.length < 10) return null;
    const top = points.reduce((best, point, index) => (point.heat > points[best].heat ? index : best), 0);
    if (points[top].heat < 1.5 * points.reduce((sum, { heat }) => sum + heat, 0) / points.length) return null;
    let first = top, last = top;
    while (first > 0 && points[first - 1].heat >= points[top].heat * 0.6) first--;
    while (last < points.length - 1 && points[last + 1].heat >= points[top].heat * 0.6) last++;
    return { start: points[Math.max(0, first - 1)].time, end: points[Math.min(points.length - 1, last + 1)].time };
  };

  const loopPicks = () => {
    const now = player.getCurrentTime();
    const range = ({ start, end }) => (end ? t('range', clock(start), clock(end)) : t('rangeToEnd', clock(start)));
    const list = [];
    const peak = mostReplayed();
    if (peak) list.push([t('mostReplayed'), range(peak), peak]);
    const chapter = chapters().findLast(({ start }) => start <= now);
    if (chapter) list.push([chapter.title, range(chapter), chapter]);
    if (now > 15) list.push([t('lastSeconds'), range({ start: now - 15, end: now }), { start: now - 15, end: now }]);
    return [peak || chapter || MUSIC ? '' : t('noChapters'), list];
  };

  // Look at a small copy of the current picture, without its outer edge, where black bars can be.
  const filterPicks = () => {
    if (inAd()) return [t('adPicture'), []];
    const light = [];
    let color = 0;
    try {
      const context = new OffscreenCanvas(48, 27).getContext('2d', { willReadFrequently: true });
      const { videoWidth: width, videoHeight: height } = video;
      context.drawImage(video, width * 0.15, height * 0.15, width * 0.7, height * 0.7, 0, 0, 48, 27);
      const { data } = context.getImageData(0, 0, 48, 27);
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3);
        light.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
        color += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      }
    } catch { /* A protected video does not give its picture. */ }
    const mean = light.reduce((sum, value) => sum + value, 0) / light.length;
    if (!(mean > 0.02)) return [t('blackPicture'), []];
    color /= light.length;
    light.sort((a, b) => a - b);
    const five = (value, low, high) => between(Math.round(value / 5) * 5, low, high);
    const fixes = [];
    const brightness = mean < 0.25 ? five(36 / mean, 110, 160) : mean > 0.68 ? 85 : 100;
    if (brightness !== 100) fixes.push([t(brightness > 100 ? 'brighter' : 'softer'), t('toBrightness', brightness), { brightness }]);
    const spread = (light[Math.floor(light.length * 0.95)] - light[Math.floor(light.length * 0.05)]) * brightness / 100;
    if (spread < 0.5) { const contrast = five(65 / spread, 110, 130); fixes.push([t('moreContrast'), t('toContrast', contrast), { contrast }]); }
    if (color > 0.012 && color < 0.1) { const saturate = five(15 / color, 115, 140); fixes.push([t('strongerColors'), t('toSaturation', saturate), { saturate }]); }
    if (fixes.length > 1) fixes.unshift([t('allOfThese'), t('forThisVideo'), Object.assign({}, ...fixes.map((fix) => fix[2]))]);
    return [t(fixes.length ? 'measured' : 'noChange', clock(video.currentTime)), fixes];
  };

  // The size of a pop-up window whose long side is given, in the shape of the video.
  const popupSize = (long) => (shape() < 1 ? [Math.round(long * shape()), long] : [long, Math.round(long / shape())]);
  const popupPicks = () => [t('popupShape'), [[t('popupCorner'), 0.3], [t('popupHalf'), 0.5], [t('popupFull'), 0.9]].map(([text, part]) => {
    const width = Math.min(screen.availWidth * part, screen.availHeight * part * shape());
    const size = [Math.round(width), Math.round(width / shape())];
    return [text, size.join(' \u00d7 '), size];
  })];

  const suggest = ([text, list], use) => make('div', { className: 'ytl-picks' }, make('p', {}, make('b', {}, t(MUSIC ? 'suggested' : 'suggestedVideo')), ' ', text),
    ...list.map(([name, reason, value]) => make('button', { type: 'button', onclick: () => use(value) }, name, make('small', {}, reason))));

  // Each entry holds the highest value, the unit and the normal value.
  const FILTERS = { brightness: [300, '%', 100], contrast: [300, '%', 100], saturate: [300, '%', 100], grayscale: [100, '%', 0], sepia: [100, '%', 0], invert: [100, '%', 0], 'hue-rotate': [360, '\u00b0', 0], blur: [20, ' px', 0] };

  // Each entry returns the title of the options and the controls in them.
  const options = {
    loop() {
      const status = make('p', {});
      const show = () => { status.textContent = part ? t(part.end ? 'loopingPart' : 'loopingToEnd', clock(part.start), clock(part.end ?? 0)) : t(looping ? 'loopingAll' : 'loopIsOff'); };
      const change = (next) => () => {
        if (!looping) setLoop(true);
        setPart(next(timeNow()));
        show();
      };
      show();
      return [t('name_loop'), suggest(loopPicks(), ({ start, end }) => change(() => ({ start, end }))()), make('div', {},
        press(t('startHere'), change((now) => ({ start: now, end: part?.end > now ? part.end : null }))),
        press(t('endHere'), change((now) => ({ start: part?.start < now ? part.start : 0, end: now }))),
        press(t('loopWhole'), change(() => null)),
        // The row of buttons under a YouTube video has a button for this.
        ...(MUSIC ? [press(t('turnLoopOff'), () => { setLoop(false); show(); })] : [])), status];
    },
    boost: () => [t('name_boost'), suggest(boostPicks(), (level) => { setBoost(true, level); refreshPanel(); }),
      // The slider shows 1x while the boost is off. On a page with 1 button, that is also the way to turn it off.
      slide(t('loudness'), 'x', { min: 1, max: 10, step: 0.1, value: boosted() ? +gains.get(video).gain.value.toFixed(1) : 1 }, (value) => setBoost(value > 1, value), (boost) => { if (boost > 1) save({ boost }); })],
    speed() {
      const slider = slide(t('name_speed'), 'x', { min: 0.1, max: 4, step: 0.05, value: video.playbackRate }, setSpeed);
      const input = slider.querySelector('input');
      const use = (speed) => { setSpeed(speed); input.value = speed; input.oninput(); };
      const row = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].map((speed) => press(`${speed}x`, () => use(speed)));
      const hint = [settings.wheelSpeed && t('speedWheel', t(MAC ? 'key_Command' : 'key_Ctrl')), onShorts() && settings.wheelVolume && !settings.shortsWheel && t('shiftWheel', t('key_Shift'))].filter(Boolean);
      return [t('name_speed'), suggest(speedPicks(), use), make('div', {}, ...row), slider, ...(hint.length ? [make('p', {}, hint.join(' '))] : [])];
    },
    filters() {
      const keep = () => save({ filters: settings.filters, autoFilters: true });
      const normal = Object.fromEntries(Object.entries(FILTERS).map(([name, [, , value]]) => [name, value]));
      // The sliders keep your values while the filters are off, so a sentence says that they are not in use.
      const off = make('p', { hidden: !!video.style.filter }, t('filtersAreOff'));
      const change = (filters) => { settings.filters = filters; look = null; setFilters(true); off.hidden = true; };
      return [t('name_filters'), suggest(filterPicks(), (fix) => { look = { ...normal, ...fix }; setFilters(true); refreshPanel(); }), off,
        ...Object.entries(FILTERS).map(([name, [max, unit]]) => slide(t(`filter_${name.split('-')[0]}`), unit, { min: 0, max, value: (look ?? settings.filters)[name] }, (value) => change({ ...(look ?? settings.filters), [name]: value }), keep)),
        make('div', {}, press(t('allNormal'), () => { change(normal); keep(); refreshPanel(); }))];
    },
    screenshot: () => [t('name_screenshot'), make('div', {}, press(t('save'), () => actions.screenshot('save')), press(t('copy'), () => actions.screenshot('copy')), press(t('both'), () => actions.screenshot('both')))],
    popup: () => [t('popupWindow'), suggest(popupPicks(), (size) => actions.popup(size))],
  };
  const refreshPanel = () => { if (panel.dataset.name === 'all') toggleAll(true); else toggleOptions(panel.dataset.name, true); };
  const buildPanel = (name, title, controls) => {
    const onclick = () => (name === 'all' ? toggleAll(false) : toggleOptions(name, false));
    const close = make('button', { type: 'button', className: 'ytl-close', textContent: '\u00d7', ariaLabel: t('close'), onclick });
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

  // Shorts and YouTube Music have no room for the row of buttons, so one button opens the same controls beside the video. It
  // is above the likes of a Short, and the last one in the bar of YouTube Music. In full screen, the shortcut for the speed
  // opens them over the video.
  let oneButton, shortsWait;
  // YouTube has 2 versions of the Shorts page with different names inside, so look in all of it.
  const buttonPlace = () => $(MUSIC ? 'ytmusic-player-bar .right-controls-buttons, ytmusic-miniplayer .ytMusicMiniPlayerRightSection' : 'ytd-shorts reel-action-bar-view-model');
  const placeButton = () => {
    if (!settings[MUSIC ? 'musicButton' : 'shortsButton']) {
      oneButton?.remove();
      return toggleAll(false);
    }
    const column = buttonPlace();
    if (!column) return;
    if (!oneButton) {
      oneButton = make('button', { type: 'button', id: MUSIC ? 'ytl-music' : 'ytl-shorts', onclick: () => toggleAll() }, picture(icons.settings));
      tip(oneButton, t(MUSIC ? 'tipMusic' : 'tipShorts'));
    }
    if (oneButton.parentNode !== column) column[MUSIC ? 'append' : 'prepend'](oneButton);
  };
  // YouTube can add its column of buttons late, and can fill it again after a new Short starts. The style sheet gives the
  // column an animation that does nothing, so the browser reports a new column at any time. Then look for 6 more seconds.
  const watchShorts = (left = 15) => {
    clearTimeout(shortsWait);
    if (!location.pathname.startsWith('/shorts/')) return;
    if (onShorts()) placeButton();
    if (left) shortsWait = setTimeout(watchShorts, 400, left - 1);
  };
  const toggleAll = (open = panel?.dataset.name !== 'all') => {
    if (!open && panel?.dataset.name !== 'all') return;
    // A song can end while the user reads the lower part, and the panel is built again for the next one.
    const from = panel?.scrollTop;
    panel?.remove();
    panel = null;
    if (oneButton) oneButton.ariaExpanded = open;
    if (!open) return;
    const names = ['speed', 'boost', ...(MUSIC ? ['loop'] : []), ...(hasPicture() ? ['filters'] : [])];
    // There is little room here, so a sentence that suggests nothing is left out.
    const controls = names.flatMap((name) => options[name]().slice(1)).filter((control) => !control.matches('.ytl-picks:not(:has(button))'));
    panel = buildPanel('all', onShorts() ? t('thisShort') : 'YT Light', [make('div', {}, press(t('popupWindow'), () => actions.popup()), ...(hasPicture() ? [press(t('name_screenshot'), () => actions.screenshot())] : []), press(t('name_settings'), actions.settings)), ...controls]);
    if (!hasPicture()) panel.append(make('p', {}, t('songOnly')));
    panel.classList.toggle('ytl-above-bar', !onShorts());
    onTop().append(panel);
    if (from) panel.scrollTop = from;
  };

  // A key with its modifiers as text, such as "Alt+Shift+L". settings.js writes the same text. A letter or digit is named by
  // the keyboard's own layout, and any other key by its place.
  const combo = (event) => {
    if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(event.key)) return '';
    const { keyCode } = event;
    const key = (keyCode >= 65 && keyCode <= 90) || (keyCode >= 48 && keyCode <= 57) ? String.fromCharCode(keyCode) : event.code;
    if (!key) return ''; // Text that a program types for the user has no key.
    return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', key].filter(Boolean).join('+');
  };
  const typing = (element) => element.isContentEditable || !!element.closest?.('textarea, select, input:not([type="range"], [type="checkbox"], [type="button"])');

  // What a shortcut does on this page, or nothing when its button is not there.
  const shortcut = (name) => {
    if (name === 'settings') return actions.settings;
    // The way back from the miniplayer is used on other pages.
    if (name === 'miniplayer' && inMiniplayer()) return toggleMiniplayer;
    if (!video || !(isSingle() || (location.pathname === '/watch' && bar))) return;
    if (!hasPicture() && ['screenshot', 'filters'].includes(name)) return;
    if (name === 'popup' || name === 'screenshot') return () => actions[name]();
    // Full screen hides the row of buttons and the options below it, so there these do the same as on a page with 1 button.
    const full = !!document.fullscreenElement;
    const update = () => { if (panel?.dataset.name === 'all') toggleAll(true); };
    const run = (isSingle() || full) && {
      speed: () => toggleAll(),
      loop: !onShorts() && (() => { setLoop(!looping); say(t(looping ? 'loopOn' : 'loopOff')); update(); }),
      boost: () => { setBoost(!boosted()); say(t(boosted() ? 'boostOn' : 'boostOff')); update(); },
      filters: () => { const on = !video.style.filter; look = null; setFilters(on); save({ autoFilters: on }); say(t(on ? 'filtersOn' : 'filtersOff')); update(); },
    }[name];
    if (isSingle() || run) return run;
    return {
      loop: () => { actions.loop(); say(t(looping ? 'loopOn' : 'loopOff')); },
      reverse: new URLSearchParams(location.search).has('list') && (() => { actions.reverse(); say(t(reversed ? 'reverseOn' : 'reverseOff')); }),
      boost: () => { actions.boost(); say(t(boosted() ? 'boostOn' : 'boostOff')); },
      filters: () => { actions.filters(); say(t(video.style.filter ? 'filtersOn' : 'filtersOff')); },
      cards: () => { say(t(settings.hideCards ? 'cardsShown' : 'cardsHidden')); actions.cards(); },
      cinema: !full && actions.cinema,
      speed: actions.speed,
      miniplayer: toggleMiniplayer,
      window: corner.window[2],
      close: root.classList.contains('ytl-mini') && closeMini,
    }[name];
  };
  // This listener is on the window, so it comes before YouTube's own, also when the user chose one of YouTube's keys.
  const onKey = (event) => {
    if (!event.isTrusted || typing(event.composedPath()[0])) return;
    const pressed = combo(event);
    const name = pressed && Object.keys(settings.shortcuts ?? {}).find((key) => settings.shortcuts[key] === pressed);
    const run = name && shortcut(name);
    if (!run) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) run();
  };

  // The pictures of the buttons. The speed button shows the current speed instead.
  const icons = {
    loop: 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z',
    reverse: 'M7 21V7H4l4-5 4 5H9v14zm8-18v14h-3l4 5 4-5h-3V3z',
    boost: 'M3 9v6h4l5 5V4L7 9zm12-1v8a5 5 0 0 0 0-8zm0-5v2a7 7 0 0 1 0 14v2a9 9 0 0 0 0-18z',
    cards: 'M3 4h18v7h-2V6H5v12h6v2H3zm10 9h8v7h-8zm2 2v3h4v-3z',
    cinema: 'M3 6l2-2 2 4h3L8 4h3l2 4h3l-2-4h3l2 4h2v12H3zm2 4v8h14v-8z',
    popup: 'M3 4h18v8h-2V6H5v12h5v2H3zm9 10h9v6h-9z',
    speed: '',
    filters: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2v16a8 8 0 0 1 0-16z',
    screenshot: 'M9 4 7 6H3v14h18V6h-4l-2-2zm3 4a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    settings: 'm10 2-.5 2.600-2 1L5 4.700 3 8.100l2 1.800v2.200l-2 1.800 2 3.400 2.500-.9 2 1L10 20h4l.5-2.600 2-1 2.500.9 2-3.400-2-1.800V9.900l2-1.800-2-3.400-2.500.9-2-1L14 2zm2 5.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7z',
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
    for (const [name, path] of Object.entries(icons)) {
      const button = make('button', { type: 'button' });
      button.dataset.ytl = name;
      tip(button, t(`tip_${name}`));
      if (path) button.append(picture(path));
      bar.append(button);
      if (options[name]) {
        const more = make('button', { type: 'button', ariaExpanded: false });
        more.dataset.more = name;
        tip(more, t(`more_${name}`));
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
  let returning = false, closed = false;
  const updateMini = () => {
    // A closed mini player stays closed until the user is back at the video.
    if (visible.size) closed = false;
    setMini(settings.mini && !!bar && !visible.size && !returning && !closed && location.pathname === '/watch' && !document.fullscreenElement);
  };
  // The style sheet resizes the player to the shape of the video. Then only the player measures itself again, so its
  // progress bar seeks correctly.
  const fitMini = () => {
    root.style.setProperty('--ytl-ratio', shape());
    player?.setSize?.();
  };
  const setMini = (on) => {
    if (root.classList.contains('ytl-mini') === on) return;
    root.classList.toggle('ytl-mini', on);
    // These listeners exist only while the mini player shows.
    const listen = on ? addEventListener : removeEventListener;
    listen('pointerdown', onPress, true);
    listen('click', onToolClick, true);
    listen('resize', onWindowResize);
    if (!on) endDrag();
    fitMini();
    if (on) { buildTools(); placeHandle(); }
  };
  const closeMini = () => { closed = true; setMini(false); };
  // The player measures itself again, also when a smaller window has made the mini player smaller.
  const onWindowResize = () => requestAnimationFrame(() => {
    if (!root.classList.contains('ytl-mini')) return;
    fitMini();
    placeHandle();
  });

  // The close button and the resize handle are inside the player, so they move with it.
  const buildTools = () => {
    if (player.querySelector('.ytl-mini-close')) return;
    const close = make('button', { type: 'button', className: 'ytl-mini-close', textContent: '\u00d7', title: t('name_close'), ariaLabel: t('name_close') });
    player.append(close, make('div', { className: 'ytl-mini-size', title: t('resizeMini') }));
  };
  // The handle is on the corner that faces the middle of the window, so the player has room to grow.
  const placeHandle = () => {
    let at = settings.miniCorner.split('-');
    if (settings.miniPlace) {
      const { x, y, width, height } = player.getBoundingClientRect();
      at = [y + height / 2 < root.clientHeight / 2 ? 'top' : 'bottom', x + width / 2 < root.clientWidth / 2 ? 'left' : 'right'];
    }
    player.dataset.ytlHandle = `${at[0] === 'top' ? 'bottom' : 'top'}-${at[1] === 'left' ? 'right' : 'left'}`;
  };
  // The dragged place is kept as a part of the free space, so the style sheet alone keeps the player inside any window.
  const applyPlace = () => {
    root.dataset.ytlCorner = settings.miniPlace ? 'free' : settings.miniCorner;
    root.style.setProperty('--ytl-x', settings.miniPlace?.[0] ?? 0);
    root.style.setProperty('--ytl-y', settings.miniPlace?.[1] ?? 0);
  };
  const moveTo = (left, top, width, height) => {
    const share = (at, free) => (free > 0 ? Math.round(between(at / free, 0, 1) * 10000) / 10000 : 0);
    settings.miniPlace = [share(left, root.clientWidth - width), share(top, root.clientHeight - height)];
    applyPlace();
  };

  // A press on the picture of the mini player drags it, and a press on the handle resizes it. YouTube never sees the press,
  // so holding the button does not start its double speed. A press without a movement is still a click for YouTube.
  let drag;
  const onPress = (event) => {
    if (!event.isPrimary || event.button || !player.contains(event.target)) return;
    const tool = event.target.closest('.ytl-mini-close, .ytl-mini-size');
    if (!tool && event.target.closest('button, a, input, [role="button"], [role="slider"], [role^="menuitem"], .ytp-chrome-bottom, .ytp-popup')) return;
    event.preventDefault();
    event.stopPropagation();
    if (tool?.matches('.ytl-mini-close')) return;
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId, box: player.getBoundingClientRect(), handle: tool && player.dataset.ytlHandle, moved: false };
    addEventListener('pointermove', onDrag, true);
    addEventListener('pointerup', endDrag, true);
    addEventListener('pointercancel', endDrag, true);
  };
  const onDrag = (event) => {
    let dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      player.setPointerCapture?.(drag.id);
    }
    const { box, handle } = drag;
    const { clientWidth: across, clientHeight: down } = root;
    if (!handle) return moveTo(box.x + dx, box.y + dy, box.width, box.height);
    // The corner across from the handle stays where it is.
    const left = handle.endsWith('left'), up = handle.startsWith('top');
    const ratio = shape(), long = Math.min(1, ratio);
    const margin = settings.miniPlace ? 0 : 15;
    const room = Math.min(left ? box.right - margin : across - box.x - margin, (up ? box.bottom - margin : down - box.y - margin) * ratio);
    const wanted = Math.max(box.width + (left ? -dx : dx), (box.height + (up ? -dy : dy)) * ratio);
    drag.width = settings.miniWidth = Math.round(between(wanted / long, 200, Math.max(200, Math.min(1280, room / long))));
    root.style.setProperty('--ytl-mini', `${drag.width}px`);
    const width = drag.width * long, height = width / ratio;
    if (settings.miniPlace) moveTo(left ? box.right - width : box.x, up ? box.bottom - height : box.y, width, height);
    player.setSize?.();
  };
  const endDrag = () => {
    if (!drag) return;
    const { moved, width } = drag;
    drag = null;
    removeEventListener('pointermove', onDrag, true);
    removeEventListener('pointerup', endDrag, true);
    removeEventListener('pointercancel', endDrag, true);
    if (!moved) return;
    // The click that the browser sends after a drag must not pause the video or move it to another time.
    const swallow = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    addEventListener('click', swallow, true);
    setTimeout(() => removeEventListener('click', swallow, true));
    placeHandle();
    save({ ...(width && { miniWidth: width }), ...(settings.miniPlace && { miniPlace: settings.miniPlace }) });
  };
  const onToolClick = (event) => {
    if (!event.target.closest?.('.ytl-mini-close')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeMini();
  };

  // YouTube fires an event after the first load and after each change of page.
  const onPage = () => {
    const watch = location.pathname === '/watch';
    const below = watch && $('ytd-watch-flexy #below');
    if (panel?.dataset.name === 'all') toggleAll(false);
    if (location.pathname.startsWith('/shorts/')) attach($('#shorts-player video'));
    if (!below) {
      if (root.classList.contains('ytl-cinema')) cinema(false);
      return setMini(false);
    }
    attach($('#movie_player video'));
    buildCorner();
    // On the way back from the miniplayer, the page changes first and the video moves a moment later. YouTube then scrolls to
    // the top and gives the player the keyboard. The animation has to wait for that scroll. Before it, the animation would
    // start below the window, and the browser would scroll down to the player there.
    if (inMiniplayer()) {
      const from = place();
      returning = true;
      frameWhen(() => !inMiniplayer() && !scrollY, () => { returning = false; glide($('ytd-watch-flexy ytd-player'), from); }, () => { returning = false; updateMini(); });
    }
    if (!bar) { buildBar(); applyBar(); }
    if (bar.parentNode !== below) {
      below.prepend(bar);
      observer.disconnect();
      visible.clear();
      if (settings.size !== '100') applySize();
      for (const id of ['#player', '#full-bleed-container']) { const box = $(`ytd-watch-flexy ${id}`); if (box) observer.observe(box); }
    }
    if (panel) refreshPanel();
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
    tip(bar.querySelector('[data-ytl="screenshot"]'), t({ copy: 'copyScreenshot', both: 'bothScreenshot' }[settings.screenshot] ?? 'tip_screenshot'));
    const gear = bar.querySelector('[data-ytl="settings"]');
    gear.classList.toggle('ytl-new', !!settings.update);
    tip(gear, settings.update ? t('settingsNew', settings.update) : t('tip_settings'));
  };

  const start = () => {
    document.addEventListener('loadstart', (event) => attach(event.target), true);
    document.addEventListener('timeupdate', onFirstProgress, true);
    addEventListener('pagehide', flush);
    if (!EMBED || POPUP) watchOthers();
    if (EMBED) return;
    addEventListener('keydown', onKey, true);
    // Music is often meant to start in the background.
    if (!MUSIC) holdBackground();
    document.addEventListener('fullscreenchange', () => { if (!isSingle()) toggleAll(false); });
    document.addEventListener('ratechange', ({ target }) => { if (target === video) showSpeed(); }, true);
    // The first picture of a new video, and a picture of another size.
    document.addEventListener('loadeddata', ({ target }) => { if (target === video && panel) refreshPanel(); }, true);
    document.addEventListener('resize', ({ target }) => { if (target === video && root.classList.contains('ytl-mini')) fitMini(); }, true);
    // The player can learn the channel after the video starts to load.
    for (const type of ['loadeddata', 'playing']) document.addEventListener(type, ({ target }) => { if (target === video) applyChannel(type === 'playing'); }, true);
    document.addEventListener('yt-navigate-finish', onPage);
    document.addEventListener('animationstart', (event) => { if (event.animationName === 'ytl-column') watchShorts(); });
  };

  // Settings arrive as text from the copy of the last visit, and from bridge.js after a load and after each change.
  let last, saved = false;
  const receive = (text) => {
    if (!text || text === last) return;
    const next = JSON.parse(text);
    // Any script on the site can change the copy. One that holds no settings does not count, and bridge.js replaces it.
    if (!Array.isArray(next?.buttons)) return;
    const before = settings;
    last = text;
    settings = next;
    if (!before) start();
    saveQuality();
    watchInput();
    if (video) {
      if (before && quality() !== (EMBED ? before.embedQuality : before.quality)) applyQuality();
      if (before && settings.speed !== before.speed) applySpeed();
      // Turning the memory on or off changes the open video, when its channel has a speed or a volume of its own. So does a
      // copy of the last visit that is too old. Changes from another tab do not.
      if (before && ownSpeed(settings) !== ownSpeed(before) && (!saved || settings.rememberSpeed !== before.rememberSpeed)) applySpeed(true);
      if (before && ownVolume(settings) !== ownVolume(before) && (!saved || settings.rememberVolume !== before.rememberVolume)) applyVolume();
      if (before && (settings.autoFilters !== before.autoFilters || JSON.stringify(settings.filters) !== JSON.stringify(before.filters))) look = null;
      setFilters(!!look || settings.autoFilters);
    }
    if (EMBED) return;
    root.classList.toggle('ytl-no-cards', settings.hideCards);
    if (video && boosted() && settings.boost !== before?.boost) setBoost(true);
    if (onShorts() || (MUSIC && video)) placeButton();
    // YouTube Music is always dark, and has a mini player and sizes of its own.
    if (!MUSIC) {
      setDark(settings.dark, before && before.dark !== settings.dark);
      root.style.setProperty('--ytl-mini', `${settings.miniWidth}px`);
      applyPlace();
      if (backdrop) backdrop.style.opacity = settings.cinema / 100;
      applyBar();
      if (before && settings.size !== before.size) applySize();
      root.classList.toggle('ytl-no-corner', !settings.buttons.includes('size'));
      root.classList.toggle('ytl-animate', settings.animate);
      if (root.classList.contains('ytl-mini')) { player?.setSize?.(); placeHandle(); }
      updateMini();
    }
    // Show changes made on the settings page, unless the user is moving a slider here.
    if (panel && !panel.contains(document.activeElement)) refreshPanel();
    // On the first visit there is no copy of the settings yet, and a slow browser can send them after the page is ready.
    if (!before && document.readyState === 'complete') onPage();
  };
  document.addEventListener('yt-light', (event) => { receive(event.detail); saved = true; });
  // A new version of YT Light starts in a page when the page loads. A comment that is being written is worth more than that.
  const writing = () => [...document.querySelectorAll('[contenteditable="true"], textarea')].some((field) => (field.value ?? field.textContent).trim());
  if (!EMBED) document.addEventListener('yt-light-restart', () => reload(() => !writing()));
  try { receive(localStorage.getItem('yt-light-settings')); } catch { /* bridge.js sends the settings a moment later. */ }
})();
