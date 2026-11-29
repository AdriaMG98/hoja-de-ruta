import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Estado, Opcion, Origen, Plan } from '../types'
import { arbolDe, detectarRetoma, DIR_POR_DEFECTO, editaEnBash, esRetoma, leerPlan, NO_ES_PLAN, normalizarDir, ordenBorrarVinculo, ordenEscribirVinculo, planDelArbol, recuento, rutaDePlan, rutasEnComando, siguiente } from './plan'

const PANEL = 'hoja-de-ruta'
// /plan es una orden de Claude Code: la del mod se llama como el mod
const ORDEN = 'hoja-de-ruta'
const MAX_SESIONES = 100
// Worktrees de un proyecto: <raíz>/.claude/worktrees/<slug> (la convención de Claude Code)
const ARBOLES = '.claude/worktrees'

// Opciones (userConfig): se fijan en register, que vuelve a correr con cada recarga
let DIR = DIR_POR_DEFECTO
let VINCULO = false

const plan = atom({ plugin: 'hoja-de-ruta', key: 'plan' } as const, null)
const origen = atom({ plugin: 'hoja-de-ruta', key: 'origen' } as const, null)
const error = atom({ plugin: 'hoja-de-ruta', key: 'error' } as const, null)
const eligiendo = atom({ plugin: 'hoja-de-ruta', key: 'eligiendo' } as const, false)
const opciones = atom({ plugin: 'hoja-de-ruta', key: 'opciones' } as const, [])

const GLIFO: Record<Estado, string> = { hecho: '✓', curso: '◐', revisar: '⚑', pendiente: '○', 'sin-estado': '·' }
const COLOR: Record<Estado, string | undefined> = {
  hecho: 'success',
  curso: 'claude',
  revisar: 'warning',
  pendiente: undefined,
  'sin-estado': undefined,
}
const NOMBRE: Record<Estado, string> = {
  hecho: 'hecho',
  curso: 'en curso',
  revisar: 'a revisar',
  pendiente: 'pendiente',
  'sin-estado': 'sin estado',
}

type Sesiones = Record<string, { ruta: string; origen: Origen; t: number }>

// Un plan en planes/<x>/<doc>.md pertenece a planes/<x>.md cuando existe
async function resolver($: EngineInterface, ruta: string): Promise<string | null> {
  const p = rutaDePlan(ruta, DIR)
  if (!p) return null
  const [carpeta, resto] = p.rel.split('/')
  if (resto === undefined) return `${p.base}/${p.rel}`
  const padre = `${p.base}/${carpeta}.md`
  return (await $.fs.exists(padre)) ? padre : `${p.base}/${p.rel}`
}

async function guardarSesion($: EngineInterface, ruta: string, o: Origen) {
  const id = await $.session.id()
  const todas = ((await $.store.get('sesiones')) ?? {}) as Sesiones
  todas[id] = { ruta, origen: o, t: await $.clock.now() }
  const recientes = Object.entries(todas)
    .sort((a, b) => b[1].t - a[1].t)
    .slice(0, MAX_SESIONES)
  await $.store.set('sesiones', Object.fromEntries(recientes))
}

// Con writeLinkFile, deja el vínculo en ~/.claude/state/plan-<session_id>.json; cualquier fallo se traga
const escrito = new Map<string, string>()
async function publicarVinculo($: EngineInterface, ruta: string | null) {
  if (!VINCULO) return
  try {
    const id = await $.session.id()
    const casa = (await $.env.get('HOME')) ?? ''
    if (ruta === null) {
      escrito.delete(id)
      const argv = ordenBorrarVinculo(casa, id)
      if (argv) await $.process.run(argv, { timeoutMs: 5000 })
      return
    }
    if (escrito.get(id) === ruta) return
    const orden = ordenEscribirVinculo(casa, id, ruta, await $.clock.now())
    if (!orden) return
    const r = await $.process.run(orden.argv, { stdin: orden.stdin, timeoutMs: 5000 })
    if (r.exitCode === 0) escrito.set(id, ruta)
  } catch {
    // un vínculo que no se escribe no debe estorbar al mod
  }
}

async function cargar($: EngineInterface, ruta: string, o?: Origen) {
  try {
    const leido: Plan = leerPlan(ruta, await $.fs.read(ruta))
    await update($, plan, () => leido)
    await update($, error, () => null)
    if (o) {
      await update($, origen, () => o)
      await guardarSesion($, ruta, o)
      await publicarVinculo($, ruta)
    }
  } catch (err) {
    await update($, error, () => `No se pudo leer ${ruta}: ${String(err)}`)
  }
}

