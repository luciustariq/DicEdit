// WortTrek editor, core: file format, list of changes, merging, and what a change means for games, topics and voices.
// No screen code in here, so it can be tested with Node (see test/).

export const WORD_FILES = ['verben', 'nomen', 'adjektive', 'andere']
export const SIDE_FILES = ['kategorien', 'spiele', 'review', 'todo']
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
export const TYPES = ['noun', 'verb', 'modal_verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'article', 'particle', 'interjection', 'number', 'phrase']
export const REGISTERS = ['umgangssprachlich', 'fachsprachlich', 'formell', 'gehoben']
const ORDER = ['id', 'german', 'article', 'type', 'cefr', 'separable', 'plural', 'meanings', 'english', 'komparativ', 'superlativ', 'forms', 'usage', 'aliases', 'examples', 'pronunciation', 'prepositions', 'register', 'note_mm', 'pluralOnly', 'noArticle']
const GAMES = ['luecke', 'satz', 'bau', 'hoer']

export const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o))
export const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k)
const get = (o, k) => has(o, k) ? o[k] : undefined
// equal in content, whatever the order of the fields
export function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  const k = Object.keys(a)
  return k.length === Object.keys(b).length && k.every(x => has(b, x) && same(a[x], b[x]))
}

// ---- file format: normal JSON, but one word per line, so GitHub's history shows which word changed ----
const J = JSON.stringify
const lines = o => { const k = Object.keys(o); return k.length ? '{\n' + k.map(x => J(x) + ':' + J(o[x])).join(',\n') + '\n}' : '{}' }
export function serialize(name, d) {
  if (WORD_FILES.includes(name)) return '[\n' + d.map(w => J(w)).join(',\n') + '\n]\n'
  if (name === 'kategorien') return '{"version":' + J(d.version) + ',"categories":[\n' + d.categories.map(c => J(c)).join(',\n') + '\n]}\n'
  if (name === 'spiele') return '{"v":' + J(d.v) + GAMES.map(g => ',\n' + J(g) + ':' + lines(d[g])).join('') + '}\n'
  if (name === 'todo') return '{"voice":' + lines(d.voice) + ',\n"games":' + lines(d.games) + '}\n'
  return lines(d) + '\n'
}
export const compact = d => J(d)                      // the format of the app's own files
export function emptySide(name) {
  return name === 'kategorien' ? { version: 1, categories: [] } : name === 'spiele' ? { v: 1, luecke: {}, satz: {}, bau: {}, hoer: {} } : name === 'todo' ? { voice: {}, games: {} } : {}
}
export function checkFile(name, d) {                  // is this really such a file?
  if (WORD_FILES.includes(name)) return Array.isArray(d) && d.every(w => w && typeof w.id === 'string' && typeof w.german === 'string')
  if (name === 'kategorien') return !!d && Array.isArray(d.categories) && d.categories.every(c => c && Array.isArray(c.words))
  if (name === 'spiele') return !!d && GAMES.every(g => d[g] && typeof d[g] === 'object')
  if (name === 'todo') return !!d && !!d.voice && !!d.games
  return !!d && typeof d === 'object' && !Array.isArray(d)
}

