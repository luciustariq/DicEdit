// node --test test/*.test.js     (needs the dictionary data: DATA=/path/to/data)
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as C from '../js/core.js'
const DIR = process.env.DATA || new URL('../../worttrek-dictionary/data/', import.meta.url).pathname
const load = () => { const d = {}; for (const f of [...C.WORD_FILES, ...C.SIDE_FILES]) { const p = DIR + '/' + f + '.json'; d[f] = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : C.emptySide(f) } return d }
const D = load(), all = C.WORD_FILES.flatMap(f => D[f].map(w => ({ w, f }))), W = id => all.find(r => r.w.id === id).w
const side = () => ({ kategorien: C.clone(D.kategorien), spiele: C.clone(D.spiele), review: C.clone(D.review), todo: C.emptySide('todo'), words: W })
const ch = (id, fn) => { const r = all.find(x => x.w.id === id), after = C.clone(r.w); fn(after); return { key: id, file: r.f, before: r.w, after: C.tidyWord(after, r.w) } }
const run = (list, ops, base) => C.merge(base || { ...D, todo: C.emptySide('todo') }, list, ops)

test('the files can be written and read again without any difference', () => { for (const f of [...C.WORD_FILES, ...C.SIDE_FILES]) assert.ok(C.same(JSON.parse(C.serialize(f, D[f])), D[f]), f) })
test('every word stays exactly the same when nothing was typed', () => { for (const { w } of all) assert.equal(JSON.stringify(C.tidyWord(w, w)), JSON.stringify(w)) })
test('every word can be saved', () => { for (const { w } of all) assert.deepEqual(C.problems(w), [], w.id) })
test('saving one pronunciation changes one line of one file', () => {
  const c = ch('verbot', w => { w.pronunciation.mm = 'ဖဲ·ဘိုတ်' }), r = run([c])
  assert.equal(r.conflicts.length, 0)
  for (const f of [...C.WORD_FILES, ...C.SIDE_FILES]) { const a = C.serialize(f, f === 'todo' ? C.emptySide('todo') : D[f]).split('\n'), b = C.serialize(f, r.data[f]).split('\n'); assert.equal(b.length, a.length); assert.equal(a.filter((x, i) => x !== b[i]).length, f === 'nomen' ? 1 : 0, f) }
})
test('a new pronunciation is put in the usual place', () => { const r = all.find(x => !x.w.pronunciation && x.f === 'nomen').w, w = C.clone(r); w.pronunciation = { mm: ' အာ · ဘိုင်တ် ', stress: 'AR·beit', ipa: 'ˈaʁbaɪ̯t' }; const t = C.tidyWord(w, r); assert.deepEqual(t.pronunciation, { stress: 'AR·beit', mm: 'အာ·ဘိုင်တ်', ipa: '/ˈaʁbaɪ̯t/' }); assert.equal(Object.keys(t).indexOf('pronunciation'), Object.keys(t).indexOf('examples') + 1) })
test('games: sentence moved, corrected, replaced, deleted', () => {
  const id = Object.keys(D.spiele.luecke).find(i => W(i).examples.length === 2 && D.spiele.luecke[i][0] === 0 && D.spiele.satz[i]), g = D.spiele.luecke[id]
  let r = run([ch(id, w => { w.examples.reverse() })]); assert.equal(r.data.spiele.luecke[id][0], 1); assert.equal(r.notes.length, 0)
  r = run([ch(id, w => { w.examples[0].mm += '။' })]); assert.deepEqual(r.data.spiele, D.spiele)
  r = run([ch(id, w => { w.examples.splice(D.spiele.luecke[id][0], 1) })]); assert.equal(r.data.spiele.luecke[id], undefined); assert.ok(r.data.todo.games[id].includes('luecke'))
  r = run([ch(id, w => { w.examples[0].de = 'Das ist ein ganz anderer Satz ohne das Wort.' })]); assert.equal(r.data.spiele.luecke[id], undefined)
  r = run([ch(id, w => { w.examples[0].de = 'Heute sehen wir ' + g[1] + ' sehr gern.' })]); assert.deepEqual(r.data.spiele.luecke[id], g)
})
test('games: article and German word', () => {
  const id = Object.keys(D.spiele.hoer).find(i => D.spiele.luecke[i] && /^nder$/.test(D.spiele.luecke[i][2]) && Object.values(D.spiele.hoer).some(l => l.includes(i)))
  let r = run([ch(id, w => { w.article = 'das' })]); assert.equal(r.data.spiele.luecke[id][2], 'ndas'); assert.equal(r.data.spiele.hoer[id], undefined); assert.ok(!Object.values(r.data.spiele.hoer).some(l => l.includes(id))); assert.equal(r.data.todo.voice[id].say, 'das ' + W(id).german)
  const id2 = Object.keys(D.spiele.bau)[0]; r = run([ch(id2, w => { w.german += 'x' })]); assert.equal(r.data.spiele.bau[id2], undefined); assert.ok(r.data.todo.voice[id2])
})
test('new ID and deleting: nothing points to a missing word', () => {
  for (const id of ['haus', 'arbeit', Object.keys(D.spiele.bau)[3], D.spiele.bau[Object.keys(D.spiele.bau)[3]][1]]) {
    let r = run([ch(id, w => { w.id = id + '-neu' })]), words = C.WORD_FILES.flatMap(f => r.data[f].map(w => ({ w, f }))); assert.deepEqual(C.runChecks(words, r.data).link, []); assert.ok(!JSON.stringify([r.data.spiele, r.data.kategorien.categories.map(c => c.words)]).includes('"' + id + '"'))
    const c = ch(id, () => {}); c.after = null; r = run([c]); words = C.WORD_FILES.flatMap(f => r.data[f].map(w => ({ w, f }))); assert.deepEqual(C.runChecks(words, r.data).link, []); assert.equal(words.length, all.length - 1)
  }
})
test('new word', () => { const w = C.tidyWord({ id: 'testwort', german: 'Testwort', type: 'noun', article: 'das', cefr: 'B1', meanings: ['စမ်း'], english: ['test'], examples: [{ de: 'Ein Testwort.', mm: 'စမ်း။' }] }), r = run([{ key: 'testwort', file: 'nomen', before: null, after: w }]); assert.equal(r.data.nomen.at(-1).id, 'testwort'); assert.deepEqual(r.data.todo.voice.testwort, { say: 'das Testwort', was: null }); assert.deepEqual(Object.keys(w).slice(0, 5), ['id', 'german', 'article', 'type', 'cefr']) })
test('ids', () => { const t = i => all.some(r => r.w.id === i); assert.equal(C.makeId('Guten Nachmittag, du!', 'phrase', t), 'guten-nachmittag-du'); assert.equal(C.makeId('Arbeit', 'noun', t), 'arbeit-noun'); assert.equal(C.makeId('Größe X', 'noun', t), 'größe-x') })
test('voice note disappears when the word is put back', () => { let r = run([ch('haus', w => { w.german = 'Hauz' })]); assert.ok(r.data.todo.voice.haus); const cur = r.data.nomen.find(w => w.id === 'haus'), back = C.clone(cur); back.german = 'Haus'; r = C.merge(r.data, [{ key: 'haus', file: 'nomen', before: cur, after: back }]); assert.equal(r.data.todo.voice.haus, undefined) })
test('voice: from A2 to B1 the sound is in another pack', () => { const w = all.find(r => r.w.cefr === 'A2').w, r = run([ch(w.id, x => { x.cefr = 'B1' })]); assert.ok(r.data.todo.voice[w.id]); const r2 = run([ch(w.id, x => { x.cefr = 'A1' })]); assert.equal(r2.data.todo.voice[w.id], undefined) })
test('somebody else saved in between', () => {
  const other = ch('verbot', w => { w.meanings = ['တစ်ခြား'] }), base = run([other]).data
  let r = run([ch('verbot', w => { w.english = ['ban'] })], [], base); assert.equal(r.conflicts.length, 0); const v = r.data.nomen.find(w => w.id === 'verbot'); assert.deepEqual([v.meanings, v.english], [['တစ်ခြား'], ['ban']])
  r = run([ch('verbot', w => { w.meanings = ['ငါ'] })], [], base); assert.equal(r.conflicts.length, 1); assert.deepEqual(r.conflicts[0].fields, ['meanings'])
  r = run([other], [], base); assert.equal(r.conflicts.length, 0); assert.equal(r.done.length, 0)
})
test('undo an earlier save brings back every file exactly', () => {
  const list = [ch('haus', w => { w.german = 'Hauz'; w.article = 'der' }), ch('arbeit', w => { w.examples = [] }), ch('gehen', w => { w.id = 'gehen-neu' }), (() => { const c = ch(Object.keys(D.spiele.bau)[5], () => {}); c.after = null; return c })()]
  const base = { ...D, todo: C.emptySide('todo') }, r = run(list, [{ file: 'review', sec: '', key: 'x', from: undefined, to: { t: 'check', n: 'n' } }]); assert.equal(r.conflicts.length, 0)
  const u = C.diff(r.data, base), b = C.merge(r.data, u.changes, u.ops); assert.equal(b.conflicts.length, 0)
  for (const f of C.SIDE_FILES) if (f !== 'kategorien') assert.ok(C.same(b.data[f], base[f]), f)
  for (const c of base.kategorien.categories) assert.deepEqual([...b.data.kategorien.categories.find(x => x.id === c.id).words].sort(), [...c.words].sort())
  const m = d => new Map(C.WORD_FILES.flatMap(f => d[f].map(w => [w.id, w]))), x = m(b.data), y = m(base); assert.equal(x.size, y.size); for (const [k, w] of y) assert.ok(C.same(x.get(k), w), k)
})
test('checks of the data', () => { const c = C.runChecks(all, D); console.log(Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.length]))); for (const k of ['dup', 'miss', 'pron', 'link', 'zaw', 'uni', 'space']) assert.equal(c[k].length, 0, k) })
