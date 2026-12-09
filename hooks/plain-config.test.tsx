import { expect, test } from 'claude-code/testing'

import { parseKeys } from './plain-config'

const PANE = {
  plugin: 'plain-workflow',
  component: 'Pane',
  requestId: 'plain-config',
  props: { title: 't', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

test('jira_keys text parses and rejects bad pairs', async () => {
  expect(parseKeys('AIS=flavored, RP=strict')).toEqual({ AIS: 'flavored', RP: 'strict' })
  expect(parseKeys('')).toEqual({})
  expect(() => parseKeys('RP=loose')).toThrow()
  expect(() => parseKeys('rp=strict')).toThrow()
})

// Each case: what fs.read gives, and what one pick of epics=ask must write (null: nothing).
const CASES: [string, string | Error, Record<string, unknown> | null][] = [
  ['keeps the other keys', '{"reviewer":"code-review","keep":1}', { reviewer: 'code-review', keep: 1, epics: 'ask' }],
  ['never overwrites invalid JSON', '{"jira_host": missing}', null],
  ['never overwrites a JSON array', '[]', null],
  ['never writes after a refused read', new Error('read /h/.claude/plain-workflow.json failed: EACCES'), null],
]

for (const [name, file, expected] of CASES) {
  test(`save ${name}`, async ($, on) => {
    const ops: string[] = []
    const texts: string[] = []
    on('env.get', () => ({ value: '/h' }))
    on('fs.read', () => (file instanceof Error ? { deny: file.message } : { value: file }))
    on('fs.write', (_, e: any) => {
      ops.push(`write ${e.path}`)
      texts.push(e.text)
      return { value: undefined }
    })
    on('fs.rename', (_, e: any) => {
      ops.push(`rename ${e.from} ${e.to}`)
      return { value: undefined }
    })
    on('ui.toast', () => ({ value: undefined }))
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.select({ key: 'epics', value: 'ask' })
    expect(texts.map(t => JSON.parse(t))).toEqual(expected ? [expected] : [])
    if (expected) {
      expect(ops).toEqual([
        'write /h/.claude/plain-workflow.json.tmp',
        'rename /h/.claude/plain-workflow.json.tmp /h/.claude/plain-workflow.json',
      ])
    }
    await ui.unmount()
  })
}

test('a failed write shows an error', async ($, on) => {
  on('env.get', () => ({ value: '/h' }))
  on('fs.read', () => ({ value: '{"reviewer":"auto"}' }))
  on('fs.write', () => ({ deny: 'write failed: ENOSPC' }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.select({ key: 'epics', value: 'ask' })
  expect((await ui.find({ type: 'Text', text: /Not saved. Cannot write/ }))?.text).toContain('ENOSPC')
  await ui.unmount()
})

test('wrong value types still draw the pane, on terminal and desktop', async ($, on) => {
  // The pane draws what an earlier load stored.
  on('state.get', () => ({
    value: {
      value: { shape: 'view-1', value: { text: '{"reviewer": null, "jira_host": 5, "jira_keys": "ENG=strict"}', error: '' } },
      version: 1,
    },
  }))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /plain-workflow settings/ }))?.text).toBe('plain-workflow settings')
    expect((await ui.find({ key: 'jira_keys' }))?.text).toBe('')
    expect(await ui.find({ type: 'Text', text: /missing, showing defaults/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('a save that rejects shows an error and the next save still runs', async ($, on) => {
  const writes: string[] = []
  let calls = 0
  on('env.get', () => (++calls === 1 ? { deny: 'nope' } : { value: '/h' }))
  on('fs.read', () => ({ value: '{"reviewer":"auto"}' }))
  on('fs.write', (_, e: any) => {
    writes.push(e.text)
    return { value: undefined }
  })
  on('fs.rename', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.select({ key: 'epics', value: 'ask' })
  expect((await ui.find({ type: 'Text', text: /Not saved/ }))?.text).toContain('nope')
  await ui.select({ key: 'epics', value: 'auto' })
  expect(writes.map(w => JSON.parse(w).epics)).toEqual(['auto'])
  await ui.unmount()
})
