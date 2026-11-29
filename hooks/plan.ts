import type { Estado, Fase, Plan } from '../types'

const MARCAS: Record<string, Estado> = { x: 'hecho', X: 'hecho', '~': 'curso', '?': 'revisar', ' ': 'pendiente' }
const CHECK = /^(\s*)[-*]\s+\[([ xX~?])\]\s+(.+)$/
const NUMERADO = /^(\s*)\d+[.)]\s+(.+)$/
const TITULO = /^(#{1,4})\s+(.+?)\s*#*$/
const NEGRITA_SECCION = /^\*\*([^*]{2,80}?):?\*\*:?\s*$/
const LARGO = 160

// La carpeta de planes, relativa a la raíz del proyecto (opción plansDir; por defecto «plans»)
export const DIR_POR_DEFECTO = 'plans'

export function normalizarDir(dir: unknown): string {
  const limpio = typeof dir === 'string' ? dir.trim().replace(/^(\.\/)+/, '').replace(/^\/+|\/+$/g, '') : ''
  return limpio && !limpio.split('/').includes('..') ? limpio : DIR_POR_DEFECTO
}

function escapar(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Ficheros que viven en la carpeta de planes pero no son planes
export const NO_ES_PLAN = /^(README|INDICE|INDEX)\.md$/i

// Rutas de la carpeta de planes, también desde un worktree; fuera _archivo/_archive y los README
export function rutaDePlan(ruta: string, dir: string = DIR_POR_DEFECTO): { base: string; rel: string } | null {
  const m = new RegExp(`^(.*\\/${escapar(dir)})\\/((?:[^/]+\\/)?[^/]+\\.md)$`).exec(ruta)
  if (!m) return null
  const base = m[1] ?? ''
  const rel = m[2] ?? ''
  if (/^_(archivo|archive)\//.test(rel) || NO_ES_PLAN.test(rel.split('/').pop() ?? '')) return null
  return { base, rel }
}

function limpiar(texto: string): string {
  return texto
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function recortar(texto: string): string {
  return texto.length > LARGO ? `${texto.slice(0, LARGO - 1)}…` : texto
}

// Una fase o un objetivo se leen de un vistazo: la primera cláusula, y como mucho
// PALABRAS palabras (los «·» y demás signos sueltos no cuentan)
const PALABRAS = 7
const CLAUSULA = /: | \(|; |\. | → | [—–] /g

export function breve(texto: string): string {
  let corto = texto
  for (const m of texto.matchAll(CLAUSULA)) {
    const antes = texto.slice(0, m.index)
    if (antes.split(' ').filter(p => /[\p{L}\p{N}]/u.test(p)).length >= 2) {
      corto = antes
      break
    }
  }
  const trozos = corto.split(' ')
  let cuenta = 0
  const fin = trozos.findIndex(p => /[\p{L}\p{N}]/u.test(p) && ++cuenta > PALABRAS)
  const sinCola = (t: string) => t.replace(/[\s,:;·—–-]+$/, '')
  if (fin < 0) return sinCola(corto)
  return `${sinCola(trozos.slice(0, fin).join(' '))}…`
}

function fase(bruto: string, estado: Estado, seccion?: string): Fase {
  const limpio = limpiar(bruto)
  const corte = limpio.search(/ [—–] /)
  const texto = corte > 0 ? limpio.slice(0, corte) : limpio
  const nota = corte > 0 ? limpio.slice(corte + 3) : undefined
  const marcado = estado === 'sin-estado' && /✅|\bhecho\b/i.test(texto) ? 'hecho' : estado

  return {
    texto: breve(texto.replace(/✅\s*/g, '')),
    estado: marcado,
    ...(nota ? { nota: recortar(nota) } : {}),
    ...(seccion ? { seccion: breve(limpiar(seccion)) } : {}),
  }
}

function frontmatter(texto: string): { campos: Record<string, string>; cuerpo: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(texto)
  if (!m?.[1]) return { campos: {}, cuerpo: texto }
  const campos: Record<string, string> = {}
  for (const linea of m[1].split(/\r?\n/)) {
    const c = /^([a-zA-Z_]+):\s*(.*)$/.exec(linea)
    if (c?.[1] && c[2] !== undefined) campos[c[1]] = c[2].replace(/^["'](.*)["']$/, '$1').replace(/\\"/g, '"')
  }

  return { campos, cuerpo: texto.slice(m[0].length) }
}

// Líneas fuera de bloques de código, con su número
function lineasUtiles(cuerpo: string): string[] {
  let enCodigo = false
  return cuerpo.split(/\r?\n/).map(linea => {
    if (/^\s*```/.test(linea)) {
      enCodigo = !enCodigo
      return ''
    }
    return enCodigo ? '' : linea
  })
}

function hojaDeRuta(lineas: string[]): { objetivo: string; fases: Fase[] } | null {
  const inicio = lineas.findIndex(l => /^##\s+(?:hoja de ruta|roadmap)\b/i.test(l))
  if (inicio < 0) return null
  let objetivo = ''
  const fases: Fase[] = []
  for (const linea of lineas.slice(inicio + 1)) {
    if (/^#{1,2}\s/.test(linea)) break
    const obj = /^\s*\*\*(?:Objetivo|Goal):?\*\*:?\s*(.+)$/i.exec(linea)
    if (obj?.[1]) objetivo = limpiar(obj[1])
    const c = CHECK.exec(linea)
    if (c?.[3] && (c[1] ?? '').length < 2) fases.push(fase(c[3], MARCAS[c[2] ?? ' '] ?? 'pendiente'))
  }

  return { objetivo, fases }
}

function objetivoLibre(lineas: string[], descripcion: string): string {
  const inicio = lineas.findIndex(l => /^#{2,3}\s+objetivos?\b/i.test(l))
  if (inicio >= 0) {
    const parrafo: string[] = []
    for (const linea of lineas.slice(inicio + 1)) {
      if (TITULO.test(linea)) break
      if (linea.trim() === '') {
        if (parrafo.length) break
        continue
      }
      const esLista = /^\s*(?:[-*]|\d+[.)])\s+/.test(linea)
      if (esLista && parrafo.length) break
      parrafo.push(linea.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ''))
      if (esLista || parrafo.length >= 2) break
    }
    if (parrafo.length) return breve(limpiar(parrafo.join(' ')))
  }

  return breve(limpiar(descripcion))
}

// Sin hoja de ruta: las casillas del plan, agrupadas por la sección en que viven;
// si no hay casillas, las listas numeradas bajo títulos de fases o pasos
function fasesLibres(lineas: string[]): Fase[] {
  const fases: Fase[] = []
  let seccion: string | undefined
  for (const linea of lineas) {
    const t = TITULO.exec(linea) ?? NEGRITA_SECCION.exec(linea)
    if (t) seccion = t[2] ?? t[1]
    const c = CHECK.exec(linea)
    if (c?.[3] && (c[1] ?? '').length < 2) fases.push(fase(c[3], MARCAS[c[2] ?? ' '] ?? 'pendiente', seccion))
  }
  if (fases.length) return fases

  let enPasos = false
  for (const linea of lineas) {
    const t = TITULO.exec(linea)
    if (t) {
      seccion = t[2] ?? ''
      enPasos = /fases?|phases?|pasos?|steps?|pr[oó]xim|next|hoja|plan\b|pendientes?|pending|roadmap/i.test(seccion)
      continue
    }
    const n = NUMERADO.exec(linea)
    if (enPasos && n?.[2] && (n[1] ?? '').length < 2) fases.push(fase(n[2], 'sin-estado', seccion))
  }

  return fases
}

export function leerPlan(ruta: string, texto: string): Plan {
  const { campos, cuerpo } = frontmatter(texto)
  const lineas = lineasUtiles(cuerpo)
  const h1 = lineas.map(l => /^#\s+(.+)$/.exec(l)).find(Boolean)
  const titulo = limpiar(h1?.[1] ?? campos.name ?? (ruta.split('/').pop() ?? ruta).replace(/\.md$/, ''))
  const hoja = hojaDeRuta(lineas)
  if (hoja) {
    return {
      ruta,
      titulo,
      objetivo: breve(hoja.objetivo) || objetivoLibre(lineas, campos.description ?? ''),
      fases: hoja.fases,
      estructurado: true,
    }
  }

  return {
    ruta,
    titulo,
    objetivo: objetivoLibre(lineas, campos.description ?? ''),
    fases: fasesLibres(lineas),
    estructurado: false,
  }
}

export function recuento(fases: readonly Fase[]): Record<Estado, number> {
  const cuenta: Record<Estado, number> = { hecho: 0, curso: 0, revisar: 0, pendiente: 0, 'sin-estado': 0 }
  for (const f of fases) cuenta[f.estado] += 1
  return cuenta
}

// «Por dónde vamos»: lo que está en curso; si no, lo primero sin hacer
export function siguiente(fases: readonly Fase[]): number {
  const enCurso = fases.findIndex(f => f.estado === 'curso')
  if (enCurso >= 0) return enCurso
  return fases.findIndex(f => f.estado === 'pendiente' || f.estado === 'sin-estado')
}

// «Retoma el plan…», «sigue con el plan…», «continúa con la web»: frases típicas de arranque de sesión
const RETOMA = /^\s*(?:vale[,.]?\s*|venga[,.]?\s*|ok[,.]?\s*)?(?:retoma(?:mos|r)?|sigue|seguimos|segu[ií]r|contin[uú]a(?:mos|r)?|reanuda(?:mos|r)?)\b/i
const VACIAS = new Set(['retoma', 'retomamos', 'retomar', 'sigue', 'seguimos', 'seguir', 'continua', 'continuamos', 'continuar', 'reanuda', 'reanudamos', 'reanudar', 'plan', 'planes', 'con', 'del', 'las', 'los', 'una', 'por', 'donde', 'que', 'esto', 'este', 'esta', 'vale', 'venga', 'quedamos', 'ibamos', 'estabamos', 'sesion', 'trabajo', 'tarea', 'hoy', 'ayer', 'para', 'plans'])

function palabras(texto: string): string[] {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(p => p.length >= 3 && !VACIAS.has(p))
}

function casan(a: string, b: string): boolean {
  return a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)))
}

export type Retoma = { nombrado: { nombre: string; ruta: string } | null }

export function esRetoma(texto: string): boolean {
  return RETOMA.test(texto.split(/\r?\n/)[0] ?? '')
}

// null si el prompt no es un «retoma/sigue»; si lo es, el plan que nombra (o ninguno)
export function detectarRetoma(texto: string, opciones: readonly { nombre: string; ruta: string; mtimeMs: number }[]): Retoma | null {
  if (!esRetoma(texto)) return null
  const primera = texto.split(/\r?\n/)[0] ?? ''
  const ruta = /([^\s/]+)\.md\b/.exec(texto)?.[1]
  const porRuta = ruta ? opciones.find(o => o.nombre === ruta) : undefined
  if (porRuta) return { nombrado: porRuta }
  // «… (plan despliegue-servicios-publicos)»: el nombre exacto gana a las palabras sueltas
  const dicho = /\bplan\s+([a-z0-9][a-z0-9-]*[a-z0-9])/i.exec(primera)?.[1]
  const porNombre = dicho ? opciones.find(o => o.nombre === dicho.toLowerCase()) : undefined
  if (porNombre) return { nombrado: porNombre }

  const dichas = palabras(primera)
  let mejor: { o: (typeof opciones)[number]; puntos: number } | null = null
  for (const o of opciones) {
    const suyas = palabras(o.nombre.replace(/-/g, ' '))
    if (suyas.length === 0) continue
    const aciertos = suyas.filter(s => dichas.some(d => casan(d, s))).length
    // Hace falta al menos una palabra distintiva; a igualdad, la proporción y luego el más reciente
    const puntos = aciertos + aciertos / suyas.length
    if (aciertos > 0 && (!mejor || puntos > mejor.puntos || (puntos === mejor.puntos && o.mtimeMs > mejor.o.mtimeMs))) {
      mejor = { o, puntos }
    }
  }
  if (mejor) return { nombrado: mejor.o }

  return /\bplan\b/i.test(primera) ? { nombrado: null } : null
}

// Un cwd dentro de <repo>/.claude/worktrees/<slug>/: la raíz del árbol, su slug y el checkout principal
const ARBOL = /^(.*?)\/\.claude\/worktrees\/([^/]+)(?:\/|$)/

export function arbolDe(cwd: string): { raiz: string; slug: string; principal: string } | null {
  const m = ARBOL.exec(cwd)
  if (!m?.[1] || !m[2]) return null
  return { raiz: `${m[1]}/.claude/worktrees/${m[2]}`, slug: m[2], principal: m[1] }
}

function normalizar(ruta: string): string {
  const partes: string[] = []
  for (const p of ruta.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..') partes.pop()
    else partes.push(p)
  }
  return `/${partes.join('/')}`
}

// Las rutas de planes que nombra un comando de Bash (cat, sed -i, python…), resueltas
// contra el `cd` con que empiece o, si no, contra el cwd de la sesión
export function rutasEnComando(comando: string, cwd: string, casa: string, dir: string = DIR_POR_DEFECTO): string[] {
  const absoluta = (r: string, base: string) => {
    const sinCasa = r.replace(/^~(?=\/)/, casa)
    return normalizar(sinCasa.startsWith('/') ? sinCasa : `${base}/${sinCasa}`)
  }
  const cd = /^\s*cd\s+(["']?)([^\s"';&|]+)\1\s*(?:&&|;)/.exec(comando)?.[2]
  const base = cd ? absoluta(cd, cwd) : cwd
  const rutas = new Set<string>()
  for (const m of comando.matchAll(/[^\s'"`=(),;<>|&]+\.md\b/g)) {
    const r = absoluta(m[0], base)
    if (rutaDePlan(r, dir)) rutas.add(r)
  }
  return [...rutas]
}

export function editaEnBash(comando: string): boolean {
  return /\bsed\s+(?:-\w+\s+)*-i|\bperl\s+-\w*i|\btee\b|>\s*\S*\.md\b|\.write(?:_text)?\(|open\([^)]*["'][wa]\+?["']/.test(comando)
}

// El plan de un worktree, sin que nadie lo diga: el que se llama como la rama o el árbol;
// si no, el último que la rama ha tocado (sin commitear primero); si no, el que se le parece
// por el nombre; y si nada, el más reciente del árbol
export function planDelArbol(
  opciones: readonly { nombre: string; ruta: string; mtimeMs: number }[],
  pistas: { slug: string; rama: string; tocados: readonly string[]; dir?: string },
): string | null {
  const enDir = new RegExp(`^${escapar(pistas.dir ?? DIR_POR_DEFECTO)}\\/([^/]+?)(?:\\.md|\\/.+)$`)
  if (opciones.length === 0) return null
  const exacto = opciones.find(o => o.nombre === pistas.rama || o.nombre === pistas.slug)
  if (exacto) return exacto.ruta
  for (const t of pistas.tocados) {
    const nombre = enDir.exec(t)?.[1]
    const o = nombre ? opciones.find(x => x.nombre === nombre) : undefined
    if (o) return o.ruta
  }
  const dichas = palabras(`${pistas.rama} ${pistas.slug}`.replace(/[-_/]/g, ' '))
  let mejor: { ruta: string; puntos: number; mtimeMs: number } | null = null
  for (const o of opciones) {
    const suyas = palabras(o.nombre.replace(/-/g, ' '))
    const aciertos = suyas.filter(s => dichas.some(d => casan(d, s))).length
    const puntos = suyas.length ? aciertos + aciertos / suyas.length : 0
    if (aciertos > 0 && (!mejor || puntos > mejor.puntos || (puntos === mejor.puntos && o.mtimeMs > mejor.mtimeMs))) {
      mejor = { ruta: o.ruta, puntos, mtimeMs: o.mtimeMs }
    }
  }
  if (mejor) return mejor.ruta

  return [...opciones].sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.ruta ?? null
}

// El vínculo sesión → plan en disco, para herramientas que no viven dentro del mod (un hook,
// un script de relevo…); solo con la opción writeLinkFile: ~/.claude/state/plan-<session_id>.json = {plan, ruta, ts}
const DIAS_VINCULO = 30

export function ficheroVinculo(casa: string, sesion: string): string | null {
  if (!casa || !/^[\w-][\w.-]*$/.test(sesion)) return null
  return `${casa.replace(/\/+$/, '')}/.claude/state/plan-${sesion}.json`
}

export function contenidoVinculo(ruta: string, ahoraMs: number): string {
  const plan = (ruta.split('/').pop() ?? ruta).replace(/\.md$/, '')
  return `${JSON.stringify({ plan, ruta, ts: new Date(ahoraMs).toISOString() })}\n`
}

// Un solo proceso: mkdir -p, escribe en un temporal, rename atómico y poda de los plan-*.json viejos.
// El $.fs del mod no tiene rename ni borrado, de ahí el sh; el contenido entra por stdin
export function ordenEscribirVinculo(
  casa: string,
  sesion: string,
  ruta: string,
  ahoraMs: number,
): { argv: string[]; stdin: string } | null {
  const destino = ficheroVinculo(casa, sesion)
  if (!destino) return null
  const dir = destino.slice(0, destino.lastIndexOf('/'))
  const script =
    'mkdir -p "$1" && cat > "$2" && mv -f "$2" "$3"; r=$?; ' +
    `find "$1" -maxdepth 1 -name 'plan-*.json' -mtime +${DIAS_VINCULO} -delete 2>/dev/null; exit $r`
  return {
    argv: ['sh', '-c', script, 'sh', dir, `${dir}/.plan-${sesion}.json.tmp`, destino],
    stdin: contenidoVinculo(ruta, ahoraMs),
  }
}

export function ordenBorrarVinculo(casa: string, sesion: string): string[] | null {
  const destino = ficheroVinculo(casa, sesion)
  return destino ? ['rm', '-f', destino] : null
}
