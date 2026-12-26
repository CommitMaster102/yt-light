// Open the settings from the toolbar icon or the gear button. When their tab is already open, Brave switches to it.
// Brave starts this file for the click and stops it soon after.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener(() => { chrome.runtime.openOptionsPage(); });
