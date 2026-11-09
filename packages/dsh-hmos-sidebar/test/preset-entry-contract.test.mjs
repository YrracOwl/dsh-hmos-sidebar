import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// ---------------------------------------------------------------------------
// The DSH entry contract these two payloads are allowed to name.
//
// Measured on the published host packages (npm registry manifests + the
// installed hosts):
//
//   - `@deepseek-ai/dsh-tool-subagent-control` exported `./list-agents` from its
//     first publish (0.1.5-alpha.2) through the whole 0.2.1 line (last:
//     0.2.1-rc.5), and its MAIN entry registered `send_message` and
//     `interrupt_agent` only. `list_agents` therefore needed that second row.
//   - 0.2.2-alpha.2 removed the `./list-agents` subpath and registers
//     `list_agents` from the main entry (verified in 0.2.2-rc.1's
//     `lib/index.js`: `apply()` calls `registerListAgents`).
//   - One enabled preset row whose module cannot be imported gets NO fiber, and
//     `AgentPresetRegistry#mountPreset` rejects the WHOLE preset for a single
//     `never started` row (`auditRows`). So naming the removed subpath on a
//     ≥ 0.2.2 host breaks every tool in the preset, not just `list_agents` —
//     that was the 0.5.1 defect.
//
// The two payloads' ROW SETS therefore differ by this one host-forced row, on
// top of the rc.1 rename and the config-only deltas the workspace check owns:
//   - `presets/native-harmonyos/agent.cordis.yml` (≤ 0.1.6 only) keeps it,
//     because every host that mounts that payload exports the subpath and its
//     main entry does not provide `list_agents`.
//   - `presets/native-harmonyos.declarative.yml` (≥ 0.1.7-rc.1) cannot carry it:
//     that payload is mounted on both sides of the 0.2.2 removal, and the host
//     that mounts must be the one that works. On 0.2.1-rc.x it has no
//     `list_agents`; from 0.2.2 the main entry supplies it.
//
// A DSH PACKAGE SUBPATH is version-dependent by nature (only the package root
// is the stable contract), so every subpath a payload names is listed here
// deliberately. Adding one means classifying it against the whole corridor.
//
// `scripts/preset-declarative-check.mjs` in the workspace compares the two
// payloads row for row; it needs the same one-row allowance for this boundary.
// ---------------------------------------------------------------------------

const FILES = {
  directory: path.join(packageRoot, 'presets', 'native-harmonyos', 'agent.cordis.yml'),
  declarative: path.join(packageRoot, 'presets', 'native-harmonyos.declarative.yml'),
}

const DECLARATION_ROW_ID = 'preset-native-harmonyos'
const CONTROL_PACKAGE = '@deepseek-ai/dsh-tool-subagent-control'
const LEGACY_LIST_AGENTS = {
  id: 'tool-subagent-list-agents',
  name: CONTROL_PACKAGE + '/list-agents',
}

/**
 * Every DSH PACKAGE SUBPATH each payload may name (the header explains why a
 * subpath is version-dependent and only the legacy row may differ).
 */
const DSH_SUBPATHS = {
  directory: [
    '@deepseek-ai/dsh-plugin-manager/tools',
    '@deepseek-ai/dsh-plugin-market/tools',
    LEGACY_LIST_AGENTS.name,
  ],
  declarative: ['@deepseek-ai/dsh-plugin-manager/tools', '@deepseek-ai/dsh-plugin-market/tools'],
}

/** Deltas DSH 0.1.7-rc.1 forces on a row id / module specifier. */
const RENAMES = new Map([['workflow-worker-thread', 'workflow-ptc']])
const SPECIFIER_RENAMES = new Map([
  ['@deepseek-ai/dsh-workflow-worker-thread', '@deepseek-ai/dsh-workflow-ptc'],
])

function read(shape) {
  return fs.readFileSync(FILES[shape], 'utf8').replace(/\r\n/g, '\n')
}

