import test from 'brittle'
import { query, nodeset, reader } from 'mycelium-xpath'
import { next, took, addressOf, isType } from '../index.js'

// A flat topic as mycelium-topic-folder stores it: a record a file named by
// its offset, in its folder itself; a file there that is no record beside them.
const record = (offset, state) => ({ topic: '/runtime/service-state', offset, value: { state } })
const OFFSETS = [1795400000001, 1795400000002, 1795400000003, 1795400000004, 1795400000005]
const root = () => ({ 'service-state': { ...Object.fromEntries(OFFSETS.map((o, i) => [`${o}.json`, record(o, `s${i}`)])), 'README.json': { note: 'no record' } } })
const isFile = node => node && typeof node === 'object' && ('offset' in node || 'note' in node)
const tree = { children: node => (node && typeof node === 'object' && !isFile(node) ? Object.entries(node).sort(([a], [b]) => (a < b ? -1 : 1)) : null), document: node => (isFile(node) ? node : null) }
const TOPIC = { type: 'topic-folder', topic: 'service-state', batch: 2, extension: 'json' }
const reading = (q, { ascending = false, fixed = OFFSETS.at(-1) } = {}) => {
  const ran = []
  const set = nodeset({ query: q, mode: 'logical', ascending }, TOPIC, fixed)
  const r = reader(set, { next, took, run: text => { ran.push(text); return query(tree, root(), text) } })
  return { set, ran, all: async () => (await r.all()).map(n => addressOf(set, n.path)) }
}

test('topic-folder: a structure type; its records from the latest back, a batch by name and position in its one folder', async (t) => {
  t.ok(isType('topic-folder'))
  const r = reading('service-state/*')
  t.alike(await r.all(), OFFSETS.slice().reverse().map(o => `/service-state/*[@offset=${o}]`), 'every record, the latest first, each by its address')
  t.is(r.ran[0], "service-state/*[name()<='1795400000005.json'][position()>last()-2]", 'the first batch: the latest two, by name and position, none opened')
  t.ok(r.ran.every(x => x.startsWith('service-state/*')), 'every physical query in its one folder')
})

test('topic-folder: ascending; bounds on the offset; one by its offset; a path into each; a file that is no record left out', async (t) => {
  t.alike(await reading('service-state/*', { ascending: true }).all(), OFFSETS.map(o => `/service-state/*[@offset=${o}]`), 'ascending: from the earliest on')
  t.alike(await reading('service-state/*[@offset<1795400000003]').all(), ['/service-state/*[@offset=1795400000002]', '/service-state/*[@offset=1795400000001]'], 'before a point')
  t.alike(await reading('service-state/*[@offset>1795400000003]', { ascending: true }).all(), ['/service-state/*[@offset=1795400000004]', '/service-state/*[@offset=1795400000005]'], 'after a point, ascending')
  t.alike(await reading('service-state/*[@offset=1795400000002]').all(), ['/service-state/*[@offset=1795400000002]'], 'one by its offset')
  t.alike(await reading("service-state/*[value/state='s1']").all(), ['/service-state/*[@offset=1795400000002]'], 'by its data: opened only for that')
  t.alike((await reading('service-state/*/value/state').all()).length, 5, 'a path into each')
  t.alike(await reading('service-state/*', { fixed: 1795400000003 }).all(), ['/service-state/*[@offset=1795400000003]', '/service-state/*[@offset=1795400000002]', '/service-state/*[@offset=1795400000001]'], 'fixed: nothing after it')
  t.absent((await reading('service-state/*').all()).some(a => a.includes('README')), 'a file that is no record: left out')
})

test('topic-folder: a file that is no record among the records, by name: counted where a slice is read to, never ending a reading early; never answered', async (t) => {
  const among = () => ({ 'service-state': { ...root()['service-state'], '1795400000004x.json': { note: 'no record' } } })
  const read = async (q, opts = {}) => {
    const set = nodeset({ query: q, mode: 'logical', ascending: opts.ascending ?? false }, TOPIC, OFFSETS.at(-1))
    const r = reader(set, { next, took, run: text => query(tree, among(), text) })
    return (await r.all()).map(n => addressOf(set, n.path))
  }
  t.alike(await read('service-state/*'), OFFSETS.slice().reverse().map(o => `/service-state/*[@offset=${o}]`), 'every record, the latest first, read on past it')
  t.alike(await read('service-state/*', { ascending: true }), OFFSETS.map(o => `/service-state/*[@offset=${o}]`), 'ascending the same')
  t.alike(await read("service-state/*[value/state='s0']"), ['/service-state/*[@offset=1795400000001]'], 'by its data: past it too')
  t.alike(await read('service-state/*[@offset=1795400000004][@offset<1795400000002]'), [], 'one by its offset outside a bound: none')
})
