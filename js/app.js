// WortTrek editor: screens. The rules about data are in core.js.
import * as C from './core.js'
import { GitHub, GitHubError } from './github.js'
import * as store from './store.js'
import { speak } from './voice.js'

export const VERSION = '6.0.0'
const HOME = { owner: 'luciustariq', repo: 'WortTrek-Dictionary', branch: 'main', dir: 'data' }
const $ = id => document.getElementById(id)
const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`
const TNAME = { noun: 'Noun', verb: 'Verb', modal_verb: 'Modal verb', adjective: 'Adjective', adverb: 'Adverb', preposition: 'Preposition', conjunction: 'Conjunction', pronoun: 'Pronoun', article: 'Article', particle: 'Particle', interjection: 'Interjection', number: 'Number', phrase: 'Phrase' }
const GNAME = { luecke: 'Lückentext', satz: 'Satz bauen', bau: 'Wort-Bau', hoer: 'Hör genau!' }
const words = (n, one = 'word') => n.toLocaleString('en') + ' ' + one + (n === 1 ? '' : 's')

// ---- state ----
let base = null                          // { commit, tree, shas, data }: the data as it is on GitHub (or in the opened files)
let conn = null                          // { owner, repo, branch, dir, token }
let gh = null
const changes = new Map()                // key -> { key, file, before, after, raw, bad }
let ops = []                             // open changes of topics and notes, and those of an undo
let rows = [], byKey = new Map(), byId = new Map()
let sel = null, draft = null, busy = false
const F = { q: '', show: 'all', type: 'all', level: 'all' }
let found = [], shownN = 0

const side = () => ({ ...pick(base.data, C.SIDE_FILES), words: id => byId.has(id) ? byId.get(id).w : null })
const pick = (o, l) => Object.fromEntries(l.map(k => [k, o[k]]))
const own = o => o.file === 'kategorien' || o.file === 'review'          // the others (games, to-do list) only come along with an undo
const openCount = () => { const n = changes.size + new Set(ops.filter(o => own(o) && !changes.has(o.key)).map(o => o.key)).size; return n || (ops.length ? 1 : 0) }
const touched = k => changes.has(k) || ops.some(o => o.key === k && own(o))

function build() {
  rows = []; byKey = new Map(); byId = new Map()
  const add = r => { rows.push(r); byKey.set(r.key, r); if (!r.gone) byId.set(r.w.id, r) }
  for (const f of C.WORD_FILES) for (const w of base.data[f]) { const c = changes.get(w.id); add({ key: w.id, f, base: w, w: c && c.after || w, gone: !!c && !c.after }) }
  for (const c of changes.values()) if (!byKey.has(c.key)) add({ key: c.key, f: c.file, base: null, w: c.after, gone: false })
}
// Every change is written to the device at once. When the page is closed, a second copy goes to localStorage,
// because that is finished even if the browser stops the page in the same moment. "n" says which one is newer.
let n = 0, writing = null, again = false, againAll = false, errAll = false, errOpen = false
const openState = () => ({ n: ++n, changes: [...changes.values()], ops })
const uiState = () => ({ sel, F, view: document.body.dataset.view || '' })
function persist(all) {
  again = true; if (all) againAll = true
  return writing || (writing = (async () => {
    while (again) {
      const a = againAll; again = againAll = false
      let bad = false
      try { await store.put({ ...(a ? { base: base || undefined, conn: conn || undefined } : {}), open: openState(), ui: uiState() }) } catch (err) { bad = true }
      const was = errAll || errOpen; errOpen = bad; if (a) errAll = bad
      if ((errAll || errOpen) !== was && document.body.dataset.screen === 'app') status()
    }
    writing = null
  })())
}
const flush = () => { if (!base) return; typed.flush(); persist(); try { localStorage.setItem('wte_open', JSON.stringify(openState())) } catch (err) {} }

// ---- small things ----
let toastT
const tbox = $('toast')
function toast(t, err) { const x = tbox; (dlg.open ? dlg : document.body).append(x); x.textContent = t; x.className = 'toast on' + (err ? ' err' : ''); x.onclick = null; clearTimeout(toastT); toastT = setTimeout(() => { x.className = 'toast' }, err ? 5500 : 2600) }
const dlg = $('dlg')
let onClose = null
function show(title, body, foot, locked) {
  dlg.innerHTML = `<div class="dh"><h2 id="dlg-t">${e(title)}</h2>${locked ? '' : `<button class="ib" data-act="close" aria-label="Close">${ic('x')}</button>`}</div><div class="db" tabindex="-1">${body}</div>${foot ? `<div class="df">${foot}</div>` : ''}`
  dlg.dataset.locked = locked ? '1' : ''
  if (tbox.parentNode !== document.body) dlg.append(tbox)
  if (!dlg.open) dlg.showModal()
  dlg.querySelector('.db').focus({ preventScroll: true })
}
function close(v) { const f = onClose; onClose = null; document.body.append(tbox); if (dlg.open) dlg.close(); if (f) f(v) }
dlg.addEventListener('cancel', ev => { ev.preventDefault(); if (!dlg.dataset.locked) close(null) })
dlg.addEventListener('click', ev => { if (ev.target === dlg && !dlg.dataset.locked) close(null) })
const ask = (title, text, yes, red) => new Promise(ok => { onClose = v => ok(v === 'yes'); show(title, `<p>${text}</p>`, `<button class="btn" data-act="close">Cancel</button><button class="btn ${red ? 'red' : 'pri'}" data-act="answer" data-v="yes">${e(yes)}</button>`) })
const wait = t => show(t, `<div class="spin"></div><p id="step" style="text-align:center"></p>`, '', true)
const step = t => { const x = $('step'); if (x) x.textContent = t }

// ---- start screen ----
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
const keyUrl = c => 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'WortTrek Editor', description: 'Only for the WortTrek editor. Project: ' + c.repo, target_name: c.owner, expires_in: '366', contents: 'write' })
function keySteps(c) {
  return `<ol><li>Open the <a class="btn sm" href="${e(keyUrl(c))}" target="_blank" rel="noopener noreferrer">${ic('external-link')}GitHub key page</a><br>Most of it is already filled in.</li>
    <li>At <b>Repository access</b> choose <b>Only select repositories</b>, then <b>${e(c.repo)}</b>.</li><li>Tap <b>Generate token</b> at the bottom and copy the key.</li><li>Paste it here:</li></ol>
    <input class="in" id="key" type="password" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="GitHub key">`
}
function startScreen(msg) {
  document.body.dataset.screen = 'start'
  const c = conn || HOME
  $('start').innerHTML = `<div class="sc"><img src="icons/icon-192.png" alt="" width="64" height="64" style="border-radius:16px"><h1>WortTrek Editor</h1><p>Edit the words of the WortTrek dictionary.</p>
    ${isIOS && !installed() ? '<div class="box tip"><h2>First: put the editor on your Home Screen</h2><p>Tap <b>Share</b>, then <b>Add to Home Screen</b>, and open it from there. In Safari itself, the iPhone may delete the key and unsaved changes after some days.</p></div>' : ''}
    <div class="box"><h2>Open from GitHub</h2><p>You need a key from GitHub, only once. It stays on this device. Never send it to anybody.</p>${keySteps(c)}
    <p id="key-err" class="warn" role="alert">${e(msg || '')}</p>
    <button class="btn pri wide" data-act="connect">Open the dictionary</button>
    <details><summary>Other project</summary><label class="l"><span>Owner / project</span><input class="in" id="c-repo" value="${e(c.owner + '/' + c.repo)}" autocapitalize="off" spellcheck="false"></label><div class="g two" style="margin-top:10px"><label class="l"><span>Branch</span><input class="in" id="c-branch" value="${e(c.branch)}" autocapitalize="off" spellcheck="false"></label><label class="l"><span>Folder</span><input class="in" id="c-dir" value="${e(c.dir)}" autocapitalize="off" spellcheck="false"></label></div></details></div>
    <div class="box"><h2>Without GitHub</h2><p>Open the JSON files from this device: verben, nomen, adjektive and andere. If you also choose kategorien and spiele, topics and games are checked too.</p><button class="btn wide" data-act="pick-files">Choose files</button><input type="file" id="files" accept=".json,application/json" multiple hidden></div>
    ${base ? '<button class="btn wide" data-act="to-app">Back to the words</button>' : ''}</div>`
  $('files').addEventListener('change', ev => openFiles([...ev.target.files]))
}
async function connect(token, where) {
  const c = { ...where, token }
  const g = new GitHub(c)
  wait('Opening the dictionary')
  try {
    const head = await g.head(), latest = await g.load(head, base && base.commit ? base : null, (n, m) => step(m ? `${n} of ${m} files` : ''))
    const old = conn; conn = c; gh = g
    if (!(await take(latest))) { conn = old; gh = old && new GitHub(old); return close() }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {})
    close(); appScreen()
  } catch (err) { close(); fail(err, t => { const x = $('key-err'); if (x) x.textContent = t }) }
}
function fail(err, put) {
  const t = err instanceof GitHubError ? err.message : 'Something went wrong: ' + (err && err.message || err)
  if (!(err instanceof GitHubError)) console.error(err)
  if (put) put(t); else toast(t, true)
}
async function openFiles(list) {
  const data = {}
  try {
    for (const f of list) {
      const d = JSON.parse((await f.text()).replace(/^\uFEFF/, '')), n = f.name.toLowerCase()
      const name = [...C.WORD_FILES, ...C.SIDE_FILES].find(k => n.includes(k)) || (Array.isArray(d) && d.length ? C.fileOfType(d[0].type) : '')
      if (!name || !C.checkFile(name, d)) throw new Error(f.name + ' is not one of the dictionary files.')
      data[name] = d
    }
    const none = C.WORD_FILES.filter(f => !data[f]); if (none.length) throw new Error('Please choose all four files. Missing: ' + none.join(', '))
  } catch (err) { return toast(err instanceof SyntaxError ? 'This file is not in order.' : err.message, true) }
  for (const f of C.SIDE_FILES) if (!data[f]) data[f] = C.emptySide(f)
  if (await take({ commit: null, tree: null, shas: {}, data })) { conn = null; gh = null; persist(true); appScreen() }
}

// ---- newer data under the open changes ----
// Returns false when the user stopped at a conflict.
async function take(latest) {
  if (changes.size || ops.length) {
    for (;;) {
      const r = C.merge(latest.data, [...changes.values()], allOps())
      if (!r.conflicts.length) {
        const keep = new Map([...changes].filter(([, c]) => c.bad))
        changes.clear(); r.done.forEach(d => { const c = { ...d }; changes.set(c.key, c) })
        keep.forEach((c, k) => { if (changes.has(k)) changes.get(k).bad = c.bad })
        ops = liveOps(latest.data, ops)
        break
      }
      if (!(await solve(r.conflicts, latest.data))) return false
    }
  }
  base = latest; build(); draft = null
  if (sel && !byKey.has(sel)) sel = byId.has(sel) ? byId.get(sel).key : null
  await persist(true)
  return true
}
function liveOps(d, l) {                 // operations that still change something
  return l.filter(o => {
    if (o.file === 'kategorien') { const c = d.kategorien.categories.find(x => x.id === o.sec); return c && c.words.includes(o.key) !== !!o.to }
    const box = o.sec ? d[o.file][o.sec] : d[o.file], now = C.has(box, o.key) ? box[o.key] : undefined
    return !C.same(now, o.to) && C.same(now, o.from)
  })
}
const val = v => v === undefined ? '–' : typeof v === 'string' ? v : typeof v === 'boolean' ? (v ? 'yes' : 'no') : Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : x.de + ' = ' + x.mm).join(' | ') || '–' : Object.values(v).map(x => typeof x === 'object' ? Object.values(x).join(', ') : x).join(' · ')
function solve(list) {
  return new Promise(ok => {
    onClose = v => ok(v === 'go')
    show('Changed in two places', `<p>These words were also changed on GitHub since you opened them. Which one should stay?</p>` + list.map((c, n) => {
      const w = c.mine || c.theirs, f = c.fields || []
      const what = c.kind === 'deleted' ? 'It was deleted on GitHub.' : c.kind === 'id' ? 'There is another word with the same ID now: ' + e(c.theirs.german) + '.' : !c.mine ? 'You deleted it, but it was changed on GitHub.' : f.map(k => `<div class="df1"><b>${e(C.FIELD[k] || k)}</b><br>Yours: ${e(val(c.mine[k]))}<br>GitHub: ${e(val(c.theirs[k]))}</div>`).join('')
      return `<div class="cg"><b>${e(w.german)}</b><div class="df1">${what}</div><div class="chips" style="margin-top:8px" data-n="${n}"><button data-act="side" data-v="mine" aria-pressed="true">Mine</button><button data-act="side" data-v="theirs" aria-pressed="false">GitHub</button></div></div>`
    }).join(''), `<button class="btn" data-act="close">Not now</button><button class="btn pri" data-act="answer" data-v="go">Go on</button>`)
    const old = onClose
    onClose = v => { if (v === 'go') dlg.querySelectorAll('[data-n]').forEach(x => settle(list[+x.dataset.n], x.querySelector('[aria-pressed=true]').dataset.v)); old(v) }
  })
}
function settle(x, v) {
  const c = changes.get(x.key); if (!c) return
  if (v === 'theirs') { changes.delete(x.key); ops = ops.filter(o => o.key !== x.key); return }
  if (x.kind === 'deleted') { c.before = null; c.raw = false } else if (x.kind === 'id') { c.after = { ...c.after, id: C.makeId(c.after.german, c.after.type, id => byId.has(id) || id === x.theirs.id) }; if (!c.before) { changes.delete(x.key); c.key = c.after.id; changes.set(c.key, c); ops.forEach(o => { if (o.key === x.key) o.key = c.key }) } }
  else if (!c.after) c.before = x.theirs
  else { const m = C.clone(x.theirs); for (const k of C.changedFields(c.before, c.after)) if (C.has(c.after, k)) m[k] = c.after[k]; else delete m[k]; c.before = x.theirs; c.after = m; c.raw = false }
}

// ---- list ----
function appScreen() {
  document.body.dataset.screen = 'app'; $('start').innerHTML = ''
  fillFilters(); $('q').value = F.q; list(true); openWord(sel, true); status()
}
const inShow = {
  all: () => true, mine: r => touched(r.key), nopron: r => !r.gone && !(r.w.pronunciation && r.w.pronunciation.mm), note: r => !!noteOf(r.key),
  voice: r => !r.gone && !!voiceTodo(r), games: r => C.has(base.data.todo.games, r.key), notopic: r => !r.gone && !topicsOf(r.key).length
}
const noteOf = k => { const n = C.has(base.data.review, k) ? base.data.review[k] : null; return n && !ops.some(o => o.file === 'review' && o.key === k && !o.to) ? n : null }
function topicsOf(k) {
  const s = new Set(base.data.kategorien.categories.filter(c => c.words.includes(k)).map(c => c.id))
  for (const o of ops) if (o.file === 'kategorien' && o.key === k) o.to ? s.add(o.sec) : s.delete(o.sec)
  return [...s]
}
let topicSet = null                      // quick answer for the filter
function voiceTodo(r) {
  const t = C.has(base.data.todo.voice, r.key) ? base.data.todo.voice[r.key] : null, c = changes.get(r.key)
  if (!c || !c.after) return t ? { old: t.was && t.was.say } : null
  const l = C.linkOps(side(), r.base, c.after).ops.filter(o => o.file === 'todo' && o.sec === 'voice'), n = l.find(o => o.key === c.after.id)
  const v = n ? n.to : t
  return v ? { old: v.was && v.was.say, now: v.say } : null
}
function fillFilters() {
  const n = k => rows.filter(inShow[k]).length
  topicSet = new Set(base.data.kategorien.categories.flatMap(c => c.words)); const nt = rows.filter(r => !r.gone && !topicSet.has(r.key)).length
  const o = [['all', 'All words'], ['nopron', `No pronunciation (${n('nopron')})`], ['note', `Notes to check (${n('note')})`], ['mine', `Not saved yet (${n('mine')})`], ['voice', `New voice needed (${n('voice')})`], ['games', `Taken out of a game (${n('games')})`]]
  if (base.data.kategorien.categories.length) o.push(['notopic', `No topic (${nt})`])
  const opt = (l, v) => l.map(([k, t]) => `<option value="${e(k)}"${k === v ? ' selected' : ''}>${e(t)}</option>`).join('')
  $('f-show').innerHTML = opt(o, F.show); $('f-type').innerHTML = opt([['all', 'All types'], ...C.TYPES.map(t => [t, TNAME[t]])], F.type); $('f-level').innerHTML = opt([['all', 'Level'], ...C.LEVELS.map(l => [l, l])], F.level)
  for (const k of ['show', 'type', 'level']) $('f-' + k).classList.toggle('on', F[k] !== 'all')
}
function entry(r) {
  if (r.sx && r.sx.w === r.w) return r.sx
  const w = r.w, low = l => (l || []).map(x => String(x).toLowerCase()), g = w.german.toLowerCase(), al = low(w.aliases), en = low(w.english), mm = low(w.meanings)
  return (r.sx = { w, g, id: w.id.toLowerCase(), fg: C.fold(g), al, fa: al.map(C.fold), fe: en.map(C.fold), mm, all: C.fold([g, w.id, ...al, ...en, ...mm].join(' ')), ex: C.fold((w.examples || []).map(x => x.de + ' ' + x.mm).join(' ')) + ' ' + (w.pronunciation ? w.pronunciation.mm || '' : '') })
}
function score(x, q, f) {
  if (x.g === q || x.id === q || x.al.includes(q)) return 100
  if (!f) return x.mm.some(m => m.includes(q)) ? 50 : 0
  if (x.fg === f || x.fa.includes(f)) return 90
  if (x.g.startsWith(q)) return 80
  if (x.fg.startsWith(f)) return 70
  if (x.fe.includes(f) || x.mm.includes(q)) return 65
  if (x.fa.some(a => a.startsWith(f))) return 60
  if (x.fe.some(a => a.startsWith(f)) || x.mm.some(a => a.startsWith(q))) return 50
  return x.all.includes(f) ? 20 : x.ex.includes(f) ? 8 : 0
}
function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 99
  let p = [], c = Array.from({ length: b.length + 1 }, (_, i) => i), pp
  for (let i = 1; i <= a.length; i++) { pp = p; p = c; c = [i]; for (let j = 1; j <= b.length; j++) { let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1); c[j] = v } }
  return c[b.length]
}
function search() {
  const q = F.q.trim().toLowerCase().normalize('NFC'), f = C.fold(q)
  const t = F.show === 'notopic' ? r => !r.gone && !topicSet.has(r.key) : inShow[F.show] || inShow.all
  const pool = rows.filter(r => (F.type === 'all' || r.w.type === F.type) && (F.level === 'all' || r.w.cefr === F.level) && t(r))
  if (!q) return { hit: pool, near: [] }
  const hit = pool.map(r => [score(entry(r), q, f), r]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || a[1].w.german.length - b[1].w.german.length).map(x => x[1])
  const max = f.length <= 3 ? 0 : f.length <= 7 ? 1 : 2
  let near = []
  if (hit.length < 3 && max && /^[\x00-\u024f]+$/.test(f)) { const h = new Set(hit); near = pool.filter(r => !h.has(r)).map(r => { const x = entry(r); return [Math.min(...[x.fg, ...x.fa, ...x.fe].map(s => dist(f, s, max))), r] }).filter(x => x[0] <= max).sort((a, b) => a[0] - b[0]).slice(0, 10).map(x => x[1]) }
  return { hit, near }
}
function rowHtml(r) {
  const w = r.w, c = changes.get(r.key)
  return `<button class="row${r.key === sel ? ' on' : ''}${r.gone ? ' del' : ''}" data-act="open" data-k="${e(r.key)}"><span><b lang="de">${e((w.article ? w.article + ' ' : '') + w.german)}</b><small lang="my">${e((w.meanings || [])[0] || '')}</small></span>${noteOf(r.key) ? ic('flag') : ''}${touched(r.key) ? `<i class="dot${c && c.bad ? ' bad' : ''}" title="Not saved yet"></i>` : ''}<span class="lv">${e(w.cefr || '')}</span></button>`
}
let nearAt = 0
function list(top) {
  const { hit, near } = search()
  found = [...hit, ...near]; nearAt = near.length ? hit.length : -1; shownN = 0
  const box = $('rows'), y = box.scrollTop, want = top ? 60 : Math.max(60, box.querySelectorAll('.row').length)
  box.innerHTML = found.length ? '' : `<div class="none">${F.show === 'mine' && !F.q ? 'Everything is saved.' : 'No words found.'}${F.q && (F.show !== 'all' || F.type !== 'all' || F.level !== 'all') ? '<br><button class="btn" data-act="all" style="margin-top:14px">Search in all words</button>' : ''}</div>`
  more(want); box.scrollTop = top ? 0 : y
  $('count').textContent = words(hit.length) + (near.length ? ' + similar' : ''); pos()
}
function more(n) {
  if (shownN >= found.length) return
  let h = ''; const end = Math.min(found.length, shownN + n)
  for (let i = shownN; i < end; i++) h += (i === nearAt ? '<div class="sep">Did you mean …</div>' : '') + rowHtml(found[i])
  shownN = end; $('rows').insertAdjacentHTML('beforeend', h)
}
$('rows').addEventListener('scroll', () => { const b = $('rows'); if (b.scrollTop + b.clientHeight > b.scrollHeight - 900) more(80) }, { passive: true })
function redrawRow(k) { const x = [...$('rows').querySelectorAll('.row')].find(b => b.dataset.k === k); if (x && byKey.has(k)) x.outerHTML = rowHtml(byKey.get(k)) }
function mark() { $('rows').querySelectorAll('.row.on').forEach(x => x.classList.remove('on')); const x = [...$('rows').querySelectorAll('.row')].find(b => b.dataset.k === sel); if (x) { x.classList.add('on'); x.scrollIntoView({ block: 'nearest' }) } }
function pos() { const i = found.findIndex(r => r.key === sel); if (i >= 0) lastAt = i; $('pos').textContent = i < 0 ? '' : (i + 1).toLocaleString('en') + ' of ' + found.length.toLocaleString('en') }

// ---- the word ----
function openWord(k, quiet) {
  typed.flush()
  const y = quiet && k && k === sel ? $('ed').scrollTop : 0
  sel = k && byKey.has(k) ? k : null
  document.body.classList.toggle('nosel', !sel)
  if (!sel) { draft = null; $('ed').innerHTML = '<div class="none" style="padding-top:22vh">Choose a word on the left.</div>'; view(''); pos(); return }
  const r = byKey.get(sel); draft = C.clone(r.w); idOpen = false
  render(); $('ed').scrollTop = y; if (F.show === 'nopron' && !quiet) toPron = true; mark(); pos(); if (!quiet) view('word'); if (toPron) { toPron = false; $('ed').scrollTop = $('pron') ? $('pron').offsetTop - $('ed').offsetTop - 10 : 0 } status(); persist()
}
let toPron = false, lastAt = 0
function view(v) { if (v) document.body.dataset.view = v; else delete document.body.dataset.view }
let idOpen = false
const at = (o, p) => p.split('.').reduce((x, k) => x == null ? undefined : x[k], o)
const ta = (p, cls, lang, ph) => `<textarea class="ta ${cls || ''}" rows="1" data-p="${p}" lang="${lang}" aria-label="${e(ph)}" placeholder="${e(ph)}" autocapitalize="off" spellcheck="${lang === 'my' ? 'false' : 'true'}">${e(at(draft, p))}</textarea>`
const inp = (label, p, lang = 'de') => `<label class="l"><span>${e(label)}</span><input class="in" data-p="${p}" lang="${lang}" value="${e(at(draft, p))}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>`
const rowsOf = (key, cls, lang, ph) => (draft[key] || []).map((_, i) => `<div class="r">${ta(key + '.' + i, cls, lang, ph)}<button class="ib" data-act="del-item" data-l="${key}" data-i="${i}" aria-label="Delete">${ic('x')}</button></div>`).join('')
const listBox = (key, title, cls, lang, ph, add) => `<div class="s"><h3>${title}</h3>${rowsOf(key, cls, lang, ph)}<button class="add" data-act="add-item" data-l="${key}">+ ${add}</button></div>`
const opts = (l, v) => l.map(([k, t]) => `<option value="${e(k)}"${k === (v || '') ? ' selected' : ''}>${e(t)}</option>`).join('')
const KEYS = { mm: ['·', '်', 'ျ', 'ြ', 'း', '့'], stress: ['·', 'ä', 'ö', 'ü'], ipa: 'ˈ ˌ ː ə ɐ ɐ̯ ʁ ʃ ç ŋ ɛ ɪ ɪ̯ ɔ ʊ ʊ̯ ʏ ø œ ʔ ɡ t͡s n̩ l̩'.split(' ') }
function render() {
  const w = draft, r = byKey.get(sel), isNew = !r.base, note = noteOf(sel), inGames = usedIn(r)
  if (r.gone) { $('ed').innerHTML = `<div class="note err"><b>${e(r.w.german)}</b>This word will be deleted with the next save.<br><button class="btn" data-act="undo">${ic('undo-2')}Keep the word</button></div>`; return }
  const verb = w.type === 'verb' || w.forms, noun = w.type === 'noun', adj = w.type === 'adjective'
  const p = ['ich', 'du', 'er', 'wir', 'ihr', 'sie'], pn = { er: 'er / sie / es', sie: 'sie / Sie' }
  const exs = (w.examples || []).map((x, i) => `<div class="ex"><div><span>Example ${i + 1}${inGames.filter(g => g[1] === i).map(g => `<span class="tag">${GNAME[g[0]]}</span>`).join('')}</span><button class="ib" data-act="del-ex" data-i="${i}" aria-label="Delete example ${i + 1}">${ic('x')}</button></div>${ta('examples.' + i + '.de', '', 'de', 'German')}${ta('examples.' + i + '.mm', 'mm', 'my', 'Burmese')}</div>`).join('')
  const tp = topicsOf(sel)
  $('ed').innerHTML = `
    <div class="h">${ta('german', '', 'de', 'German word')}<button class="btn" data-act="hear" data-r="1" aria-label="Hear the word">${ic('volume-2')}</button><button class="btn" data-act="hear" data-r="0.7" aria-label="Hear the word slowly">${ic('turtle')}</button></div>
    <div class="meta"><label class="l"><span>Type</span><select data-p="type" data-re="1">${opts([...(w.type ? [] : [['', 'Choose']]), ...C.TYPES.map(t => [t, TNAME[t]])], w.type)}</select></label><label class="l"><span>Level</span><select data-p="cefr">${opts([...(w.cefr ? [] : [['', '–']]), ...C.LEVELS.map(l => [l, l])], w.cefr)}</select></label></div>
    <div class="idr">${idOpen ? `<span>ID</span><input class="in" data-p="id" value="${e(w.id)}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="ID">` : `<span>ID <code>${e(w.id)}</code></span>${isNew ? '' : `<button class="btn sm" data-act="id" style="margin-left:auto">Change</button>`}`}</div>
    ${idOpen ? '<p class="hint">Careful: with a new ID, people lose this word from their saved words, and it needs a new voice.</p>' : ''}
    <div id="fx"></div>
    ${note ? `<div class="note${note.t === 'error' ? ' err' : ''}"><b>${note.t === 'error' ? 'Probably a mistake' : 'Please check'}</b>${e(note.n)}<br><button class="btn sm" data-act="note-done">${ic('check')}Done, remove this note</button></div>` : ''}
    ${noun ? `<div class="s"><h3>Noun</h3><div class="g two"><label class="l"><span>Article</span><select data-p="article">${opts([...(w.article ? [] : [['', 'Choose']]), ['der', 'der'], ['die', 'die'], ['das', 'das']], w.article)}</select></label>${inp('Plural', 'plural')}</div><label class="ck"><input type="checkbox" data-b="pluralOnly"${w.pluralOnly ? ' checked' : ''}>Only plural (die Eltern)</label><label class="ck"><input type="checkbox" data-b="noArticle"${w.noArticle ? ' checked' : ''}>Used without an article (Weihnachten)</label></div>` : ''}
    ${listBox('meanings', 'Burmese meaning', 'mm', 'my', 'Burmese', 'Burmese meaning')}
    ${listBox('english', 'English', '', 'en', 'English', 'English meaning')}
    <div class="s" id="pron"><h3>Pronunciation<small lang="de">${e(w.german)}</small><button class="ib" data-act="hear" data-r="1" aria-label="Hear the word">${ic('volume-2')}</button></h3>
      ${[['mm', 'Burmese', 'mm', 'my'], ['stress', 'Stress: capital letters = the strong part', '', 'de'], ['ipa', 'IPA', '', 'und-fonipa']].map(([k, t, c, l]) => `<label class="l"><span>${t}</span><input class="in ${c}" id="p-${k}" data-p="pronunciation.${k}" lang="${l}" value="${e(at(w, 'pronunciation.' + k))}" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${{ mm: 'အာ·ဘိုင်တ်', stress: 'AR·beit', ipa: '/ˈaʁbaɪ̯t/' }[k]}"></label><div class="keys" data-for="p-${k}">${KEYS[k].map(s => `<button type="button" data-act="sym" data-s="${e(s)}" tabindex="-1">${/[\u1000-\u109f]/.test(s) ? '\u25cc' + s : e(s)}</button>`).join('')}</div>`).join('')}
      <div id="parts"></div><div class="pv" id="pv"></div></div>
    <div class="s"><h3>Examples</h3>${exs}<button class="add" data-act="add-ex">+ Example</button><div id="gx"></div></div>
    ${verb ? `<div class="s"><h3>Verb</h3><div class="g">${p.map(x => inp(pn[x] || x, 'forms.präsens.' + x)).join('')}${inp('Preterite (ging)', 'forms.preterite')}${inp('Perfect (ist gegangen)', 'forms.perfect')}${inp('Konjunktiv I', 'forms.konjunktiv1')}${inp('Konjunktiv II', 'forms.konjunktiv2')}${inp('Imperative du', 'forms.imperative.du')}${inp('Imperative ihr', 'forms.imperative.ihr')}${inp('Imperative Sie', 'forms.imperative.sie')}${inp('Info (sein-Perfekt)', 'usage')}</div><label class="ck"><input type="checkbox" data-b="separable"${w.separable ? ' checked' : ''}>Separable (trennbar)</label></div>` : ''}
    ${adj ? `<div class="s"><h3>Adjective</h3><div class="g two">${inp('Comparative', 'komparativ')}${inp('Superlative', 'superlativ')}</div></div>` : ''}
    <div class="s"><h3>More</h3><label class="l"><span>Note in Burmese</span></label>${ta('note_mm', 'mm', 'my', 'Note in Burmese')}
      <label class="l"><span>Style</span><select data-p="register">${opts([['', 'Normal'], ...C.REGISTERS.map(x => [x, x]), ...(w.register && !C.REGISTERS.includes(w.register) ? [[w.register, w.register]] : [])], w.register)}</select></label>
      <label class="l"><span>Used with (auf + Akk)</span></label>${rowsOf('prepositions', '', 'de', 'auf + Akk')}<button class="add" data-act="add-item" data-l="prepositions">+ Preposition</button></div>
    ${base.data.kategorien.categories.length ? `<div class="s"><h3>Topics</h3><div class="chips">${base.data.kategorien.categories.map(c => `<button data-act="topic" data-c="${e(c.id)}" aria-pressed="${tp.includes(c.id)}">${e(c.de)}</button>`).join('')}</div></div>` : ''}
    <div class="s"><h3>Search forms</h3>${rowsOf('aliases', '', 'de', 'Other form')}<button class="add" data-act="add-item" data-l="aliases">+ Search form</button><p class="hint">Other forms people may type: ging, gegangen, Häuser.</p></div>
    <button class="btn red wide" data-act="del-word" style="margin-top:14px">${ic('trash-2')}Delete this word</button>`
  $('ed').querySelectorAll('.ta').forEach(grow); effects(); preview(); showParts()
}
const sizing = CSS.supports('field-sizing', 'content')
function grow(x) { if (sizing) return; x.style.height = 'auto'; x.style.height = x.scrollHeight + 2 + 'px' }
function usedIn(r) {                     // [game, example number as it is now]
  const s = base.data.spiele, id = r.key, out = []
  for (const g of ['luecke', 'satz']) { const v = C.has(s[g], id) ? s[g][id] : null, x = v && r.base && r.base.examples[v[0]]; if (x) { const i = (draft.examples || []).findIndex(y => y.de === x.de); out.push([g, i < 0 ? v[0] : i]) } }
  return out
}
function preview() {
  const x = $('pv'); if (!x || !draft) return
  const p = C.tidyWord(draft, byKey.get(sel).base).pronunciation || {}, l = [p.stress, p.ipa, p.mm].filter(Boolean)
  x.innerHTML = l.length ? 'In the app: ' + l.map(e).join(' · ') : 'No pronunciation yet.'
}
// parts of the word that already have a pronunciation: Arbeitsgruppe -> Arbeit, Gruppe
function showParts() {
  const box = $('parts'); if (!box) return
  const g = (draft.german || '').toLowerCase(); let l = []
  if (g.length > 4) {
    const c = rows.filter(r => r.key !== sel && !r.gone && r.w.pronunciation && r.w.pronunciation.mm && r.w.german.length > 2 && r.w.german.length < g.length && !/ /.test(r.w.german) && g.includes(r.w.german.toLowerCase())).sort((a, b) => b.w.german.length - a.w.german.length)
    const used = new Array(g.length).fill(false)
    for (const r of c) { const s = r.w.german.toLowerCase(), i = g.indexOf(s); if (used.slice(i, i + s.length).some(Boolean)) continue; used.fill(true, i, i + s.length); l.push([i, r]); if (l.length > 4) break }
    l.sort((a, b) => a[0] - b[0])
  }
  box.innerHTML = l.length ? `<p class="hint">Parts of this word, tap to add:</p><div class="parts">${l.map(([, r]) => `<button type="button" data-act="part" data-k="${e(r.key)}"><b lang="de">${e(r.w.german)}</b> <span class="mm" lang="my">${e(r.w.pronunciation.mm)}</span></button>`).join('')}</div>` : ''
}
function effects() {                     // what this change means for voice and games
  const fx = $('fx'), gx = $('gx'); if (!fx) return
  const r = byKey.get(sel), c = changes.get(sel); let a = '', b = ''
  if (c && c.bad) a += `<div class="note err"><b>Not ready to save</b>${c.bad.map(e).join('<br>')}</div>`
  const v = voiceTodo(r)
  if (v) a += `<div class="note"><b>New voice needed</b>${!v.old ? 'This word has no recorded voice yet.' : v.old !== C.spoken(r.w) ? `The recorded voice says “${e(v.old)}”.` : 'The recorded voice has to move to another place.'} Until then the phone reads it.</div>`
  if (c && c.after && r.base) { const l = C.linkOps(side(), r.base, c.after).lost; if (l.length) b = `<div class="note"><b>This change affects a game</b>This word will be taken out of ${l.map(g => GNAME[g]).join(', ')} until the next game update.</div>` }
  if (fx.innerHTML !== a) fx.innerHTML = a
  if (gx.innerHTML !== b) gx.innerHTML = b
}

// ---- typing -> open change ----
const typed = (() => { let t = 0; const run = () => { t = 0; commitDraft() }; const f = () => { clearTimeout(t); t = setTimeout(run, 180) }; f.flush = () => { if (t) { clearTimeout(t); run() } }; return f })()
function set(path, v) {
  const k = path.split('.'); let o = draft
  for (let i = 0; i < k.length - 1; i++) { if (o[k[i]] == null || typeof o[k[i]] !== 'object') o[k[i]] = /^\d+$/.test(k[i + 1]) ? [] : {}; o = o[k[i]] }
  o[k[k.length - 1]] = v
}
function rename(r, id) {                 // a new word that is not saved yet gets another ID
  const old = r.key, c = changes.get(old), x = [...$('rows').querySelectorAll('.row')].find(b => b.dataset.k === old)
  byKey.delete(old); if (byId.get(old) === r) byId.delete(old); changes.delete(old)
  ops.forEach(o => { if (o.key === old) o.key = id })
  r.key = id; byKey.set(id, r); if (c) changes.set(id, { ...c, key: id }); if (sel === old) sel = id; if (x) x.dataset.k = id
}
// topics and notes of a word whose ID is being changed belong to the new ID
const allOps = () => ops.map(o => { const c = o.file === 'kategorien' || o.file === 'review' ? changes.get(o.key) : null; return c && c.before && c.after && c.after.id !== o.key ? { ...o, key: c.after.id } : o })
function commitDraft() {
  if (!sel || !draft) return
  const r = byKey.get(sel); if (!r || r.gone) return
  const w = C.tidyWord(draft, r.base)
  if (!r.base) { w.id = C.makeId(w.german, w.type, id => (byId.has(id) && byId.get(id) !== r) || (byKey.has(id) && byKey.get(id) !== r)) || r.w.id; if (w.id !== r.key) rename(r, w.id) }
  if (byId.get(r.w.id) === r) byId.delete(r.w.id)
  const taken = byId.has(w.id)
  if (r.base && C.same(w, r.base)) { changes.delete(sel); r.w = r.base }
  else {
    const bad = C.problems(w); if (taken) bad.push('The ID “' + w.id + '” is already used by ' + byId.get(w.id).w.german + '.')
    const old = changes.get(sel)
    changes.set(sel, { key: sel, file: r.base ? r.f : C.fileOfType(w.type), before: r.base, after: w, ...(old && old.raw && C.same(old.after, w) ? { raw: true } : {}), ...(bad.length ? { bad } : {}) }); r.w = w
    if (!r.base) r.f = changes.get(sel).file
  }
  if (!byId.has(r.w.id)) byId.set(r.w.id, r)
  const code = $('ed').querySelector('.idr code'); if (code) code.textContent = r.w.id
  redrawRow(sel); effects(); status(); persist()
}
function status() {
  const n = openCount(), s = $('st'), b = $('save'), c = sel && changes.get(sel), t = sel && touched(sel)
  $('save-t').textContent = !conn ? (n ? 'Download · ' + n : 'Files') : n ? 'Save · ' + n : 'Saved'
  b.classList.toggle('on', n > 0); b.querySelector('use').setAttribute('href', conn ? '#i-cloud-upload' : '#i-download')
  s.className = 'st' + (errAll || errOpen || (c && c.bad) ? ' bad' : c || t ? ' ch' : '')
  s.textContent = errAll || errOpen ? 'Could not be kept on this device!' : c && c.bad ? 'Something is missing' : c || t ? (conn ? 'Changed, not on GitHub yet' : 'Changed') : 'No changes'
  $('undo').disabled = !(c || t)
}
$('ed').addEventListener('input', ev => {
  const x = ev.target; if (!draft) return
  if (x.dataset.b) { if (x.checked) draft[x.dataset.b] = true; else if (C.has(byKey.get(sel).base, x.dataset.b)) draft[x.dataset.b] = false; else delete draft[x.dataset.b]; if (!x.checked && byKey.get(sel).base && byKey.get(sel).base[x.dataset.b] === true) delete draft[x.dataset.b] }
  else if (x.dataset.p) { set(x.dataset.p, x.value); if (x.classList.contains('ta')) grow(x); if (x.dataset.p.startsWith('pronunciation')) preview(); if (x.dataset.p === 'german') showParts() }
  else return
  typed()
  if (x.dataset.re) { typed.flush(); render() }
})
$('ed').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.classList.contains('ta') && !ev.isComposing) ev.preventDefault() })
$('ed').addEventListener('mousedown', ev => { if (ev.target.closest('.keys, .parts')) ev.preventDefault() })      // the field stays active
function insert(x, s) { const a = x.selectionStart == null ? x.value.length : x.selectionStart, b = x.selectionEnd == null ? a : x.selectionEnd; x.value = x.value.slice(0, a) + s + x.value.slice(b); x.setSelectionRange(a + s.length, a + s.length); x.dispatchEvent(new Event('input', { bubbles: true })) }

// ---- saving ----
const fieldDiff = (c, k) => { const a = c.before[k], b = c.after[k]; return `<div class="df1">${e(C.FIELD[k] || k)}: <del>${e(val(a))}</del> → <ins>${e(val(b))}</ins></div>` }
function changesHtml() {
  const s = side(); let h = ''
  for (const c of changes.values()) {
    const w = c.after || c.before, l = c.raw ? { lost: [] } : C.linkOps(s, c.before, c.after), v = c.after && !c.raw && voiceTodo(byKey.get(c.key))
    h += `<div class="cg${c.bad ? ' err' : ''}"><div><button class="w" data-act="goto" data-k="${e(c.key)}" lang="de">${e(C.spoken(w))}</button><span class="pill ${!c.before ? '' : !c.after ? 'err' : 'info'}">${!c.before ? 'new' : !c.after ? 'deleted' : 'changed'}</span><button class="ib" data-act="drop" data-k="${e(c.key)}" aria-label="Undo this change">${ic('undo-2')}</button></div>
      ${c.before && c.after ? C.changedFields(c.before, c.after).map(k => fieldDiff(c, k)).join('') : `<div class="df1" lang="my">${e((w.meanings || []).join(' | '))}</div>`}
      ${c.bad ? `<div class="warn">${c.bad.map(e).join(' ')}</div>` : ''}${v ? '<div class="warn">New voice needed</div>' : ''}${l.lost.length ? `<div class="warn">Taken out of: ${l.lost.map(g => GNAME[g]).join(', ')}</div>` : ''}</div>`
  }
  const rest = ops.filter(o => o.file === 'kategorien' || (own(o) && !changes.has(o.key))), games = new Set(ops.filter(o => !own(o)).map(o => o.key)).size
  const k = [...new Set(rest.map(o => o.key))], topic = id => { const c = base.data.kategorien.categories.find(x => x.id === id); return c ? c.de : id }
  for (const id of k) h += `<div class="cg"><div><button class="w" data-act="goto" data-k="${e(id)}">${e(byKey.has(id) ? C.spoken(byKey.get(id).w) : id)}</button><button class="ib" data-act="drop-ops" data-k="${e(id)}" aria-label="Undo this change">${ic('undo-2')}</button></div>${rest.filter(o => o.key === id).map(o => `<div class="df1">${o.file === 'review' ? (o.to ? 'Note is back' : 'Note is done') : (o.to ? 'Topic added: ' : 'Topic removed: ') + e(topic(o.sec))}</div>`).join('')}</div>`
  if (games) h += `<p class="hint">The games of ${words(games)} also go back to how they were.</p>`
  return h
}
function reviewChanges() {
  typed.flush()
  const n = openCount(), bad = [...changes.values()].some(c => c.bad)
  if (!n) return conn ? show('Everything is saved', `<p>There are no open changes.</p>`, `<button class="btn" data-act="history">${ic('history')}Earlier saves</button><button class="btn" data-act="refresh">${ic('refresh-cw')}Look for new data</button>`) : downloads()
  show(words(n, 'open change'), (conn ? '' : '<p>These changes are kept on this device. Download the files to use them.</p>') + changesHtml(), `<button class="btn red" data-act="drop-all">Undo all</button>${conn ? `<button class="btn pri" data-act="save"${bad ? ' disabled' : ''}>${ic('cloud-upload')}Save to GitHub</button>` : `<button class="btn pri" data-act="downloads"${bad ? ' disabled' : ''}>${ic('download')}Download files</button>`}`)
}
async function save() {
  if (busy) return
  typed.flush(); if ([...changes.values()].some(c => c.bad)) return reviewChanges()
  busy = true; wait('Saving to GitHub')
  const count = openCount()
  try {
    for (let n = 0; ; n++) {
      step('Looking for newer data …')
      const head = await gh.head(), latest = head === base.commit ? base : await gh.load(head, base)
      if (latest !== base && !(await take(latest))) { close(); break }
      if (!dlg.open || !$('step')) wait('Saving to GitHub')
      const r = C.merge(base.data, [...changes.values()], allOps())
      if (r.conflicts.length) throw new Error('conflict')
      step('Sending ' + words(openCount(), 'change') + ' …')
      let next
      try { next = await gh.commit(base, r.data, C.commitText(r.done, ops.length ? extraText() : '')) }
      catch (err) { if (err.kind === 'busy' && n < 3) { await new Promise(ok => setTimeout(ok, 700 * (n + 1))); continue } throw err }
      changes.clear(); ops = []; undoText = ''
      if (next) base = next
      const k = sel && byKey.has(sel) ? byKey.get(sel).w.id : null
      build(); sel = k && byKey.has(k) ? k : null; draft = null
      await persist(true); close(); fillFilters(); list(); openWord(sel, true); status()
      toast(next ? words(count, 'change') + ' saved to GitHub' : 'Everything is saved.')
      break
    }
  } catch (err) { close(); fail(err); status() }
  busy = false
}
const extraText = () => { if (undoText) return undoText; const t = ops.filter(o => o.file === 'kategorien').length, r = ops.filter(o => o.file === 'review').length, l = []; if (t) l.push('Topics: ' + [...new Set(ops.filter(o => o.file === 'kategorien').map(o => o.key))].slice(0, 20).join(', ')); if (r) l.push('Notes done: ' + ops.filter(o => o.file === 'review').map(o => o.key).slice(0, 20).join(', ')); return l.join('\n') }
let undoText = ''
async function refresh(loud) {
  if (!gh || busy || !navigator.onLine) { if (loud) { close(); toast(gh ? 'No internet.' : 'Not connected to GitHub.', true) } return }
  if (loud) wait('Looking for new data')
  try {
    const head = await gh.head()
    if (head === base.commit) { if (loud) { close(); toast('You have the newest data.') } return }
    if (!loud && (changes.size || ops.length || dlg.open || document.activeElement && document.activeElement.closest('#ed'))) return       // merged when saving
    const latest = await gh.load(head, base); typed.flush()
    const ok = await take(latest); if (loud) close()
    if (ok) { fillFilters(); list(); openWord(sel, true); status(); toast('Newest data loaded.') }
  } catch (err) { if (loud) { close(); fail(err) } else if (err.kind === 'key') toast(err.message, true) }
}

// ---- earlier saves ----
let hist = []
async function history() {
  if (!gh) return
  wait('Earlier saves')
  try {
    hist = await gh.history(30)
    show('Earlier saves', '<p>“Undo” takes back what was changed in this save. You see everything before it is saved.</p>' + hist.map((h, i) => `<div class="mi"><span>${e(h.text)}<small>${e(new Date(h.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}</small></span>${h.parent ? `<button class="btn sm" data-act="undo-save" data-i="${i}">${ic('undo-2')}Undo</button>` : ''}</div>`).join(''))
  } catch (err) { close(); fail(err) }
}
async function undoSave(h) {
  if (changes.size || ops.length) { toast('Please save or undo your open changes first.', true); return }
  wait('Undo')
  try {
    const head = await gh.head(); if (head !== base.commit) await take(await gh.load(head, base))
    const a = await gh.load(h.sha, base), b = await gh.load(h.parent, a), d = C.diff(a.data, b.data), r = C.merge(base.data, d.changes, d.ops)
    r.done.forEach(c => changes.set(c.key, c)); ops = liveOps(base.data, d.ops); undoText = 'Undo of: ' + h.text
    build(); draft = null; persist(); close(); fillFilters(); list(); openWord(sel, true); status()
    if (!openCount()) return toast('Nothing to undo. These words were changed again later.', true)
    reviewChanges(); if (r.conflicts.length) toast(words(r.conflicts.length) + ' changed again later and stay as they are.', true)
  } catch (err) { close(); fail(err.kind === 'data' ? new Error('this save cannot be undone here.') : err) }
}

// ---- files ----
function downloads() {
  typed.flush()
  show('Download the files', `<p>For the app or as a backup, with your open changes.</p>${['verben', 'nomen', 'adjektive', 'andere', 'kategorien', 'spiele'].map(f => `<div class="mi"><span>${f}.json</span><button class="btn sm" data-act="dl" data-f="${f}">${ic('download')}Get</button></div>`).join('')}`, `<button class="btn pri" data-act="dl" data-f="all">${ic('download')}All files</button>`)
}
async function download(f) {
  const r = C.merge(base.data, [...changes.values()].filter(c => !c.bad), allOps()), names = f === 'all' ? ['verben', 'nomen', 'adjektive', 'andere', 'kategorien', 'spiele'] : [f]
  const files = names.map(n => new File([C.compact(r.data[n])], n + '.json', { type: 'application/json' }))
  if (isIOS && navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files }); return } catch (err) { if (err.name === 'AbortError') return } }
  files.forEach((x, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(x); a.download = x.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 9000) }, i * 350))
}

// ---- check ----
function check() {
  typed.flush()
  const R = C.runChecks(rows.filter(r => !r.gone).map(r => ({ w: r.w, f: r.f })), base.data)
  let bad = 0
  const h = Object.keys(C.CHECKS).map(k => {
    const [t, d, lv, fix] = C.CHECKS[k], l = R[k], n = new Set(l.map(x => x.id || x.m)).size; if (lv !== 'info') bad += n
    if (!n) return ''
    return `<div><button class="ch-h" data-act="fold" aria-expanded="false"><span>${e(t)}<small>${e(d)}</small></span><b class="pill ${lv}">${n}</b></button><div class="ch-l" hidden>${fix ? `<button class="btn sm" style="display:inline-flex;width:auto;margin:8px 0" data-act="fix" data-f="${fix}">${ic('check')}Correct all ${n}</button>` : ''}${l.slice(0, 200).map(x => x.id ? `<button data-act="goto-id" data-k="${e(x.id)}"><b>${e(byId.has(x.id) ? byId.get(x.id).w.german : x.id)}</b> ${e(x.m)}</button>` : `<button disabled>${e(x.m)}</button>`).join('')}${l.length > 200 ? `<p class="hint">… and ${l.length - 200} more</p>` : ''}</div></div>`
  }).join('')
  show('Check all words', `<p>${bad ? words(bad, 'place') + ' to look at (red and yellow). Blue is only a hint.' : 'No mistakes found.' + (h ? ' Blue is only a hint.' : '')}</p>${h}`)
}
function fixAll(kind) {
  let n = 0
  for (const r of rows) {
    if (r.gone) continue
    const w = C.tidyWord(kind === 'spell' ? C.mapTexts(r.w, C.fixSpell) : r.w, r.base)
    if (!C.same(w, r.w)) { const c = changes.get(r.key); changes.set(r.key, { key: r.key, file: c ? c.file : r.f, before: r.base, after: w, ...(c && c.bad ? { bad: c.bad } : {}) }); r.w = w; n++ }
  }
  close(); draft = null; fillFilters(); list(); openWord(sel, true); status(); persist(); toast(words(n) + ' corrected. Not saved yet.')
}

// ---- new word, delete ----
function newWord() {
  onClose = null
  show('New word', `<label class="l"><span>German word (without article)</span><input class="in" id="n-g" lang="de" autocapitalize="off" autocorrect="off"></label><label class="l"><span>Type</span><select id="n-t">${opts(C.TYPES.map(t => [t, TNAME[t]]), 'noun')}</select></label><label class="l"><span>Level</span><select id="n-l">${opts(C.LEVELS.map(l => [l, l]), F.level === 'all' ? 'B1' : F.level)}</select></label><div id="n-dup"></div>`, `<button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="create">Add the word</button>`)
  const g = $('n-g'); g.focus()
  g.addEventListener('input', () => { const t = C.fold(g.value), l = t ? rows.filter(r => !r.gone && C.fold(r.w.german) === t) : []; $('n-dup').innerHTML = l.length ? `<div class="note"><b>Already in the dictionary</b>${l.map(r => `<button class="btn sm" data-act="goto" data-k="${e(r.key)}">${e(C.spoken(r.w))} (${e(TNAME[r.w.type] || r.w.type)})</button>`).join(' ')}</div>` : '' })
}
function create() {
  const german = C.tidyStr($('n-g').value), type = $('n-t').value; if (!german) { $('n-g').focus(); return }
  const id = C.makeId(german, type, x => byId.has(x) || byKey.has(x)); if (!id) return toast('Please type a German word.', true)
  const w = { id, german, type, cefr: $('n-l').value, meanings: [], english: [], examples: [], ...(type === 'verb' ? { forms: { präsens: {}, imperative: {} }, aliases: [] } : {}) }
  const r = { key: id, f: C.fileOfType(type), base: null, w, gone: false }
  rows.push(r); byKey.set(id, r); byId.set(id, r); changes.set(id, { key: id, file: r.f, before: null, after: w })
  Object.assign(F, { q: german, show: 'all', type: 'all', level: 'all' }); $('q').value = german; $('qx').hidden = false
  close(); fillFilters(); list(true); openWord(id)
  draft.meanings = ['']; draft.english = ['']; draft.examples = [{ de: '', mm: '' }]; commitDraft(); render(); status()
}
async function deleteWord() {
  const r = byKey.get(sel)
  if (!(await ask('Delete this word?', `“${e(C.spoken(r.w))}” will be deleted when you save. It is also taken out of topics and games. You can undo this.`, 'Delete', true))) return
  typed.flush(); ops = ops.filter(o => o.key !== sel)
  if (!r.base) return dropChange(sel, true)
  changes.set(sel, { key: sel, file: r.f, before: r.base, after: null }); byId.delete(r.w.id); r.w = r.base; r.gone = true
  draft = null; redrawRow(sel); render2(); status(); persist()
}
const render2 = () => { draft = C.clone(byKey.get(sel).w); render(); fillFilters() }
function dropChange(k, quiet) {
  changes.delete(k); ops = ops.filter(o => o.key !== k && !(o.file === 'spiele' && Array.isArray(o.to) && o.to.includes(k)))
  const keep = sel === k; build()
  if (keep) { sel = byKey.has(k) ? k : null; draft = null }
  fillFilters(); list(); if (keep || !draft) openWord(sel, !(keep && !sel)); status(); persist()
  if (!quiet) toast('Undone')
}

// ---- menu ----
function menu() {
  const m = (act, icon, t, d) => `<button class="mi" data-act="${act}">${ic(icon)}<span>${t}<small>${d}</small></span></button>`
  show('Menu', (conn ? m('history', 'history', 'Earlier saves', 'See and undo them') + m('refresh', 'refresh-cw', 'Look for new data', 'From GitHub') : '') + m('check', 'list-checks', 'Check all words', 'Missing or wrong things') + m('downloads', 'download', 'Download the files', 'For the app, or as a backup') + m('key', 'key-round', conn ? 'GitHub key' : 'Connect to GitHub', conn ? e(conn.owner + '/' + conn.repo) : 'Open and save the words there') + `<p class="hint" style="margin-top:14px">${words(rows.filter(r => !r.gone).length)} · Editor ${VERSION}</p>`)
}
function keyDialog() {
  if (!conn) { close(); return startScreen() }
  show('GitHub key', `<p>The editor saves to <b>${e(conn.owner + '/' + conn.repo)}</b>. The key is only on this device.</p><h3 style="font-size:15px;margin:14px 0 6px">New key</h3>${keySteps(conn)}<p id="key-err" class="warn" role="alert"></p>`, `<button class="btn red" data-act="forget">Remove the key</button><button class="btn pri" data-act="new-key">Use the new key</button>`)
}
async function forget() {
  const n = openCount()
  if (!(await ask('Remove the key?', `The key and the words are deleted from this device. ${n ? `<b>${words(n, 'open change')} will be lost.</b> ` : ''}Nothing changes on GitHub.`, 'Remove', true))) return
  typed.flush(); await writing; base = null; conn = null; gh = null; changes.clear(); ops = []; sel = null; draft = null
  try { localStorage.removeItem('wte_open') } catch (err) {}
  try { await store.put({ base: undefined, conn: undefined, open: undefined, ui: undefined }) } catch (err) { return toast('The key could not be removed from this device.', true) }
  location.reload()
}

// ---- taps ----
const go = d => { const i = found.findIndex(r => r.key === sel), n = found[i >= 0 ? i + d : d > 0 ? Math.min(lastAt, found.length - 1) : lastAt - 1]; if (n) { if (i + d >= shownN) more(80); openWord(n.key) } else toast(d > 0 ? 'This was the last word in the list.' : 'This is the first word.') }
const goto = k => { close(); if (!byKey.has(k)) return; if (!found.some(r => r.key === k)) { Object.assign(F, { q: '', show: 'all', type: 'all', level: 'all' }); $('q').value = ''; $('qx').hidden = true; fillFilters(); list(true) } openWord(k) }
const cleanKey = () => C.tidyStr($('key').value).replace(/\s/g, '')
const ACT = {
  close: () => close(null), answer: b => close(b.dataset.v), side: b => b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)),
  connect: () => {
    const k = cleanKey(), m = $('c-repo').value.trim().replace(/^https:\/\/github\.com\//, '').split('/'); if (!k) { $('key-err').textContent = 'Please paste the key first.'; return $('key').focus() }
    if (/^AIza/.test(k) || k.length < 20) { $('key-err').textContent = 'This is not a GitHub key. It starts with github_pat_.'; return }
    if (!m[0] || !m[1]) { $('key-err').textContent = 'Please write the project as owner/project.'; return }
    connect(k, { owner: m[0], repo: m[1], branch: $('c-branch').value.trim() || 'main', dir: $('c-dir').value.trim().replace(/^\/+|\/+$/g, '') })
  },
  'new-key': async () => { const k = cleanKey(); if (k.length < 20) { $('key-err').textContent = 'Please paste the new key.'; return } const c = { ...conn, token: k }, g = new GitHub(c); try { await g.head(); conn = c; gh = g; await persist(true); close(); toast('The new key works.') } catch (err) { fail(err, t => { if ($('key-err')) $('key-err').textContent = t }) } },
  'pick-files': () => $('files').click(), 'to-app': () => appScreen(), forget, key: keyDialog, menu, history, check, downloads, save, create,
  refresh: () => refresh(true), new: newWord, clear: () => { F.q = $('q').value = ''; $('qx').hidden = true; list(true); $('q').focus(); persist() },
  open: b => openWord(b.dataset.k), back: () => { typed.flush(); view(''); $('ed').blur(); fillFilters(); list(); mark(); persist() }, prev: () => go(-1), next: () => go(1),
  all: () => { Object.assign(F, { show: 'all', type: 'all', level: 'all' }); fillFilters(); list(true); persist() },
  'review-changes': reviewChanges, dl: b => download(b.dataset.f), goto: b => goto(b.dataset.k), 'goto-id': b => { const r = byId.get(b.dataset.k); if (r) goto(r.key) },
  'undo-save': b => undoSave(hist[+b.dataset.i]), fix: b => fixAll(b.dataset.f), fold: b => { const o = b.nextElementSibling; o.hidden = !o.hidden; b.setAttribute('aria-expanded', !o.hidden) },
  drop: b => { dropChange(b.dataset.k, true); openCount() ? reviewChanges() : close() }, 'drop-ops': b => { ops = ops.filter(o => o.key !== b.dataset.k); persist(); fillFilters(); list(); if (sel === b.dataset.k) openWord(sel, true); status(); openCount() ? reviewChanges() : close() },
  'drop-all': async () => { const n = openCount(); if (!(await ask('Undo all?', `${words(n, 'open change')} will be lost.`, 'Undo all', true))) return; changes.clear(); ops = []; undoText = ''; build(); draft = null; if (sel && !byKey.has(sel)) sel = null; persist(); fillFilters(); list(); openWord(sel, true); status(); toast('All changes undone') },
  undo: () => { typed.flush(); dropChange(sel) }, 'del-word': deleteWord, id: () => { idOpen = true; render(); $('ed').querySelector('[data-p=id]').focus() },
  'add-item': b => { const l = b.dataset.l; typed.flush(); (draft[l] || (draft[l] = [])).push(''); render(); const x = [...$('ed').querySelectorAll(`[data-p^="${l}."]`)].pop(); x.focus() },
  'del-item': b => { typed.flush(); draft[b.dataset.l].splice(+b.dataset.i, 1); commitDraft(); render() },
  'add-ex': () => { typed.flush(); (draft.examples || (draft.examples = [])).push({ de: '', mm: '' }); render(); const x = [...$('ed').querySelectorAll('[data-p^="examples."]')]; x[x.length - 2].focus() },
  'del-ex': b => { typed.flush(); draft.examples.splice(+b.dataset.i, 1); commitDraft(); render() },
  topic: b => { const on = b.getAttribute('aria-pressed') !== 'true', c = b.dataset.c, was = base.data.kategorien.categories.find(x => x.id === c).words.includes(sel); ops = ops.filter(o => !(o.file === 'kategorien' && o.sec === c && o.key === sel)); if (on !== was) ops.push({ file: 'kategorien', sec: c, key: sel, from: was || undefined, to: on || undefined }); b.setAttribute('aria-pressed', on); redrawRow(sel); status(); persist() },
  'note-done': () => { ops.push({ file: 'review', sec: '', key: sel, from: C.clone(base.data.review[sel]), to: undefined }); render(); redrawRow(sel); status(); persist() },
  sym: b => { const x = $(b.parentNode.dataset.for); if (document.activeElement !== x) x.focus(); insert(x, b.dataset.s) },
  part: b => { const x = $('p-mm'), v = byKey.get(b.dataset.k).w.pronunciation.mm; x.focus(); if (document.activeElement === x) x.setSelectionRange(x.value.length, x.value.length); insert(x, (x.value && !/·$/.test(x.value) ? '·' : '') + v) },
  hear: async b => {
    typed.flush(); const r = byKey.get(sel), v = voiceTodo(r), w = r.w, id = r.base ? r.base.id : w.id
    const how = await speak({ id, set: (r.base || w).cefr === 'A1' || (r.base || w).cefr === 'A2' ? 'a' : 'b', text: C.spoken(w), recorded: !v || v.old === C.spoken(w), rate: +b.dataset.r })
    if (how === 'none') toast('This device has no German voice.', true); else if (how === 'phone') toast('Voice of this device')
  }
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return
  const f = ACT[b.dataset.act]; if (f) f(b)
})
let qT; $('q').addEventListener('input', () => { F.q = $('q').value; $('qx').hidden = !F.q; clearTimeout(qT); qT = setTimeout(() => { list(true); persist() }, 120) })
$('q').addEventListener('keydown', ev => { if (ev.key === 'Enter') { clearTimeout(qT); list(true); $('q').blur(); if (found.length && matchMedia('(min-width: 760px)').matches) openWord(found[0].key) } })
for (const k of ['show', 'type', 'level']) $('f-' + k).addEventListener('change', ev => { F[k] = ev.target.value; ev.target.classList.toggle('on', F[k] !== 'all'); list(true); persist() })
document.addEventListener('keydown', ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); if (base && !dlg.open) reviewChanges() } })
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else if (base) refresh() })
addEventListener('pagehide', flush)

// ---- start ----
async function start() {
  let s = {}
  try { const [b, c, o, u] = await Promise.all(['base', 'conn', 'open', 'ui'].map(store.get)); s = { b, c, o, u } } catch (err) { errAll = errOpen = true }
  try { const l = JSON.parse(localStorage.getItem('wte_open')); if (l && l.n > (s.o ? s.o.n : 0)) s.o = l } catch (err) {}
  if (s.o) { n = s.o.n || 0; s.o.changes.forEach(c => changes.set(c.key, c)); ops = s.o.ops || [] }
  if (s.c) { conn = s.c; gh = new GitHub(conn) }
  if (!s.b) return startScreen()
  base = s.b
  build()
  if (s.u) { Object.assign(F, s.u.F); sel = byKey.has(s.u.sel) ? s.u.sel : null; if (sel && s.u.view) view('word'); $('qx').hidden = !F.q }
  appScreen(); refresh()
}
start()
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let first = !navigator.serviceWorker.controller
  navigator.serviceWorker.register('sw.js').then(r => {
    const ready = w => { if (first || !w) return; const x = tbox; x.textContent = 'New version of the editor. Tap here to use it.'; x.className = 'toast on'; clearTimeout(toastT); x.onclick = () => { flush(); w.postMessage('go') } }
    if (r.waiting) ready(r.waiting)
    r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ready(w) }) })
  }).catch(() => {})
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (first) { first = false; return } location.reload() })
}