async function cwdDe($: EngineInterface): Promise<string> {
  return $.session.cwd().catch(() => '')
}

async function git($: EngineInterface, raiz: string, ...args: string[]): Promise<string> {
  const r = await $.process.run(['git', '-C', raiz, ...args], { timeoutMs: 5000 }).catch(() => null)
  return r?.exitCode === 0 ? r.stdout : ''
}

// La raíz del proyecto de la sesión: el checkout principal si el cwd está en uno de sus
// worktrees; si no, la raíz del repo git; null fuera de un repo
const raices = new Map<string, string | null>()
async function raizDe($: EngineInterface, cwd: string): Promise<string | null> {
  if (!cwd) return null
  const arbol = arbolDe(cwd)
  if (arbol) return arbol.principal
  if (!raices.has(cwd)) raices.set(cwd, (await git($, cwd, 'rev-parse', '--show-toplevel')).trim() || null)
  return raices.get(cwd) ?? null
}

// Un plan cuenta si vive en la carpeta de planes del proyecto o de uno de sus worktrees;
// sin proyecto conocido, cualquier carpeta con ese nombre
async function enProyecto($: EngineInterface, ruta: string): Promise<boolean> {
  const p = rutaDePlan(ruta, DIR)
  if (!p) return false
  const raiz = await raizDe($, await cwdDe($))
  if (!raiz) return true
  if (p.base === `${raiz}/${DIR}`) return true
  const arbol = arbolDe(p.base)
  return arbol?.principal === raiz && p.base === `${arbol.raiz}/${DIR}`
}

async function planesDe($: EngineInterface, carpeta: string): Promise<Opcion[]> {
  const entradas = await $.fs.list(carpeta).catch(() => [])
  return entradas
    .filter(f => f.kind === 'file' && f.name.endsWith('.md') && !NO_ES_PLAN.test(f.name))
    .map(f => ({ ruta: `${carpeta}/${f.name}`, nombre: f.name.replace(/\.md$/, ''), mtimeMs: f.mtimeMs }))
}

// Los planes del checkout principal y de cada worktree: un plan que solo vive en su rama
// también cuenta. Por nombre gana la copia del árbol en que está la sesión; si no, la más reciente
async function listarPlanes($: EngineInterface, limite = 40): Promise<Opcion[]> {
  const cwd = await cwdDe($)
  const raiz = await raizDe($, cwd)
  if (!raiz) return []
  const arbol = arbolDe(cwd)
  const dirArboles = `${raiz}/${ARBOLES}`
  const arboles = (await $.fs.list(dirArboles).catch(() => []))
    .filter(f => f.kind === 'dir' && `${dirArboles}/${f.name}` !== arbol?.raiz)
    .map(f => `${dirArboles}/${f.name}/${DIR}`)
  const propias = arbol ? await planesDe($, `${arbol.raiz}/${DIR}`) : []
  const resto = (await Promise.all([`${raiz}/${DIR}`, ...arboles].map(c => planesDe($, c)))).flat()
  const porNombre = new Map<string, Opcion>()
  for (const o of propias) porNombre.set(o.nombre, o)
  for (const o of resto) {
    const ya = porNombre.get(o.nombre)
    if (!ya || (!propias.includes(ya) && o.mtimeMs > ya.mtimeMs)) porNombre.set(o.nombre, o)
  }
  return [...porNombre.values()].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limite)
}

// Sin plan vinculado (o con uno deducido) y dentro de un worktree: el plan de su rama
let ultimoCwd: string | null = null
async function vincularPorArbol($: EngineInterface): Promise<string | null> {
  const o = await read($, origen)
  if ((await read($, plan)) && o !== 'auto') return null
  const cwd = await cwdDe($)
  const arbol = arbolDe(cwd)
  if (!arbol || cwd === ultimoCwd) return null
  ultimoCwd = cwd
  const carpeta = `${arbol.raiz}/${DIR}`
  const opciones = await planesDe($, carpeta)
  const rama = (await git($, arbol.raiz, 'rev-parse', '--abbrev-ref', 'HEAD')).trim()
  const sinCommit = (await git($, arbol.raiz, 'status', '--porcelain', '--', DIR))
    .split('\n').map(l => l.slice(3).trim()).filter(Boolean)
  const base = (await git($, arbol.raiz, 'merge-base', 'HEAD', 'main')).trim()
    || (await git($, arbol.raiz, 'merge-base', 'HEAD', 'master')).trim()
  const enRama = base
    ? (await git($, arbol.raiz, 'log', '--name-only', '--format=', `${base}..HEAD`, '--', DIR))
        .split('\n').map(l => l.trim()).filter(Boolean)
    : []
  const ruta = planDelArbol(opciones, { slug: arbol.slug, rama, tocados: [...sinCommit, ...enRama], dir: DIR })
  const actual = await read($, plan)
  if (!ruta || actual?.ruta === ruta) return null
  await cargar($, ruta, 'auto')
  return ruta
}