/**
 * Row id → module name, from the payload's own text. Every row is written as
 * `- id: <id>` immediately followed by its `name:` line, which is the loader's
 * own `sortKeys` order; config blocks are indented under a row and never start
 * with `- id:`, so this cannot pick up a nested value.
 */
function rowsOf(shape) {
  const rows = []
  let pending
  for (const line of read(shape).split('\n')) {
    const id = /^\s*- id: (\S+)\s*$/.exec(line)
    if (id) {
      pending = id[1]
      continue
    }
    if (pending === undefined) continue
    const name = /^\s*name: (?:'([^']+)'|(\S+))\s*$/.exec(line)
    if (!name) continue
    rows.push({ id: pending, name: name[1] ?? name[2] })
    pending = undefined
  }
  return rows
}

function isDshSubpath(name) {
  return name.startsWith('@deepseek-ai/') && name.split('/').length > 2
}

test('the declarative payload names no DSH subpath a supported host removed', () => {
  const rows = rowsOf('declarative')
  assert.ok(rows.length > 20, 'expected the full declaration row list')

  assert.equal(
    rows.some((row) => row.name === LEGACY_LIST_AGENTS.name),
    false,
    'DSH 0.2.2-alpha.2 removed ' +
      LEGACY_LIST_AGENTS.name +
      ', and a never-started row rejects the whole preset there',
  )

  const subpaths = [...new Set(rows.map((row) => row.name).filter(isDshSubpath))].sort()
  assert.deepEqual(
    subpaths,
    [...DSH_SUBPATHS.declarative].sort(),
    'a DSH package subpath is version-dependent: classify a new one against the host corridor first',
  )
})

test('the directory payload keeps list_agents for the hosts that export it', () => {
  const rows = rowsOf('directory')
  const legacy = rows.filter((row) => row.id === LEGACY_LIST_AGENTS.id)
  assert.equal(legacy.length, 1, 'the ≤ 0.1.6 payload needs its list_agents provider row')
  assert.equal(legacy[0].name, LEGACY_LIST_AGENTS.name)

  const subpaths = [...new Set(rows.map((row) => row.name).filter(isDshSubpath))].sort()
  assert.deepEqual(
    subpaths,
    [...DSH_SUBPATHS.directory].sort(),
    'the directory payload targets hosts whose subpath set is older than the declarative one',
  )

  // The asymmetry is the fix, not an oversight: pin both sides so a later edit
  // cannot move the row to the payload that cannot carry it.
  assert.equal(
    rowsOf('declarative').some((row) => row.name === LEGACY_LIST_AGENTS.name),
    false,
    'moving the legacy row into the declaration breaks every host from 0.2.2 on',
  )
})

test('both payloads mount the subagent-control entry that now provides list_agents', () => {
  for (const shape of Object.keys(FILES)) {
    const control = rowsOf(shape).filter((row) => row.name === CONTROL_PACKAGE)
    assert.equal(control.length, 1, `${shape}: exactly one ${CONTROL_PACKAGE} row`)
    assert.equal(control[0].id, 'tool-subagent-control', shape + ': control row id')
  }
})

test('the two payloads stay row-for-row equivalent apart from the host-forced rows', () => {
  const directory = rowsOf('directory')
  const declarative = rowsOf('declarative').filter((row) => row.id !== DECLARATION_ROW_ID)

  for (const [shape, rows] of Object.entries({ directory, declarative })) {
    const ids = rows.map((row) => row.id)
    assert.equal(new Set(ids).size, ids.length, shape + ': duplicate row id')
  }

  // What the declaration MUST be: the working copy of the directory payload,
  // with the rc.1 rename applied and the one legacy row dropped.
  const expected = new Map()
  for (const row of directory) {
    if (row.id === LEGACY_LIST_AGENTS.id) continue
    expected.set(RENAMES.get(row.id) ?? row.id, SPECIFIER_RENAMES.get(row.name) ?? row.name)
  }

  assert.deepEqual(
    Object.fromEntries(declarative.map((row) => [row.id, row.name])),
    Object.fromEntries(expected),
    'the declaration drifted from the directory payload beyond the host-forced row and the rc.1 rename',
  )
})
