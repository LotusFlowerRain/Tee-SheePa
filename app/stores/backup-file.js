// Backup files on the computer: one the person picked once and that is kept up
// to date (Chrome and Edge), or an ordinary download (every browser).
// @ts-check

/** The type checker does not know these two functions yet. @typedef {FileSystemFileHandle & {queryPermission(o: {mode: string}): Promise<string>, requestPermission(o: {mode: string}): Promise<string>}} Handle */

/** Whether this browser can keep a file up to date. */
export const canPickFile = () => 'showSaveFilePicker' in globalThis;

/** Ask where the backup should go. Only works in answer to a click. @param {string} name @returns {Promise<Handle|null>} null when the person changed their mind */
export async function pickFile(name) {
  try {
    return await /** @type {any} */ (globalThis).showSaveFilePicker({ id: 'tee-sheepa', suggestedName: name, types: [{ accept: { 'application/json': ['.json'] } }] });
  } catch (e) {
    if (/** @type {Error} */ (e).name === 'AbortError') return null;
    throw e;
  }
}

/** Browsers forget the permission between visits. Asking for it only works in answer to a click. @param {Handle} handle @param {boolean} [ask] */
export async function mayWrite(handle, ask = false) {
  const mode = { mode: 'readwrite' };
  return (await handle.queryPermission(mode)) === 'granted' || (ask && (await handle.requestPermission(mode)) === 'granted');
}

/** The old content stays until the new one is complete. @param {Handle} handle @param {() => Promise<string>} makeText */
export async function writeFile(handle, makeText) {
  const file = await handle.createWritable();
  try {
    await file.write(await makeText());
    await file.close();
  } catch (e) {
    await file.abort().catch(() => {});
    throw e;
  }
}

/** Put a file into the downloads folder. @param {string} name @param {string} text */
export function download(name, text, type = 'application/json') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