async function abrirSelector($: EngineInterface) {
  await update($, opciones, () => [])
  await update($, eligiendo, () => true)
  const lista = await listarPlanes($).catch(() => [])
  await update($, opciones, () => lista)
}

function abrirPanel($: EngineInterface) {
  return $.ui.open({ id: PANEL, title: 'Hoja de ruta', columns: 64 })
}

function promptEstructurar(ruta: string) {
  return (
    `Añade al plan ${ruta} la sección «## Hoja de ruta» justo después del título: ` +
    'una línea **Objetivo:** con el objetivo del plan ' +
    'en 7 palabras como mucho, y sus fases de primer nivel como casillas de 7 palabras como mucho cada una: [x] hecho, [~] en curso, ' +
    '[?] hecho pero pendiente de que lo revise yo, [ ] pendiente. Deduce los estados del propio plan, ' +
    'y de git; no toques el resto del plan.'
  )
}

function promptActualizar(ruta: string) {
  return (
    `Pon al día la «## Hoja de ruta» de ${ruta}: marca las fases según lo hecho ` +
    '([x] hecho, [~] en curso, [?] pendiente de mi revisión, [ ] pendiente), añade las que falten ' +
    'y deja el objetivo y cada fase en 7 palabras como mucho.'
  )
}

export const register: Register = (on, options) => {
  DIR = normalizarDir(options.plansDir)
  VINCULO = options.writeLinkFile === true

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: ORDEN,
      description: `Abre la hoja de ruta del plan de la sesión; /${ORDEN} <nombre> lo cambia`,
      argumentHint: '[nombre del plan]',
    }).catch(() => null)
    const id = await $.session.id()
    const todas = ((await $.store.get('sesiones')) ?? {}) as Sesiones
    const guardada = todas[id]
    if (guardada && !(await read($, plan))) await cargar($, guardada.ruta, guardada.origen)
    await vincularPorArbol($).catch(() => null)

    return next(e)
  })

  on('command.run', { command: ORDEN }, async ($, e) => {
    const nombre = e.args.trim().replace(/\.md$/, '')
    if (nombre) {
      const lista = await listarPlanes($).catch(() => [])
      const elegido =
        lista.find(o => o.nombre === nombre) ?? lista.find(o => o.nombre.includes(nombre))
      if (!elegido) return { text: `No hay ningún plan que se llame «${nombre}» en ${DIR}/.` }
      await cargar($, elegido.ruta, 'elegido')
    }
    await abrirPanel($)
    const actual = await read($, plan)

    return { text: actual ? `Hoja de ruta: ${actual.titulo}` : 'Hoja de ruta abierta; esta sesión aún no tiene plan.' }
  }).catch(() => ({ text: 'hoja-de-ruta: no se pudo abrir la hoja de ruta.' }))

  // «Retoma el plan…» / «sigue con…»: vincula el plan que se nombra; sin nombre, el último
  // que se trabajó en otra sesión (o el fichero más reciente), que un Read posterior corrige
  on('prompt.submit', async ($, e, next) => {
    if (('isMeta' in e && e.isMeta) || ('command' in e && e.command)) return next(e)
    if (!esRetoma(e.text)) {
      const ruta = await vincularPorArbol($).catch(() => null)
      if (!ruta) return next(e)
      const aviso = `El mod hoja-de-ruta ha vinculado ${ruta}, el plan de este worktree. Si es otro, ábrelo con Read y el mod cambiará solo.`
      return next({ ...e, context: [...(e.context ?? []), aviso] })
    }
    const lista = await listarPlanes($, 1000).catch(() => [])
    const retoma = detectarRetoma(e.text, lista)
    if (!retoma) return next(e)
    const actual = await read($, plan)
    if (retoma.nombrado) {
      const fuerte = /\bplan\b/i.test(e.text)
      if (actual?.ruta !== retoma.nombrado.ruta) await cargar($, retoma.nombrado.ruta, fuerte ? 'elegido' : 'leido')
      const aviso = `El mod hoja-de-ruta ha vinculado a esta sesión el plan ${retoma.nombrado.ruta}, que es el que nombra el usuario.`
      return next({ ...e, context: [...(e.context ?? []), aviso] })
    }
    if (actual && (await read($, origen)) !== 'auto') return next(e)
    if (await vincularPorArbol($).catch(() => null)) return next(e)
    const id = await $.session.id()
    const todas = ((await $.store.get('sesiones')) ?? {}) as Sesiones
    const previa = Object.entries(todas)
      .filter(([otra]) => otra !== id)
      .sort((a, b) => b[1].t - a[1].t)[0]?.[1].ruta
    const ruta = previa && lista.some(o => o.ruta === previa) ? previa : lista[0]?.ruta
    if (!ruta) return next(e)
    await cargar($, ruta, 'leido')
    const aviso =
      `El mod hoja-de-ruta ha vinculado provisionalmente ${ruta}, el último plan trabajado. ` +
      'Si el usuario se refiere a otro, ábrelo y el mod cambiará solo.'
    return next({ ...e, context: [...(e.context ?? []), aviso] })
  }).catch(($, e, next) => next(e))

  // Vincula el plan que la sesión principal lee o edita, con Read/Edit/Write o desde Bash
  // (cat, sed -i, python…); los subagentes no cuentan
  on('tool.call', async ($, e, next) => {
    const cwd = e.tool === 'Bash' ? await cwdDe($) : ''
    const ran = await next(e)
    if (e.agentId !== undefined) return ran
    let ruta = 'file_path' in e && typeof e.file_path === 'string' ? e.file_path : undefined
    let esEdicion = e.tool !== 'Read'
    if (e.tool === 'Bash' && 'command' in e && typeof e.command === 'string' && cwd) {
      const destinos = new Set<string>()
      const casa = (await $.env.get('HOME').catch(() => undefined)) ?? ''
      for (const r of rutasEnComando(e.command, cwd, casa, DIR)) {
        const d = await resolver($, r)
        if (d) destinos.add(d)
      }
      // Un comando que nombra varios planes (un grep, un ls) no dice cuál es el de la sesión
      ruta = destinos.size === 1 ? [...destinos][0] : undefined
      esEdicion = editaEnBash(e.command)
    }
    if (!ruta) return ran
    const destino = await resolver($, ruta)
    if (!destino || !(await enProyecto($, destino))) return ran
    const actual = await read($, plan)
    const o = await read($, origen)
    if (actual?.ruta === destino) {
      const sube = esEdicion && (o === 'leido' || o === 'auto') ? 'editado' : o === 'auto' ? 'leido' : undefined
      await cargar($, destino, sube)
    } else if (o !== 'elegido' && (esEdicion || o !== 'editado')) {
      await cargar($, destino, esEdicion ? 'editado' : 'leido')
    }

    return ran
  }).catch(($, e, next) => next(e))

  // Al acabar cada turno, relee el plan por si otro arnés o una persona lo cambió
  // y, si aún no hay plan, prueba con el del worktree al que se haya movido la sesión
  on('turn.complete', async ($, e, next) => {
    const actual = await read($, plan)
    if (actual && e.agentId === undefined) await cargar($, actual.ruta)
    if (e.agentId === undefined) await vincularPorArbol($).catch(() => null)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const actual = await read($, plan)
    if (!actual) {
      return (
        <Box flexDirection="row">
          <Text dimColor>◎ Sin plan vinculado </Text>
          <Button key="elegir" plain label="[Elegir plan]" onPress={async () => {
            await abrirSelector($)
            await abrirPanel($)
          }} />
        </Box>
      )
    }
    const c = recuento(actual.fases)
    const total = actual.fases.length
    const partes = [
      `✓ ${c.hecho}/${total}`,
      c.curso ? `◐ ${c.curso}` : '',
      c.revisar ? `⚑ ${c.revisar} a revisar` : '',
    ].filter(Boolean)

    return (
      <Box flexDirection="row">
        <Text wrap="truncate-end">
          <Text color="claude">◎ </Text>
          <Text bold>{actual.titulo}</Text>
          <Text dimColor>{total ? ` · ${partes.join(' · ')} ` : ' · sin fases '}</Text>
        </Text>
        <Button key="ver" variant="primary" label="Ver plan" onPress={() => abrirPanel($)} />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANEL }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const actual = await read($, plan)
    const fallo = await read($, error)

    if (await read($, eligiendo)) {
      const lista = await read($, opciones)
      return (
        <Box flexDirection="column">
          <Text bold>Elige el plan de esta sesión</Text>
          <Text dimColor>Los más recientes primero</Text>
          {lista.length === 0 ? <Text dimColor>Buscando planes en {DIR}/… (si no sale ninguno, esa carpeta no tiene planes)</Text> : null}
          {lista.map(o => (
            <Button
              key={`plan:${o.nombre}`}
              plain
              label={`${o.ruta === actual?.ruta ? '● ' : '  '}${o.nombre}`}
              onPress={async () => {
                await cargar($, o.ruta, 'elegido')
                await update($, eligiendo, () => false)
              }}
            />
          ))}
          <Button key="cancelar" label="Cancelar" onPress={() => update($, eligiendo, () => false)} />
        </Box>
      )
    }

    if (!actual) {
      return (
        <Box flexDirection="column">
          <Text>Esta sesión aún no tiene plan.</Text>
          <Text dimColor>Se vincula solo cuando Claude lee o edita un fichero de {DIR}/, o al trabajar en el worktree de un plan.</Text>
          {fallo ? <Text color="error">{fallo}</Text> : null}
          <Button key="elegir" variant="primary" label="Elegir plan" onPress={() => abrirSelector($)} />
        </Box>
      )
    }

    const c = recuento(actual.fases)
    const actualIdx = siguiente(actual.fases)
    const o = await read($, origen)
    let seccion: string | undefined

    return (
      <Box flexDirection="column">
        <Text bold>{actual.titulo}</Text>
        <Text dimColor wrap="truncate-start">{rutaDePlan(actual.ruta, DIR) ? `${DIR}/${rutaDePlan(actual.ruta, DIR)?.rel}` : actual.ruta}</Text>
        {fallo ? <Text color="error">{fallo}</Text> : null}
        <Text> </Text>
        <Text color="claude" bold>Objetivo</Text>
        <Text>{actual.objetivo || '— el plan no dice su objetivo —'}</Text>
        <Text> </Text>
        <Text bold>
          Fases{' '}
          <Text dimColor>
            ✓ {c.hecho} hechas · ◐ {c.curso} en curso · ⚑ {c.revisar} a revisar · ○ {c.pendiente + c['sin-estado']} pendientes
          </Text>
        </Text>
        {!actual.estructurado ? (
          <Text color="warning">Sin «Hoja de ruta»: fases deducidas del texto del plan.</Text>
        ) : null}
        {actual.fases.length === 0 ? <Text dimColor>No encuentro fases en el plan.</Text> : null}
        {actual.fases.flatMap((f, i) => {
          const filas = []
          if (!actual.estructurado && f.seccion && f.seccion !== seccion) {
            seccion = f.seccion
            filas.push(<Text dimColor bold>{f.seccion}</Text>)
          }
          const esActual = i === actualIdx
          filas.push(
            <Text color={COLOR[f.estado]} dimColor={f.estado === 'hecho'}>
              {esActual ? '▶ ' : '  '}
              {GLIFO[f.estado]} <Text bold={esActual || f.estado === 'revisar'}>{f.texto}</Text>
              {f.estado === 'revisar' ? <Text color="warning"> · {NOMBRE.revisar}</Text> : null}
            </Text>,
          )
          return filas
        })}
        <Text> </Text>
        <Text dimColor>
          {o === 'elegido' ? 'Elegido a mano' : o === 'editado' ? 'Vinculado al editarlo' : o === 'auto' ? 'Deducido del worktree' : 'Vinculado al leerlo'}
          {' · ✓ hecho · ◐ en curso · ⚑ te toca revisar · ○ pendiente'}
        </Text>
        <Box flexDirection="row">
          <Button key="refrescar" label="Releer" onPress={() => cargar($, actual.ruta)} />
          <Button key="cambiar" label="Cambiar plan" onPress={() => abrirSelector($)} />
          {actual.estructurado ? (
            <Button key="actualizar" label="Pedir a Claude que lo ponga al día" onPress={() => $.prompt.fill({ text: promptActualizar(actual.ruta) })} />
          ) : (
            <Button key="estructurar" variant="primary" label="Pedir a Claude la hoja de ruta" onPress={() => $.prompt.fill({ text: promptEstructurar(actual.ruta) })} />
          )}
        </Box>
      </Box>
    )
  })
}
