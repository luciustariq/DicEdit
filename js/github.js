// Talking to GitHub: read the data files and save them as one commit.
// Only simple headers are used, because GitHub allows web pages just a few.
import { WORD_FILES, SIDE_FILES, serialize, emptySide, checkFile } from './core.js'

export class GitHubError extends Error { constructor(kind, message, status) { super(message); this.kind = kind; this.status = status } }
const TEXT = {
  offline: 'No connection to GitHub. Your changes stay on this device.',
  key: 'GitHub does not accept this key. It may have expired. Please make a new one.',
  notfound: 'This key cannot see the project. When you make the key, choose the project under “Only select repositories”.',
  readonly: 'This key may only read. The key needs “Contents: Read and write”.',
  limit: 'Too many requests to GitHub. Please try again in a few minutes.',
  data: 'The dictionary files on GitHub could not be read.',
  busy: 'Somebody else is saving right now. Please try again.',
  server: 'GitHub has a problem right now. Please try again later.'
}
const b64 = s => { const b = new TextEncoder().encode(s); let r = ''; for (let i = 0; i < b.length; i += 0x8000) r += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(r) }
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)))

export class GitHub {
  constructor({ owner, repo, branch = 'main', dir = 'data', token, base = 'https://api.github.com', fetch: f }) {
    Object.assign(this, { owner, repo, branch, dir, token, base, f: f || ((...a) => fetch(...a)) })
  }
  async call(method, path, body, raw) {
    let r
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 90000)
    try {
      r = await this.f(this.base + '/repos/' + this.owner + '/' + this.repo + path, {
        method, cache: 'no-store', signal: stop.signal, referrerPolicy: 'no-referrer', credentials: 'omit',
        headers: { Authorization: 'Bearer ' + this.token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      })
      if (r.ok) return raw ? await r.text() : await r.json()
    } catch (e) { throw new GitHubError('offline', TEXT.offline) } finally { clearTimeout(timer) }
    let m = ''; try { m = (await r.json()).message || '' } catch (e) {}
    const s = r.status, left = r.headers.get('x-ratelimit-remaining')
    const kind = s === 401 ? 'key' : s === 429 || (s === 403 && (left === '0' || /rate limit/i.test(m))) ? 'limit' : s === 403 ? 'readonly' : s === 404 ? (method === 'GET' ? 'notfound' : 'readonly') : s === 409 || s === 422 ? 'busy' : 'server'
    throw new GitHubError(kind, TEXT[kind], s)
  }
  async head() { return (await this.call('GET', '/git/ref/heads/' + this.branch)).object.sha }
  // which files a commit has: { name: blob sha }
  async files(commit) {
    const c = await this.call('GET', '/git/commits/' + commit)
    let tree = c.tree.sha
    for (const part of this.dir.split('/').filter(Boolean)) {
      const t = (await this.call('GET', '/git/trees/' + tree)).tree.find(x => x.path === part && x.type === 'tree')
      if (!t) throw new GitHubError('data', 'There is no folder “' + this.dir + '” in this project.')
      tree = t.sha
    }
    const out = {}
    for (const x of (await this.call('GET', '/git/trees/' + tree)).tree) { const m = /^(\w+)\.json$/.exec(x.path); if (m && x.type === 'blob' && (WORD_FILES.includes(m[1]) || SIDE_FILES.includes(m[1]))) out[m[1]] = x.sha }
    return { shas: out, tree: c.tree.sha, parents: c.parents.map(p => p.sha) }
  }
  async blob(name, sha) {
    let d
    try { d = JSON.parse(await this.call('GET', '/git/blobs/' + sha, null, true)); if (d && d.encoding === 'base64' && typeof d.content === 'string') d = JSON.parse(unb64(d.content)) } catch (e) { if (e instanceof GitHubError) throw e; d = null }
    if (!checkFile(name, d)) throw new GitHubError('data', name + '.json on GitHub is not in order. Nothing was changed.')
    return d
  }
  // the data of a commit; files we already have (same sha) are not loaded again
  async load(commit, have, onStep) {
    const { shas, tree, parents } = await this.files(commit), data = {}
    for (const f of WORD_FILES) if (!shas[f]) throw new GitHubError('data', f + '.json is missing on GitHub.')
    const need = [...WORD_FILES, ...SIDE_FILES].filter(f => { if (!shas[f]) { data[f] = emptySide(f); return false } if (have && have.shas[f] === shas[f]) { data[f] = have.data[f]; return false } return true })
    let n = 0; if (onStep) onStep(0, need.length)
    await Promise.all(need.map(async f => { data[f] = await this.blob(f, shas[f]); if (onStep) onStep(++n, need.length) }))
    return { commit, tree, parents, shas, data }
  }
  // one commit with all changed files; fails with "busy" when the branch moved in the meantime
  async commit(from, data, message) {
    const names = [...WORD_FILES, ...SIDE_FILES].filter(f => data[f] !== from.data[f] && serialize(f, data[f]) !== serialize(f, from.data[f]))
    if (!names.length) return null
    const shas = { ...from.shas }, tree = []
    for (const f of names) {
      const s = (await this.call('POST', '/git/blobs', { content: b64(serialize(f, data[f])), encoding: 'base64' })).sha
      shas[f] = s; tree.push({ path: (this.dir ? this.dir + '/' : '') + f + '.json', mode: '100644', type: 'blob', sha: s })
    }
    const t = (await this.call('POST', '/git/trees', { base_tree: from.tree, tree })).sha
    const c = (await this.call('POST', '/git/commits', { message, tree: t, parents: [from.commit] })).sha
    await this.call('PATCH', '/git/refs/heads/' + this.branch, { sha: c, force: false })
    return { commit: c, tree: t, parents: [from.commit], shas, data }
  }
  async history(n = 30) {
    return (await this.call('GET', '/commits?sha=' + encodeURIComponent(this.branch) + '&path=' + encodeURIComponent(this.dir) + '&per_page=' + n)).map(c => ({ sha: c.sha, at: c.commit.committer.date, text: c.commit.message.split('\n')[0], parent: c.parents[0] && c.parents[0].sha }))
  }
}
