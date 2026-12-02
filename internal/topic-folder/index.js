// topic-folder: a topic's records in its folder itself, each a file named
// by its offset, no folders by its digits (mycelium-topic-folder's; README.md
// beside it). A batch by name and position in the one folder, from the
// latest back (ascending where asked); no record opened to choose them.
// A file whose name is no offset is not a record: left out.
import { plan } from '../offset-files/index.js'

// the node set's storage: { type, topic, batch, extension }
const meta = set => ({ topic: '', batch: 50, extension: 'json', ...set.physical })
const DIGITS = 13
const nameOf = offset => String(offset).padStart(DIGITS, '0')
const quoted = text => `'${text}'`
const last = path => path.slice(path.lastIndexOf('/') + 1)
const all = set => { const { topic } = meta(set); return topic ? `${topic}/*` : '*' }
const asc = set => set.logical.ascending === true
// the name in the topic's folder a path is at (a record's file, or what a path into it starts from)
const nameAt = (set, path) => { const { topic } = meta(set); return path.replace(/^\//, '').split('/')[topic ? topic.split('/').length : 0] }
const isRecord = (set, name) => new RegExp(`^\\d{${DIGITS}}\\.${meta(set).extension}$`).test(name)

export function next (set) {
  if (set.fixed === null || set.fixed === undefined || set.reached === 'end') return null
  const { batch, extension } = meta(set)
  const p = plan(set)
  // (a query naming no record: nothing selected)
  if (p.none) return null
  const file = offset => quoted(`${nameOf(offset)}.${extension}`)
  if (p.exact !== null) {
    const out = p.exact > set.fixed || (p.upper !== null && p.exact > p.upper) || (p.lower !== null && p.exact < p.lower)
    return out ? null : `${all(set)}[name()=${file(p.exact)}]${p.asked}`
  }
  const s = set.reached
  if (s && s.phase === 'asked') return `${all(set)}[name()>=${quoted(s.low)}][name()<=${quoted(s.high)}]${p.asked}`
  const top = p.upper === null ? set.fixed : Math.min(set.fixed, p.upper)
  if (asc(set)) {
    const from = s ? `[name()>${quoted(s.bound)}]` : p.lower === null ? '' : `[name()>=${file(p.lower)}]`
    return `${all(set)}${from}[name()<=${file(top)}][position()<=${batch}]`
  }
  const to = s ? `[name()<${quoted(s.bound)}]` : `[name()<=${file(top)}]`
  const edge = p.lower === null ? '' : `[name()>=${file(p.lower)}]`
  return `${all(set)}${to}${edge}[position()>last()-${batch}]`
}

export function took (set, text, result) {
  const { batch } = meta(set)
  const p = plan(set)
  if (p.exact !== null) return { nodes: result.found, stopped: result.stopped, reached: 'end', done: true, full: true }
  const s = set.reached
  if (s && s.phase === 'asked') {
    const records = result.found.filter(f => isRecord(set, nameAt(set, f.path)))
    const nodes = asc(set) ? records : [...records].reverse()
    const reached = s.count < batch ? 'end' : { phase: 'records', bound: s.next }
    return { nodes, stopped: result.stopped, reached, done: reached === 'end', full: true }
  }
  // the slice as fetched says where it reached and whether it is the last
  // (a file whose name is no offset counts there, so none ends a reading
  // early); only its records are answered
  const fetched = result.found.map(f => last(f.path))
  if (!fetched.length) return { nodes: [], stopped: [], reached: 'end', done: true, full: false }
  const found = result.found.filter(f => isRecord(set, last(f.path)))
  const names = found.map(f => last(f.path))
  const bound = asc(set) ? fetched.at(-1) : fetched[0]
  const reached = fetched.length < batch ? 'end' : { phase: 'records', bound }
  if (p.asked) {
    if (!names.length) return { nodes: [], stopped: [], reached, done: reached === 'end', full: false }
    return { nodes: [], stopped: [], reached: { phase: 'asked', low: names[0], high: names.at(-1), count: fetched.length, next: bound }, done: false, full: false }
  }
  return { nodes: asc(set) ? found : [...found].reverse(), stopped: result.stopped, reached, done: reached === 'end', full: true }
}

// A record's logical address: <topic>/*[@offset=<offset>], and what of it
// was asked after.
export function addressOf (set, path) {
  const { topic, extension } = meta(set)
  const parts = path.replace(/^\//, '').split('/')
  const depth = topic ? topic.split('/').length : 0
  const offset = Number(parts[depth].slice(0, -(extension.length + 1)))
  return '/' + [topic, `*[@offset=${offset}]`, ...parts.slice(depth + 1)].filter(Boolean).join('/')
}
