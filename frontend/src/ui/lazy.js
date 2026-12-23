// Parts of the window that load on first use (0.1.2), so the app starts with
// less to parse: compare (and its diff engine), folder compare, Preferences.
const cv = () => import('./compareView.js');
const fc = () => import('./folderCompare.js');
const ss = () => import('./settingsSheet.js');

export const openCompare = (...a) => cv().then((m) => m.openCompare(...a));
export const compareFiles = (...a) => cv().then((m) => m.compareFiles(...a));
export const compareWith = (...a) => cv().then((m) => m.compareWith(...a));
export const compareWithSaved = (...a) => cv().then((m) => m.compareWithSaved(...a));
export const compareWithClipboard = (...a) => cv().then((m) => m.compareWithClipboard(...a));
export const compareFolders = (...a) => fc().then((m) => m.compareFolders(...a));
export const showSettings = (...a) => ss().then((m) => m.showSettings(...a));
