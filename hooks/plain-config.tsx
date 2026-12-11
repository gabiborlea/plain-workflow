import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { ConfigView } from '../types'

const PANE = 'plain-config'
const REVIEWERS = ['auto', 'pr-review-toolkit:review-pr', 'code-review', 'builtin']
const EPICS = ['off', 'ask', 'auto']
const POST_REVIEW = ['ask', 'auto']
const DEFAULTS = { reviewer: 'auto', jira_host: '', jira_keys: {}, epics: 'off', post_review: 'ask' }

const view = atom({ plugin: 'plain-workflow', key: 'view' } as const, { text: '', error: '' }, {
  shape: 'view-1',
})

export function parseKeys(text: string): Record<string, string> {
  const keys: Record<string, string> = {}
  for (const pair of text.split(/[\s,]+/).filter(Boolean)) {
    const [key = '', mode = ''] = pair.split('=')
    if (!/^[A-Z][A-Z0-9]*$/.test(key) || !['strict', 'flavored'].includes(mode)) {
      throw new Error(`"${pair}" is not KEY=strict or KEY=flavored`)
    }
    keys[key] = mode
  }
  return keys
}

async function configPath($: EngineInterface) {
  return `${await $.env.get('HOME')}/.claude/plain-workflow.json`
}

async function load($: EngineInterface) {
  let text = ''
  try {
    text = await $.fs.read(await configPath($))
  } catch {
    // A missing file is fine: the skills treat it as the defaults.
  }
  await update($, view, () => ({ text, error: '' }))
}

// Saves run one at a time, so two quick picks cannot overwrite each other.
let saving: Promise<void> = Promise.resolve()

function save($: EngineInterface, key: string, value: unknown) {
  // A rejected save must not stay in the queue, or every later save is skipped.
  saving = saving
    .then(() => saveNow($, key, value))
    .then(
      () => {},
      err => update($, view, v => ({ ...v, error: `Not saved. ${err?.message ?? err}` })).then(() => {}, () => {}),
    )
  return saving
}

async function saveNow($: EngineInterface, key: string, value: unknown) {
  const file = await configPath($)
  const fail = (why: string) => update($, view, v => ({ ...v, error: `Not saved. ${why}` }))
  let text: string | undefined
  try {
    text = await $.fs.read(file)
  } catch (err: any) {
    if (!/ failed: ENOENT$/.test(String(err?.message))) return fail(`Cannot read ${file}: ${err?.message ?? err}`)
  }
  let config: Record<string, unknown> = { ...DEFAULTS }
  if (text !== undefined) {
    try {
      config = JSON.parse(text)
    } catch (err: any) {
      return fail(`${file} is not valid JSON: ${err?.message ?? err}`)
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) return fail(`${file} is not a JSON object.`)
  }
  config[key] = value
  try {
    // A plain write that fails partway can leave the file empty; rename replaces it in one step.
    await $.fs.write(`${file}.tmp`, JSON.stringify(config, null, 2) + '\n')
    await $.fs.rename(`${file}.tmp`, file)
  } catch (err: any) {
    return fail(`Cannot write ${file}: ${err?.message ?? err}`)
  }
  await load($)
  $.ui.toast(`plain-workflow: ${key} saved`)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'plain-config',
      description: 'Show and change the plain-workflow config',
    })
    return next(e)
  })

  on('command.run', { command: 'plain-config' }, async $ => {
    await load($)
    await $.ui.open({ id: PANE, title: 'plain-workflow config' })
    return { text: 'plain-workflow config pane opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Select, Input, Button } = $.ui.resolve(e)
    const { text, error }: ConfigView = await read($, view)
    let config: Record<string, any> = { ...DEFAULTS }
    let parseError = ''
    if (text) {
      try {
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a JSON object')
        config = { ...DEFAULTS, ...parsed }
      } catch (err: any) {
        parseError = `The file is not valid JSON: ${err?.message ?? err}`
      }
    }
    // A hand-edited file can hold any JSON: draw only strings, or the pane refuses to draw.
    if (typeof config.reviewer !== 'string') config.reviewer = DEFAULTS.reviewer
    if (typeof config.jira_host !== 'string') config.jira_host = DEFAULTS.jira_host
    const jiraKeys = config.jira_keys && typeof config.jira_keys === 'object' && !Array.isArray(config.jira_keys) ? config.jira_keys : {}
    const reviewers = REVIEWERS.includes(config.reviewer) ? REVIEWERS : [...REVIEWERS, config.reviewer]
    const keys = Object.entries(jiraKeys).map(([k, m]) => `${k}=${m}`).join(' ')

    const card = (title: string, children: RenderChildren) => (
      <Box flexDirection="column" borderStyle="round" borderColor="promptBorder" paddingX={1} gap={1}>
        <Text bold color="claude">{title}</Text>
        {children}
      </Box>
    )
    const hint = (words: string) => <Text dimColor>  {words}</Text>

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold>plain-workflow settings</Text>
          <Text dimColor>~/.claude/plain-workflow.json{text ? '' : '  ·  missing, showing defaults'}</Text>
        </Box>
        {(parseError || error) && (
          <Box borderStyle="round" borderColor="error" paddingX={1}>
            <Text color="error">{parseError || error}</Text>
          </Box>
        )}
        {card('Review', (
          <Box flexDirection="column">
            <Select
              key="reviewer"
              label="Engine    "
              options={reviewers.map(value => ({ value }))}
              value={config.reviewer}
              onSelect={value => save($, 'reviewer', value)}
            />
            {hint('What /safe-review runs. auto picks the first one installed.')}
            <Select
              key="post_review"
              label="Post      "
              options={POST_REVIEW.map(value => ({ value }))}
              value={POST_REVIEW.includes(config.post_review) ? config.post_review : 'ask'}
              onSelect={value => save($, 'post_review', value)}
            />
            {hint('ask asks what to post · auto posts every finding, never approves')}
          </Box>
        ))}
        {card('Tickets', (
          <Box flexDirection="column" gap={1}>
            <Box flexDirection="column">
              <Select
                key="epics"
                label="Epics     "
                options={EPICS.map(value => ({ value }))}
                value={EPICS.includes(config.epics) ? config.epics : 'off'}
                onSelect={value => save($, 'epics', value)}
              />
              {hint('off skips epics · ask always asks · auto links one clear match')}
            </Box>
            <Box flexDirection="column">
              <Input
                key="jira_host"
                label="Jira host "
                placeholder="jira.example.com"
                value={config.jira_host}
                submitLabel="save"
                onSubmit={value => save($, 'jira_host', value.trim())}
              />
              {hint('Empty means GitHub only.')}
            </Box>
            <Box flexDirection="column">
              <Input
                key="jira_keys"
                label="Jira keys "
                placeholder="ENG=flavored REL=strict"
                value={keys}
                submitLabel="save"
                onSubmit={async value => {
                  try {
                    await save($, 'jira_keys', parseKeys(value))
                  } catch (err: any) {
                    await update($, view, v => ({ ...v, error: `Not saved. ${err.message}` }))
                  }
                }}
              />
              {hint('KEY=flavored or KEY=strict, split by spaces.')}
            </Box>
          </Box>
        ))}
        <Box gap={2} alignItems="center">
          <Button onPress={() => load($)}>Reload</Button>
          <Text dimColor>Pick or press Enter to save · Esc returns to the prompt</Text>
        </Box>
      </Box>
    )
  })
}
