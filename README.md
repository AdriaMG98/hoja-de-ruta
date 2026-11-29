# hoja-de-ruta — la hoja de ruta de tu plan, encima del prompt

**Castellano** · [English](README.en.md)

## El problema

Guardas los planes de tu agente en ficheros Markdown: un objetivo, unas cuantas fases y
notas que crecen con cada sesión. A la tercera sesión nadie sabe con qué plan está la
sesión de ahora, qué fases están hechas y cuál espera a que la revises tú. Abres el
fichero, bajas doscientas líneas de notas y lo adivinas.

## La solución

`hoja-de-ruta` es un **mod de Claude Code**: un plugin de hooks de función que cambia la
propia interfaz de Claude Code. Encuentra el plan con el que trabaja la sesión y lo
enseña en dos sitios:

- **Una franja encima del prompt:** `◎ Rediseño del checkout · ✓ 1/4 · ◐ 1 · ⚑ 1 a revisar`
  y un botón `Ver plan`. Sin plan todavía: `◎ Sin plan vinculado [Elegir plan]`.
- **Un panel lateral:** el objetivo, cada fase con su estado, la fase en la que estás
  (`▶`) y botones para releer el plan, cambiar de plan o pedirle a Claude que ponga al
  día la hoja de ruta (el botón rellena el prompt; tú decides si lo envías).

Nadie tiene que decirle qué plan es: vincula el plan que Claude lee o edita y, dentro de
un worktree de git, deduce el plan de esa rama. `/hoja-de-ruta <nombre>` lo elige a mano.

La interfaz está en castellano. El formato del plan acepta títulos en castellano o en inglés.

## El formato del plan

Un plan es cualquier `.md` de tu carpeta de planes (`plans/` en la raíz del proyecto, por
defecto). El mod lee una sección:

```markdown
# Rediseño del checkout

## Hoja de ruta

**Objetivo:** Pagar en dos pasos.

- [x] Medir abandonos
- [~] Formulario de pago nuevo
- [?] Textos de los mensajes de error
- [ ] Probar con cinco clientes

## Notas

Todo lo demás del fichero es tuyo; el mod no lo mira.
```

| Marca | Significa | Se ve como |
|---|---|---|
| `[x]` | hecho | `✓` |
| `[~]` | en curso | `◐` |
| `[?]` | hecho, falta que **tú** lo revises | `⚑ a revisar` |
| `[ ]` | pendiente | `○` |

Las reglas, tal como las aplica el lector:

- La sección es `## Hoja de ruta` o `## Roadmap` (nivel 2). Acaba en el siguiente
  título `#` o `##`.
- El objetivo es la línea `**Objetivo:**` o `**Goal:**`. Si no la hay, usa las primeras
  líneas bajo un título `## Objetivo`, o el `description` del front matter.
- Las fases son las casillas de primer nivel (`- [x] …` o `* [x] …`); las sangradas no
  cuentan. Lo que va tras ` — ` es una nota y no entra en el nombre de la fase.
- El nombre de cada fase y el objetivo se cortan en su primera cláusula y a **7 palabras
  como mucho**, para leerse de un vistazo. Escríbelos cortos.
- El título es el primer `# `; si no hay, el `name:` del front matter; si no, el nombre
  del fichero.
- Los bloques de código se saltan. `README.md`, `INDEX.md`, `INDICE.md` y lo que haya en
  `_archivo/` o `_archive/` nunca se toman por planes.
- Un fichero en una subcarpeta, `plans/checkout/research.md`, pertenece a
  `plans/checkout.md` cuando ese fichero existe.

Un plan **sin** esa sección también sale: el panel enseña sus casillas agrupadas por
título (o, si no tiene casillas, las listas numeradas bajo títulos que hablen de *fases*,
*pasos*, *próximos*, *pendientes*, *plan* o sus equivalentes en inglés), avisa de que las
fases son deducidas y ofrece un botón que le pide a Claude que escriba la sección.

## Cómo funciona

