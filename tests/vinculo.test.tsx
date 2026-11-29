import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { contenidoVinculo, ficheroVinculo, ordenBorrarVinculo, ordenEscribirVinculo } from '../hooks/plan'

const RUTA = '/work/tienda/plans/demo.md'
const CASA = '/tmp/h'
const PLAN = '---\nname: demo\n---\n\n# Demo\n\n## Hoja de ruta\n\n**Objetivo:** Algo.\n\n- [ ] Fase 1\n'

test('ficheroVinculo y contenidoVinculo: ruta y JSON del vínculo', () => {
  expect(ficheroVinculo(CASA, 'abc-123')).toBe('/tmp/h/.claude/state/plan-abc-123.json')
  expect(ficheroVinculo(`${CASA}/`, 'abc')).toBe('/tmp/h/.claude/state/plan-abc.json')
  expect(ficheroVinculo(CASA, '../x')).toBeNull()
  expect(ficheroVinculo(CASA, 'a/b')).toBeNull()
  expect(ficheroVinculo('', 'abc')).toBeNull()
  expect(JSON.parse(contenidoVinculo(RUTA, 0))).toEqual({ plan: 'demo', ruta: RUTA, ts: '1970-01-01T00:00:00.000Z' })
  expect(ordenBorrarVinculo(CASA, 'abc')).toEqual(['rm', '-f', '/tmp/h/.claude/state/plan-abc.json'])
})

test('ordenEscribirVinculo: temporal + rename, poda de 30 días y contenido por stdin', () => {
  const o = ordenEscribirVinculo(CASA, 'abc', RUTA, 0)
  expect(o?.argv.slice(3)).toEqual(['sh', '/tmp/h/.claude/state', '/tmp/h/.claude/state/.plan-abc.json.tmp', '/tmp/h/.claude/state/plan-abc.json'])
  expect(o?.argv[2]).toMatch(/mkdir -p.*mv -f/)
  expect(o?.argv[2]).toMatch(/-name 'plan-\*\.json' -mtime \+30 -delete/)
  expect(JSON.parse(o?.stdin ?? '{}').plan).toBe('demo')
  expect(ordenEscribirVinculo(CASA, '../x', RUTA, 0)).toBeNull()
})

type Llamada = { argv: readonly string[]; stdin?: string }

function preparar(on: Parameters<TestBody>[1], sesion: string, llamadas: Llamada[]) {
  on('command.register', () => ({ value: { command: 'hoja-de-ruta' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/' }))
  on('session.id', () => ({ value: sesion }))
  on('clock.now', () => ({ value: Date.UTC(2026, 10, 20) }))
  on('env.get', () => ({ value: CASA }))
  on('tool.call', () => ({ result: {} }))
  on('fs.read', () => ({ value: PLAN }))
  on('fs.exists', () => ({ value: true }))
  on('fs.list', () => ({ value: [] }))
  on('process.run', (_, e) => {
    llamadas.push({ argv: e.argv, stdin: e.init?.stdin })
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const almacen = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: almacen.get(e.key) }))
  on('store.set', (_, e) => {
    almacen.set(e.key, e.value)
    return { value: undefined }
  })
}

const escrituras = (llamadas: Llamada[]) => llamadas.filter(l => l.argv.at(-1)?.endsWith('.json'))

test('por defecto no escribe nada en ~/.claude/state', async ($, on) => {
  const llamadas: Llamada[] = []
  preparar(on, 'sv0', llamadas)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: RUTA })
  expect(escrituras(llamadas)).toEqual([])
})

test('con writeLinkFile, vincular un plan escribe plan-<session_id>.json bajo HOME', { options: { writeLinkFile: true } }, async ($, on) => {
  const llamadas: Llamada[] = []
  preparar(on, 'sv1', llamadas)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: RUTA })

  const w = llamadas.find(l => l.argv.at(-1) === `${CASA}/.claude/state/plan-sv1.json`)
  expect(w).toBeDefined()
  expect(JSON.parse(w?.stdin ?? '{}')).toEqual({ plan: 'demo', ruta: RUTA, ts: '2026-11-20T00:00:00.000Z' })

  // el mismo plan otra vez no reescribe
  const antes = llamadas.length
  await $.tool.call({ tool: 'Read', file_path: RUTA })
  expect(llamadas.length).toBe(antes)
})
