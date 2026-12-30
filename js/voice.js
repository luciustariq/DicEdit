// The recorded German voices of the app (project worttrek-sounds). Words without a recording are spoken by the device.
const BASE = 'https://luciustariq.github.io/worttrek-sounds/voice/'
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
let man, audio, url, turn = 0
const packs = new Map()
const hash = s => { const b = new TextEncoder().encode(s); let h = 0x811c9dc5; for (const x of b) h = Math.imul(h ^ x, 0x01000193) >>> 0; return h }
const list = () => man || (man = fetch(BASE + 'manifest.json').then(r => { if (!r.ok) throw 0; return r.json() }).catch(e => { man = null; throw e }))
async function pack(set, i) {
  const m = await list(), k = set + '/' + i
  if (!packs.has(k)) {
    if (packs.size > 40) packs.delete(packs.keys().next().value)
    packs.set(k, fetch(BASE + k + '.bin?h=' + m.sets[set].h[i]).then(r => { if (!r.ok) throw 0; return r.arrayBuffer() }).then(b => {
      const v = new DataView(b); if (v.getUint32(0) !== 0x57545631) throw 0
      const n = v.getUint32(4, true); return { b, at: 8 + n, head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))) }
    }).catch(e => { packs.delete(k); throw e }))
  }
  return packs.get(k)
}
// the recording of a word, or null; "set" is where the app looks first
export async function find(id, set) {
  const m = await list()
  for (const s of [set, set === 'a' ? 'b' : 'a']) { const p = await pack(s, hash(id) % m.sets[s].n), e = p.head[id]; if (e) return new Blob([new Uint8Array(p.b, p.at + e[0], e[1])], { type: 'audio/mpeg' }) }
  return null
}
function phone(text, rate) {
  if (!window.speechSynthesis) return false
  const u = new SpeechSynthesisUtterance(text); u.lang = 'de-DE'; u.rate = rate
  const v = speechSynthesis.getVoices().find(x => /^de/i.test(x.lang)); if (v) u.voice = v
  speechSynthesis.cancel(); speechSynthesis.speak(u); return true
}
// returns "voice" (recording), "phone" (voice of the device) or "none"
export async function speak({ id, set, text, recorded, rate = 1 }) {
  const my = ++turn
  if (window.speechSynthesis) speechSynthesis.cancel()
  if (!recorded) return phone(text, rate) ? 'phone' : 'none'
  if (!audio) { audio = new Audio(); audio.preload = 'auto' }
  audio.pause(); audio.src = SILENT; audio.play().catch(() => {})          // iPhone: the tap itself has to start the player
  let b = null; try { b = await find(id, set) } catch (e) {}
  if (my !== turn) return 'voice'
  if (!b) return phone(text, rate) ? 'phone' : 'none'
  if (url) URL.revokeObjectURL(url)
  audio.src = url = URL.createObjectURL(b); audio.playbackRate = audio.defaultPlaybackRate = rate; if ('preservesPitch' in audio) audio.preservesPitch = true
  try { await audio.play(); return 'voice' } catch (e) { return phone(text, rate) ? 'phone' : 'none' }
}