El plan se vincula a la sesión por la señal más fuerte, en este orden:
**elegido a mano > editado > leído > deducido del worktree**. Una lectura nunca pisa un
plan editado, y a uno elegido a mano solo lo cambia otra elección a mano o un prompt de
«retoma» que nombre un plan (abajo).

- **Claude lee o edita un plan** (Read, Edit o Write sobre un fichero de la carpeta de
  planes de este proyecto o de uno de sus worktrees). También cuenta una orden de Bash
  que nombre exactamente un plan (`cat`, `sed -i`, `python`…); una que nombre varios (un
  `grep`, un `ls`) no. Solo cuenta la sesión principal, no los subagentes.
- **Dentro de un worktree** en `<proyecto>/.claude/worktrees/<slug>` (donde los pone
  Claude Code): el plan que se llama como la rama o el slug; si no, el último plan que ha
  tocado la rama (primero lo que está sin commitear, luego los commits desde que salió de
  `main` o `master`); si no, el plan cuyo nombre más se parece a la rama; si no, el más
  reciente.
- **Un prompt que empieza por** *retoma*, *sigue*, *continúa* o *reanuda* vincula el plan
  que nombra.
- **`/hoja-de-ruta <nombre>`**, o el botón `Elegir plan`, lo eligen a mano. La lista
  enseña los planes del proyecto y de todos sus worktrees, los más recientes primero.

Al acabar cada turno relee el plan, así que lo que cambies tú u otro agente aparece solo.
El vínculo se recuerda por sesión (las 100 últimas, en el almacén propio del mod en
Claude Code): al reanudar una sesión vuelve su plan.

El «proyecto» es el repo de git en el que corre la sesión (su checkout principal, si la
sesión está en uno de sus worktrees). Fuera de un repo de git vale cualquier carpeta que
se llame como la carpeta de planes.

Qué toca: lee los planes y lanza órdenes de `git` de solo lectura (`rev-parse`, `status`,
`merge-base`, `log`). No escribe nada en disco salvo que actives `writeLinkFile` (ver
Opciones).

## Instalación

Necesitas un Claude Code con soporte de mods (plugins de hooks de función); se probó con
Claude Code 2.1.331. `git` es opcional (solo para lo de los worktrees).

En el prompt de una sesión de Claude Code en la terminal:

```text
/plugin install hoja-de-ruta --marketplace AdriaMG98/hoja-de-ruta
```

Responde `y` para añadir el marketplace y elige un ámbito (el de usuario es el primero).
Si dice `2 userConfig options not yet set`, es normal: valen los valores por defecto.
Desde una shell:

```bash
claude plugin install hoja-de-ruta --marketplace AdriaMG98/hoja-de-ruta
```

En la app de escritorio, donde `/plugin` no funciona: pulsa **+** junto a la caja del
prompt, luego **Plugins**, **Add marketplace** con `AdriaMG98/hoja-de-ruta` y **Add plugin**.

Para probarlo sin instalarlo, desde un clon: `claude --plugin-dir /ruta/a/hoja-de-ruta`.

## Opciones

Se cambian con `/plugin configure hoja-de-ruta@hoja-de-ruta`, o al instalar con
`--config clave=valor`.

| Opción | Por defecto | Para qué |
|---|---|---|
| `plansDir` | `plans` | Tu carpeta de planes, relativa a la raíz del proyecto (`docs/planes`, `planes`…). Una ruta absoluta o con `..` vuelve al valor por defecto. |
| `writeLinkFile` | `false` | Escribe además `~/.claude/state/plan-<session_id>.json` = `{"plan","ruta","ts"}` con el plan vinculado, para que tus hooks y scripts lo sepan. Activado, borra los ficheros con ese nombre de más de 30 días de esa carpeta. |

## Con otros agentes

