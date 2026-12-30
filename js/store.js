// Everything is kept on this device (IndexedDB): the data, the open changes, the key and where you were.
let dbp
const open = () => dbp || (dbp = new Promise((ok, no) => {
  let r; try { r = indexedDB.open('wt-editor-6', 1) } catch (e) { return no(e) }
  r.onupgradeneeded = () => r.result.createObjectStore('kv')
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null }; ok(r.result) }
  r.onerror = r.onblocked = () => no(r.error || new Error('blocked'))
}))
export async function get(k) { const db = await open(); return new Promise((ok, no) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) }) }
export async function put(o) {                        // several values in one go: all or nothing
  const db = await open()
  return new Promise((ok, no) => {
    const t = db.transaction('kv', 'readwrite'), s = t.objectStore('kv')
    for (const k of Object.keys(o)) o[k] === undefined ? s.delete(k) : s.put(o[k], k)
    t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('not saved'))
  })
}
