import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { leerPlan, normalizarDir, rutaDePlan } from '../hooks/plan'

const PROYECTO = '/work/tienda'
const RUTA = `${PROYECTO}/plans/demo.md`
const PLAN = `---
name: demo
description: "Plan de prueba"
type: project
---

# Demo de hoja de ruta

## Hoja de ruta

**Objetivo:** Que se vea de un vistazo por dónde va el plan.

- [x] Fase 1 · Research — 3 informes
- [?] Fase 2 · Diseño del panel
- [~] Fase 3 · Construir el mod
- [ ] Fase 4 · Probarlo en la app

## Notas

- [ ] esto no es una fase
`

const BAND = {
  plugin: 'hoja-de-ruta',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} },
} as const

const PANE = {
  plugin: 'hoja-de-ruta',
  component: 'Pane',
  requestId: 'hoja-de-ruta',
  props: { title: 'Hoja de ruta', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const OK = (stdout = '') => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
const FALLO = { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }

// Lo común: sesión, almacén en memoria y un git que dice que PROYECTO es la raíz del repo
type Git = (args: string) => ReturnType<typeof OK> | typeof FALLO
const SOLO_RAIZ: Git = args => (args.includes('--show-toplevel') ? OK(`${PROYECTO}\n`) : FALLO)

function base(on: Parameters<TestBody>[1], sesion: string, cwd = PROYECTO, git: Git = SOLO_RAIZ) {
  on('command.register', () => ({ value: { command: 'hoja-de-ruta' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: cwd }))
  on('session.id', () => ({ value: sesion }))
  on('clock.now', () => ({ value: 1000 }))
  on('tool.call', () => ({ result: {} }))
  on('fs.exists', () => ({ value: true }))
  on('process.run', (_, e) => git(e.argv.slice(3).join(' ')))
  const almacen = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: almacen.get(e.key) }))
  on('store.set', (_, e) => {
    almacen.set(e.key, e.value)
    return { value: undefined }
  })
  return almacen
}

test('leerPlan: la «## Hoja de ruta» con sus cuatro marcas', () => {
  const p = leerPlan(RUTA, PLAN)
  expect(p.titulo).toBe('Demo de hoja de ruta')
  expect(p.estructurado).toBe(true)
  expect(p.fases.map(f => f.estado)).toEqual(['hecho', 'revisar', 'curso', 'pendiente'])
  expect(p.fases.length).toBe(4)
})

test('leerPlan: también entiende «## Roadmap» y «**Goal:**»', () => {
  const p = leerPlan('/x/plans/en.md', '# Launch\n\n## Roadmap\n\n**Goal:** Ship the shop.\n\n- [x] Design\n- [ ] Build\n')
  expect(p.objetivo).toBe('Ship the shop.')
  expect(p.fases.map(f => `${f.estado}:${f.texto}`)).toEqual(['hecho:Design', 'pendiente:Build'])
})

test('leerPlan: sin hoja de ruta, deduce las fases de las casillas del plan', () => {
  const p = leerPlan('/x/plans/libre.md', '# Libre\n\n## Pasos\n\n- [x] Uno\n- [ ] Dos\n')
  expect(p.estructurado).toBe(false)
  expect(p.fases.length).toBe(2)
})

test('rutaDePlan y normalizarDir: la carpeta de planes es configurable', () => {
  expect(rutaDePlan('/a/plans/x.md')).toEqual({ base: '/a/plans', rel: 'x.md' })
  expect(rutaDePlan('/a/plans/x/doc.md')).toEqual({ base: '/a/plans', rel: 'x/doc.md' })
  expect(rutaDePlan('/a/plans/README.md')).toBeNull()
  expect(rutaDePlan('/a/plans/_archive/x.md')).toBeNull()
  expect(rutaDePlan('/a/docs/planes/x.md', 'docs/planes')).toEqual({ base: '/a/docs/planes', rel: 'x.md' })
  expect(rutaDePlan('/a/plans/x.md', 'docs/planes')).toBeNull()
  expect(normalizarDir('./docs/planes/')).toBe('docs/planes')
  expect(normalizarDir('')).toBe('plans')
  expect(normalizarDir('../fuera')).toBe('plans')
  expect(normalizarDir(undefined)).toBe('plans')
})

