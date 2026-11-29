// hecho [x] · curso [~] · revisar [?] (hecho, falta que lo revises tú) · pendiente [ ] · sin-estado (plan sin hoja de ruta)
export type Estado = 'hecho' | 'curso' | 'revisar' | 'pendiente' | 'sin-estado'

export type Fase = { texto: string; nota?: string; estado: Estado; seccion?: string }

export type Plan = {
  ruta: string
  titulo: string
  objetivo: string
  fases: Fase[]
  // true si sale de la sección «## Hoja de ruta»; false si se dedujo del texto libre
  estructurado: boolean
}

// Cómo quedó vinculado el plan a la sesión: un Read no pisa a un Edit, y nada pisa a una elección a mano;
// «auto» es la deducción por el worktree, que cualquier otra cosa pisa
export type Origen = 'auto' | 'leido' | 'editado' | 'elegido'

export type Opcion = { ruta: string; nombre: string; mtimeMs: number }

declare module 'claude-code' {
  interface PluginState {
    'hoja-de-ruta': {
      plan: Plan | null
      origen: Origen | null
      error: string | null
      eligiendo: boolean
      opciones: Opcion[]
    }
  }
}