// ---- words ----
export const fileOfType = t => t === 'noun' ? 'nomen' : t === 'verb' ? 'verben' : t === 'adjective' ? 'adjektive' : 'andere'
export const tidyStr = s => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim()
const SUFFIX = { noun: 'noun', verb: 'verb', modal_verb: 'verb', adjective: 'adj', adverb: 'adv', phrase: 'phrase', preposition: 'präp' }
export function makeId(german, type, taken) {
  const base = tidyStr(german).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
  if (!base) return ''
  if (!taken(base)) return base
  const s = base + '-' + (SUFFIX[type] || 'wort')
  if (!taken(s)) return s
  for (let n = 2; ; n++) if (!taken(base + '-' + n)) return base + '-' + n
}
// what the user typed -> a clean word: spaces and Unicode in order, empty fields gone, fields in the usual order
export function tidyWord(raw, base) {
  const w = clone(raw), list = a => (a || []).map(tidyStr).filter(Boolean)
  for (const k of Object.keys(w)) if (typeof w[k] === 'string') { w[k] = tidyStr(w[k]); if (!w[k] && !['id', 'german', 'type', 'cefr'].includes(k)) delete w[k] }
  w.meanings = list(w.meanings); w.english = list(w.english)
  if (w.aliases) { w.aliases = list(w.aliases); if (!w.aliases.length && !has(base, 'aliases') && w.type !== 'verb') delete w.aliases }
  else if (w.type === 'verb') w.aliases = []
  if (w.prepositions) { w.prepositions = list(w.prepositions); if (!w.prepositions.length && !has(base, 'prepositions')) delete w.prepositions }
  w.examples = (w.examples || []).map(x => ({ ...x, de: tidyStr(x.de), mm: tidyStr(x.mm) })).filter(x => x.de || x.mm)
  if (w.pronunciation) {
    const p = {}
    for (const k of ['stress', 'mm', 'ipa']) { const v = tidyStr(w.pronunciation[k]).replace(/\s*·\s*/g, '·').replace(/^·|·$/g, ''); if (v) p[k] = v }
    if (p.ipa && !/^[/[]/.test(p.ipa)) p.ipa = '/' + p.ipa.replace(/\/$/, '') + '/'
    if (Object.keys(p).length) w.pronunciation = p; else delete w.pronunciation
  }
  if (w.forms) {
    const clean = o => { for (const k of Object.keys(o)) { if (o[k] && typeof o[k] === 'object') { clean(o[k]); if (!Object.keys(o[k]).length) delete o[k] } else { o[k] = tidyStr(o[k]); if (!o[k]) delete o[k] } } }
    clean(w.forms); if (!Object.keys(w.forms).length) delete w.forms
  }
  for (const k of ['separable', 'pluralOnly', 'noArticle']) if (has(w, k) && !w[k] && !has(base, k)) delete w[k]
  if (w.type !== 'noun') for (const k of ['article', 'plural', 'pluralOnly', 'noArticle']) if (!has(base, k)) delete w[k]
  return ordered(w, base)
}
function ordered(w, base) {
  const keys = base ? Object.keys(base).filter(k => has(w, k)) : []
  const rest = Object.keys(w).filter(k => !keys.includes(k)).sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99)
  for (const k of rest) {
    let at = -1; const p = ORDER.indexOf(k)
    keys.forEach((x, i) => { const q = ORDER.indexOf(x); if (p >= 0 && q >= 0 && q < p) at = i })
    if (p < 0) at = keys.length - 1
    keys.splice(at + 1, 0, k)
  }
  const o = {}; for (const k of keys) o[k] = w[k]
  return o
}
// what stops a word from being saved
export function problems(w) {
  const p = []
  if (!w.german) p.push('The German word is empty.')
  if (!w.id) p.push('The ID is empty.')
  else if (!/^[\p{L}\p{N}]+(-[\p{L}\p{N}]+)*$/u.test(w.id) || w.id !== w.id.toLowerCase()) p.push('The ID may only have small letters, numbers and “-”.')
  if (!w.meanings.length) p.push('Please add a Burmese meaning.')
  if (!w.type) p.push('Please choose a type.')
  if (!w.cefr) p.push('Please choose a level.')
  if (w.type === 'noun' && !w.article) p.push('Please choose an article.')
  return p
}
export const FIELD = { german: 'German word', id: 'ID', type: 'type', cefr: 'level', article: 'article', plural: 'plural', meanings: 'Burmese meaning', english: 'English', examples: 'examples', pronunciation: 'pronunciation', forms: 'verb forms', usage: 'verb info', separable: 'separable', aliases: 'search forms', prepositions: 'prepositions', register: 'style', note_mm: 'note', komparativ: 'comparative', superlativ: 'superlative', pluralOnly: 'only plural', noArticle: 'no article' }
export function changedFields(a, b) {
  if (!a || !b) return []
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(get(a, k), get(b, k)))
}
export const spoken = w => w ? ((w.type === 'noun' && w.article && !w.noArticle ? w.article + ' ' : '') + w.german) : ''