test('el plan que la sesión edita sale en la franja y en el panel', async ($, on) => {
  base(on, 's1')
  on('fs.read', () => ({ value: PLAN }))

  await $.session.start({ cwd: PROYECTO, surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const vacia = await $.ui.mount({ ...BAND, surface })
    expect(await vacia.find({ type: 'Text', text: /Sin plan/ })).toBeDefined()
    await vacia.unmount()
  }

  await $.tool.call({ tool: 'Edit', file_path: RUTA, old_string: 'a', new_string: 'b' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const franja = await $.ui.mount({ ...BAND, surface })
    expect(await franja.find({ type: 'Text', text: /Demo de hoja de ruta/ })).toBeDefined()
    expect(await franja.find({ type: 'Text', text: /1\/4/ })).toBeDefined()
    expect(await franja.find({ type: 'Text', text: /1 a revisar/ })).toBeDefined()
    await franja.unmount()

    const panel = await $.ui.mount({ ...PANE, surface })
    expect(await panel.find({ type: 'Text', text: /se vea de un vistazo/ })).toBeDefined()
    expect(await panel.find({ type: 'Text', text: /▶ ◐ Fase 3/ })).toBeDefined()
    expect(await panel.find({ type: 'Text', text: /Fase 2 · Diseño del panel · a revisar/ })).toBeDefined()
    expect(await panel.find({ type: 'Text', text: /no es una fase/ })).toBeUndefined()
    expect(await panel.find({ type: 'Text', text: /^plans\/demo\.md$/ })).toBeDefined()
    await panel.unmount()
  }
})

test('un fichero «plans/» de otro proyecto no se vincula', async ($, on) => {
  base(on, 's5')
  on('fs.read', () => ({ value: PLAN }))

  await $.session.start({ cwd: PROYECTO, surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/work/otra-cosa/node_modules/lib/plans/demo.md' })

  const franja = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await franja.find({ type: 'Text', text: /Sin plan/ })).toBeDefined()
  await franja.unmount()
})

test('con plansDir = docs/planes, vale esa carpeta y no plans/', { options: { plansDir: 'docs/planes' } }, async ($, on) => {
  const almacen = base(on, 's6')
  on('fs.read', () => ({ value: PLAN }))

  await $.session.start({ cwd: PROYECTO, surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: RUTA })
  expect(almacen.get('sesiones')).toBeUndefined()

  await $.tool.call({ tool: 'Read', file_path: `${PROYECTO}/docs/planes/demo.md` })
  const guardadas = almacen.get('sesiones') as Record<string, { ruta: string; origen: string }>
  expect(guardadas.s6?.ruta).toBe(`${PROYECTO}/docs/planes/demo.md`)
  expect(guardadas.s6?.origen).toBe('leido')
})

const ORDEN = { command: 'hoja-de-ruta', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const

test('/hoja-de-ruta <nombre> cambia de plan, y avisa si no existe', async ($, on) => {
  base(on, 's7')
  on('fs.read', () => ({ value: PLAN }))
  on('fs.list', (_, e) => ({
    value: e.path === `${PROYECTO}/plans` ? [{ name: 'demo.md', kind: 'file', size: 1, mtimeMs: 1, isLink: false }] : [],
  }))

  await $.session.start({ cwd: PROYECTO, surface: 'desktop', isInteractive: true })
  const mal = await $.command.run({ ...ORDEN, args: 'no-existe' })
  expect(mal.text).toContain('No hay ningún plan que se llame «no-existe» en plans/.')
  const bien = await $.command.run({ ...ORDEN, args: 'demo' })
  expect(bien.text).toBe('Hoja de ruta: Demo de hoja de ruta')
})

test('«retoma el plan de demo» vincula el plan sin que Claude lo abra', async ($, on) => {
  base(on, 's2')
  on('fs.read', () => ({ value: PLAN }))
  on('fs.list', () => ({ value: [
    { name: 'demo.md', kind: 'file', size: 1, mtimeMs: 1, isLink: false },
    { name: 'otro-plan.md', kind: 'file', size: 1, mtimeMs: 2, isLink: false },
  ] }))
  let contexto: readonly string[] = []
  on('prompt.submit', (_, e) => {
    contexto = e.context ?? []
    return { text: e.text }
  })

  await $.session.start({ cwd: PROYECTO, surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'Retoma el plan de demo', wait: false, origin: { kind: 'composer' } })

  expect(contexto.join(' ')).toContain(`${PROYECTO}/plans/demo.md`)
  const franja = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await franja.find({ type: 'Text', text: /Demo de hoja de ruta/ })).toBeDefined()
  await franja.unmount()
})

const ARBOL = `${PROYECTO}/.claude/worktrees/arreglo-carrito`

test('en un worktree, sin que nadie lo abra, vincula el plan que toca su rama', async ($, on) => {
  const almacen = base(on, 's3', ARBOL, args =>
    OK(args.startsWith('rev-parse') ? 'arreglo-carrito\n'
      : args.startsWith('merge-base') ? 'abc\n'
      : args.startsWith('log') ? 'plans/rediseno-checkout/notas.md\nplans/otro-plan.md\n'
      : ''))
  on('fs.read', (_, e) => ({ value: e.path.endsWith('/rediseno-checkout.md') ? PLAN : '# Otro' }))
  on('fs.list', (_, e) => ({
    value: e.path === `${ARBOL}/plans`
      ? [
          { name: 'rediseno-checkout.md', kind: 'file', size: 1, mtimeMs: 1, isLink: false },
          { name: 'otro-plan.md', kind: 'file', size: 1, mtimeMs: 5, isLink: false },
        ]
      : [],
  }))

  await $.session.start({ cwd: ARBOL, surface: 'desktop', isInteractive: true })

  const franja = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await franja.find({ type: 'Text', text: /Demo de hoja de ruta/ })).toBeDefined()
  await franja.unmount()
  const guardadas = almacen.get('sesiones') as Record<string, { ruta: string; origen: string }>
  expect(guardadas.s3?.ruta).toBe(`${ARBOL}/plans/rediseno-checkout.md`)
  expect(guardadas.s3?.origen).toBe('auto')
})

test('un plan leído con cat o editado con python desde Bash también se vincula', async ($, on) => {
  const almacen = base(on, 's4', `${ARBOL}/plans`)
  on('fs.read', () => ({ value: PLAN }))
  on('fs.list', () => ({ value: [] }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: "python3 - <<'P'\np='rediseno-checkout.md'; s=open(p).read()\nopen(p,'w').write(s)\nP" })

  const guardadas = almacen.get('sesiones') as Record<string, { ruta: string; origen: string }>
  expect(guardadas.s4?.ruta).toBe(`${ARBOL}/plans/rediseno-checkout.md`)
  expect(guardadas.s4?.origen).toBe('editado')
})

test('leerPlan: sin casillas, las listas numeradas bajo «## Steps» o «## Pasos»', () => {
  const p = leerPlan('/x/plans/n.md', '# N\n\n## Steps\n\n1. Uno\n2. Dos\n\n## Otra cosa\n\n1. No\n')
  expect(p.fases.map(f => f.texto)).toEqual(['Uno', 'Dos'])
})

test('una lectura no pisa un plan editado', async ($, on) => {
  const almacen = base(on, 's8')
  on('fs.read', () => ({ value: PLAN }))
  await $.session.start({ cwd: PROYECTO, surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Edit', file_path: RUTA, old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Read', file_path: `${PROYECTO}/plans/otro.md` })
  const guardadas = almacen.get('sesiones') as Record<string, { ruta: string; origen: string }>
  expect(guardadas.s8?.ruta).toBe(RUTA)
  expect(guardadas.s8?.origen).toBe('editado')
})