El mod en sí solo corre en Claude Code. La hoja de ruta es Markdown normal, así que
cualquier agente (Codex, OpenCode, Gemini CLI, Aider…) puede tenerla al día, y tú la ves
la próxima vez que abras el repo en Claude Code. Pega esto en el fichero de
instrucciones del agente (`AGENTS.md`, `CLAUDE.md`…):

```markdown
Los planes viven en `plans/<nombre>.md`. Cada plan empieza, justo tras su título,
con una sección `## Hoja de ruta`: una línea `**Objetivo:**` (7 palabras como
mucho) y sus fases como casillas de primer nivel de 7 palabras como mucho:
[x] hecho, [~] en curso, [?] hecho pero pendiente de que lo revise yo,
[ ] pendiente. Al empezar o acabar una fase, cambia su marca en el mismo cambio.
Nunca marques [x] lo que me toca revisar: usa [?].
```

## Demostración

Salida real de [`demo/demo.sh`](demo/demo.sh), que monta un proyecto de juguete con un
plan en una carpeta temporal (la demo imprime su ruta) y lanza la orden del mod en sesiones de Claude Code sin
interfaz (`claude -p`; una orden que contesta el mod no llama a ningún modelo ni pide
iniciar sesión). Se ejecutó con `HOME` vacío, sin ningún otro plugin ni ajuste cargado.
El plan de la demo está en inglés y usa `## Roadmap`. La franja y el panel solo se
dibujan en una sesión interactiva.

```text
$ head -10 plans/checkout.md
# Checkout redesign

## Roadmap

**Goal:** Pay in two steps.

- [x] Measure drop-offs
- [~] New payment form
- [?] Copy for the error messages
- [ ] Test with five customers

$ claude -p --plugin-dir <repo> "/hoja-de-ruta"
hoja-de-ruta: Hoja de ruta abierta; esta sesión aún no tiene plan.

$ claude -p --plugin-dir <repo> "/hoja-de-ruta checkout"
hoja-de-ruta: Hoja de ruta: Checkout redesign

$ claude -p --plugin-dir <repo> "/hoja-de-ruta billing"
hoja-de-ruta: No hay ningún plan que se llame «billing» en plans/.

Demo left in: /tmp/hoja-de-ruta-demo.XXXXXX
```

## Pruebas

```bash
claude plugin test .       # 17 pruebas: lector, reglas de vínculo, opciones, orden
claude plugin validate .   # manifiesto, módulo de hooks y tipos
```

Requiere una versión reciente de Claude Code: probado con 2.1.333; en 2.1.263 la orden `plugin test` no existe. Compruébalo con `claude --version`.

## Comprobar la instalación

En una carpeta temporal, sin tocar ningún proyecto de verdad:

```bash
T=$(mktemp -d) && cd "$T" && git init -q
mkdir plans
printf '# Plan de prueba\n\n## Hoja de ruta\n\n- [x] Uno\n- [ ] Dos\n' > plans/prueba.md
claude -p "/hoja-de-ruta prueba" < /dev/null
# hoja-de-ruta: Hoja de ruta: Plan de prueba
claude -p "/hoja-de-ruta nada" < /dev/null
# hoja-de-ruta: No hay ningún plan que se llame «nada» en plans/.
```

Si en vez de eso contesta un modelo o sale `Not logged in`, el mod no se ha cargado:
mira `claude plugin list`. Después abre `claude` en esa carpeta, escribe
`/hoja-de-ruta prueba` y la franja enseña `◎ Plan de prueba · ✓ 1/2`. Borra la carpeta
con `rm -rf "$T"`.

¿Prefieres que lo instale tu agente? En [adriamartinez.es](https://adriamartinez.es) hay una guía paso a paso para Claude Code, Codex y otros agentes (próximamente).

## Desinstalar

```bash
claude plugin uninstall hoja-de-ruta@hoja-de-ruta
claude plugin marketplace remove hoja-de-ruta
```

Si activaste `writeLinkFile`, borra también `~/.claude/state/plan-*.json`.

## Licencia

MIT. Ver [LICENSE](LICENSE). Hecho por Adrià Martínez.
