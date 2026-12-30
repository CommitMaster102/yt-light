// What the settings page and open.js share. A page of YouTube does not load it.
// A text in the language of the browser, from _locales. $1 in it stands for the first value.
const t = (name, ...values) => chrome.i18n.getMessage(name, values.map(String));

// True when version a is higher than b. 1.10.0 is higher than 1.9.0.
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;

// Values can come from outside: from a settings file, the copy on YouTube's site, or another computer. This takes the settings
// whose values the settings page could have made itself, and leaves out the rest. The names that open.js needs for itself are
// not settings, and "sync" is a choice for 1 computer, so neither ever comes from outside.
const validSettings = (() => {
  const keep = (test) => (value) => (test(value) ? value : undefined);
  const range = (low, high) => (value) => typeof value === 'number' && value >= low && value <= high;
  const whole = (low, high) => (value) => Number.isInteger(value) && value >= low && value <= high;
  const one = (...values) => (value) => values.includes(value);
  const quality = one(4320, 2160, 1440, 1080, 720, 480, 360, 240, 144, 0);
  const speed = range(0.07, 16), volume = range(0, 100);
  // The good entries of an object, each with its own test. undefined when it has none.
  const entries = (tests, value) => {
    const good = Object.keys(tests).filter((name) => tests[name](value?.[name]));
    return good.length ? Object.fromEntries(good.map((name) => [name, value[name]])) : undefined;
  };
  const isShortcut = (text) => typeof text === 'string' && /^$|^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?[A-Za-z0-9]+$/.test(text);
  const clean = {
    quality: keep(quality), embedQuality: keep(quality),
    size: keep(one('40', '50', '60', '70', '80', '90', '100', 'wide', 'full')),
    speed: keep(range(0.1, 16)), speedStep: keep(range(0.01, 2)), volumeStep: keep(whole(1, 100)), boost: keep(range(1, 10)),
    miniWidth: keep(whole(200, 1280)), popupWidth: keep(whole(200, 3840)), cinema: keep(whole(10, 100)),
    miniCorner: keep(one('top-right', 'top-left', 'bottom-right', 'bottom-left')),
    miniPlace: keep((value) => value === null || (Array.isArray(value) && value.length === 2 && value.every(range(0, 1)))),
    accent: keep((value) => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)),
    screenshot: keep(one('save', 'copy', 'both')),
    buttons: (value) => (Array.isArray(value) ? DEFAULTS.buttons.filter((name) => value.includes(name)) : undefined),
    shortcuts: (value) => entries(Object.fromEntries(Object.keys(DEFAULTS.shortcuts).map((name) => [name, isShortcut])), value),
    filters: (value) => {
      const good = entries(Object.fromEntries(Object.entries(FILTER_MAX).map(([name, max]) => [name, range(0, max)])), value);
      return Object.keys(good ?? {}).length === Object.keys(FILTER_MAX).length ? good : undefined;
    },
    channels: (value) => (value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).map(([id, saved]) => [id, /^UC[\w-]{22}$/.test(id) && entries({ speed, volume }, saved)]).filter(([, saved]) => saved)) : undefined),
  };
  const isBoolean = keep((value) => typeof value === 'boolean');
  return (values) => Object.fromEntries(Object.keys(DEFAULTS).filter((name) => name !== 'sync')
    .map((name) => [name, (clean[name] ?? isBoolean)(values?.[name])]).filter(([, value]) => value !== undefined));
})();