// ---- a change and the games ----
const TOKS = s => s.match(/[\p{L}]+(?:-[\p{L}]+)*/gu) || []
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function gapFits(de, tok) {                           // the rules the gap sentences were chosen by
  if (!de || de.length > 95 || /[„“"»«…]/.test(de)) return false
  const t = TOKS(de), n = (de.match(new RegExp('(^|[^\\p{L}-])' + esc(tok) + '(?![\\p{L}-])', 'gu')) || []).length
  return n === 1 && t.length >= 3 && t.length <= 15 && !(t[0] === tok && !/^\p{Lu}/u.test(tok))
}
const parts = s => s.trim().replace(/\.$/, '').split(' ')
function orderFits(a, b) {                            // the same sentence with one word corrected
  const x = parts(a), y = parts(b)
  return x.length === y.length && /\.$/.test(a.trim()) === /\.$/.test(b.trim()) && x.filter((t, i) => t !== y[i]).length <= 1
}
// Key-level operations on the side files: { file, sec, key, from, to }; "to" undefined = remove
const op = (file, sec, key, from, to) => ({ file, sec, key, from, to })
export function linkOps(side, before, after) {
  const s = side.spiele, ops = [], lost = new Set(), kept = new Set(), id = before && before.id, nid = after && after.id
  if (!before) {                                      // new word: only the voice is missing
    return { ops: [...voiceOps(side, before, after)], lost: [], kept: [] }
  }
  const work = {}                                     // the entries of this word as they will be
  for (const g of GAMES) work[g] = clone(get(s[g], id))
  const refs = { bau: [], hoer: [] }
  for (const g of ['bau', 'hoer']) for (const k of Object.keys(s[g])) if (k !== id && s[g][k].includes(id)) refs[g].push(k)
  const drop = (g, why) => { if (work[g]) { work[g] = undefined; lost.add(why || g) } }
  const dropRefs = g => { const l = refs[g]; for (const k of l) { const v = s[g][k]; ops.push(op('spiele', g, k, clone(v), g === 'bau' ? undefined : shorter(v.filter(x => x !== id)))); if (g === 'bau') lost.add(g) } refs[g] = [] }
  const shorter = l => l.length > 1 ? l : undefined
  if (!after) { for (const g of GAMES) work[g] = undefined; dropRefs('bau'); dropRefs('hoer'); lost.clear() }
  else {
    const word = before.german !== after.german, art = before.article !== after.article || !!before.noArticle !== !!after.noArticle
    for (const g of ['luecke', 'satz']) {
      const r = work[g]; if (!r) continue
      const old = before.examples[r[0]], list = after.examples || []
      if (!old) { drop(g); continue }
      let j = list.findIndex(x => x.de === old.de)
      if (j < 0) {
        const c = list.length >= before.examples.length ? list[r[0]] : null
        if (c && (g === 'luecke' ? gapFits(c.de, r[1]) : orderFits(old.de, c.de))) j = r[0]
      }
      if (j < 0 || !list[j].mm) { drop(g); continue }
      if (g === 'luecke' && word && r[1] === before.german) { drop(g); continue }
      r[0] = j; kept.add(g)
      if (g === 'luecke' && art && /^n(der|die|das)$/.test(r[2])) { if (after.article) r[2] = 'n' + after.article; else drop(g) }
    }
    if (word || art) { drop('hoer'); dropRefs('hoer'); if (word) { drop('bau'); dropRefs('bau') } else {
      const e = work.bau; if (e) { const h = side.words && side.words(e[1]); if (!h || h.article !== after.article) drop('bau') }
      const bad = refs.bau.filter(k => s.bau[k][1] === id); if (bad.length) { const keep = refs.bau.filter(k => !bad.includes(k)); refs.bau = bad; dropRefs('bau'); refs.bau = keep }
    } }
  }
  if (nid !== id) {                                   // new ID (or deleted): move the entries
    for (const g of GAMES) { const o = get(s[g], id); if (o !== undefined) ops.push(op('spiele', g, id, clone(o), undefined)); if (nid && work[g] !== undefined) ops.push(op('spiele', g, nid, undefined, work[g])) }
    if (nid) for (const g of ['bau', 'hoer']) for (const k of refs[g]) ops.push(op('spiele', g, k, clone(s[g][k]), s[g][k].map(x => x === id ? nid : x)))
    for (const c of side.kategorien.categories) if (c.words.includes(id)) { ops.push(op('kategorien', c.id, id, true, undefined)); if (nid) ops.push(op('kategorien', c.id, nid, undefined, true)) }
    if (has(side.review, id)) { ops.push(op('review', '', id, clone(side.review[id]), undefined)); if (nid) ops.push(op('review', '', nid, undefined, clone(side.review[id]))) }
  } else for (const g of GAMES) { const o = get(s[g], id); if (!same(o, work[g])) ops.push(op('spiele', g, id, clone(o), work[g])) }
  // notes for the next build of the app
  const oldG = get(side.todo.games, id), l = [...lost].filter(g => GAMES.includes(g))
  if (nid && (l.length || oldG)) { const all = [...new Set([...(oldG || []), ...l])]; if (nid !== id && oldG) ops.push(op('todo', 'games', id, clone(oldG), undefined)); if (!(nid === id && same(oldG, all))) ops.push(op('todo', 'games', nid, nid === id ? clone(oldG) : undefined, all)) }
  else if (!nid && oldG) ops.push(op('todo', 'games', id, clone(oldG), undefined))
  ops.push(...voiceOps(side, before, after))
  return { ops, lost: l, kept: [...kept] }
}
const pack = w => w.cefr === 'A1' || w.cefr === 'A2' ? 'a' : 'b'       // the voices are stored in two sets
export function voiceWhy(before, after) {
  if (!before) return 'new'
  if (before.id !== after.id) return 'id'
  if (spoken(before) !== spoken(after)) return 'word'
  return pack(before) !== pack(after) ? 'level' : ''
}
function voiceOps(side, before, after) {
  const v = side.todo.voice, id = before && before.id, nid = after && after.id, old = id ? get(v, id) : undefined, out = []
  if (!after) return old ? [op('todo', 'voice', id, clone(old), undefined)] : []
  // "was": what the existing recording belongs to; when the word is back to that, nothing is left to do
  const was = old ? old.was : before ? { id, say: spoken(before), set: pack(before) } : null
  const now = { id: nid, say: spoken(after), set: pack(after) }
  const next = was && same(was, now) ? undefined : { say: now.say, was: was || null }
  if (id && id !== nid && old) out.push(op('todo', 'voice', id, clone(old), undefined))
  const at = id === nid ? old : get(v, nid)
  if (!same(at, next)) out.push(op('todo', 'voice', nid, clone(at), next))
  return out
}
// apply operations; those that do not fit any more (somebody else changed it) are left out and counted
export function applyOps(side, ops) {
  let skipped = 0
  for (const o of ops) {
    if (o.file === 'kategorien') {
      const c = side.kategorien.categories.find(x => x.id === o.sec); if (!c) { skipped++; continue }
      const i = c.words.indexOf(o.key)
      if (o.to && i < 0) c.words.push(o.key); else if (!o.to && i >= 0) c.words.splice(i, 1)
      continue
    }
    const box = o.sec ? side[o.file][o.sec] : side[o.file], now = get(box, o.key)
    if (same(now, o.to)) continue
    if (!same(now, o.from)) { skipped++; continue }
    if (o.to === undefined) delete box[o.key]; else box[o.key] = clone(o.to)
  }
  return skipped
}

// ---- merging: my changes on top of the newest data ----
// changes: [{ key, file, before, after }]  before = null: new word, after = null: deleted
export function merge(latest, changes, ops) {
  const out = {}, conflicts = [], at = {}
  for (const f of WORD_FILES) { out[f] = latest[f].slice(); out[f].forEach((w, i) => { at[w.id] = [f, i] }) }
  for (const f of SIDE_FILES) out[f] = clone(latest[f])
  const side = { kategorien: out.kategorien, spiele: out.spiele, review: out.review, todo: out.todo, words: id => has(at, id) ? out[at[id][0]][at[id][1]] : null }
  const gone = new Set(), done = [], notes = []
  for (const c of changes) {
    const p = c.before ? get(at, c.before.id) : null, cur = p ? out[p[0]][p[1]] : null
    if (c.before && !cur) {
      if (!c.after) continue                          // already deleted there
      conflicts.push({ key: c.key, kind: 'deleted', mine: c.after, theirs: null }); continue
    }
    if (c.after && has(at, c.after.id) && (!c.before || c.before.id !== c.after.id)) {
      const t = at[c.after.id], there = out[t[0]][t[1]]
      if (!c.before && same(there, c.after)) continue
      if (!gone.has(there)) { conflicts.push({ key: c.key, kind: 'id', mine: c.after, theirs: there }); continue }
    }
    let after = c.after
    if (c.before && !same(cur, c.before)) {
      if (same(cur, c.after)) continue
      if (!c.after) { conflicts.push({ key: c.key, kind: 'changed', mine: null, theirs: cur }); continue }
      const mine = changedFields(c.before, c.after), theirs = changedFields(c.before, cur), both = mine.filter(k => theirs.includes(k) && !same(get(cur, k), get(c.after, k)))
      if (both.length) { conflicts.push({ key: c.key, kind: 'changed', mine: c.after, theirs: cur, fields: both }); continue }
      const m = clone(cur); for (const k of mine) if (has(c.after, k)) m[k] = clone(c.after[k]); else delete m[k]
      after = ordered(m, cur)
    }
    const l = c.raw && same(cur, c.before) ? { ops: [], lost: [], raw: true } : linkOps(side, cur, after)      // raw: an undo brings its own operations
    applyOps(side, l.ops)
    if (l.lost.length) notes.push({ id: after.id, lost: l.lost })
    if (!after) { gone.add(cur); out[p[0]][p[1]] = null; delete at[cur.id] }
    else if (!cur) { out[c.file].push(after); at[after.id] = [c.file, out[c.file].length - 1] }
    else { out[p[0]][p[1]] = after; if (cur.id !== after.id) { delete at[cur.id]; at[after.id] = p } }
    done.push({ key: cur ? cur.id : after.id, file: c.file, before: cur, after, ...(l.raw ? { raw: true } : {}) })
  }
  for (const f of WORD_FILES) out[f] = out[f].filter(Boolean)
  const skipped = applyOps(side, ops || [])
  return { data: out, conflicts, done, notes, skipped }
}
// the differences between two versions, as changes that lead from a to b (used to undo an earlier save)
export function diff(a, b) {
  const changes = [], ops = [], idx = d => { const m = new Map(); for (const f of WORD_FILES) d[f].forEach(w => m.set(w.id, [f, w])); return m }
  const A = idx(a), B = idx(b)
  A.forEach(([f, w], id) => { const y = B.get(id); if (!y) changes.push({ key: id, file: f, before: w, after: null, raw: true }); else if (!same(w, y[1])) changes.push({ key: id, file: f, before: w, after: y[1], raw: true }) })
  B.forEach(([f, w], id) => { if (!A.has(id)) changes.push({ key: id, file: f, before: null, after: w, raw: true }) })
  const box = (file, sec, x, y) => { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(get(x, k), get(y, k))) ops.push(op(file, sec, k, clone(get(x, k)), clone(get(y, k)))) }
  for (const g of GAMES) box('spiele', g, a.spiele[g], b.spiele[g])
  box('todo', 'voice', a.todo.voice, b.todo.voice); box('todo', 'games', a.todo.games, b.todo.games); box('review', '', a.review, b.review)
  for (const c of a.kategorien.categories) { const d = b.kategorien.categories.find(x => x.id === c.id); if (!d) continue; const p = new Set(c.words), q = new Set(d.words); c.words.forEach(i => { if (!q.has(i)) ops.push(op('kategorien', c.id, i, true, undefined)) }); d.words.forEach(i => { if (!p.has(i)) ops.push(op('kategorien', c.id, i, undefined, true)) }) }
  return { changes, ops }
}
export function commitText(done, extra) {
  const name = d => d.after ? (d.before ? '' : '+') + d.after.german : '−' + d.before.german, n = done.length
  const head = n ? (n === 1 ? '1 word: ' : n + ' words: ') + done.slice(0, 6).map(name).join(', ') + (n > 6 ? ' …' : '') : extra || 'Notes and topics'
  const body = done.slice(0, 200).map(d => (d.after || d.before).id + ': ' + (!d.before ? 'new' : !d.after ? 'deleted' : changedFields(d.before, d.after).map(k => FIELD[k] || k).join(', ')))
  return head + (body.length ? '\n\n' + body.join('\n') : '') + (n && extra ? '\n\n' + extra : '')
}

// ---- search ----
export const fold = s => String(s || '').toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/[-‐'’.,;:!?()…]/g, '').replace(/\s+/g, ' ').trim()

// ---- checks ----
export const CHECKS = {
  dup: ['Same ID twice', 'Breaks saved words in the app.', 'err'],
  miss: ['Something is missing', 'No meaning, English, level, example, article or verb forms.', 'err'],
  pron: ['No pronunciation (A1–B2)', 'All A1–B2 words should have one.', 'err'],
  half: ['Pronunciation not complete', 'Burmese, stress or IPA is missing.', 'warn'],
  link: ['Game or topic points to nothing', 'A word or a sentence that is not there any more.', 'err'],
  space: ['Extra spaces', 'At the beginning or end, or two in a row.', 'warn', 'text'],
  uni: ['Burmese signs in the wrong order', 'Looks the same, but the search does not find it.', 'warn', 'text'],
  zaw: ['Zawgyi text', 'Typed in Zawgyi instead of Unicode.', 'err'],
  spell: ['Burmese spelling', 'စျေး instead of ဈေး, or မှု့ instead of မှု.', 'warn', 'spell'],
  mark: ['Meaning ends with ။', 'Meanings have no sentence mark.', 'warn'],
  latin: ['Latin letters in a Burmese meaning', '', 'warn'],
  parts: ['Pronunciation: number of parts', 'Burmese and stress have a different number of “·”. Often fine (-tion).', 'info'],
  punct: ['Example without a sentence mark', 'German should end with . ! ? and Burmese with ။', 'info'],
  brack: ['No space before a bracket', '', 'info']
}
export const fixSpell = s => s.split('စျေး').join('ဈေး').split('မှု့').join('မှု')
export function mapTexts(w, fn) {
  const o = clone(w), l = a => a && a.map(fn)
  for (const k of ['german', 'plural', 'note_mm', 'usage', 'komparativ', 'superlativ']) if (typeof o[k] === 'string') o[k] = fn(o[k])
  o.meanings = l(o.meanings) || []; o.english = l(o.english) || []; if (o.aliases) o.aliases = l(o.aliases)
  o.examples = (o.examples || []).map(x => ({ ...x, de: fn(x.de || ''), mm: fn(x.mm || '') }))
  if (o.pronunciation) for (const k of Object.keys(o.pronunciation)) o.pronunciation[k] = fn(o.pronunciation[k])
  return o
}
export function runChecks(words, side) {              // words: [{ w, f }]
  const C = {}; for (const k of Object.keys(CHECKS)) C[k] = []
  const ids = new Map(); words.forEach(r => ids.set(r.w.id, (ids.get(r.w.id) || 0) + 1))
  const by = new Map(words.map(r => [r.w.id, r.w])), zaw = /(^|[\s(၊။])\u1031[\u1000-\u1021]/, my = /[\u1000-\u109f]/
  for (const { w } of words) {
    const add = (k, m) => C[k].push({ id: w.id, m })
    if (ids.get(w.id) > 1) add('dup', w.id)
    const none = []
    if (!w.meanings || !w.meanings.length) none.push('Burmese meaning'); if (!w.english || !w.english.length) none.push('English'); if (!w.cefr) none.push('level'); if (!w.type) none.push('type')
    if (!w.examples || !w.examples.length) none.push('example'); if (w.type === 'noun' && !w.article) none.push('article'); if (w.type === 'verb' && !w.forms) none.push('verb forms')
    if (none.length) add('miss', none.join(', '))
    const p = w.pronunciation
    if (!p) { if (/^[AB]/.test(w.cefr || '')) add('pron', w.cefr) }
    else { const m = ['mm', 'stress', 'ipa'].filter(k => !p[k]); if (m.length) add('half', m.map(k => ({ mm: 'Burmese', stress: 'stress', ipa: 'IPA' })[k]).join(', ') + ' missing')
      else if (p.mm.split('·').length !== p.stress.split('·').length) add('parts', p.stress + ' – ' + p.mm) }
    const T = []; mapTexts(w, s => { T.push(s); return s })
    if (T.some(s => s !== s.trim() || /\s{2,}/.test(s))) add('space', T.find(s => s !== s.trim() || /\s{2,}/.test(s)))
    if (T.some(s => my.test(s) && s !== s.normalize('NFC'))) add('uni', '')
    const z = T.find(s => zaw.test(s)); if (z) add('zaw', z)
    const q = T.find(s => fixSpell(s) !== s); if (q) add('spell', q)
    for (const m of w.meanings || []) { if (/။\s*$/.test(m)) add('mark', m); if (/[A-Za-z]/.test(m.replace(/\([^)]*\)/g, ''))) add('latin', m); if (/[^\s(]\(/.test(m)) add('brack', m) }
    for (const x of w.examples || []) { if (x.de && !/[.!?…"”»)]$/.test(x.de.trim())) add('punct', x.de); else if (x.mm && !/[။!?…"”)]$/.test(x.mm.trim())) add('punct', x.mm) }
  }
  const s = side.spiele, bad = (id, m) => C.link.push({ id: by.has(id) ? id : null, m: by.has(id) ? m : id + ': ' + m })
  for (const g of GAMES) for (const id of Object.keys(s[g])) {
    const w = by.get(id), v = s[g][id]
    if (!w) { bad(id, g + ', word is gone'); continue }
    if (g === 'luecke' || g === 'satz') { const e = (w.examples || [])[v[0]]; if (!e) bad(id, 'sentence ' + (v[0] + 1) + ' is gone'); else if (g === 'luecke' && !new RegExp('(^|[^\\p{L}-])' + esc(v[1]) + '(?![\\p{L}-])', 'u').test(e.de)) bad(id, '“' + v[1] + '” is not in the sentence') }
    else for (const x of v) if (!by.has(x)) bad(id, x + ' is gone')
  }
  for (const c of side.kategorien.categories) for (const id of c.words) if (!by.has(id)) bad(id, 'topic ' + c.de)
  return C
}
