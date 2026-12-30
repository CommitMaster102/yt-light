// The settings before anyone changes them. The settings page and bridge.js both read this list.
const DEFAULTS = {
  quality: 2160,
  embedQuality: 1080,
  speed: 1,
  size: '100',
  animate: true,
  shortsButton: true,
  shortsWheel: false,
  musicButton: true,
  wheelVolume: true,
  volumeStep: 10,
  wheelSpeed: true,
  speedStep: 0.02,
  boost: 4,
  holdBackground: true,
  pauseOthers: true,
  mini: true,
  miniWidth: 480,
  miniCorner: 'top-right',
  miniPlace: null, // Where the mini player was dragged to, as 2 fractions of the free space. null means the corner.
  popupWidth: 426,
  dark: true,
  theme: true,
  accent: '#deb887',
  cinema: 83,
  hideCards: false,
  buttons: ['loop', 'reverse', 'boost', 'cards', 'cinema', 'size', 'popup', 'speed', 'filters', 'screenshot'],
  autoFilters: false,
  screenshot: 'save', // What the screenshot button does: 'save', 'copy' or 'both'.
  rememberSpeed: false,
  rememberVolume: false,
  // The speed and volume that the user chose on each channel, as { channel ID: { speed, volume } }.
  channels: {},
  // Keyboard shortcuts. YouTube uses no key together with Alt and Shift. It already has the i key for its miniplayer.
  shortcuts: {
    loop: 'Alt+Shift+L', reverse: 'Alt+Shift+R', boost: 'Alt+Shift+V', cards: 'Alt+Shift+H', cinema: 'Alt+Shift+C', miniplayer: '', window: 'Alt+Shift+W',
    close: 'Alt+Shift+X', popup: 'Alt+Shift+P', speed: 'Alt+Shift+S', filters: 'Alt+Shift+F', screenshot: 'Alt+Shift+G', settings: 'Alt+Shift+O',
  },
  checkUpdates: true,
  sync: false, // The same settings on all computers of the user, through the browser's own sync.
  filters: { brightness: 101, contrast: 120, saturate: 100, grayscale: 0, sepia: 0, invert: 0, 'hue-rotate': 0, blur: 0 },
};
// The highest value of each filter.
const FILTER_MAX = { brightness: 300, contrast: 300, saturate: 300, grayscale: 100, sepia: 100, invert: 100, 'hue-rotate': 360, blur: 20 };
