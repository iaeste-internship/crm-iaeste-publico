import { useState, useEffect, useLayoutEffect, useCallback, useRef, Fragment } from 'react'
import { supabase } from './supabase'
import {
  Building2, Plus, Search, LogOut, Pencil, Trash2, X, ChevronRight,
  Shield, User, Save, Mail, Phone, AlertCircle, KeyRound, Download, CalendarClock, Send, FileSpreadsheet, Trophy,
  History, UserPlus, UserMinus, Inbox, MapPin, Star, AlertTriangle, CalendarCheck, Check, Lock, LockOpen,
  Lightbulb, PlaneTakeoff, PlaneLanding, ArrowUpDown, Clock, BarChart3, Sparkles,
  CalendarDays, ChevronLeft, ExternalLink, Handshake, Menu, SlidersHorizontal, PartyPopper, Megaphone, Users, Moon,
} from 'lucide-react'

// ---------- Config ----------
const ESTADOS = [
  { id: 'sin_contactar', label: 'Sin contactar', color: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
  { id: 'no_contesta', label: 'No lo cogen', color: 'bg-cyan-50 text-cyan-700 border-cyan-200', dot: 'bg-cyan-500' },
  // Ningún teléfono de la empresa funciona (no existe / no da línea): sigue en seguimiento para probar por mail
  { id: 'sin_telefono', label: 'Sin teléfono activo', color: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: 'bg-indigo-500' },
  { id: 'mail_enviado', label: 'Mail enviado', color: 'bg-yellow-50 text-yellow-700 border-yellow-200', dot: 'bg-yellow-400' },
  { id: 'mas_adelante', label: 'Para más adelante', color: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200', dot: 'bg-fuchsia-500' },
  { id: 'segundo_plazo', oculto: true, label: 'Segundo plazo', color: 'bg-amber-100 text-amber-900 border-amber-300', dot: 'bg-amber-700' },
  { id: 'otra_provincia', label: 'Otra comunidad', color: 'bg-neutral-100 text-neutral-600 border-neutral-300', dot: 'bg-neutral-400' },
  { id: 'interesados', label: 'Muy interesados', color: 'bg-teal-50 text-teal-700 border-teal-300', dot: 'bg-teal-500' },
  { id: 'beca', label: 'Beca conseguida', color: 'bg-emerald-700 text-white border-emerald-700', dot: 'bg-emerald-400' },
  { id: 'no_existe', label: 'Ya no existe', color: 'bg-stone-100 text-stone-500 border-stone-300 line-through', dot: 'bg-stone-400' },
  { id: 'rechazada', label: 'No quieren', color: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' },
]
// Apartados de la lista de empresas: cada estado pertenece a uno
const GRUPOS = [
  { id: 'disponibles', label: 'Empresas disponibles', corto: 'Disponibles', estados: ['sin_contactar'] },
  { id: 'activo', label: 'Seguimiento activo', corto: 'Activas', estados: ['no_contesta', 'sin_telefono', 'mail_enviado', 'segundo_plazo', 'interesados'] },
  // «Para más adelante» cuenta como cerrada: no se sigue llamando durante este curso
  { id: 'cerradas', label: 'Cerradas', estados: ['beca', 'rechazada', 'no_existe', 'otra_provincia', 'mas_adelante'] },
  { id: 'historicas', label: 'Históricas', estados: null, historicas: true, soloAdmin: true },
  { id: 'todas', label: 'Todas', estados: null },
]
// Para un miembro, todos los apartados salvo «Todas» muestran solo sus empresas
const enGrupo = (g, c, meId, admin = true) =>
  (!admin && g.id !== 'todas' && c.responsable !== meId) ? false
    : g.historicas ? !!c.historica : (!g.estados || g.estados.includes(c.estado))
// Normaliza un CIF para comparar: sin espacios, guiones ni puntos y en mayúsculas
const cifNorm = (cif) => String(cif || '').replace(/[^A-Z0-9]/gi, '').toUpperCase()
// Texto «2023 (3 prácticas) y 2024 (1 práctica)» a partir de las filas de la tabla practicas
// (año o número pueden venir vacíos en las históricas importadas del Excel)
const textoPracticas = (lista = []) => {
  const partes = [...lista].sort((a, b) => (a.anio || 0) - (b.anio || 0))
    .map((p) => `${p.anio || 'un año sin registrar'}${p.num_practicas ? ` (${p.num_practicas} práctica${p.num_practicas !== 1 ? 's' : ''})` : ''}`)
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : (partes[0] || '')
}
const aniosPracticas = (lista = []) => [...new Set(lista.map((p) => p.anio).filter(Boolean))].sort().join(', ')
const grupoDe = (id) => GRUPOS.find((g) => g.id === id) || GRUPOS[GRUPOS.length - 1]
// Los estados «oculto» ya no se pueden elegir; solo se muestran si alguna empresa sigue en ellos
const estadoDe = (id) => ESTADOS.find((e) => e.id === id) || ESTADOS[0]

// Cuántas empresas sin contactar se asignan de golpe y a partir de cuántas se avisa
const LOTE = 5
// Atajo «Volver a llamar»: a cuántos días laborables (sin findes ni festivos) se programa el siguiente intento
const DIAS_VOLVER_A_LLAMAR = 3
// Pestaña de empresas sin centro (bote común, compartido por todos los centros)
const BOTE = '__bote'
// Roles: admin = admin de centro (solo su centro); superadmin = admin general (todos los centros)
const ROLES = [['miembro', 'Miembro'], ['admin', 'Admin de centro'], ['superadmin', 'Admin general']]
const esAdminRol = (rol) => rol === 'admin' || rol === 'superadmin'
// <option> de personas; si hay gente de varios centros, agrupadas por centro
function OpcionesPersonas({ users }) {
  const porCentro = {}
  for (const u of users) (porCentro[u.centro || 'TLMA'] ||= []).push(u)
  const grupos = Object.entries(porCentro)
  if (grupos.length < 2) return users.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)
  return grupos.map(([c, lista]) => (
    <optgroup key={c} label={c}>{lista.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</optgroup>
  ))
}
const AVISO_POCAS = 2

// Acciones del historial
const ACCIONES = {
  alta: { label: 'Alta', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  estado: { label: 'Estado', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  nota: { label: 'Nota', color: 'bg-slate-100 text-slate-600 border-slate-200' },
  agenda: { label: 'Agenda', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  responsable: { label: 'Responsable', color: 'bg-violet-50 text-violet-700 border-violet-200' },
  datos: { label: 'Datos', color: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  quincena: { label: 'Quincena', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
}
const accionDe = (id) => ACCIONES[id] || { label: id, color: 'bg-slate-100 text-slate-600 border-slate-200' }

// Baremo de puntos: cada empresa vale según su estado ACTUAL. No se acumula: si una empresa cambia
// de estado, sus puntos pasan a ser los del estado nuevo. Los puntos son para la persona que tiene
// asignada la empresa. Las notas y las altas no puntúan.
// Cada centro puede tener su propio baremo (columna centros.puntos, se edita en Equipo); si no lo ha
// cambiado, usa este por defecto.
const PUNTOS_ESTADO = {
  sin_contactar: 0,
  no_contesta: 1, sin_telefono: 1, mail_enviado: 1, interesados: 1, segundo_plazo: 1,   // ya contactada
  mas_adelante: 3, otra_provincia: 3, no_existe: 3, rechazada: 3, beca: 3, // cerrada (3 en total)
}
// Una empresa puede dar más de una beca: cuenta el nº de prácticas registradas desde el año en que
// pasó a «Beca conseguida» (si no hay registro, las del último año apuntado; si no hay nada, 1).
// Cada beca suma los puntos de «Beca conseguida».
const becasDe = (c, cuando) => {
  const filas = (c.practicas || []).filter((p) => (p.num_practicas || 0) > 0)
  if (!filas.length) return 1
  const desde = cuando ? new Date(cuando).getFullYear() : Math.max(...filas.map((p) => p.anio || 0))
  const n = filas.filter((p) => (p.anio || 0) >= desde).reduce((t, p) => t + p.num_practicas, 0)
  return Math.max(1, n || filas.filter((p) => p.anio === Math.max(...filas.map((q) => q.anio || 0))).reduce((t, p) => t + p.num_practicas, 0))
}
// Becas que dan puntos: solo las que un admin ha registrado (año y número). Si la empresa está en
// «Beca conseguida» pero nadie ha registrado las prácticas, vale 0 hasta que se registren.
const becasRegistradas = (c, cuando) => ((c.practicas || []).some((p) => (p.num_practicas || 0) > 0) ? becasDe(c, cuando) : 0)
// Total de prácticas registradas de una empresa, de todos los años
const practicasTotales = (c) => (c.practicas || []).reduce((t, p) => t + (p.num_practicas || 0), 0)
// Un seguimiento con cambio de estado deja dos filas en el historial (estado + nota) con la misma
// hora, persona y empresa: así se emparejan en la ficha de la empresa.
const claveSeg = (h) => `${h.empresa_id}|${h.usuario_id}|${h.creado}`

const PUNTOS = {
  quincena: 10,       // seguimiento quincenal cumplido (ver QUINCENA); es aparte de las empresas
  reunion: 5,         // asistencia a una reunión (cada reunión puede tener otro valor)
  patrocinio: 100,    // patrocinio firmado, para quien lo consigue
}
// Seguimiento: una nota en una empresa SIN cambiar su estado suma puntos a quien la escribe, pero solo
// si en ese momento la empresa era suya (si cambia de manos, cada uno se queda los de su tiempo).
// Sin límite: cada nota cuenta, aunque sea en la misma empresa y el mismo día.
// Si en el mismo guardado se escribe la nota y se cambia el estado, es un cambio de estado, no un seguimiento.
// centros: puntos por seguimiento en cada centro (los que no estén, 0).
// desde: a partir de qué día cuenta ('' = todo el historial).
// Seguimientos (notas sin cambio de estado) para quien lleva la empresa: cada empresa cuenta como mucho
// 1 contacto por semana (de lunes a domingo), y cada SEGUIMIENTOS_POR_PUNTO contactos suman los puntos
// del centro (1 en TLMA). Escribir varias notas la misma semana a la misma empresa cuenta 1 contacto.
const PUNTOS_SEGUIMIENTO = { centros: { TLMA: 1 }, desde: '' }
const SEGUIMIENTOS_POR_PUNTO = 3
// En estos centros, las becas de empresas que YA eran históricas (nos dieron prácticas en un año anterior
// al de la beca, o sin año apuntado) no dan puntos. Al conseguir una beca la empresa también pasa a ser
// histórica, por eso se mira el año de las prácticas y no la marca «Histórica». El resto de estados puntúa igual.
const HISTORICAS_SIN_PUNTOS = ['TLMA']
const yaEraHistorica = (c, cuando) => {
  const anioBeca = cuando ? new Date(cuando).getFullYear() : Number(INICIO_CURSO().slice(0, 4))
  return (c.practicas || []).some((p) => !p.anio || p.anio < anioBeca)
}
const PUNTOS_DEFECTO = { estados: PUNTOS_ESTADO, quincena: PUNTOS.quincena, reunion: PUNTOS.reunion, patrocinio: PUNTOS.patrocinio, seguimiento: 0 }
// Estados que cuentan como «contactada» en los resúmenes; el resto con puntos cuentan como «cerrada»
const CONTACTADAS = ['no_contesta', 'sin_telefono', 'mail_enviado', 'interesados', 'segundo_plazo']
// Baremo de un centro: el suyo guardado en la tabla centros, completado con el de por defecto
const baremoDe = (centros = [], id) => {
  const p = centros.find((c) => c.id === id)?.puntos || {}
  return {
    estados: { ...PUNTOS_DEFECTO.estados, ...(p.estados || {}) },
    quincena: Number.isFinite(p.quincena) ? p.quincena : PUNTOS_DEFECTO.quincena,
    reunion: Number.isFinite(p.reunion) ? p.reunion : PUNTOS_DEFECTO.reunion,
    patrocinio: Number.isFinite(p.patrocinio) ? p.patrocinio : PUNTOS_DEFECTO.patrocinio,
    seguimiento: Number.isFinite(p.seguimiento) ? p.seguimiento : (PUNTOS_SEGUIMIENTO.centros[id] ?? 0),
    historicasSinPuntos: HISTORICAS_SIN_PUNTOS.includes(id),
    propio: !!centros.find((c) => c.id === id)?.puntos,
  }
}
// «sin contactar 0 · no lo cogen 1 · …» agrupando estados con los mismos puntos
const textoBaremo = (b) => {
  const porPts = {}
  for (const e of ESTADOS) {
    if (e.oculto) continue
    ;(porPts[b.estados[e.id] ?? 0] ||= []).push(e.label.toLowerCase())
  }
  return Object.entries(porPts).sort((x, y) => x[0] - y[0])
    .map(([pts, ls]) => `${ls.join(', ')}: ${pts} punto${Number(pts) !== 1 ? 's' : ''}`).join(' · ')
}
// ---------- Seguimiento quincenal ----------
// Cada 14 días, contados desde QUINCENA.inicio (iguales para todo el equipo), se revisa a cada
// persona: si ha vuelto a tocar TODAS las empresas que tenía en seguimiento al empezar la
// quincena, se lleva PUNTOS.quincena. No se guarda nada en la base de datos: se deduce del historial.
//  - «En seguimiento» = empresa asignada a esa persona cuyo estado, al empezar la quincena,
//    era uno de QUINCENA.activos. Las que siguen sin contactar, aparcadas o cerradas no cuentan.
//  - «La ha vuelto a tocar» = dentro de la quincena, esa persona ha escrito una nota o ha
//    cambiado el estado (incluido cerrarla como beca o «No quieren»).
//  - Quien no tenía ninguna empresa en seguimiento no cumple ni falla esa quincena.
const QUINCENA = {
  inicio: '2026-09-28',                                      // lunes en que arranca la primera
  dias: 14,
  activos: ['no_contesta', 'sin_telefono', 'mail_enviado', 'interesados'],
  cuentan: ['nota', 'estado'],
}
// ---------- Aviso «Realizar seguimiento» ----------
// Una empresa en seguimiento (no cerrada) que lleva SIN_MOVER.dias sin una nota ni un cambio de
// estado se marca con un aviso. No cuentan las que tienen un próximo contacto programado a futuro.
const SIN_MOVER = {
  dias: 7,
  estados: ['no_contesta', 'sin_telefono', 'mail_enviado', 'interesados', 'segundo_plazo'],
}
// Filtro «3 semanas sin contacto»: empresas en seguimiento activo (SIN_MOVER.estados) cuya última nota o
// cambio de estado tiene LARGO_SIN_CONTACTO días o más (o que no tienen ninguno registrado). A diferencia del
// aviso de 7 días, salen aunque tengan un próximo contacto programado.
const LARGO_SIN_CONTACTO = 21
// «hace 12 días» a partir de la fecha del último contacto (nota o cambio de estado)
const haceCuanto = (iso) => {
  if (!iso) return 'sin contactos registrados'
  const d = Math.floor((new Date(isoDia(new Date())) - new Date(isoDia(new Date(iso)))) / 864e5)
  if (d <= 0) return 'contactada hoy'
  if (d === 1) return 'contactada ayer'
  if (d < 60) return `hace ${d} días`
  return `hace ${Math.round(d / 30)} meses`
}
// ---------- Atajo «Seguimiento hecho» ----------
// En un clic apunta una nota de seguimiento sin tener que escribirla (en la lista, solo en las empresas
// de cada uno; en la ficha, quien pueda editarla). Cuenta igual que una nota escrita: historial, puntos,
// quincena y aviso «Realizar seguimiento». Solo sale en las empresas en seguimiento (SIN_MOVER.estados)
// y una vez al día por empresa: si hoy ya hay una nota o un cambio de estado, sale «Hecho hoy».
// La nota lleva la fecha porque la base de datos solo apunta una nota si es distinta de la anterior.
const notaSeguimientoHecho = () => `Seguimiento hecho (${fechaCorta(HOY())})`
const esDeHoy = (iso) => !!iso && isoDia(new Date(iso)) === HOY()
// Si tenía un recordatorio para hoy o atrasado, ya está cumplido: se quita. Los futuros se respetan.
const recordatorioTrasSeguimiento = (fechaProx) => (fechaProx && fechaProx > HOY() ? fechaProx : null)

const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const diaMas = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoDia(d) }

// Quincenas que han empezado hasta `hastaIso` (incluido). fin es exclusivo.
function quincenasHasta(hastaIso) {
  const out = []
  for (let ini = QUINCENA.inicio; ini <= hastaIso; ini = diaMas(ini, QUINCENA.dias)) {
    out.push({ ini, fin: diaMas(ini, QUINCENA.dias) })
  }
  return out
}

// Quién llevaba cada empresa en un momento dado, a partir de los cambios de responsable del historial
// (accion «responsable», detalle «Ana → Pedro»): es quien sale a la izquierda del primer cambio
// posterior a ese momento; si no ha habido cambios después, quien la lleva ahora.
// Si ese nombre ya no corresponde a nadie de «users» (cuenta borrada, otro centro), no es de nadie.
// Sirve para que una empresa que te pasan no cuente en tus quincenas anteriores (y siga contando
// para quien la llevaba entonces).
function duenoEnFecha(hist, users = []) {
  const idDe = new Map(users.map((u) => [String(u.nombre || '').trim().toLowerCase(), u.id]))
  const cambios = {}
  for (const h of hist) {
    if (h.accion === 'responsable' && typeof h.detalle === 'string' && h.detalle.includes(' → ')) (cambios[h.empresa_id] ||= []).push(h)
  }
  for (const k in cambios) cambios[k].sort((a, b) => new Date(a.creado) - new Date(b.creado) || (a.id || 0) - (b.id || 0))
  return (c, momento) => {
    const sig = (cambios[c.id] || []).find((h) => new Date(h.creado) >= momento)
    if (!sig) return c.responsable || null
    if (sig.de_id !== undefined) return sig.de_id // guardado por id: no depende del nombre
    const de = sig.detalle.split(' → ')[0].trim().toLowerCase()
    return de === 'sin asignar' ? null : (idDe.get(de) || null)
  }
}

// hist: filas del historial (empresa_id, usuario_id, accion, estado_nuevo, creado; las de «responsable»
// con su detalle), en cualquier orden.
// companies: empresas actuales (id, nombre, responsable).
// users: personas, para saber quién llevaba cada empresa al empezar cada quincena (ver duenoEnFecha).
// Devuelve { [usuario_id]: [{ ini, fin, total, hechas, cumple, faltan: [empresa], enCurso }] }
function evaluarQuincenas(hist, companies, hastaIso, users = []) {
  const porEmpresa = {}
  for (const h of hist) (porEmpresa[h.empresa_id] ||= []).push(h)
  for (const k in porEmpresa) porEmpresa[k].sort((a, b) => new Date(a.creado) - new Date(b.creado))
  const duenoEn = duenoEnFecha(hist, users)

  const ahora = new Date()
  const res = {}
  for (const q of quincenasHasta(hastaIso)) {
    const ini = new Date(q.ini + 'T00:00:00')
    const fin = new Date(q.fin + 'T00:00:00')
    const porPersona = {}
    for (const c of companies) {
      const dueno = duenoEn(c, ini)
      if (!dueno) continue
      const filas = porEmpresa[c.id] || []
      let estado = 'sin_contactar'
      for (const h of filas) {
        if (new Date(h.creado) >= ini) break
        if (h.accion === 'estado' && h.estado_nuevo) estado = h.estado_nuevo
      }
      if (!QUINCENA.activos.includes(estado)) continue
      // Si se la quitaron (o se la pasaron) antes de acabar la quincena, no se le exige
      if (duenoEn(c, fin) !== dueno) continue
      const tocada = filas.some((h) => {
        const t = new Date(h.creado)
        return t >= ini && t < fin && QUINCENA.cuentan.includes(h.accion) // lo apunte quien lo apunte
      })
      const p = (porPersona[dueno] ||= { total: 0, hechas: 0, faltan: [] })
      p.total++
      if (tocada) p.hechas++
      else p.faltan.push(c)
    }
    for (const [uid, p] of Object.entries(porPersona)) {
      ;(res[uid] ||= []).push({
        ...q, ...p,
        cumple: p.hechas === p.total,
        enCurso: fin > ahora,
      })
    }
  }
  return res
}

// Asistencias a reuniones de un centro, para los puntos: [{ usuario_id, titulo, fecha, puntos }].
// Si aún no se ha ejecutado migracion_reuniones.sql, devuelve [] y todo funciona como antes.
async function traerAsistencias(centro) {
  if (!centro) return []
  const { data: rs, error } = await supabase.from('reuniones').select('id, titulo, fecha, puntos').eq('centro', centro)
  if (error || !rs?.length) return []
  const porId = Object.fromEntries(rs.map((r) => [r.id, r]))
  const out = []
  for (let i = 0; i < rs.length; i += 100) {
    const { data } = await supabase.from('asistencias').select('reunion_id, usuario_id').in('reunion_id', rs.slice(i, i + 100).map((r) => r.id))
    for (const a of data || []) {
      const r = porId[a.reunion_id]
      out.push({ usuario_id: a.usuario_id, reunion_id: r.id, titulo: r.titulo, fecha: r.fecha, puntos: r.puntos })
    }
  }
  return out
}

// Ajustes de puntos a mano de un centro. Si aún no se ha ejecutado migracion_ajustes_puntos.sql,
// devuelve null (la tabla no existe) y todo funciona como antes, sin ajustes.
async function traerAjustes(centro) {
  if (!centro) return []
  const { data, error } = await supabase.from('ajustes_puntos').select('*').eq('centro', centro).order('fecha', { ascending: false }).order('id', { ascending: false })
  return error ? null : (data || [])
}

// Cambios de responsable (para las quincenas del Ranking, que los miembros calculan sin acceso al
// historial completo). Solo empresa, fecha y nombre de quien la llevaba antes. Si aún no existe la
// función, devuelve [] y las quincenas se calculan con el responsable actual, como antes.
// Quién llevaba cada empresa antes de cada cambio, por su id y no por su nombre: así los puntos no se
// pierden si alguien cambia de nombre ni se mezclan si hay dos personas que se llaman igual.
// Lo guarda migracion_responsables_por_id.sql; sin ella se sigue usando el nombre, como antes.
const claveCambio = (h) => `${h.empresa_id}|${new Date(h.creado).getTime()}`
async function traerIdsResponsable() {
  const filas = await traerTodo(() => supabase.rpc('crm_responsables_ids').order('creado').order('empresa_id')).catch(() => null)
  return new Map((Array.isArray(filas) ? filas : []).map((r) => [claveCambio(r), r.de || null]))
}
const conIds = (hist, ids) => hist.map((h) => (h.accion === 'responsable' && ids.has(claveCambio(h)) ? { ...h, de_id: ids.get(claveCambio(h)) } : h))
async function traerCambiosResponsable() {
  // Paginado: Supabase devuelve como mucho 1000 filas por llamada y hay más de 2000 cambios
  const [data, ids] = await Promise.all([
    traerTodo(() => supabase.rpc('crm_cambios_responsable').order('creado').order('empresa_id')).catch(() => null),
    traerIdsResponsable(),
  ])
  if (!Array.isArray(data)) return []
  return conIds(data.map((r, i) => ({ id: -1 - i, empresa_id: r.empresa_id, creado: r.creado, accion: 'responsable', detalle: `${r.de} → ` })), ids)
}

// Supabase corta cada consulta en 1000 filas aunque pidas más: esto pagina hasta traerlo todo.
async function traerTodo(consulta) {
  const PAG = 1000
  const out = []
  for (let i = 0; ; i += PAG) {
    const { data, error } = await consulta().range(i, i + PAG - 1)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < PAG) return out
  }
}

// El detalle de los cambios de estado viene con los ids crudos ("mail_enviado → beca")
const detalleLegible = (h) =>
  h.accion === 'estado' && h.estado_anterior && h.estado_nuevo
    ? `${estadoDe(h.estado_anterior).label} → ${estadoDe(h.estado_nuevo).label}`
    : h.detalle
const fecha = (iso) =>
  iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
// Seguimientos registrados a partir de esta hora (hora de España): se pintan en morado para que destaquen
const HORA_TARDE = 18
const esTarde = (iso) => {
  if (!iso) return false
  const h = Number(new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }))
  return h >= HORA_TARDE
}
const TituloTarde = `Registrado a partir de las ${HORA_TARDE}:00`

// Fechas en hora local (toISOString daba el día anterior entre las 00:00 y las 01:00/02:00 en España)
const HOY = () => isoDia(new Date())
const sumarDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDia(d) }

// ---------- Días laborables (para programar el próximo contacto) ----------
// Festivos de la Comunidad de Madrid + locales de Madrid capital (BOCM). Cada año, cuando salga el
// calendario laboral (sobre octubre), añade aquí el siguiente. Los años que no estén en la lista usan
// los festivos de siempre (FESTIVOS_FIJOS + Jueves y Viernes Santo), sin los traslados de ese año.
const FESTIVOS = {
  2026: ['01-01', '01-06', '04-02', '04-03', '05-01', '05-02', '05-15', '08-15', '10-12', '11-02', '11-09', '12-07', '12-08', '12-25'],
  2027: ['01-01', '01-06', '03-19', '03-25', '03-26', '05-01', '05-15', '08-16', '10-12', '11-01', '11-09', '12-06', '12-08', '12-25'],
}
const FESTIVOS_FIJOS = ['01-01', '01-06', '05-01', '05-02', '05-15', '08-15', '10-12', '11-01', '11-09', '12-06', '12-08', '12-25']
// Domingo de Pascua (algoritmo de Meeus/Butcher), para Jueves y Viernes Santo de años sin lista
const pascua = (y) => {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1
  return `${y}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}
const festivosDe = (y) => FESTIVOS[y] || [...FESTIVOS_FIJOS, diaMas(pascua(y), -3).slice(5), diaMas(pascua(y), -2).slice(5)]
const esFestivo = (iso) => festivosDe(Number(iso.slice(0, 4))).includes(iso.slice(5))
const esFinde = (iso) => [0, 6].includes(new Date(iso + 'T00:00:00').getDay())
const esLaborable = (iso) => !esFinde(iso) && !esFestivo(iso)
// Ese mismo día si es laborable; si no, el siguiente que lo sea
const siguienteLaborable = (iso) => { let d = iso; while (!esLaborable(d)) d = diaMas(d, 1); return d }
// n días laborables a partir de hoy (sin contar hoy)
const sumarLaborables = (n) => { let d = HOY(); for (let k = 0; k < n; ) { d = diaMas(d, 1); if (esLaborable(d)) k++ } return d }
// «sábado», «domingo» o «festivo» (vacío si es laborable)
const porQueNoLaborable = (iso) => !iso ? '' : esFestivo(iso) ? 'festivo' : esFinde(iso)
  ? new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'long' }) : ''
// 1 de septiembre del curso en marcha (si estamos en enero-agosto, el del año anterior)
const INICIO_CURSO = () => {
  const h = new Date()
  return `${h.getMonth() >= 8 ? h.getFullYear() : h.getFullYear() - 1}-09-01`
}
const fechaCorta = (iso) => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) : ''

// Enlace a la ventana de redactar de Gmail (no depende de tener un cliente de correo configurado).
// Usa la cuenta /u/0/ (la primera sesión de Gmail abierta en el navegador).
const gmailUrl = (to, asunto = '', cuerpo = '') =>
  `https://mail.google.com/mail/u/0/?view=cm&fs=1&tf=1&to=${encodeURIComponent(to || '')}` +
  (asunto ? `&su=${encodeURIComponent(asunto)}` : '') +
  (cuerpo ? `&body=${encodeURIComponent(cuerpo)}` : '')

// ---------- Plantilla de contacto (equipo de empresas) ----------
// Se copia al portapapeles como HTML (con formato y logo) y se abre Gmail con destinatario y asunto:
// el miembro solo tiene que pegar con Ctrl+V. Los adjuntos se añaden a mano en Gmail.
// El logo se sirve desde /public del propio CRM (crm-iaeste.vercel.app/logo-iaeste-madrid.png).
const LOGO_URL = 'https://crm-iaeste.vercel.app/logo-iaeste-madrid.png'
const AZUL = '#0b3d59'
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const SEP = '-'.repeat(108)

// Cada centro tiene su plantilla (columna centros.plantilla, se edita en Equipo). El cuerpo se escribe
// como texto sencillo: una línea en blanco separa párrafos, «- » al principio hace una viñeta,
// **así** va en negrita y «---» es una línea separadora. Se pueden usar {contacto}, {mi_nombre},
// {empresa}, {correo_centro} y {centro}. El aviso legal de IAESTE España es igual para todos.
const CUERPO_DEFECTO = `Buenos días {contacto},

Mi nombre es {mi_nombre} y trabajo como parte de la Asociación internacional IAESTE. Como comenté por teléfono, este correo contiene información básica acerca de nuestro programa de prácticas internacionales, así como una presentación visual adjunta. Si hiciese falta más información al respecto, estamos abiertos a tener una reunión para profundizar más:

**IAESTE** (International Association for the Exchange of Students for Technical Experience) es una organización internacional cuyo objetivo es promover la realización de prácticas remuneradas en empresas y entidades de diversos países para estudiantes de especialidades científico-técnicas, fomentando así la excelencia profesional y el desarrollo de las aptitudes personales en entornos multiculturales y pluridisciplinares.

Adjunto para su información:
- Presentación programa IAESTE
- Modelo convenio

Si están interesados en formalizar una oferta de prácticas a través del programa de movilidad IAESTE, el proceso sería el siguiente:

Cumplimentar y enviar a {correo_centro} la siguiente documentación:
- Formulario oferta prácticas (1 por plaza ofertada). En este documento se detalla el perfil buscado.
- Compromiso empresa
- Acuerdo corresponsabilidad tratamiento datos

**Características generales de la oferta de prácticas:**
- La empresa determina la duración y el periodo de la práctica, con duración mínima de 6 semanas y máximo 1 año.
- El becario trabajará un máximo de 40 horas semanales de lunes a viernes.
- El becario recibirá una remuneración mínima de 800 euros netos mensuales por parte de la empresa, de forma que pueda mantenerse durante la práctica en nuestro país (con la posibilidad de ofrecer alojamiento, manutención y transporte, en lugar de la remuneración).
- La empresa recibirá el perfil de un estudiante que cumpla los requisitos solicitados (un perfil por oferta). Se dispondrá del plazo de dos semanas para evaluar y/o entrevistar al estudiante de forma online si se considera necesario.
- Tras la evaluación del perfil proporcionado, la empresa aceptará o rechazará al estudiante. Si este es aceptado, se procederá a la firma de un convenio entre IAESTE España, becario y la empresa que permita la incorporación del estudiante. En ningún caso será necesario un contrato laboral.

---

Indicarles que en el caso de becarios o recién graduados extracomunitarios que vengan a España a realizar una práctica mediante convenio por un periodo superior a 90 días y en aplicación del Real Decreto Ley 11/2018 de 31 de agosto- Disposición adicional decimoctava deberán estar provistos de la Autorización de residencia para prácticas no laborales mediante convenio.

Para ello, la entidad que acoge al becario en prácticas (la empresa) debe solicitar de manera telemática a través de la plataforma MERCURIO https://sede.administracionespublicas.gob.es/mercurio/inicioMercurio.html esta Autorización de residencia para prácticas no laborales mediante convenio, en los términos que se indica en esta disposición.

A la recepción del convenio les remitiremos copia firmada por IAESTE y Estudiante junto con resto de documentación requerida por la Administración, para que procedan a la solicitud de autorización para estancia por prácticas no laborales.

La resolución de esta autorización se resolverá en el plazo máximo de 30 días. Si no se resuelve en dicho plazo, la autorización se entenderá estimada por silencio administrativo. Al día siguiente de que expire ese plazo la empresa deberá solicitar a la Administración el correspondiente Certificado de silencio.

---

Por último, informarles que deberán en su momento solicitar el nº de seguridad social y posterior alta en la TGSS como becario en prácticas externas.

A estos efectos, la Administración ha abierto la posibilidad de que los autorizados al sistema RED (las empresas) realicen dicha solicitud a través de CASIA en relación con los trabajadores respecto de los cuales van a comunicar con posterioridad su alta. Para ello, se ha creado un nuevo trámite, “Solicitud de número de Seguridad Social”, que se encuentra ya disponible dentro de las subcategorías correspondientes a los trámites de Afiliación, altas y bajas < Altas de trabajadores cuenta ajena.

La documentación que deberá acompañar a dicha solicitud será la siguiente:

TA.1 firmado por el becario, pasaporte o ID, NIE y convenio

**• ALTA**

Una vez la empresa disponga del CCC específico y del número de Seguridad Social del estudiante extranjero, el alta en el Régimen General de la Seguridad Social de los estudiantes se deberá realizar mediante el mismo procedimiento que el de un trabajador por cuenta ajena, realizando el trámite ante la Seguridad Social presencialmente o a través del Sistema Red.

Código de alta: 1
Exclusión cotización: 986 (programas de formación)
Y la Relación Laboral de Carácter Especial (RLCE) dependiendo de si las prácticas son curriculares o extracurriculares:
·  Curriculares: 9928
·  Extracurriculares: 9927

Quedamos a su disposición para cualquier consulta que tengan o para fijar una reunión. Gracias de antemano y un saludo,`

const PLANTILLA_DEFECTO = {
  asunto: 'IAESTE Madrid - Programa de prácticas internacionales para {empresa}',
  cuerpo: CUERPO_DEFECTO,
  equipo: 'Equipo de Empresas IAESTE {centro}',
  entidad: 'IAESTE Madrid',
  direccion: '',
  web: 'www.iaeste.es',
  correo: '',
}
// Lo que ya usaba TLMA, para que no cambie nada si no se toca
const PLANTILLA_CENTRO = {
  TLMA: {
    entidad: 'IAESTE Telecomunicación Madrid',
    direccion: 'E.T.S.I. Telecomunicación Madrid - Local 206 - L\nAvenida Complutense, 30, 28040, Madrid',
    correo: 'iaestetlmd@gmail.com',
  },
}
const plantillaDe = (centros = [], id) => {
  const guardada = centros.find((c) => c.id === id)?.plantilla
  return { ...PLANTILLA_DEFECTO, ...(PLANTILLA_CENTRO[id] || {}), ...(guardada || {}), centro: id, propia: !!guardada }
}

const rellenar = (t, vars, html) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (html ? esc(vars[k]) : vars[k]) : m))
// Texto escapado → enlaces y negritas
const enlinea = (t) => t
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')
  .replace(/(^|[\s(])([\w.+-]+@[\w-]+\.[\w.-]+)/g, '$1<a href="mailto:$2">$2</a>')
// Cuerpo en texto sencillo → HTML para Gmail
const cuerpoHtml = (texto) => {
  const p = (t) => `<p style="margin:0 0 12px 0">${t}</p>`
  return String(texto || '').replace(/\r/g, '').split(/\n\s*\n/).map((bloque) => {
    const lineas = bloque.split('\n').filter((l) => l.trim() !== '')
    if (!lineas.length) return ''
    if (lineas.length === 1 && /^-{3,}$/.test(lineas[0].trim())) return `<p style="margin:12px 0">${SEP}</p>`
    let out = '', normales = [], vinetas = []
    const vaciar = () => {
      if (normales.length) { out += p(normales.map((l) => enlinea(esc(l))).join('<br>')); normales = [] }
      if (vinetas.length) { out += `<ul style="margin:0 0 12px 0">${vinetas.map((l) => `<li>${enlinea(esc(l))}</li>`).join('')}</ul>`; vinetas = [] }
    }
    for (const l of lineas) {
      if (/^\s*[-*]\s+/.test(l)) { if (normales.length) vaciar(); vinetas.push(l.replace(/^\s*[-*]\s+/, '')) }
      else { if (vinetas.length) vaciar(); normales.push(l) }
    }
    vaciar()
    return out
  }).join('')
}

const variablesPlantilla = (emp, yo, pl) => ({
  contacto: emp.contacto || '',
  mi_nombre: yo || '(NOMBRE Y APELLIDO)',
  empresa: emp.nombre || 'su empresa',
  correo_centro: pl.correo || 'nuestro correo',
  centro: pl.centro || '',
})
const asuntoPlantilla = (emp, pl = PLANTILLA_DEFECTO) =>
  rellenar(pl.asunto, variablesPlantilla(emp, '', pl), false).replace(/\s+/g, ' ').trim()

const plantillaHtml = (emp, yo, pl = PLANTILLA_DEFECTO) => {
  const v = variablesPlantilla(emp, yo, pl)
  // «Buenos días ,» queda raro si no hay persona de contacto
  const cuerpo = cuerpoHtml(rellenar(pl.cuerpo, v, false).replace(/ +,/g, ','))
  const lineas = [rellenar(pl.equipo, v, false)].filter(Boolean).map(esc).join('<br>')
  const dir = String(pl.direccion || '').split('\n').map((l) => l.trim()).filter(Boolean).map(esc).join('<br>')
  const web = String(pl.web || '').trim()
  const legal = 'font-family:Tahoma,Verdana,sans-serif;font-size:11px;line-height:1.7;color:#002e7a;text-align:justify;margin:0'
  const firma = `
<div style="font-family:Tahoma,Verdana,sans-serif;font-size:13px;color:${AZUL};margin-top:24px">
  <b>${esc(yo || '(NOMBRE Y APELLIDO)')}</b><br>
  ${lineas}<br><br>
  ${pl.entidad ? `<b>${esc(pl.entidad)}</b><br>` : ''}
  ${dir ? `${dir}<br>` : ''}
  ${web ? `<a href="${esc(/^https?:/.test(web) ? web : 'https://' + web)}" style="color:#1155cc">${esc(web)}</a><br>` : ''}<br>
  <img src="${LOGO_URL}" alt="IAESTE Madrid" width="240" height="73" style="display:block;border:0"><br>
</div>
<p style="${legal}">${'-'.repeat(134)}</p>
<p style="${legal}"><b><u>Legal notice</u>:</b></p>
<p style="${legal}"><b><u>Data protection</u>.</b> IAESTE ESPAÑA informs you that your email address, as well as the rest of your personal data, will be used for contacting you and providing you with our services. This data is necessary to communicate with you, which allows us to use your information within legal limits. Additionally, entities which require access to your information so that we can provide our services may have access to it. We will keep your data during our relationship and for the period required by applicable law. You may contact us at any time to find out the information we have on you, correct it if it is incorrect and delete it once our relationship has ended. You also have the right to request the transfer of your information to another entity (portability). To request any of these rights, you must make a written request to our address, along with a photocopy of your DNI identity document: IAESTE ESPAÑA, UNIVERSIDAD POLITÉCNICA DE VALENCIA, EDIFICIO 8K, PLANTA BAJA, ALA OESTE, DESPACHOS 11-13,CP 46022 VALENCIA. In case of considering your rights to have been neglected, you can lodge a claim before the Spanish Data Protection Agency (<a href="https://www.agpd.es" style="color:#1155cc">www.agpd.es</a>).</p>
<p style="${legal}"><b><u>Confidentiality</u>.</b> - The content of this communication, as well as all documentation attached, is confidential and intended for its recipient. In the case of you not being the intended recipient, we request that you notify us and do not communicate its content to third parties, proceeding to delete it.</p>
<p style="${legal}"><b><u>Exemption from liability</u>.</b> - The sending of this communication does not entail the sender’s obligation to monitor the absence of viruses, worms, trojan horses and/or any other harmful computer program, the recipient having to have the necessary hardware and software tools to guarantee both the security of their information system and the detection and elimination of harmful computer programs. IAESTE ESPAÑA is not liable for liquidated damages that such computer programs may cause to the recipient.</p>`
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">${cuerpo}</div>${firma}`
}

// Versión en texto plano (por si el destino del pegado no acepta HTML)
const htmlATexto = (html) => {
  const d = document.createElement('div')
  d.innerHTML = html.replace(/<\/(p|li|div)>/g, '</$1>\n').replace(/<li>/g, '<li>- ')
  return d.innerText.replace(/\n{3,}/g, '\n\n').trim()
}

// Copia la plantilla con formato al portapapeles. Devuelve true si se ha podido.
const copiarPlantilla = async (emp, yo, pl) => {
  const html = plantillaHtml(emp, yo, pl)
  const texto = htmlATexto(html)
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([texto], { type: 'text/plain' }),
      })])
      return true
    }
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    return false
  }
}

// ---------- UI básicos ----------
// Cierre de las ventanas: con Escape, con la X o pulsando fuera. Si hay algo escrito sin guardar
// (sucio), pregunta antes. Mientras hay una ventana abierta, la página de detrás no se mueve.
const VENTANAS = []
function useVentana(onClose, sucio = false, pregunta = 'Tienes cambios sin guardar. ¿Cerrar y perderlos?') {
  const cerrar = () => { if (sucio && !confirm(pregunta)) return; onClose() }
  const ref = useRef(cerrar)
  ref.current = cerrar
  useEffect(() => {
    const yo = {}
    VENTANAS.push(yo)
    document.body.style.overflow = 'hidden'
    const tecla = (e) => { if (e.key === 'Escape' && VENTANAS[VENTANAS.length - 1] === yo) ref.current() }
    window.addEventListener('keydown', tecla)
    return () => {
      VENTANAS.splice(VENTANAS.indexOf(yo), 1)
      if (!VENTANAS.length) document.body.style.overflow = ''
      window.removeEventListener('keydown', tecla)
    }
  }, [])
  return cerrar
}
// Cabecera azul marino, igual en todas las pestañas
const Cabecera = ({ Icono, titulo, children }) => (
  <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
    <h2 className="text-lg font-bold flex items-center gap-2"><Icono className="w-5 h-5 text-teal-300 shrink-0" />{titulo}</h2>
    {children}
  </div>
)
// En el móvil: letra de 16 px en los campos (si no, el iPhone amplía la página al tocarlos) y botones
// con altura suficiente para el dedo.
const CSS_MOVIL = `
html { scrollbar-gutter: stable; }
.sin-barra { scrollbar-width: none; } .sin-barra::-webkit-scrollbar { display: none; }
@media (max-width: 639px) {
  input, select, textarea { font-size: 16px !important; }
  main button, main select, main a.inline-flex, main input:not([type=checkbox]) { min-height: 2.5rem; }
  .fixed button, .fixed a.inline-flex { min-height: 2.25rem; }
}`
const Badge = ({ estadoId }) => {
  const e = estadoDe(estadoId)
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${e.color}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${e.dot}`} />
      {e.label}
    </span>
  )
}

const Input = (props) => (
  <input
    {...props}
    className={`w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30 focus:border-[#0e2d4d] ${props.className || ''}`}
  />
)

const Label = ({ children }) => (
  <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">{children}</label>
)

const Btn = ({ children, variant = 'primary', ...props }) => {
  const styles = {
    primary: 'bg-[#0e2d4d] hover:bg-[#163d63] text-white shadow-sm',
    ghost: 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-300',
    danger: 'bg-white hover:bg-rose-50 text-rose-600 border border-rose-200',
  }
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-colors disabled:opacity-50 ${styles[variant]} ${props.className || ''}`}
    >
      {children}
    </button>
  )
}

// ---------- Seguridad de las cuentas ----------
// Dominios de correo temporal / desechable. Es solo una primera barrera para avisar al momento:
// el bloqueo de verdad lo hace Supabase con el hook «Before User Created» (auth_seguridad.sql),
// que usa su propia lista. Si añades un dominio aquí, añádelo también allí.
const DOMINIOS_DESECHABLES = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamail.biz', 'guerrillamailblock.com', 'sharklasers.com', 'grr.la', 'pokemail.net', 'spam4.me',
  '10minutemail.com', '10minutemail.net', '10minutemail.co.uk', '10minemail.com', '20minutemail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.com', 'tempmail.net', 'tempmail.dev',
  'tempmailo.com', 'tempmail.plus', 'tempr.email', 'tempail.com', 'temporary-mail.net', 'tmpmail.org', 'tmpmail.net', 'tmail.ws', 'throwawaymail.com', 'trashmail.com',
  'trashmail.net', 'trashmail.de', 'trash-mail.com', 'yopmail.com', 'yopmail.net', 'yopmail.fr', 'cool.fr.nf', 'jetable.fr.nf', 'nospam.ze.tc', 'nomail.xl.cx',
  'mega.zik.dj', 'speed.1s.fr', 'courriel.fr.nf', 'moncourrier.fr.nf', 'monemail.fr.nf', 'monmail.fr.nf', 'dispostable.com', 'getnada.com', 'nada.email', 'maildrop.cc',
  'mailnesia.com', 'mailcatch.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com', 'fakeinbox.com', 'fakemail.net', 'fake-mail.net', 'spamgourmet.com', 'spambox.us',
  'mytemp.email', 'mailpoof.com', 'moakt.com', 'moakt.cc', 'tempinbox.com', 'inboxkitten.com', 'burnermail.io', 'mail.tm', 'mail.gw', 'emailfake.com',
  'email-fake.com', 'crazymailing.com', 'disposablemail.com', 'discard.email', 'discardmail.com', 'discardmail.de', 'harakirimail.com', 'incognitomail.org', 'mailforspam.com', 'spamfree24.org',
  'mailtemp.net', 'luxusmail.org', 'tempmailaddress.com', 'emltmp.com', 'mailinator.net', 'mailinator2.com', 'binkmail.com', 'bobmail.info', 'chammy.info', 'devnullmail.com',
  'letthemeatspam.com', 'mailinater.com', 'notmailinator.com', 'reallymymail.com', 'safetymail.info', 'sogetthis.com', 'spamherelots.com', 'thisisnotmyrealemail.com', 'tradermail.info', 'veryrealemail.com',
  'zippymail.info', 'mailexpire.com', 'meltmail.com', 'spamex.com', 'anonbox.net', 'anonymbox.com', 'owlymail.com', 'tempmailer.com', 'temp-mail.ru', 'dropmail.me',
  'mailsac.com', 'inboxbear.com', 'linshiyouxiang.net', 'mail7.io', 'smailpro.com', 'byom.de', 'wegwerfmail.de', 'wegwerfmail.net', 'einrot.com', 'cuvox.de',
  'dayrep.com', 'fleckens.hu', 'gustr.com', 'jourrapide.com', 'rhyta.com', 'superrito.com', 'teleworm.us', 'armyspy.com', 'zetmail.com', 'vomoto.com',
])
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i
// Devuelve el motivo por el que un email no vale para registrarse, o '' si vale
const problemaEmail = (email) => {
  const e = String(email || '').trim().toLowerCase()
  if (!EMAIL_RE.test(e) || e.length > 254) return 'Ese email no tiene un formato válido.'
  const dominio = e.split('@')[1]
  const partes = dominio.split('.')
  for (let i = 0; i < partes.length - 1; i++) {
    if (DOMINIOS_DESECHABLES.has(partes.slice(i).join('.'))) return 'No se admiten correos temporales o desechables. Usa tu email personal o el de la universidad.'
  }
  return ''
}
// Contraseñas: mínimo 8 caracteres, con letras y números (pon el mismo mínimo en Supabase)
const PASS_MIN = 8
const problemaPass = (p) =>
  p.length < PASS_MIN ? `La contraseña necesita al menos ${PASS_MIN} caracteres.`
    : !/[a-zA-Z]/.test(p) || !/[0-9]/.test(p) ? 'La contraseña tiene que llevar letras y números.'
      : ''
// Traduce los errores de Supabase Auth a mensajes claros (sin revelar si un email tiene cuenta)
const errorAuth = (e) => {
  const m = e?.message || ''
  const code = e?.code || ''
  if (code === 'invalid_credentials' || m === 'Invalid login credentials') return 'Email o contraseña incorrectos.'
  if (code === 'email_not_confirmed' || /email not confirmed/i.test(m)) return 'NO_CONFIRMADO'
  if (code === 'user_already_exists' || /already registered/i.test(m)) return 'Ya hay una cuenta con ese email (el nombre da igual). Entra con «Iniciar sesión»; si no recuerdas la contraseña, usa «¿Has olvidado tu contraseña?» o pídesela a un admin.'
  if (e?.status === 429 || /rate limit|security purposes/i.test(m)) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.'
  if (code === 'weak_password' || /password/i.test(m) && /weak|short|characters/i.test(m)) return `Contraseña demasiado débil: mínimo ${PASS_MIN} caracteres, con letras y números.`
  if (code === 'same_password') return 'La contraseña nueva tiene que ser distinta de la anterior.'
  // La sesión se cerró desde el servidor (o caducó) pero la pantalla seguía abierta
  if (e?.name === 'AuthSessionMissingError' || code === 'session_not_found' || /session.*(missing|not exist)/i.test(m)) return 'Tu sesión se ha cerrado y la contraseña no se ha cambiado. Pulsa Salir, vuelve a entrar con la de siempre y cámbiala entonces.'
  // Mensaje del hook de Supabase que bloquea correos desechables
  if (/desechable|temporal/i.test(m)) return m
  return m || 'Ha habido un error. Inténtalo de nuevo.'
}
// Al volver de un enlace de email caducado o ya usado, Supabase añade #error=…&error_code=… a la URL
const leerErrorEnlace = () => {
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const q = new URLSearchParams(window.location.search)
  const code = h.get('error_code') || q.get('error_code')
  if (!code && !h.get('error') && !q.get('error')) return ''
  window.history.replaceState(null, '', window.location.pathname)
  return code === 'otp_expired'
    ? 'El enlace ha caducado o ya se ha usado. Pide uno nuevo.'
    : (h.get('error_description') || q.get('error_description') || 'El enlace no es válido.').replace(/\+/g, ' ')
}

// Enlaces de los correos de Supabase (confirmar cuenta, recuperar contraseña) con el formato
// …/?token_hash=XXX&type=recovery|email. Se canjean desde la propia web (verifyOtp), así que funcionan
// aunque la red bloquee supabase.co, y los antivirus del correo que «abren» el enlace no lo gastan.
// Se lee al cargar y se limpia la URL para que no se quede el token a la vista.
const ENLACE_CORREO = (() => {
  const q = new URLSearchParams(window.location.search)
  const token_hash = q.get('token_hash'), type = q.get('type')
  if (!token_hash || !type) return null
  window.history.replaceState(null, '', window.location.pathname)
  return { token_hash, type }
})()

// ---------- Cambiar mi contraseña (también al volver de un enlace de recuperación) ----------
function CambiarContrasena({ recuperacion, onClose }) {
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const guardar = async () => {
    setErr('')
    const prob = problemaPass(p1)
    if (prob) { setErr(prob); return }
    if (p1 !== p2) { setErr('Las dos contraseñas no coinciden.'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: p1 })
    setBusy(false)
    if (error) setErr(errorAuth(error))
    else setOk(true)
  }
  // Si se llega desde el enlace de recuperación y se cancela, se cierra la sesión: el enlace
  // solo sirve para poner una contraseña nueva, no para entrar sin ella.
  const cerrar = async () => {
    if (recuperacion && !ok) await supabase.auth.signOut()
    onClose()
  }
  useVentana(recuperacion ? () => {} : cerrar)
  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={recuperacion ? undefined : cerrar}>
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-bold text-slate-900 flex items-center gap-2"><KeyRound className="w-4 h-4" />{recuperacion ? 'Elige una contraseña nueva' : 'Cambiar mi contraseña'}</h2>
        {ok ? (
          <>
            <p className="text-sm text-emerald-700">Contraseña cambiada ✓ La próxima vez entra con la nueva.</p>
            <Btn onClick={onClose} className="w-full">Cerrar</Btn>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-500">Mínimo {PASS_MIN} caracteres, con letras y números.</p>
            <div><Label>Contraseña nueva</Label><Input type="password" autoComplete="new-password" autoFocus value={p1} onChange={(e) => setP1(e.target.value)} /></div>
            <div><Label>Repítela</Label><Input type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && guardar()} /></div>
            {err && <p className="text-sm text-rose-600">{err}</p>}
            <div className="flex gap-2 justify-end">
              <Btn variant="ghost" onClick={cerrar}>{recuperacion ? 'Cancelar y salir' : 'Cancelar'}</Btn>
              <Btn onClick={guardar} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Btn>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ---------- Login / Registro / He olvidado mi contraseña ----------
function Auth({ errorEnlace = '' }) {
  // Con ?registro en el enlace (https://…/?registro) se abre directamente en «Crear cuenta»
  const [modo, setModo] = useState(() =>
    new URLSearchParams(window.location.search).has('registro') ? 'registro' : 'login'
  ) // login | registro | olvido
  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [err, setErr] = useState(() => errorEnlace || leerErrorEnlace())
  // El enlace del correo se comprueba en segundo plano: si falla, el error llega después
  useEffect(() => { if (errorEnlace) { setErr(errorEnlace); setModo('login') } }, [errorEnlace])
  const [info, setInfo] = useState('')
  const [sinConfirmar, setSinConfirmar] = useState('') // email pendiente de confirmar (para reenviar)
  const [busy, setBusy] = useState(false)
  const [centros, setCentros] = useState([])
  const [centro, setCentro] = useState('')
  const volverA = window.location.origin

  // Lista de centros para el registro (la tabla se puede leer sin sesión)
  useEffect(() => {
    supabase.from('centros').select('id, nombre').order('orden').then(({ data }) => setCentros(data || []))
  }, [])

  const cambiarModo = (m) => { setModo(m); setErr(''); setInfo(''); setSinConfirmar(''); setPass(''); setPass2('') }

  // «He olvidado mi contraseña»: la respuesta es siempre la misma, exista o no la cuenta
  const recuperar = async () => {
    setErr(''); setInfo('')
    const e = email.trim().toLowerCase()
    if (!EMAIL_RE.test(e)) { setErr('Escribe un email válido.'); return }
    setBusy(true)
    const { error } = await supabase.auth.resetPasswordForEmail(e, { redirectTo: volverA })
    setBusy(false)
    if (error && (error.status === 429 || /rate limit|security purposes/i.test(error.message))) {
      setErr('Has pedido varios enlaces seguidos. Espera unos minutos y vuelve a probar.')
      return
    }
    setInfo('Si el correo existe, se ha enviado un enlace para elegir una contraseña nueva. Caduca en 30 minutos y solo sirve una vez. Revisa también el spam. Si no te llega en unos minutos, pide a un admin de tu comité una contraseña temporal.')
  }

  const reenviarConfirmacion = async () => {
    setErr(''); setInfo(''); setBusy(true)
    const { error } = await supabase.auth.resend({ type: 'signup', email: sinConfirmar, options: { emailRedirectTo: volverA } })
    setBusy(false)
    if (error) setErr(errorAuth(error))
    else setInfo('Te hemos reenviado el email de confirmación. Revisa también el spam.')
  }

  const enviar = async () => {
    setErr(''); setInfo(''); setSinConfirmar('')
    const e = email.trim().toLowerCase()
    try {
      if (modo === 'registro') {
        if (!nombre.trim()) throw new Error('Indica tu nombre.')
        if (centros.length && !centro) throw new Error('Elige tu centro.')
        const probE = problemaEmail(e)
        if (probE) throw new Error(probE)
        const probP = problemaPass(pass)
        if (probP) throw new Error(probP)
        if (pass !== pass2) throw new Error('Las dos contraseñas no coinciden.')
        setBusy(true)
        const { data, error } = await supabase.auth.signUp({
          email: e,
          password: pass,
          options: { data: { nombre: nombre.trim(), ...(centro ? { centro } : {}) }, emailRedirectTo: volverA },
        })
        if (error) throw error
        // Con «Confirm email» activado en Supabase no hay sesión hasta pulsar el enlace del correo.
        // (Si el email ya tenía cuenta, Supabase responde igual: así no se revela quién está registrado.)
        if (!data.session) {
          setInfo(`Te hemos enviado un email a ${e}. Pulsa el enlace para confirmarlo; después, un admin tendrá que aprobar tu cuenta. Revisa también el spam.`)
          setPass(''); setPass2('')
        }
      } else {
        if (!e || !pass) throw new Error('Escribe tu email y tu contraseña.')
        setBusy(true)
        const { error } = await supabase.auth.signInWithPassword({ email: e, password: pass })
        if (error) throw error
      }
    } catch (x) {
      const m = errorAuth(x)
      if (m === 'NO_CONFIRMADO') {
        setSinConfirmar(e)
        setErr('Todavía no has confirmado tu email. Abre el enlace que te enviamos al registrarte.')
      } else setErr(m)
    } finally {
      setBusy(false)
    }
  }

  const alPulsarEnter = (ev) => ev.key === 'Enter' && (modo === 'olvido' ? recuperar() : enviar())

  return (
    <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden">
        <div className="bg-[#0d2b45] text-white flex items-center gap-3 px-8 py-5">
          <LogoIaeste />
          <div className="border-l border-white/25 pl-3">
            <h1 className="font-bold leading-tight">CRM Madrid</h1>
            <p className="text-xs text-white/70">Gestión de empresas</p>
          </div>
        </div>
        <div className="p-8 pt-6">
        {modo === 'olvido' ? (
          <div className="mb-5">
            <h2 className="font-semibold text-slate-900">¿Has olvidado tu contraseña?</h2>
            <p className="text-xs text-slate-500 mt-1">Escribe el email de tu cuenta y te enviaremos un enlace para elegir una nueva.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 bg-slate-100 rounded-lg p-0.5 mb-5">
            {[['login', 'Entrar'], ['registro', 'Crear cuenta']].map(([id, label]) => (
              <button
                key={id}
                onClick={() => cambiarModo(id)}
                className={`py-1.5 rounded-md text-sm font-medium ${modo === id ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {modo === 'registro' && (
          <p className="text-xs text-slate-500 mb-3">
            Crea tu cuenta con tu nombre y un email real: te llegará un correo para activarla antes de poder entrar.
          </p>
        )}
        <div className="space-y-3">
          {modo === 'registro' && (
            <div><Label>Nombre</Label><Input value={nombre} autoComplete="name" onChange={(e) => setNombre(e.target.value)} placeholder="Mario" /></div>
          )}
          {modo === 'registro' && centros.length > 0 && (
            <div>
              <Label>Centro</Label>
              <select value={centro} onChange={(e) => setCentro(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30 ${centro ? 'border-slate-300 text-slate-900' : 'border-slate-300 text-[#5d6d86]'}`}>
                <option value="">Elige tu comité…</option>
                {centros.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </div>
          )}
          <div><Label>Email</Label><Input type="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={alPulsarEnter} /></div>
          {modo !== 'olvido' && (
            <div><Label>Contraseña</Label><Input type="password" autoComplete={modo === 'registro' ? 'new-password' : 'current-password'} value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={alPulsarEnter} /></div>
          )}
          {modo === 'registro' && (
            <>
              <div><Label>Repite la contraseña</Label><Input type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} onKeyDown={alPulsarEnter} /></div>
              <p className="text-[11px] text-[#5d6d86] -mt-1">Mínimo {PASS_MIN} caracteres, con letras y números.</p>
            </>
          )}
          {err && <p className="text-sm text-rose-600 flex items-start gap-1"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}
          {sinConfirmar && (
            <button onClick={reenviarConfirmacion} disabled={busy} className="w-full text-center text-xs font-medium text-blue-700 hover:underline">
              Reenviar el email de confirmación
            </button>
          )}
          {info && <p className="text-sm text-emerald-700">{info}</p>}
          {modo === 'olvido' ? (
            <>
              <Btn onClick={recuperar} disabled={busy} className="w-full">
                <Mail className="w-4 h-4" />{busy ? 'Un momento…' : 'Enviar enlace'}
              </Btn>
              <button onClick={() => cambiarModo('login')} className="w-full text-center text-xs text-slate-500 hover:text-[#0e2d4d] hover:underline">
                Volver a entrar
              </button>
            </>
          ) : (
            <>
              <Btn onClick={enviar} disabled={busy} className="w-full">
                <KeyRound className="w-4 h-4" />
                {busy ? 'Un momento…' : modo === 'login' ? 'Entrar' : 'Crear cuenta'}
              </Btn>
              {modo === 'login' && (
                <button onClick={() => cambiarModo('olvido')} disabled={busy} className="w-full text-center text-xs text-slate-500 hover:text-[#0e2d4d] hover:underline">
                  ¿Has olvidado tu contraseña?
                </button>
              )}
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  )
}

// ---------- Acciones rápidas: llamar / email / plantilla ----------
function AccionesContacto({ emp, yo, plantilla = PLANTILLA_DEFECTO, onEmail }) {
  const [copiada, setCopiada] = useState(null) // null | 'ok' | 'error'
  if (!emp.telefono && !emp.email) return null
  const tel = String(emp.telefono || '').replace(/\s/g, '')
  const usarPlantilla = () => {
    // Se llama dentro del clic (antes de que se abra la pestaña de Gmail) para que el navegador permita copiar
    copiarPlantilla(emp, yo, plantilla).then((ok) => {
      setCopiada(ok ? 'ok' : 'error')
      setTimeout(() => setCopiada(null), 8000)
      onEmail?.(ok ? 'plantilla' : 'plantilla_error')
    })
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {emp.telefono && (
          <a href={`tel:${tel}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <Phone className="w-3.5 h-3.5" />Llamar
          </a>
        )}
        {emp.email && (
          <>
            <a href={gmailUrl(emp.email)} target="_blank" rel="noopener noreferrer"
              onClick={() => onEmail?.('email')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <Mail className="w-3.5 h-3.5" />Email
            </a>
            <a href={gmailUrl(emp.email, asuntoPlantilla(emp, plantilla))} target="_blank" rel="noopener noreferrer"
              title="Copia la plantilla con formato y abre Gmail: pega con Ctrl+V en el cuerpo"
              onClick={usarPlantilla}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-medium text-blue-700 hover:bg-blue-100">
              <Send className="w-3.5 h-3.5" />Plantilla de contacto
            </a>
          </>
        )}
      </div>
      {copiada === 'ok' && (
        <p className="text-xs text-emerald-700">Plantilla copiada. En Gmail, haz clic en el cuerpo del correo y pega con Ctrl+V (Cmd+V en Mac). Recuerda adjuntar la presentación y el modelo de convenio.</p>
      )}
      {copiada === 'error' && (
        <p className="text-xs text-red-600">No se ha podido copiar la plantilla. Vuelve a pulsar el botón con esta pestaña en primer plano.</p>
      )}
    </div>
  )
}

// ---------- Corregir un seguimiento ya publicado ----------
// h: entrada de la línea de seguimientos (fila de estado o de nota) con `texto` y, si existe, `nota`
// (la fila de historial que guarda el texto). Lo puede corregir quien lo escribió o un admin del centro;
// la comprobación de verdad la hace la función editar_seguimiento de Supabase
// (migracion_editar_seguimiento.sql). Si a un cambio de estado le faltó la nota, se le puede añadir.
// Corregir el texto no cambia la fecha del seguimiento ni da ni quita puntos.
// Un seguimiento que es solo nota (sin cambio de estado), p. ej. guardado dos veces sin querer, se puede
// quitar con la papelera: se borra del historial (queda copia en historial_borrado) y deja de puntuar.
// La comprueba la función borrar_seguimiento de Supabase (migracion_borrar_seguimiento.sql).
function TextoSeguimiento({ h, puede, onGuardado, className = '' }) {
  const [editando, setEditando] = useState(false)
  const [txt, setTxt] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const editada = h.nota?.editado
  // Solo las notas sueltas: las que van con un cambio de estado se corrigen, no se quitan
  const sePuedeQuitar = puede && h.accion === 'nota' && h.id > 0

  const abrir = () => { setTxt(h.texto || ''); setErr(''); setEditando(true) }
  const quitar = async () => {
    if (!confirm('¿Quitar este seguimiento?\n\nÚsalo si se guardó dos veces o por error. Desaparece del historial y deja de contar para los puntos.')) return
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('borrar_seguimiento', { p_id: h.id })
    setBusy(false)
    if (error) {
      setErr(/function|schema cache/i.test(error.message) ? 'Falta ejecutar migracion_borrar_seguimiento.sql en Supabase.' : error.message)
      return
    }
    onGuardado?.()
  }
  const guardar = async () => {
    const t = txt.trim()
    if (!t) { setErr('La nota no puede quedar vacía.'); return }
    if (t === (h.texto || '').trim()) { setEditando(false); return }
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('editar_seguimiento', { p_id: h.id, p_texto: t })
    setBusy(false)
    if (error) {
      setErr(/function|schema cache/i.test(error.message) ? 'Falta ejecutar migracion_editar_seguimiento.sql en Supabase.' : error.message)
      return
    }
    setEditando(false)
    onGuardado?.()
  }

  if (editando) {
    return (
      <div className={className}>
        <textarea autoFocus value={txt} onChange={(e) => setTxt(e.target.value)} rows={3} maxLength={500}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) guardar(); if (e.key === 'Escape') { e.stopPropagation(); setEditando(false) } }}
          className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30 resize-none" />
        <div className="flex items-center gap-2 mt-1">
          <span className="text-[11px] text-[#5d6d86]">{txt.length}/500</span>
          {err && <span className="text-xs text-rose-600">{err}</span>}
          <span className="flex-1" />
          <button onClick={() => setEditando(false)} className="text-xs text-slate-500 hover:underline">Cancelar</button>
          <button onClick={guardar} disabled={busy}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0e2d4d] text-white text-xs font-semibold disabled:opacity-40">
            <Save className="w-3.5 h-3.5" />{busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className={`flex items-start gap-1.5 ${className}`}>
      <div className="flex-1 min-w-0">
        {h.texto ? <p className="text-slate-700 whitespace-pre-wrap break-words">{h.texto}</p>
          : <p className="text-xs text-[#5d6d86] italic">Sin nota</p>}
        {editada && (
          <p className="text-[11px] text-[#5d6d86] mt-0.5">
            Corregida{h.nota.editado_por ? ` por ${h.nota.editado_por}` : ''} · {fecha(h.nota.editado)}
          </p>
        )}
        {err && <p className="text-xs text-rose-600 mt-0.5">{err}</p>}
      </div>
      {puede && (
        <button onClick={abrir} title={h.texto ? 'Corregir la nota' : 'Añadir la nota que faltó'}
          className="shrink-0 w-10 sm:w-auto inline-flex items-center justify-center sm:p-1 sm:-mt-0.5 rounded text-[#5d6d86] hover:text-blue-700 hover:bg-blue-50">
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
      {sePuedeQuitar && (
        <button onClick={quitar} disabled={busy} title="Quitar este seguimiento (p. ej. si se guardó dos veces)"
          className="shrink-0 w-10 sm:w-auto ml-2 inline-flex items-center justify-center sm:p-1 sm:-mt-0.5 rounded text-[#5d6d86] hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}

// ---------- Modal de empresa ----------
// Campos de la ficha que puede cambiar cada uno. Al guardar solo se envían los que se han tocado, para
// no pisar lo que otra persona haya cambiado mientras tanto en los demás.
const CAMPOS_MIEMBRO = ['cif', 'contacto', 'email', 'telefono', 'direccion', 'estado', 'proximo_contacto']
const CAMPOS_ADMIN = ['nombre', 'sector', 'responsable', ...CAMPOS_MIEMBRO]
const NOMBRE_CAMPO = { nombre: 'el nombre', sector: 'el sector', responsable: 'el responsable', cif: 'el CIF', contacto: 'la persona de contacto',
  email: 'el email', telefono: 'el teléfono', direccion: 'la dirección', estado: 'el estado', proximo_contacto: 'el próximo contacto' }
const igualCampo = (a, b) => String(a ?? '').trim() === String(b ?? '').trim()
function EmpresaModal({ empresa, users, asignables = users, centros = [], isAdmin, me, todas = [], onSaved, onDeleted, onClose }) {
  const nueva = !empresa
  const [fForm, setF] = useState(
    empresa || { nombre: '', cif: '', sector: '', contacto: '', email: '', telefono: '', direccion: '', responsable: null, estado: 'sin_contactar', notas: '', proximo_contacto: null }
  )
  const f = fForm
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [nuevaNota, setNuevaNota] = useState('')
  const [abrirNota, setAbrirNota] = useState(nueva)
  const [prac, setPrac] = useState({ anio: new Date().getFullYear(), num: 1 })
  const [addPrac, setAddPrac] = useState(false)
  const practicas = empresa?.practicas || []
  const [hist, setHist] = useState(null) // null = cargando
  const [recargaHist, setRecargaHist] = useState(0) // sube al corregir un seguimiento
  const [base, setBase] = useState(empresa || {}) // cómo estaba la ficha: sirve para saber qué se ha tocado
  const [correo, setCorreo] = useState('') // '' | 'email' | 'plantilla' | 'plantilla_error': se ha abierto Gmail
  const correoPendiente = !!correo && ['sin_contactar', 'no_contesta', 'sin_telefono'].includes(f.estado)
  const tocada = nueva
    ? ['nombre', ...CAMPOS_MIEMBRO, 'sector'].some((k) => !igualCampo(f[k], k === 'estado' ? 'sin_contactar' : ''))
    : (isAdmin ? CAMPOS_ADMIN : CAMPOS_MIEMBRO).some((k) => !igualCampo(f[k], base[k]))
  const cerrar = useVentana(onClose, tocada || !!nuevaNota.trim() || correoPendiente,
    correoPendiente ? 'Has abierto el correo pero no has dicho si lo has enviado. ¿Cerrar sin apuntarlo?' : undefined)

  useEffect(() => {
    if (nueva) { setHist([]); return }
    supabase
      .from('historial')
      .select('*')
      .eq('empresa_id', empresa.id)
      .order('creado', { ascending: false })
      .limit(50)
      .then(({ data }) => setHist(data || []))
  }, [nueva, empresa?.id, recargaHist])

  // Un miembro puede rellenar todos los campos al CREAR una empresa.
  // Al editar una existente puede tocar los datos de contacto (persona, teléfono,
  // email, dirección), el CIF, estado, notas y próximo contacto; nombre, sector y
  // responsable siguen siendo solo de admin.
  const camposEditables = isAdmin || nueva

  // combinar: la nota automática va delante y lo que se haya escrito a mano detrás (atajo «Volver a llamar»)
  const guardar = async (cambios = {}, mensaje, notaAuto = '', combinar = false) => {
    const f = { ...fForm, ...cambios }
    if (camposEditables && !f.nombre.trim()) { setErr('La empresa necesita un nombre.'); return }
    if (cifDup) { setErr(`Ese CIF ya es de «${cifDup.nombre}». No se pueden repetir CIF en el CRM.`); return }
    // Cada seguimiento es una nota nueva; cambiar de estado obliga a escribirla
    const nota = (combinar && notaAuto && nuevaNota.trim()
      ? `${notaAuto}: ${nuevaNota.trim()}`
      : (nuevaNota.trim() || notaAuto)).slice(0, 500)
    // La nota es obligatoria al cambiar de estado, salvo en el primer paso desde «Sin contactar»
    if (!nueva && f.estado !== empresa.estado && empresa.estado !== 'sin_contactar' && !nota) {
      setAbrirNota(true)
      setErr('Para cambiar el estado añade una nota de seguimiento contando qué ha pasado.')
      return
    }
    const conNota = nota ? { notas: nota } : {}
    // Al pasar a «Beca conseguida» (o si un admin lo pide) se registran año y nº de prácticas
    let registrar = isAdmin && ((f.estado === 'beca' && (nueva || empresa.estado !== 'beca')) || addPrac)
    const anio = parseInt(prac.anio, 10), num = parseInt(prac.num, 10)
    // Si vuelve a «Beca conseguida» y ese año ya tiene becas, no se suman otra vez sin querer:
    // para becas nuevas del mismo año está «Añadir más becas»
    const yaRegistradas = registrar && !addPrac ? practicas.find((p) => p.anio === anio) : null
    if (yaRegistradas) registrar = false
    if (registrar && (!(anio >= 1990 && anio <= 2100) || !(num > 0))) {
      setErr('Indica el año y el número de prácticas conseguidas.')
      return
    }
    setBusy(true); setErr('')
    try {
      let empresaId = f.id
      if (nueva) {
        const { data: creada, error } = await supabase.from('empresas').insert({
          nombre: f.nombre.trim(), cif: f.cif, sector: f.sector, contacto: f.contacto, email: f.email,
          telefono: f.telefono, direccion: f.direccion,
          responsable: isAdmin ? (f.responsable || null) : me.id,
          estado: f.estado,
          notas: nota || null, proximo_contacto: f.proximo_contacto || null, actualizado_por: me.nombre,
        }).select('id').single()
        if (error) throw error
        empresaId = creada.id
      } else {
        const cambiados = {}
        for (const k of (isAdmin ? CAMPOS_ADMIN : CAMPOS_MIEMBRO)) {
          if (igualCampo(f[k], base[k])) continue
          cambiados[k] = k === 'nombre' ? f.nombre.trim() : (k === 'responsable' || k === 'proximo_contacto') ? (f[k] || null) : f[k]
        }
        if (!Object.keys(cambiados).length && !nota && !registrar) { onSaved(mensaje || 'No había cambios que guardar'); return }
        // Se mira cómo está ahora mismo, por si alguien la ha cambiado con la ficha abierta
        const { data: ahora, error: errAhora } = await supabase.from('empresas').select('*').eq('id', f.id).maybeSingle()
        if (errAhora) throw errAhora
        if (!ahora) throw new Error('Esta empresa ya no está en el CRM. Recarga la página.')
        if (!isAdmin && ahora.responsable !== me.id) throw new Error('Esta empresa ya no la llevas tú, así que no se ha guardado. Recarga la página.')
        const choques = Object.keys(cambiados).filter((k) => !igualCampo(ahora[k], base[k]) && !igualCampo(ahora[k], cambiados[k]))
        if (choques.length) {
          setBase((p) => ({ ...p, ...Object.fromEntries(choques.map((k) => [k, ahora[k]])) }))
          const valor = (k) => k === 'estado' ? estadoDe(ahora[k]).label : k === 'responsable' ? (nombreResp(ahora[k]) || 'sin asignar') : k === 'proximo_contacto' ? (fechaCorta(ahora[k]) || 'vacío') : (ahora[k] || 'vacío')
          throw new Error(`${ahora.actualizado_por || 'Alguien'} ha cambiado esto mientras tenías la ficha abierta: ${choques.map((k) => `${NOMBRE_CAMPO[k]} (ahora: ${valor(k)})`).join(', ')}. No se ha guardado nada. Si quieres dejar lo tuyo, vuelve a pulsar Guardar.`)
        }
        const { error } = Object.keys(cambiados).length || nota
          ? await supabase.from('empresas').update({ ...cambiados, ...conNota, actualizado_por: me.nombre }).eq('id', f.id)
          : { error: null }
        if (error) throw error
      }
      if (registrar) {
        // Si ese año ya tenía prácticas, las nuevas becas se suman a las que había
        const ya = practicas.find((p) => p.anio === anio)
        const { error } = ya
          ? await supabase.from('practicas').update({ num_practicas: (ya.num_practicas || 0) + num }).eq('id', ya.id)
          : await supabase.from('practicas').insert({ empresa_id: empresaId, anio, num_practicas: num, creado_por_nombre: me.nombre })
        if (error) {
          throw new Error(error.code === '23505'
            ? `La empresa se ha guardado, pero ya había prácticas registradas en ${anio}. Recarga la página y vuelve a probar.`
            : `La empresa se ha guardado, pero no se han podido registrar las becas: ${error.message}`)
        }
        const totalAnio = (ya?.num_practicas || 0) + num
        mensaje = mensaje || (ya
          ? `+${num} beca${num !== 1 ? 's' : ''} ✓ · ${totalAnio} en ${anio}`
          : `${num} beca${num !== 1 ? 's' : ''} en ${anio} registrada${num !== 1 ? 's' : ''} ✓ · ya es empresa histórica`)
      }
      if (yaRegistradas) mensaje = `Guardado. Ya había ${yaRegistradas.num_practicas} beca${yaRegistradas.num_practicas !== 1 ? 's' : ''} registrada${yaRegistradas.num_practicas !== 1 ? 's' : ''} en ${anio}: no se han sumado otra vez. Si son nuevas, usa «Añadir más becas».`
      onSaved(mensaje)
    } catch (e) {
      // La base de datos también impide CIF repetidos (por si la empresa no se ve desde esta cuenta)
      setErr(e.code === '23505' && /cif/i.test(e.message || '')
        ? 'Ya hay una empresa con ese CIF en el CRM. No se pueden repetir CIF.'
        : e.message)
    } finally {
      setBusy(false)
    }
  }

  const cifDup = cifNorm(f.cif).length > 5 && (nueva || cifNorm(f.cif) !== cifNorm(empresa.cif))
    ? todas.find((c) => c.id !== f.id && cifNorm(c.cif) === cifNorm(f.cif))
    : null
  const nombreResp = (id) => (id === me.id ? 'ti' : users.find((u) => u.id === id)?.nombre || null)

  const borrarPracticas = async (p) => {
    if (!confirm(`¿Quitar las prácticas de ${p.anio || 'año sin registrar'}? Si no le quedan otras, dejará de ser histórica.`)) return
    const { error } = await supabase.from('practicas').delete().eq('id', p.id)
    if (error) { setErr(error.message); return }
    onSaved('Registro de prácticas eliminado')
  }

  const cambiarNumBecas = async (p, delta) => {
    const n = (p.num_practicas || 0) + delta
    if (n < 1) { borrarPracticas(p); return }
    const { error } = await supabase.from('practicas').update({ num_practicas: n }).eq('id', p.id)
    if (error) { setErr(error.message); return }
    onSaved(`${p.anio || 'Ese año'}: ${n} beca${n !== 1 ? 's' : ''}`)
  }

  const eliminar = async () => {
    if (!confirm('¿Eliminar esta empresa?')) return
    const { error } = await supabase.from('empresas').delete().eq('id', f.id)
    if (error) { setErr(error.message); return }
    onDeleted()
  }

  // «Email» y «Plantilla de contacto» solo abren Gmail. La empresa pasa a «Mail enviado» cuando se
  // confirma abajo que el correo se ha enviado de verdad.
  const alEnviarCorreo = (tipo) => { if (!nueva) setCorreo(tipo) }
  const confirmarCorreo = () => guardar({ estado: 'mail_enviado' }, 'Marcada como Mail enviado ✓',
    correo === 'plantilla' ? 'Mail enviado con la plantilla de contacto' : 'Mail enviado')

  // Atajo «Volver a llamar» (no lo cogen / están indecisos): en un clic apunta el intento como
  // seguimiento (nota automática con la fecha), programa el próximo contacto y guarda.
  // «Sin contactar» pasa a «No lo cogen» (cuenta como contacto); cualquier otro estado se respeta.
  // Si se ha elegido a mano una fecha futura en «Próximo contacto», se usa esa en vez de +3 días laborables.
  const volverALlamar = (motivo) => {
    if (nueva) return
    const elegida = f.proximo_contacto && f.proximo_contacto !== empresa.proximo_contacto && f.proximo_contacto > sumarDias(0)
    const cuando = elegida ? f.proximo_contacto : sumarLaborables(DIAS_VOLVER_A_LLAMAR)
    const cambios = { proximo_contacto: cuando, ...(f.estado === 'sin_contactar' ? { estado: 'no_contesta' } : {}) }
    const hoyTxt = fechaCorta(sumarDias(0))
    const notaAuto = `${motivo === 'indecisos' ? 'Indecisos' : 'No lo cogen'} (${hoyTxt}) · volver a llamar el ${fechaCorta(cuando)}`
    guardar(cambios, `Apuntado ✓ · volver a llamar el ${fechaCorta(cuando)}`, notaAuto, true)
  }

  // Atajo «Seguimiento hecho»: apunta la nota sola, sin escribir nada
  const hechoHoy = !!hist?.some((h) => (h.accion === 'nota' || h.accion === 'estado') && esDeHoy(h.creado))
  const seguimientoHecho = () => {
    if (nueva || !hist || hechoHoy) return
    guardar({ proximo_contacto: recordatorioTrasSeguimiento(f.proximo_contacto) }, 'Seguimiento apuntado ✓', notaSeguimientoHecho())
  }

  // Línea de seguimientos: cada cambio de estado con su nota, cada nota suelta y el resto de movimientos
  const seguimientos = (() => {
    if (!hist) return null
    const notaDe = new Map(hist.filter((h) => h.accion === 'nota').map((h) => [claveSeg(h), h]))
    const usadas = new Set()
    const out = []
    for (const h of hist) {
      if (h.accion === 'estado') {
        const n = notaDe.get(claveSeg(h))
        if (n) usadas.add(n.id)
        out.push({ ...h, texto: n?.detalle || '', nota: n })
      } else if (h.accion === 'nota') {
        if (!usadas.has(h.id) && !hist.some((e) => e.accion === 'estado' && claveSeg(e) === claveSeg(h))) out.push({ ...h, texto: h.detalle, nota: h })
      } else out.push(h)
    }
    return out
  })()
  const estadoCambiado = !nueva && f.estado !== empresa.estado
  const notaObligatoria = estadoCambiado && empresa.estado !== 'sin_contactar'

  const camposContacto = (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><Label>Persona de contacto</Label><Input value={f.contacto || ''} onChange={(e) => set('contacto', e.target.value)} /></div>
        <div><Label>Teléfono</Label><Input type="tel" inputMode="tel" autoComplete="off" value={f.telefono || ''} onChange={(e) => set('telefono', e.target.value)} placeholder="+34 600 000 000" /></div>
      </div>
      <div><Label>Email</Label><Input type="email" inputMode="email" autoCapitalize="none" value={f.email || ''} onChange={(e) => set('email', e.target.value)} /></div>
      <div><Label>Dirección</Label><Input value={f.direccion || ''} onChange={(e) => set('direccion', e.target.value)} placeholder="Calle, número, ciudad" /></div>
      {f.direccion && (
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(f.direccion)}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-blue-700 hover:underline"><MapPin className="w-3.5 h-3.5" />Ver en el mapa</a>
      )}
      <AccionesContacto emp={f} yo={me.nombre} plantilla={plantillaDe(centros, me.centro || 'TLMA')} onEmail={alEnviarCorreo} />
    </>
  )

  // Un miembro puede ver todas las empresas, pero solo editar las suyas
  if (!isAdmin && !nueva && empresa.responsable !== me.id) {
    const dato = (Icono, v, href) => v && (
      <p className="flex items-start gap-2"><Icono className="w-4 h-4 mt-0.5 text-[#5d6d86] shrink-0" />
        {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline break-all">{v}</a> : <span className="break-words">{v}</span>}</p>
    )
    return (
      <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={cerrar}>
        <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 sticky top-0 bg-white rounded-t-2xl">
            <h2 className="font-bold text-slate-900">{f.nombre}</h2>
            <button onClick={cerrar} className="p-1 rounded-lg hover:bg-slate-100 text-[#5d6d86]"><X className="w-5 h-5" /></button>
          </div>
          <div className="p-6 space-y-4 text-sm text-slate-700">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
              <span className="flex items-center gap-2"><User className="w-4 h-4 text-[#5d6d86]" />
                {empresa.responsable ? <>La lleva <strong>{nombreResp(empresa.responsable) || 'otra persona'}</strong></> : 'Sin asignar'}
                <span className="text-[#5d6d86]">· {empresa.centro ? (centros.find((c) => c.id === empresa.centro)?.id || empresa.centro) : 'Bote común'}</span></span>
              <Badge estadoId={f.estado} />
            </div>
            {empresa.historica && (
              <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
                <Star className="w-4 h-4 mt-0.5 shrink-0 fill-amber-500 text-amber-500" />
                <span><strong>Empresa histórica</strong>{practicas.length ? <>: nos firmó prácticas en {textoPracticas(practicas)}.</> : '.'}</span>
              </p>
            )}
            <div className="space-y-2">
              {f.cif && <p><span className="text-[#5d6d86]">CIF:</span> {f.cif}</p>}
              {f.sector && <p><span className="text-[#5d6d86]">Sector:</span> {f.sector}</p>}
              {dato(User, f.contacto)}
              {dato(Phone, f.telefono, f.telefono ? `tel:${String(f.telefono).replace(/\s/g, '')}` : null)}
              {dato(Mail, f.email)}
              {dato(MapPin, f.direccion, f.direccion ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(f.direccion)}` : null)}
            </div>
            <p className="text-xs text-slate-500 border-t border-slate-100 pt-3">
              Solo puede editarla {empresa.responsable ? 'su responsable' : 'quien la tenga asignada'} o un admin. Si quieres llevarla tú, pídeselo a un admin.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center sm:p-4 z-50" onClick={cerrar}>
      <div className="w-full max-w-lg h-[100dvh] sm:h-auto sm:max-h-[90vh] flex flex-col bg-white sm:rounded-2xl shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-100 shrink-0">
          <h2 className="font-bold text-slate-900">{nueva ? 'Nueva empresa' : f.nombre}</h2>
          <button onClick={cerrar} className="p-1 rounded-lg hover:bg-slate-100 text-[#5d6d86]"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 sm:p-6 space-y-4">
          {practicas.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="flex items-start gap-2">
                <Star className="w-4 h-4 mt-0.5 shrink-0 fill-amber-500 text-amber-500" />
                <span><strong>Empresa histórica:</strong> nos firmó prácticas en {textoPracticas(practicas)}.</span>
              </p>
              {practicas.filter((p) => p.notas).map((p) => (
                <p key={`n${p.id}`} className="text-xs text-amber-800 mt-1 pl-6">{p.notas}</p>
              ))}
              {isAdmin && (
                <div className="flex flex-wrap gap-1.5 mt-2 pl-6">
                  {practicas.map((p) => (
                    <span key={p.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-amber-200 text-xs">
                      {p.anio || '¿año?'} · {p.num_practicas || 0} beca{p.num_practicas !== 1 ? 's' : ''}
                      <button onClick={() => cambiarNumBecas(p, -1)} title="Una beca menos" className="px-1 rounded text-amber-600 hover:bg-amber-100 font-bold">−</button>
                      <button onClick={() => cambiarNumBecas(p, 1)} title="Una beca más" className="px-1 rounded text-amber-600 hover:bg-amber-100 font-bold">+</button>
                      <button onClick={() => borrarPracticas(p)} title="Quitar este año" className="text-amber-400 hover:text-rose-600"><X className="w-3 h-3" /></button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {camposEditables ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><Label>Empresa</Label><Input value={f.nombre} onChange={(e) => set('nombre', e.target.value)} /></div>
                <div><Label>CIF</Label><Input value={f.cif || ''} onChange={(e) => set('cif', e.target.value.toUpperCase())} placeholder="B12345678" /></div>
              </div>
              {cifDup && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>Esta empresa ya está en el CRM: <strong>{cifDup.nombre}</strong>{cifDup.responsable ? <> (asignada a {nombreResp(cifDup.responsable) || 'otra persona'})</> : ' (sin asignar)'}. No se pueden repetir CIF.</span>
                </p>
              )}
              <div><Label>Sector</Label><Input value={f.sector} onChange={(e) => set('sector', e.target.value)} placeholder="Software, telecos…" /></div>
              {camposContacto}
              {isAdmin ? (
                <div>
                  <Label>Responsable</Label>
                  <select
                    value={f.responsable || ''}
                    onChange={(e) => set('responsable', e.target.value || null)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30"
                  >
                    <option value="">Sin asignar{f.historica ? '' : ' (bote común)'}</option>
                    <OpcionesPersonas users={asignables} />
                    {f.responsable && !asignables.some((u) => u.id === f.responsable) && (
                      <option value={f.responsable}>{nombreResp(f.responsable) || 'Otra persona'}</option>
                    )}
                  </select>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Se te asignará a ti como responsable. Después podrás actualizar los datos de contacto, estado, notas y próximo contacto; para cambiar nombre o sector, pídeselo a un admin.
                </p>
              )}
            </>
          ) : (
            <>
              {f.sector && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700">
                  <p><span className="text-[#5d6d86]">Sector:</span> {f.sector}</p>
                </div>
              )}
              <div><Label>CIF</Label><Input value={f.cif || ''} onChange={(e) => set('cif', e.target.value.toUpperCase())} placeholder="B12345678" /></div>
              {camposContacto}
            </>
          )}
          <div>
            <Label>Estado</Label>
            <div className="flex flex-wrap gap-2">
              {ESTADOS.filter((e) => !e.oculto || e.id === empresa?.estado).map((e) => (
                <button
                  key={e.id}
                  onClick={() => set('estado', e.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                    f.estado === e.id ? `${e.color} ring-2 ring-offset-1 ring-[#0e2d4d]` : 'bg-white text-[#5d6d86] border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {e.label}
                </button>
              ))}
            </div>
          </div>
          {isAdmin && ((f.estado === 'beca' && (nueva || empresa.estado !== 'beca')) || addPrac) ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-sm font-semibold text-emerald-900 mb-2">Becas conseguidas</p>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Año</Label><Input type="number" inputMode="numeric" min="1990" max="2100" value={prac.anio} onChange={(e) => setPrac((p) => ({ ...p, anio: e.target.value }))} /></div>
                <div><Label>Nº de becas</Label><Input type="number" inputMode="numeric" min="1" value={prac.num} onChange={(e) => setPrac((p) => ({ ...p, num: e.target.value }))} /></div>
              </div>
              <p className="text-xs text-emerald-800 mt-2">
                {practicas.some((p) => p.anio === parseInt(prac.anio, 10))
                  ? `Ya hay ${practicas.find((p) => p.anio === parseInt(prac.anio, 10)).num_practicas} en ${prac.anio}: estas se suman. Cada beca da sus puntos a quien lleva la empresa.`
                  : 'Al guardar, la empresa queda como histórica con este año. Cada beca da sus puntos a quien lleva la empresa.'}
              </p>
              {addPrac && (
                <button onClick={() => setAddPrac(false)} className="text-xs text-slate-500 hover:underline mt-1">Cancelar</button>
              )}
            </div>
          ) : !isAdmin && f.estado === 'beca' && empresa?.estado !== 'beca' ? (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              ¡Enhorabuena! Un admin registrará el año y cuántas becas son (puede ser más de una): cada una te suma puntos.
            </p>
          ) : isAdmin && (
            <button onClick={() => setAddPrac(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 hover:underline">
              <Star className="w-3.5 h-3.5" />{f.estado === 'beca' || practicas.length ? 'Añadir más becas' : 'Marcar como histórica (registrar prácticas de un año)'}
            </button>
          )}
          <div>
            <Label>Próximo contacto</Label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={f.proximo_contacto || ''}
                onChange={(e) => set('proximo_contacto', e.target.value || null)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30"
              />
              {[['+1 sem', 7], ['+2 sem', 14], ['+1 mes', 30]].map(([t, n]) => (
                <button key={t} onClick={() => set('proximo_contacto', siguienteLaborable(sumarDias(n)))}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs text-slate-600 hover:bg-slate-50">{t}</button>
              ))}
              {f.proximo_contacto && (
                <button onClick={() => set('proximo_contacto', null)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-[#5d6d86] hover:bg-slate-50">Quitar</button>
              )}
            </div>
            {porQueNoLaborable(f.proximo_contacto) && (
              <p className="mt-1.5 text-xs text-amber-800">
                Ese día es {porQueNoLaborable(f.proximo_contacto)}.{' '}
                <button onClick={() => set('proximo_contacto', siguienteLaborable(f.proximo_contacto))} className="font-medium underline">
                  Pasarlo al {fechaCorta(siguienteLaborable(f.proximo_contacto))}
                </button>
              </p>
            )}
          </div>
          {!nueva && (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/60 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-cyan-800 mb-2">
                <Phone className="w-3.5 h-3.5" />Volver a llamar
                <span className="font-normal text-cyan-700/80">· apunta el intento y te lo recuerda en {DIAS_VOLVER_A_LLAMAR} días laborables</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {[['nocoge', 'No lo cogen'], ['indecisos', 'Están indecisos']].map(([id, label]) => (
                  <button key={id} onClick={() => volverALlamar(id)} disabled={busy || !!cifDup}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-300 bg-white text-xs font-medium text-cyan-800 hover:bg-cyan-100 disabled:opacity-50">
                    <CalendarClock className="w-3.5 h-3.5" />{label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                <History className="w-3.5 h-3.5" />Seguimiento
              </p>
              {!abrirNota && !estadoCambiado && (
                <div className="flex flex-wrap justify-end gap-2">
                  {!nueva && SIN_MOVER.estados.includes(empresa.estado) && (
                    <button onClick={seguimientoHecho} disabled={busy || !!cifDup || !hist || hechoHoy}
                      title={hechoHoy ? 'Hoy ya hay un seguimiento apuntado en esta empresa' : 'Apunta el seguimiento de hoy sin escribir nada'}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                      <Check className="w-3.5 h-3.5" />{hechoHoy ? 'Hecho hoy' : 'Seguimiento hecho'}
                    </button>
                  )}
                  <button onClick={() => setAbrirNota(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-xs font-medium text-blue-700 hover:bg-blue-100">
                    <Plus className="w-3.5 h-3.5" />Añadir seguimiento
                  </button>
                </div>
              )}
            </div>
            {(abrirNota || estadoCambiado) && (
              <div className="mb-3">
                {estadoCambiado && (
                  <p className="text-xs text-slate-600 mb-1.5">
                    {estadoDe(empresa.estado).label} → <strong>{estadoDe(f.estado).label}</strong>: cuenta qué ha pasado {notaObligatoria ? <span className="text-rose-600">(obligatorio)</span> : <span className="text-[#5d6d86]">(opcional)</span>}
                  </p>
                )}
                <textarea
                  autoFocus
                  value={nuevaNota}
                  onChange={(e) => setNuevaNota(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="Llamada del 3/7: interesados, enviar propuesta…"
                  className={`w-full px-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30 resize-none ${
                    notaObligatoria && !nuevaNota.trim() ? 'border-rose-300' : 'border-slate-300'
                  }`}
                />
                <p className="text-[11px] text-[#5d6d86] text-right">{nuevaNota.length}/500</p>
              </div>
            )}
            {nueva ? null : seguimientos === null ? (
              <p className="text-xs text-[#5d6d86]">Cargando…</p>
            ) : seguimientos.length === 0 ? (
              <p className="text-xs text-[#5d6d86]">Sin seguimientos todavía.</p>
            ) : (
              <ol className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {seguimientos.map((h) => (h.accion === 'estado' || h.accion === 'nota') ? (
                  <li key={h.id} className={`rounded-lg border px-3 py-2 text-xs ${esTarde(h.creado) ? 'border-violet-300 bg-violet-50' : 'border-slate-200 bg-slate-50'}`}>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      {h.accion === 'estado' && h.estado_nuevo ? (
                        <span className={`px-1.5 py-0.5 rounded border font-medium ${estadoDe(h.estado_nuevo).color}`}>
                          {h.estado_anterior ? `${estadoDe(h.estado_anterior).label} → ` : ''}{estadoDe(h.estado_nuevo).label}
                        </span>
                      ) : h.accion === 'estado' ? (
                        <span className="px-1.5 py-0.5 rounded border font-medium bg-emerald-50 text-emerald-700 border-emerald-200">{detalleLegible(h)}</span>
                      ) : null}
                      {esTarde(h.creado)
                        ? <span className="inline-flex items-center gap-1 text-violet-700 font-semibold" title={TituloTarde}><Moon className="w-3 h-3" />{h.usuario_nombre} · {fecha(h.creado)}</span>
                        : <span className="text-[#5d6d86]">{h.usuario_nombre} · {fecha(h.creado)}</span>}
                    </div>
                    <TextoSeguimiento h={h} puede={isAdmin || h.usuario_id === me.id}
                      onGuardado={() => setRecargaHist((r) => r + 1)} />
                  </li>
                ) : (
                  <li key={h.id} className="flex gap-2 text-xs px-1">
                    <span className={`shrink-0 px-1.5 py-0.5 rounded border font-medium ${accionDe(h.accion).color}`}>
                      {accionDe(h.accion).label}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="text-slate-600 break-words">{detalleLegible(h)}</span>
                      <span className="block text-[#5d6d86]">{h.usuario_nombre} · {fecha(h.creado)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {f.actualizado && !nueva && (
            <p className="text-xs text-[#5d6d86]">Última actualización: {fecha(f.actualizado)}{f.actualizado_por ? ` · ${f.actualizado_por}` : ''}</p>
          )}
          {isAdmin && !nueva && (
            <button onClick={eliminar} className="sm:hidden inline-flex items-center gap-1.5 text-xs font-medium text-rose-600"><Trash2 className="w-3.5 h-3.5" />Eliminar esta empresa</button>
          )}
        </div>
        <div className="shrink-0 border-t border-slate-200 bg-white px-4 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-3">
          {err && <p className="text-sm text-rose-600">{err}</p>}
          {correoPendiente ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <p><strong>¿Has enviado ya el correo?</strong> {correo === 'plantilla' ? 'La plantilla está copiada: pégala en Gmail con Ctrl+V.' : correo === 'plantilla_error' ? 'No se ha podido copiar la plantilla; escríbelo a mano.' : 'Se ha abierto Gmail en otra pestaña.'}</p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button onClick={confirmarCorreo} disabled={busy || !!cifDup} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0e2d4d] text-white text-xs font-semibold disabled:opacity-50"><Check className="w-3.5 h-3.5" />Sí, enviado</button>
                <button onClick={() => setCorreo('')} className="px-3 py-1.5 rounded-full border border-amber-400 bg-white text-xs font-medium">No lo he enviado</button>
              </div>
            </div>
          ) : correo && (
            <p className="text-xs text-slate-600">Gmail abierto{correo === 'plantilla' ? ' y plantilla copiada (pégala con Ctrl+V)' : ''}. El estado no cambia: cuando lo envíes, apúntalo en «Seguimiento».</p>
          )}
          <div className="flex items-center gap-2">
            {isAdmin && !nueva && <Btn variant="danger" onClick={eliminar} className="max-sm:hidden"><Trash2 className="w-4 h-4" />Eliminar</Btn>}
            {!nueva && f.telefono && (
              <a href={`tel:${String(f.telefono).replace(/\s/g, '')}`} className="sm:hidden flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-full border border-slate-300 text-sm font-semibold text-slate-700"><Phone className="w-4 h-4" />Llamar</a>
            )}
            {!nueva && !abrirNota && !estadoCambiado && SIN_MOVER.estados.includes(empresa.estado) && (
              <button onClick={seguimientoHecho} disabled={busy || !!cifDup || !hist || hechoHoy}
                className="sm:hidden flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-full border border-emerald-300 bg-emerald-50 text-xs leading-tight font-semibold text-emerald-800 disabled:opacity-50"><Check className="w-4 h-4 shrink-0" />{hechoHoy ? 'Hecho hoy' : 'Seguimiento hecho'}</button>
            )}
            <span className="hidden sm:block flex-1" />
            <Btn onClick={() => guardar()} disabled={busy || !!cifDup} className="flex-1 sm:flex-none"><Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}</Btn>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------- Empresas por persona: total y en qué punto están ----------
// Apartados de esta tabla (aquí «Para más adelante» va aparte, no dentro de cerradas)
const REPARTO_EMPRESAS = [
  { id: 'sin', corto: 'Sin', label: 'Sin contactar', estados: ['sin_contactar'], barra: 'bg-slate-300', hex: '#cbd5e1', texto: 'text-slate-600' },
  { id: 'activo', corto: 'Act.', label: 'Seguimiento activo', estados: ['no_contesta', 'sin_telefono', 'mail_enviado', 'segundo_plazo', 'interesados'], barra: 'bg-blue-600', hex: '#2563eb', texto: 'text-blue-700' },
  { id: 'adelante', corto: 'Adel.', label: 'Para más adelante', estados: ['mas_adelante'], barra: 'bg-amber-400', hex: '#fbbf24', texto: 'text-amber-700' },
  { id: 'cerradas', corto: 'Cerr.', label: 'Cerradas / ya no existen', estados: ['beca', 'rechazada', 'no_existe', 'otra_provincia'], barra: 'bg-slate-500', hex: '#64748b', texto: 'text-slate-700',
    ayuda: 'Beca conseguida, No quieren, Otra comunidad y Ya no existe' },
]
const apartadoDe = (estado) => REPARTO_EMPRESAS.find((a) => a.estados.includes(estado))?.id || 'activo'

function GraficaEmpresas({ users, companies }) {
  const cuenta = (lista) => {
    const n = { total: lista.length }
    for (const a of REPARTO_EMPRESAS) n[a.id] = 0
    for (const c of lista) n[apartadoDe(c.estado)]++
    return n
  }
  const [orden, setOrden] = useState({ col: 'total', asc: false })
  const datos = users
    .map((u) => ({ id: u.id, nombre: u.nombre, ...cuenta(companies.filter((c) => c.responsable === u.id)) }))
    .concat([{ id: 'na', nombre: 'Sin asignar', ...cuenta(companies.filter((c) => !c.responsable)) }])
    .filter((d) => d.total > 0 || d.id !== 'na')
    .sort((a, b) => {
      if (a.id === 'na') return -1   // «Sin asignar» siempre arriba
      if (b.id === 'na') return 1
      const v = orden.col === 'nombre' ? a.nombre.localeCompare(b.nombre, 'es') : (a[orden.col] - b[orden.col]) || (b.total - a.total)
      return (orden.asc ? v : -v) || a.nombre.localeCompare(b.nombre, 'es')
    })
  const totales = cuenta(companies)
  const max = Math.max(1, ...datos.map((d) => d.total))
  const hoy = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })
  const ordenarPor = (col) => setOrden((o) => ({ col, asc: o.col === col ? !o.asc : col === 'nombre' }))

  const descargar = (blob, nombre) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nombre
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportarCSV = () => {
    const filas = [['Persona', 'Total', ...REPARTO_EMPRESAS.map((a) => a.label)],
      ...datos.map((d) => [d.nombre, d.total, ...REPARTO_EMPRESAS.map((a) => d[a.id])]),
      ['Total', totales.total, ...REPARTO_EMPRESAS.map((a) => totales[a.id])]]
    const csv = filas.map((f) => f.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n')
    descargar(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), 'empresas-por-persona.csv')
  }

  const exportarPNG = () => {
    const E = 2 // escala para que se vea nítido
    const F = 34, TOP = 124, PAD = 28, ANCHO = 1100
    const alto = TOP + datos.length * F + 46
    const cv = document.createElement('canvas')
    cv.width = ANCHO * E
    cv.height = alto * E
    const g = cv.getContext('2d')
    g.scale(E, E)
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, ANCHO, alto)

    g.fillStyle = '#0f172a'
    g.font = 'bold 20px system-ui, sans-serif'
    g.fillText('Empresas por persona', PAD, 42)
    g.fillStyle = '#64748b'
    g.font = '13px system-ui, sans-serif'
    g.fillText(`CRM IAESTE · ${companies.length} empresas · ${hoy}`, PAD, 66)
    // Leyenda
    let xl = PAD
    g.font = '12px system-ui, sans-serif'
    for (const a of REPARTO_EMPRESAS) {
      g.fillStyle = a.hex; g.fillRect(xl, 82, 12, 12)
      g.fillStyle = '#334155'; g.fillText(a.label, xl + 17, 92)
      xl += g.measureText(a.label).width + 40
    }

    const xNom = PAD, anchoNom = 170
    const xBar = xNom + anchoNom + 12
    const colW = 62, nCols = 1 + REPARTO_EMPRESAS.length
    const anchoBar = ANCHO - xBar - PAD - nCols * colW - 16
    const xCol = (i) => ANCHO - PAD - (nCols - 1 - i) * colW
    g.font = 'bold 11px system-ui, sans-serif'; g.fillStyle = '#64748b'; g.textAlign = 'right'
    ;['Total', 'Sin cont.', 'Activo', 'Adelante', 'Cerradas'].forEach((t, i) => g.fillText(t, xCol(i), TOP - 8))
    g.textAlign = 'left'

    datos.forEach((d, i) => {
      const y = TOP + i * F
      g.fillStyle = d.id === 'na' ? '#94a3b8' : '#334155'
      g.font = (d.id === 'na' ? 'italic ' : '') + '14px system-ui, sans-serif'
      let nom = d.nombre
      while (g.measureText(nom).width > anchoNom && nom.length > 3) nom = nom.slice(0, -1)
      if (nom !== d.nombre) nom = nom.slice(0, -1) + '…'
      g.fillText(nom, xNom, y + 16)

      g.fillStyle = '#f1f5f9'
      g.fillRect(xBar, y + 2, anchoBar, 20)
      let x = xBar
      for (const a of REPARTO_EMPRESAS) {
        const w = (d[a.id] / max) * anchoBar
        g.fillStyle = a.hex; g.fillRect(x, y + 2, w, 20); x += w
      }
      g.textAlign = 'right'
      ;[d.total, ...REPARTO_EMPRESAS.map((a) => d[a.id])].forEach((v, k) => {
        g.fillStyle = k === 0 ? '#0f172a' : (v ? '#334155' : '#cbd5e1')
        g.font = (k === 0 ? 'bold ' : '') + '14px system-ui, sans-serif'
        g.fillText(String(v), xCol(k), y + 17)
      })
      g.textAlign = 'left'
    })
    cv.toBlob((b) => descargar(b, 'empresas-por-persona.png'), 'image/png')
  }

  const Cab = ({ col, children, title }) => (
    <th className="font-medium pb-2 px-1 sm:px-2 text-right whitespace-nowrap" title={title}>
      <button onClick={() => ordenarPor(col)} className={`hover:text-slate-900 ${orden.col === col ? 'text-slate-900' : ''}`}>
        {children}{orden.col === col ? (orden.asc ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  )

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-4 sm:p-6">
      <div className="flex items-baseline justify-between mb-3 gap-3 flex-wrap">
        <h3 className="font-bold text-slate-900">Empresas por persona</h3>
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-500 mr-1">{companies.length} en total</span>
          <button onClick={exportarPNG} className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1">
            <Download className="w-3.5 h-3.5" />PNG
          </button>
          <button onClick={exportarCSV} className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1">
            <Download className="w-3.5 h-3.5" />CSV
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mb-4 text-xs text-slate-600">
        {REPARTO_EMPRESAS.map((a) => (
          <span key={a.id} className="inline-flex items-center gap-1.5" title={a.ayuda || ''}>
            <span className={`w-3 h-3 rounded-sm ${a.barra}`} />{a.label}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
              <th className="font-medium pb-2 pr-2">
                <button onClick={() => ordenarPor('nombre')} className={`hover:text-slate-900 ${orden.col === 'nombre' ? 'text-slate-900' : ''}`}>
                  Persona{orden.col === 'nombre' ? (orden.asc ? ' ↑' : ' ↓') : ''}
                </button>
              </th>
              <th className="hidden sm:table-cell pb-2 w-full min-w-[8rem]" />
              <Cab col="total">Total</Cab>
              {REPARTO_EMPRESAS.map((a) => <Cab key={a.id} col={a.id} title={a.ayuda || a.label}><span className="lg:hidden">{a.corto}</span><span className="hidden lg:inline">{a.label}</span></Cab>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {datos.map((d) => (
              <tr key={d.id}>
                <td className={`py-2 pr-2 sm:pr-3 sm:whitespace-nowrap ${d.id === 'na' ? 'text-[#5d6d86] italic' : 'text-slate-700'}`}>{d.nombre}</td>
                <td className="hidden sm:table-cell py-2 pr-3">
                  <div className="h-5 bg-slate-100 rounded-md overflow-hidden flex" style={{ width: `${(d.total / max) * 100}%`, minWidth: d.total ? 4 : 0 }}>
                    {REPARTO_EMPRESAS.map((a) => d[a.id] > 0 && (
                      <div key={a.id} className={a.barra} style={{ width: `${(d[a.id] / d.total) * 100}%` }} title={`${a.label}: ${d[a.id]}`} />
                    ))}
                  </div>
                </td>
                <td className="py-2 px-1 sm:px-2 text-right font-bold text-slate-900 tabular-nums">{d.total}</td>
                {REPARTO_EMPRESAS.map((a) => (
                  <td key={a.id} className={`py-2 px-1 sm:px-2 text-right tabular-nums ${d[a.id] ? `${a.texto} font-semibold` : 'text-slate-400'}`}>{d[a.id]}</td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 text-slate-900 font-bold">
              <td className="pt-2 pr-3">Total</td>
              <td className="hidden sm:table-cell" />
              <td className="pt-2 px-1 sm:px-2 text-right tabular-nums">{totales.total}</td>
              {REPARTO_EMPRESAS.map((a) => <td key={a.id} className="pt-2 px-1 sm:px-2 text-right tabular-nums">{totales[a.id]}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Pulsa en una columna para ordenar. «Cerradas / ya no existen» incluye Beca conseguida, No quieren, Otra comunidad y Ya no existe.
      </p>
    </div>
  )
}

// Puntos por persona en [desde, hasta]. Lo usan el panel de admin (Actividad) y el Ranking.
// Cada empresa puntúa UNA sola vez, según su estado actual (PUNTOS_ESTADO o el baremo del centro), y
// para quien la llevaba cuando se hizo el último cambio de estado:
//  · si se reasigna, quien la llevaba conserva sus puntos hasta que el nuevo responsable le cambie el estado;
//    entonces pasan enteros al nuevo, y el anterior deja de sumarlos;
//  · un cambio de estado guardado a la vez que el cambio de responsable cuenta para quien la recibe;
//  · si no hay registro del estado actual (empresas importadas), puntúa para quien la lleva ahora.
// «Beca conseguida» vale sus puntos por cada beca registrada por un admin (0 si no hay ninguna registrada).
// Cuenta en el periodo en el que se llegó a ese estado. Si no hay registro de cuándo, solo en periodos
// que empiezan a inicio de curso o antes.
// Además, las quincenas cerradas dentro del periodo suman baremo.quincena si se cumplieron, y en los
// centros que lo tengan, los seguimientos (notas sin cambio de estado) suman baremo.seguimiento, como mucho
// una vez por empresa y semana.
function calcularPuntos({ todo, companies, users, desde, hasta, baremo = PUNTOS_DEFECTO, asistencias = [], patrocinios = [], grupos = [], ajustes = [] }) {
  const ini = new Date(desde + 'T00:00:00')
  const fin = new Date(diaMas(hasta, 1) + 'T00:00:00')
  const nombreDeUsuario = (id) => users.find((u) => u.id === id)?.nombre || '—'

  const llegada = {}
  for (const h of todo) {
    if (h.accion !== 'estado') continue
    const prev = llegada[h.empresa_id]
    if (!prev || new Date(h.creado) >= new Date(prev.creado)) llegada[h.empresa_id] = h
  }

  const resumen = {}
  const de = (id) => (resumen[id] ||= { id, nombre: nombreDeUsuario(id), contactadas: 0, cerradas: 0, becas: 0, quincenas: 0, seguimientos: 0, reuniones: 0, patrocinios: 0, grupos: 0, ajustes: 0, puntos: 0, filas: [] })

  // Cambios de estado y de responsable de cada empresa, en orden
  const idDeNombre = new Map(users.map((u) => [String(u.nombre || '').trim().toLowerCase(), u.id]))
  const estadosDe = {}, cambiosDe = {}
  const porFecha = (a, b) => new Date(a.creado) - new Date(b.creado) || (a.id || 0) - (b.id || 0)
  for (const h of todo) {
    if (h.accion === 'estado' && h.estado_nuevo) (estadosDe[h.empresa_id] ||= []).push(h)
    else if (h.accion === 'responsable' && typeof h.detalle === 'string' && h.detalle.includes(' → ')) (cambiosDe[h.empresa_id] ||= []).push(h)
  }
  for (const k in estadosDe) estadosDe[k].sort(porFecha)
  for (const k in cambiosDe) cambiosDe[k].sort(porFecha)

  const sumarEmpresa = (c, dueno, estado, cuando, nota) => {
    const pts = baremo.estados[estado] ?? 0
    if (!dueno || !pts) return
    const dentro = cuando ? new Date(cuando) >= ini && new Date(cuando) < fin : desde <= INICIO_CURSO()
    if (!dentro) return
    const r = de(dueno)
    const nBecas = estado === 'beca' ? becasRegistradas(c, cuando) : 0
    const sinRegistrar = estado === 'beca' && nBecas === 0
    const sinPuntos = nBecas > 0 && baremo.historicasSinPuntos && yaEraHistorica(c, cuando)
    const total = sinPuntos || sinRegistrar ? 0 : nBecas > 1 ? pts * nBecas : pts
    r.puntos += total
    if (CONTACTADAS.includes(estado)) r.contactadas++; else r.cerradas++
    r.becas += nBecas
    r.filas.push({ id: `e-${c.id}-${dueno}`, tipo: 'empresa', empresa_nombre: c.nombre, estado, creado: cuando, puntos: total,
      detalle: [nBecas > 1 ? `${nBecas} becas` : '', sinPuntos ? 'ya era histórica: no puntúa' : '', sinRegistrar ? 'falta que un admin registre las becas' : '', nota].filter(Boolean).join(' · ') })
  }

  for (const c of companies) {
    const cambios = cambiosDe[c.id] || []
    const estados = estadosDe[c.id] || []
    if (!cambios.length || !estados.length) {
      // Nunca ha cambiado de manos (o no hay registro de estados): el estado actual, para quien la lleva
      const l = llegada[c.id]
      sumarEmpresa(c, c.responsable, c.estado, l && l.estado_nuevo === c.estado ? l.creado : null, '')
      continue
    }
    // Último cambio de estado; si no coincide con el estado actual, no hay registro fiable de quién lo puso
    const ultimo = estados[estados.length - 1]
    if (ultimo.estado_nuevo !== c.estado) { sumarEmpresa(c, c.responsable, c.estado, null, ''); continue }
    // Quién la llevaba en ese momento: quien sale a la izquierda del primer cambio de responsable POSTERIOR
    // (uno a la vez que el cambio de estado no cuenta: ese estado ya es de quien la recibe)
    const sig = cambios.find((h) => new Date(h.creado) > new Date(ultimo.creado))
    let dueno = c.responsable || null, nota = ''
    if (sig) {
      const nombre = sig.detalle.split(' → ')[0].trim().toLowerCase()
      dueno = sig.de_id !== undefined ? sig.de_id : nombre === 'sin asignar' ? null : (idDeNombre.get(nombre) || null)
      nota = `la llevó hasta el ${fechaCorta(isoDia(new Date(sig.creado)))}`
    }
    sumarEmpresa(c, dueno, c.estado, ultimo.creado, nota)
  }

  // Si el centro ha puesto la quincena a 0, no hay bonus de quincena
  for (const [uid, qs] of Object.entries(baremo.quincena ? evaluarQuincenas(todo, companies, hasta, users) : {})) {
    for (const q of qs) {
      const ultimo = diaMas(q.fin, -1)
      if (q.enCurso || ultimo < desde || ultimo > hasta) continue
      const r = de(uid)
      if (q.cumple) { r.quincenas++; r.puntos += baremo.quincena }
      r.filas.push({
        id: `q-${uid}-${q.ini}`, tipo: 'quincena', creado: q.fin + 'T00:00:00', puntos: q.cumple ? baremo.quincena : 0,
        empresa_nombre: `Quincena ${fechaCorta(q.ini)} – ${fechaCorta(ultimo)}`,
        detalle: q.cumple ? `${q.hechas}/${q.total} empresas seguidas` : `${q.hechas}/${q.total} · faltó: ${q.faltan.map((c) => c.nombre).filter(Boolean).join(', ')}`,
      })
    }
  }

  // Seguimientos: nota sin cambio de estado. Cuentan para quien llevaba la empresa en ese momento, la escriba
  // quien la escriba (un admin, un compañero…). Si la empresa cambia de manos, el anterior conserva los suyos
  // y el nuevo empieza desde 0 en esa empresa.
  if (baremo.seguimiento > 0) {
    const duenoEn = duenoEnFecha(todo, users)
    const empresa = new Map(companies.map((c) => [c.id, c]))   // las empresas borradas no cuentan
    const conEstado = new Set(todo.filter((h) => h.accion === 'estado').map(claveSeg))
    const yaContadas = new Set()
    const desdeSeg = PUNTOS_SEGUIMIENTO.desde ? new Date(PUNTOS_SEGUIMIENTO.desde + 'T00:00:00') : null
    const notas = todo.filter((h) => h.accion === 'nota' && h.usuario_id && empresa.has(h.empresa_id) && !conEstado.has(claveSeg(h)))
      .sort((a, b) => new Date(a.creado) - new Date(b.creado) || (a.id || 0) - (b.id || 0))
    for (const h of notas) {
      const momento = new Date(h.creado)
      if (desdeSeg && momento < desdeSeg) continue
      const c = empresa.get(h.empresa_id)
      const dueno = duenoEn(c, momento)
      if (!dueno) continue
      if (momento < ini || momento >= fin) continue
      // Como mucho 1 por empresa y semana: la primera nota de la semana cuenta, las demás no
      const semana = `${h.empresa_id}|${dueno}|${isoDia(lunesDe(momento))}`
      if (yaContadas.has(semana)) continue
      yaContadas.add(semana)
      const r = de(dueno)
      r.seguimientos++
      // Cada 3 contactos semanales (el 3º, el 6º…) suman los puntos; los demás cuentan pero no suman todavía
      const pts = r.seguimientos % SEGUIMIENTOS_POR_PUNTO === 0 ? baremo.seguimiento : 0
      r.puntos += pts
      const texto = typeof h.detalle === 'string' ? h.detalle.replace(/\s+/g, ' ').trim() : ''
      const deOtro = h.usuario_id !== dueno ? `apuntado por ${users.find((u) => u.id === h.usuario_id)?.nombre || h.usuario_nombre || 'otra persona'}` : ''
      r.filas.push({ id: `s-${h.id ?? claveSeg(h)}`, tipo: 'seguimiento', empresa_nombre: c.nombre, creado: h.creado, puntos: pts,
        detalle: [deOtro, texto.length > 60 ? texto.slice(0, 60) + '…' : texto].filter(Boolean).join(' · ') })
    }
  }

  // Reuniones: cuentan el día de la reunión
  for (const a of asistencias) {
    if (a.fecha < desde || a.fecha > hasta) continue
    const r = de(a.usuario_id)
    r.reuniones++
    r.puntos += a.puntos || 0
    r.filas.push({ id: `r-${a.reunion_id}-${a.usuario_id}`, tipo: 'reunion', empresa_nombre: a.titulo, creado: a.fecha + 'T12:00:00', puntos: a.puntos || 0 })
  }

  // Patrocinios firmados: cuentan el día de la firma, para quien lo ha conseguido
  for (const p of patrocinios) {
    if (!p.usuario_id || !p.fecha || p.fecha < desde || p.fecha > hasta) continue
    const r = de(p.usuario_id)
    r.patrocinios++
    r.puntos += baremo.patrocinio
    r.filas.push({ id: `p-${p.id}`, tipo: 'patrocinio', empresa_nombre: p.nombre, creado: p.fecha + 'T12:00:00', puntos: baremo.patrocinio })
  }

  // Rúbrica de Grupos de Trabajo: cuenta el día en que el admin la valora
  for (const g of grupos) {
    if (!g.puntos || !g.valorado || g.valorado < desde || g.valorado > hasta) continue
    const r = de(g.usuario_id)
    r.grupos += g.puntos
    r.puntos += g.puntos
    r.filas.push({ id: `g-${g.id}`, tipo: 'grupo', empresa_nombre: `Grupo de ${grupoTrabajo(g.grupo).label}`, creado: g.valorado + 'T12:00:00', puntos: g.puntos, detalle: `rúbrica, sobre ${RUBRICA_MAX}` })
  }

  // Ajustes a mano de un admin (puntos que faltaban, correcciones): cuentan en su fecha
  for (const a of ajustes) {
    if (!a.usuario_id || !a.puntos || !a.fecha || a.fecha < desde || a.fecha > hasta) continue
    const r = de(a.usuario_id)
    r.ajustes += a.puntos
    r.puntos += a.puntos
    r.filas.push({ id: `a-${a.id}`, tipo: 'ajuste', empresa_nombre: a.motivo, creado: a.fecha + 'T12:00:00', puntos: a.puntos,
      detalle: a.creado_por_nombre ? `añadido por ${a.creado_por_nombre}` : '' })
  }

  users.forEach((u) => de(u.id))
  for (const r of Object.values(resumen)) r.filas.sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0))
  // Solo la gente que se ha pasado en «users» (la del centro): cada centro tiene sus propios puntos
  const ids = new Set(users.map((u) => u.id))
  const lista = Object.values(resumen).filter((r) => ids.has(r.id)).sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre))
  return { lista }
}

// ---------- Actividad y puntos del equipo (a partir del historial) ----------
function Actividad({ users, companies, baremo = PUNTOS_DEFECTO, centro }) {
  const [desde, setDesde] = useState(INICIO_CURSO())
  const [hasta, setHasta] = useState(HOY())
  const [todo, setTodo] = useState(null) // historial completo hasta «hasta» (hace falta el anterior para las quincenas)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [abierto, setAbierto] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [limpiando, setLimpiando] = useState(false)
  const [asistencias, setAsistencias] = useState([])
  useEffect(() => { traerAsistencias(centro).then(setAsistencias) }, [centro, recarga])
  const [patrocinios, setPatrocinios] = useState([])
  useEffect(() => { traerPatrocinios(centro).then(setPatrocinios) }, [centro, recarga])
  const [grupos, setGrupos] = useState([])
  useEffect(() => { traerGrupos(centro).then(setGrupos) }, [centro, recarga])
  const [ajustes, setAjustes] = useState(null) // null = falta la migración de ajustes
  useEffect(() => { traerAjustes(centro).then(setAjustes) }, [centro, recarga])

  useEffect(() => {
    setTodo(null); setErr('')
    Promise.all([traerTodo(() => supabase
      .from('historial')
      .select('id, empresa_id, usuario_id, usuario_nombre, empresa_nombre, accion, detalle, estado_anterior, estado_nuevo, creado')
      .lte('creado', hasta + 'T23:59:59')
      .order('creado', { ascending: false })
      .order('id', { ascending: false })), traerIdsResponsable()])
      .then(([hist, ids]) => setTodo(conIds(hist, ids)))
      .catch((e) => { setErr(e.message); setTodo([]) })
  }, [hasta, recarga])

  // Movimientos del historial cuya empresa ya no existe (se borró desde el CRM).
  // Ya no suman puntos (se filtran en «filas»), pero siguen guardados hasta que se limpian con el botón.
  const idsVivos = new Set(companies.map((c) => c.id))
  const huerfanasVistas = companies.length ? (todo || []).filter((h) => !idsVivos.has(h.empresa_id)) : []
  const nEmpresasBorradas = new Set(huerfanasVistas.map((h) => h.empresa_id ?? h.empresa_nombre)).size

  const limpiarBorradas = async () => {
    setErr(''); setInfo(''); setLimpiando(true)
    try {
      // Se vuelve a pedir todo a la base de datos (no lo que hay en pantalla) para no borrar
      // por error el historial de una empresa que alguien acaba de crear en otra pestaña.
      const emps = await traerTodo(() => supabase.from('empresas').select('id').order('id'))
      if (emps.length === 0) throw new Error('No se han podido cargar las empresas. No se ha borrado nada.')
      const vivas = new Set(emps.map((e) => e.id))
      const hist = await traerTodo(() => supabase.from('historial').select('id, empresa_id, empresa_nombre').order('id'))
      const huerfanas = hist.filter((h) => !vivas.has(h.empresa_id))
      if (huerfanas.length === 0) { setInfo('No hay movimientos de empresas borradas. Las cuentas ya están limpias.'); return }

      const nombres = [...new Set(huerfanas.map((h) => h.empresa_nombre || '(sin nombre)'))]
      const ok = confirm(
        `Se van a quitar ${huerfanas.length} movimientos del historial de ${nombres.length} empresa${nombres.length !== 1 ? 's' : ''} que ya no existe${nombres.length !== 1 ? 'n' : ''}:\n\n` +
        nombres.slice(0, 15).join('\n') + (nombres.length > 15 ? `\n… y ${nombres.length - 15} más` : '') +
        '\n\nLos puntos y las cuentas se recalcularán sin ellos. No se puede deshacer. ¿Seguir?'
      )
      if (!ok) return

      const ids = huerfanas.map((h) => h.id)
      let borradas = 0
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase.from('historial').delete().in('id', ids.slice(i, i + 100)).select('id')
        if (error) throw error
        borradas += (data || []).length
      }
      if (borradas < ids.length) {
        throw new Error(`Solo se han podido quitar ${borradas} de ${ids.length} movimientos: falta el permiso de borrado del historial en Supabase (ejecuta el SQL de la política para admins).`)
      }
      setInfo(`Hecho: quitados ${borradas} movimientos de ${nombres.length} empresa${nombres.length !== 1 ? 's' : ''} borrada${nombres.length !== 1 ? 's' : ''}.`)
    } catch (e) {
      setErr(e.message)
    } finally {
      setLimpiando(false)
      setRecarga((r) => r + 1)
    }
  }

  const { lista } = calcularPuntos({ todo: todo || [], companies, users, desde, hasta, baremo, asistencias, patrocinios, grupos, ajustes: ajustes || [] })
  // Si el centro tiene la quincena a 0, la función está desactivada: ni columna ni exportación
  const conQuincena = baremo.quincena > 0
  const conSeg = baremo.seguimiento > 0
  // Columnas opcionales: 4 = quincenas, 5 = seguimientos
  const sinQ = (fila) => fila.filter((_, i) => (i !== 4 || conQuincena) && (i !== 5 || conSeg))
  const nCols = 9 + (conQuincena ? 1 : 0) + (conSeg ? 1 : 0)

  const exportar = () => {
    const cab = sinQ(['Persona', 'Empresas contactadas', 'Empresas cerradas', 'Becas', 'Quincenas cumplidas', 'Seguimientos', 'Reuniones', 'Patrocinios', 'Puntos grupos de trabajo', 'Ajustes a mano', 'Puntos'])
    const csv = [cab, ...lista.map((d) => sinQ([d.nombre, d.contactadas, d.cerradas, d.becas, d.quincenas, d.seguimientos, d.reuniones, d.patrocinios, d.grupos, d.ajustes, d.puntos]))]
      .map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';'))
      .join('\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `puntos-${desde}_${hasta}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const atajo = (label, d) => (
    <button
      key={label}
      onClick={() => { setDesde(d); setHasta(HOY()) }}
      className={`px-2.5 py-1 rounded-lg border text-xs ${desde === d && hasta === HOY() ? 'border-[#0e2d4d] bg-[#0e2d4d] text-white font-medium' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}
    >
      {label}
    </button>
  )

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-4 sm:p-6">
      <div className="flex items-baseline justify-between mb-4 gap-3 flex-wrap">
        <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
          <Trophy className="w-4 h-4 text-[#5d6d86]" />Puntos del equipo
        </h3>
        <div className="flex items-center gap-2">
          <button
            onClick={limpiarBorradas}
            disabled={limpiando}
            title="Quita del historial (y de los puntos) todo lo relacionado con empresas que se han eliminado del CRM"
            className={`px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50 ${
              nEmpresasBorradas
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-slate-300 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            {limpiando ? 'Limpiando…' : `Quitar empresas borradas${nEmpresasBorradas ? ` · ${nEmpresasBorradas}` : ''}`}
          </button>
          <button onClick={exportar} className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1">
            <Download className="w-3.5 h-3.5" />CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm bg-white" />
        <span className="text-[#5d6d86] text-sm">a</span>
        <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm bg-white" />
        <span className="w-px h-5 bg-slate-200 mx-1" />
        {atajo('Curso', INICIO_CURSO())}
        {atajo('30 días', sumarDias(-29))}
        {atajo('7 días', sumarDias(-6))}
      </div>

      {err && <p className="text-sm text-rose-600 mb-3">{err}</p>}
      {info && <p className="text-sm text-emerald-700 mb-3">{info}</p>}
      {nEmpresasBorradas > 0 && !limpiando && (
        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mb-3 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#5d6d86]" />
          No se cuentan {huerfanasVistas.length} movimientos de {nEmpresasBorradas} empresa{nEmpresasBorradas !== 1 ? 's' : ''} eliminada{nEmpresasBorradas !== 1 ? 's' : ''}.
          Siguen guardados en el historial; pulsa «Quitar empresas borradas» para borrarlos del todo.
        </p>
      )}
      {todo === null ? (
        <p className="text-sm text-[#5d6d86]">Cargando…</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm [&_th]:px-1 [&_td]:px-1 sm:[&_th]:px-1.5 sm:[&_td]:px-1.5 [&_th]:whitespace-nowrap">
            <thead>
              <tr className="text-xs text-[#5d6d86] uppercase tracking-wide text-right">
                <th className="text-left font-medium pb-2">Persona</th>
                <th className="font-medium pb-2" title="Empresas contactadas: no lo cogen, sin teléfono activo, mail enviado o muy interesados">Contact.</th>
                <th className="font-medium pb-2" title="Empresas cerradas: más adelante, otra comunidad, ya no existe, no quieren o beca">Cerradas</th>
                <th className="hidden sm:table-cell font-medium pb-2">Becas</th>
                {conQuincena && <th className="hidden sm:table-cell font-medium pb-2" title="Quincenas de seguimiento cumplidas">Quinc.</th>}
                {conSeg && <th className="hidden sm:table-cell font-medium pb-2" title="Seguimientos: contactos sin cambio de estado en las empresas que lleva (los apunte quien los apunte), como mucho 1 por empresa y semana. Cada 3 suman 1 punto">Seguim.</th>}
                <th className="hidden sm:table-cell font-medium pb-2" title="Reuniones a las que ha ido">Reun.</th>
                <th className="hidden sm:table-cell font-medium pb-2" title="Patrocinios firmados que ha conseguido">Patr.</th>
                <th className="hidden sm:table-cell font-medium pb-2" title="Puntos de la rúbrica de Grupos de Trabajo">Grupos</th>
                <th className="hidden sm:table-cell font-medium pb-2" title="Puntos añadidos o quitados a mano por un admin">A mano</th>
                <th className="font-medium pb-2 pl-3">Puntos</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((d) => (
                <Fragment key={d.id}>
                  <tr
                    onClick={() => setAbierto(abierto === d.id ? '' : d.id)}
                    className="border-t border-slate-100 text-right tabular-nums cursor-pointer hover:bg-slate-50"
                  >
                    <td className="text-left py-2 text-slate-700 flex items-center gap-1">
                      <ChevronRight className={`w-3.5 h-3.5 text-slate-400 transition-transform ${abierto === d.id ? 'rotate-90' : ''}`} />
                      {d.nombre}
                    </td>
                    <td className="text-slate-500">{d.contactadas}</td>
                    <td className="text-slate-500">{d.cerradas}</td>
                    <td className={`hidden sm:table-cell ${d.becas ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>{d.becas}</td>
                    {conQuincena && <td className={`hidden sm:table-cell ${d.quincenas ? 'text-indigo-700 font-semibold' : 'text-slate-400'}`}>{d.quincenas}</td>}
                    {conSeg && <td className={`hidden sm:table-cell ${d.seguimientos ? 'text-sky-700 font-semibold' : 'text-slate-400'}`}>{d.seguimientos}</td>}
                    <td className={`hidden sm:table-cell ${d.reuniones ? 'text-teal-700 font-semibold' : 'text-slate-400'}`}>{d.reuniones}</td>
                    <td className={`hidden sm:table-cell ${d.patrocinios ? 'text-amber-700 font-semibold' : 'text-slate-400'}`}>{d.patrocinios}</td>
                    <td className={`hidden sm:table-cell ${d.grupos ? 'text-violet-700 font-semibold' : 'text-slate-400'}`}>{d.grupos}</td>
                    <td className={`hidden sm:table-cell ${d.ajustes ? (d.ajustes < 0 ? 'text-rose-600 font-semibold' : 'text-rose-700 font-semibold') : 'text-slate-400'}`}>{d.ajustes > 0 ? `+${d.ajustes}` : d.ajustes}</td>
                    <td className="font-bold text-slate-900 pl-3">{d.puntos}</td>
                  </tr>
                  {abierto === d.id && (
                    <tr>
                      <td colSpan={nCols} className="bg-slate-50 px-3 py-3">
                        {d.filas.length === 0 ? (
                          <p className="text-xs text-[#5d6d86]">Sin puntos en este periodo.</p>
                        ) : (
                          <ol className="space-y-1.5 max-h-72 overflow-y-auto">
                            {d.filas.map((h) => (
                              <li key={h.id} className="flex items-center gap-2 text-xs">
                                {h.tipo === 'empresa'
                                  ? <Badge estadoId={h.estado} />
                                  : h.tipo === 'reunion'
                                    ? <span className="shrink-0 px-1.5 py-0.5 rounded border font-medium bg-teal-50 text-teal-700 border-teal-200">Reunión</span>
                                  : h.tipo === 'patrocinio'
                                    ? <span className="shrink-0 px-1.5 py-0.5 rounded border font-medium bg-amber-50 text-amber-800 border-amber-300">Patrocinio</span>
                                  : h.tipo === 'grupo'
                                    ? <span className="shrink-0 px-1.5 py-0.5 rounded border font-medium bg-violet-50 text-violet-700 border-violet-200">Grupo</span>
                                  : h.tipo === 'ajuste'
                                    ? <span className="shrink-0 px-1.5 py-0.5 rounded border font-medium bg-rose-50 text-rose-700 border-rose-200">A mano</span>
                                  : h.tipo === 'seguimiento'
                                    ? <span className="shrink-0 px-1.5 py-0.5 rounded border font-medium bg-sky-50 text-sky-700 border-sky-200">Seguimiento</span>
                                    : <span className={`shrink-0 px-1.5 py-0.5 rounded border font-medium ${accionDe('quincena').color}`}>Quincena</span>}
                                <span className="flex-1 min-w-0 text-slate-600 truncate">
                                  <strong className="text-slate-800">{h.empresa_nombre}</strong>{h.detalle ? ` · ${h.detalle}` : ''}
                                </span>
                                <span className="shrink-0 text-[#5d6d86]">{h.creado ? fecha(h.creado) : 'sin fecha'}</span>
                                <span className={`shrink-0 w-8 text-right tabular-nums ${h.puntos ? (h.puntos < 0 ? 'text-rose-600 font-semibold' : 'text-slate-700 font-semibold') : 'text-slate-400'}`}>
                                  {h.puntos < 0 ? h.puntos : `+${h.puntos}`}
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-[#5d6d86] mt-4 leading-relaxed">
        Baremo de este centro (cada empresa una sola vez, según su estado actual, para quien la llevaba cuando se hizo el último cambio de estado): {textoBaremo(baremo)}.
        {' '}Si se reasigna, el anterior conserva los puntos hasta que el nuevo responsable le cambie el estado. Cada beca cuenta cuando un admin la registra.
        {baremo.historicasSinPuntos && <> Las becas de empresas que ya eran históricas no puntúan.</>}
        Si una empresa vuelve a un estado anterior, sus puntos bajan. Las altas no puntúan.
        {baremo.seguimiento > 0
          ? <> Cada seguimiento (nota sin cambiar el estado) cuenta como mucho una vez por empresa y semana (de lunes a domingo) para quien llevaba
            la empresa en ese momento, lo apunte quien lo apunte; si cambia de manos, el anterior conserva los suyos y el nuevo empieza de 0; cada {SEGUIMIENTOS_POR_PUNTO} seguimientos suman +{baremo.seguimiento}{PUNTOS_SEGUIMIENTO.desde ? `, desde el ${fechaCorta(PUNTOS_SEGUIMIENTO.desde)}` : ''}.</>
          : <> Las notas sin cambio de estado no puntúan.</>}
        {baremo.quincena > 0
          ? <> Aparte, quincena de seguimiento cumplida +{baremo.quincena} (cada {QUINCENA.dias} días desde el {fechaCorta(QUINCENA.inicio)}:
            haber escrito una nota o cambiado el estado de todas tus empresas en seguimiento; se suma al cerrar la quincena).</>
          : <> Este centro no da puntos por la quincena de seguimiento.</>}
        {' '}Cada reunión a la que se va suma sus puntos (por defecto {baremo.reunion}), el día de la reunión.
        {' '}Cada patrocinio firmado suma +{baremo.patrocinio} a quien lo consigue, el día de la firma.
        {' '}La rúbrica de Grupos de Trabajo (hasta {RUBRICA_MAX}) cuenta el día en que se valora, en Comité → Grupos de trabajo.
        {' '}Se cambia en «Sistema de puntos», más abajo. Haz clic en una persona para ver el desglose.
        {' '}Las quincenas se miran con la persona que llevaba cada empresa al empezar la quincena: si una empresa
        cambia de manos, no cuenta en las quincenas anteriores de quien la recibe.
      </p>

      <AjustesPuntos users={users} centro={centro} ajustes={ajustes} onCambio={() => setRecarga((r) => r + 1)} />
    </div>
  )
}

// ---------- Ajustes de puntos a mano (solo admins, dentro de «Puntos del equipo») ----------
// Para añadir puntos que faltan (o quitar los que sobran) con un motivo. Cuentan en su fecha, en el
// panel y en el Ranking, y salen en el desglose de la persona como «A mano».
function AjustesPuntos({ users, centro, ajustes, onCambio }) {
  const [f, setF] = useState({ usuario_id: '', puntos: 10, fecha: HOY(), motivo: '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [verTodos, setVerTodos] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const nombre = (id) => users.find((u) => u.id === id)?.nombre || '(ya no está en el CRM)'

  if (ajustes === null) {
    return (
      <div className="mt-5 pt-4 border-t border-slate-100">
        <h4 className="text-sm font-semibold text-slate-800 mb-1">Puntos a mano</h4>
        <p className="text-xs text-slate-500">Para poder añadir o quitar puntos a mano, ejecuta <code>migracion_ajustes_puntos.sql</code> en el SQL Editor de Supabase.</p>
      </div>
    )
  }

  const pts = Number(f.puntos)
  const valido = f.usuario_id && Number.isInteger(pts) && pts !== 0 && Math.abs(pts) <= 1000 && f.fecha && f.motivo.trim()
  const anadir = async () => {
    if (!valido) return
    setBusy(true); setMsg('')
    const { error } = await supabase.from('ajustes_puntos').insert({
      centro, usuario_id: f.usuario_id, puntos: pts, fecha: f.fecha, motivo: f.motivo.trim().slice(0, 300),
    })
    setBusy(false)
    if (error) { setMsg(`No se ha podido guardar: ${error.message}`); return }
    setMsg(`${pts > 0 ? '+' : ''}${pts} para ${nombre(f.usuario_id)} ✓`)
    setF((x) => ({ ...x, motivo: '' }))
    onCambio()
  }
  const borrar = async (a) => {
    if (!confirm(`¿Quitar el ajuste de ${a.puntos > 0 ? '+' : ''}${a.puntos} a ${nombre(a.usuario_id)} («${a.motivo}»)?`)) return
    setBusy(true); setMsg('')
    const { error } = await supabase.from('ajustes_puntos').delete().eq('id', a.id)
    setBusy(false)
    if (error) { setMsg(`No se ha podido quitar: ${error.message}`); return }
    onCambio()
  }
  const lista = verTodos ? ajustes : ajustes.slice(0, 8)
  const campo = 'px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm bg-white'

  return (
    <div className="mt-5 pt-4 border-t border-slate-100">
      <h4 className="text-sm font-semibold text-slate-800 mb-1">Puntos a mano</h4>
      <p className="text-xs text-slate-500 mb-3">
        Para sumar puntos que faltan o quitar los que sobran. Cuentan el día que pongas, aquí y en el Ranking. Usa un número negativo para quitar.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={f.usuario_id} onChange={set('usuario_id')} className={campo}>
          <option value="">Persona…</option>
          <OpcionesPersonas users={users} />
        </select>
        <input type="number" step="1" value={f.puntos} onChange={set('puntos')} className={`${campo} w-20 text-right`} title="Puntos (negativo para quitar)" />
        <input type="date" value={f.fecha} onChange={set('fecha')} className={campo} />
        <input value={f.motivo} onChange={set('motivo')} maxLength={300} placeholder="Motivo (p. ej. quincena 26/10–08/11 no contada)"
          onKeyDown={(e) => { if (e.key === 'Enter') anadir() }}
          className={`${campo} flex-1 min-w-[14rem]`} />
        <button onClick={anadir} disabled={busy || !valido}
          className="px-3 py-1.5 rounded-lg bg-[#0e2d4d] text-white text-sm font-medium inline-flex items-center gap-1 disabled:opacity-40">
          <Plus className="w-3.5 h-3.5" />{pts < 0 ? 'Quitar' : 'Añadir'}
        </button>
      </div>
      {msg && <p className={`text-xs mt-2 ${msg.startsWith('No ') ? 'text-rose-600' : 'text-emerald-700'}`}>{msg}</p>}
      {ajustes.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-xs">
          {lista.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-1.5">
              <span className={`w-10 text-right font-semibold tabular-nums ${a.puntos < 0 ? 'text-rose-600' : 'text-slate-800'}`}>{a.puntos > 0 ? `+${a.puntos}` : a.puntos}</span>
              <span className="w-32 truncate text-slate-700">{nombre(a.usuario_id)}</span>
              <span className="flex-1 min-w-0 truncate text-slate-600">{a.motivo}</span>
              <span className="shrink-0 text-[#5d6d86]">{fechaCorta(a.fecha)}{a.creado_por_nombre ? ` · ${a.creado_por_nombre}` : ''}</span>
              <button onClick={() => borrar(a)} disabled={busy} title="Quitar este ajuste" className="shrink-0 p-1 rounded text-[#5d6d86] hover:text-rose-600 hover:bg-rose-50">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {ajustes.length > 8 && (
        <button onClick={() => setVerTodos((v) => !v)} className="mt-1 text-xs text-blue-700 hover:underline">
          {verTodos ? 'Ver menos' : `Ver los ${ajustes.length} ajustes`}
        </button>
      )}
    </div>
  )
}
// ---------- Ranking (visible para todo el equipo) ----------
const INICIO_MES = () => { const d = new Date(); return isoDia(new Date(d.getFullYear(), d.getMonth(), 1)) }
function Ranking({ users, me, centroNombre, baremo = PUNTOS_DEFECTO, centro }) {
  const [periodo, setPeriodo] = useState('mes')
  const [datos, setDatos] = useState(null)
  const [err, setErr] = useState('')
  const hasta = HOY()
  const desde = periodo === 'mes' ? INICIO_MES() : periodo === '7' ? sumarDias(-6) : INICIO_CURSO()

  const [asistencias, setAsistencias] = useState([])
  useEffect(() => { traerAsistencias(centro).then(setAsistencias) }, [centro])
  const [patrocinios, setPatrocinios] = useState([])
  useEffect(() => { traerPatrocinios(centro).then(setPatrocinios) }, [centro])
  const [grupos, setGrupos] = useState([])
  useEffect(() => { traerGrupos(centro).then(setGrupos) }, [centro])
  const [ajustes, setAjustes] = useState([])
  useEffect(() => { traerAjustes(centro).then((a) => setAjustes(a || [])) }, [centro])
  const [cambiosResp, setCambiosResp] = useState([])
  useEffect(() => { traerCambiosResponsable().then(setCambiosResp) }, [hasta])

  useEffect(() => {
    setDatos(null); setErr('')
    Promise.all([
      supabase.rpc('ranking_datos', { p_hasta: hasta }),
      // Nº de becas por empresa (si aún no se ha ejecutado migracion_varias_becas.sql, cada beca cuenta 1)
      // Devuelve una sola lista ya completa: no se puede ordenar ni pedir por páginas (daba error y las becas valían 0)
      supabase.rpc('crm_becas_empresas').then((r) => r, () => ({ data: null })),
    ]).then(([{ data, error }, { data: pracs }]) => {
      if (error) { setErr('No se ha podido cargar el ranking. ¿Se ha ejecutado migracion_ranking.sql en Supabase?'); setDatos({ hist: [], empresas: [] }); return }
      const d = data || { hist: [], empresas: [] }
      const porEmpresa = {}
      for (const p of (Array.isArray(pracs) ? pracs : [])) (porEmpresa[p.empresa_id] ||= []).push(p)
      setDatos({ ...d, empresas: (d.empresas || []).map((c) => ({ ...c, practicas: porEmpresa[c.id] || c.practicas || [] })) })
    })
  }, [hasta])

  const lista = datos
    ? calcularPuntos({ todo: [...(datos.hist || []), ...cambiosResp], companies: datos.empresas || [], users, desde, hasta, baremo, asistencias, patrocinios, grupos, ajustes })
      .lista.filter((d) => users.some((u) => u.id === d.id))
    : []
  // Misma puntuación = mismo puesto
  const puesto = (i) => (i > 0 && lista[i - 1].puntos === lista[i].puntos ? puesto(i - 1) : i + 1)
  const max = Math.max(1, ...lista.map((d) => d.puntos))
  const yo = lista.findIndex((d) => d.id === me.id)
  const medalla = ['bg-amber-400 text-amber-950', 'bg-slate-300 text-slate-800', 'bg-orange-300 text-orange-950']

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-lg font-bold flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-300" />Ranking {centroNombre ? `· ${centroNombre}` : 'del equipo'}</h2>
          <div className="flex gap-1 bg-white/10 rounded-full p-1">
            {[['mes', 'Este mes'], ['curso', 'Curso'], ['7', '7 días']].map(([id, label]) => (
              <button key={id} onClick={() => setPeriodo(id)}
                className={`px-3 py-1 rounded-full text-sm transition-colors ${periodo === id ? 'bg-white text-[#0e2d4d] font-bold' : 'text-white/80 hover:bg-white/[0.08]'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {datos && yo >= 0 && (
          <p className="mt-3 text-sm text-white/80">
            Vas <strong className="text-white">{puesto(yo)}º</strong> de {lista.length} con <strong className="text-white">{lista[yo].puntos} punto{lista[yo].puntos !== 1 ? 's' : ''}</strong>
            {yo > 0 && lista[yo - 1].puntos > lista[yo].puntos && <> · te faltan {lista[yo - 1].puntos - lista[yo].puntos} para subir un puesto</>}
          </p>
        )}
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden divide-y divide-slate-100">
        {datos === null ? (
          <p className="p-6 text-sm text-[#5d6d86]">Cargando…</p>
        ) : lista.map((d, i) => {
          const p = puesto(i)
          const mio = d.id === me.id
          return (
            <div key={d.id} className={`flex items-center gap-3 px-5 py-3 ${mio ? 'bg-blue-50/60' : ''}`}>
              <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${p <= 3 && d.puntos > 0 ? medalla[p - 1] : 'bg-slate-100 text-slate-500'}`}>{p}</span>
              <div className="flex-1 min-w-0">
                <p className={`text-sm truncate ${mio ? 'font-bold text-[#0e2d4d]' : 'font-medium text-slate-800'}`}>{d.nombre}{mio && ' (tú)'}</p>
                <div className="h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                  <div className="h-full bg-[#0e2d4d] rounded-full" style={{ width: `${(d.puntos / max) * 100}%` }} />
                </div>
              </div>
              {d.becas > 0 && <span className="hidden sm:inline text-xs text-emerald-700 font-medium shrink-0">{d.becas} beca{d.becas !== 1 ? 's' : ''}</span>}
              <span className="w-12 text-right text-sm font-bold text-slate-900 tabular-nums shrink-0">{d.puntos}</span>
            </div>
          )
        })}
      </div>
      <p className="text-xs text-slate-500 px-1">
        Cada empresa puntúa una sola vez, según su estado actual, para quien hizo el último cambio de estado mientras la llevaba: {textoBaremo(baremo)}.
        {' '}Cada beca cuenta cuando un admin la registra.
        {baremo.historicasSinPuntos && <> Las becas de empresas que ya eran históricas no puntúan.</>}
        {baremo.quincena > 0 && <> Quincena de seguimiento cumplida: +{baremo.quincena}.</>}
        {baremo.seguimiento > 0 && <> Seguimientos (nota sin cambiar el estado en las empresas que llevas, la escriba quien la escriba; como mucho 1 por empresa y semana): +{baremo.seguimiento} cada {SEGUIMIENTOS_POR_PUNTO}.</>}
        {' '}Cada reunión a la que vas suma sus puntos (normalmente +{baremo.reunion}).
        {' '}Patrocinio firmado: +{baremo.patrocinio}. Grupos de trabajo: hasta {RUBRICA_MAX} por la rúbrica.
      </p>
    </div>
  )
}

// ---------- Ranking del club (puntos totales puestos a mano) ----------
// Aparte del ranking que calcula el CRM: los admins copian aquí los puntos totales del club (tabla
// ranking_club, migracion_ranking_club.sql). Cada fila es una persona; puede estar enlazada a su
// cuenta del CRM (para marcar «tú») o ser solo un nombre. De momento solo se enseña en estos centros:
const CENTROS_RANKING_CLUB = ['TLMA']

function PestanaRanking(props) {
  const conClub = CENTROS_RANKING_CLUB.includes(props.centro)
  // En los centros con ranking del club, ese es el oficial y es el que se abre primero
  const [vista, setVista] = useState(conClub ? 'club' : 'crm')
  return (
    <div className="space-y-4">
      {conClub && (
        <div className="max-w-5xl mx-auto flex justify-center">
          <div className="inline-flex gap-1 bg-white border border-slate-200 rounded-full p-1 shadow-sm">
            {[['club', 'Ranking oficial del club'], ['crm', 'Cálculo del CRM']].map(([id, label]) => (
              <button key={id} onClick={() => setVista(id)}
                className={`px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors ${vista === id ? 'bg-[#0e2d4d] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {conClub && vista === 'crm' && (
        <p className="max-w-5xl mx-auto text-xs text-slate-500 px-1">Cálculo automático del CRM, orientativo. El ranking oficial es el del club.</p>
      )}
      {conClub && vista === 'club' ? <RankingClub {...props} /> : <Ranking {...props} />}
    </div>
  )
}

function RankingClub({ users, me, centroNombre, centro }) {
  const [filas, setFilas] = useState(null)       // lo guardado
  const [edit, setEdit] = useState(null)         // borrador mientras un admin edita
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [recarga, setRecarga] = useState(0)
  const puedeEditar = me.rol === 'superadmin' || (me.rol === 'admin' && (me.centro || 'TLMA') === centro)

  useEffect(() => {
    setFilas(null); setErr('')
    supabase.from('ranking_club').select('*').eq('centro', centro).then(({ data, error }) => {
      if (error) {
        setErr(faltaTabla(error.message) ? 'Falta ejecutar migracion_ranking_club.sql en Supabase.' : error.message)
        setFilas([]); return
      }
      setFilas(data || [])
    })
  }, [centro, recarga])

  const ordenar = (l) => [...l].sort((a, b) => (b.puntos || 0) - (a.puntos || 0) || a.nombre.localeCompare(b.nombre, 'es'))
  const lista = ordenar(filas || [])
  const puesto = (i) => (i > 0 && lista[i - 1].puntos === lista[i].puntos ? puesto(i - 1) : i + 1)
  const max = Math.max(1, ...lista.map((d) => d.puntos || 0))
  const yo = lista.findIndex((d) => d.usuario_id === me.id)
  const medalla = ['bg-amber-400 text-amber-950', 'bg-slate-300 text-slate-800', 'bg-orange-300 text-orange-950']
  const ultima = lista.reduce((u, d) => (!u || d.actualizado > u.actualizado ? d : u), null)

  // ---- Edición (solo admins) ----
  const empezar = () => setEdit(ordenar(filas || []).map((d) => ({ ...d, puntos: String(d.puntos ?? 0) })))
  const setFila = (k, campo, valor) => setEdit((l) => l.map((d) => (d._k ?? d.id) === k ? { ...d, [campo]: valor } : d))
  const quitar = (k) => setEdit((l) => l.filter((d) => (d._k ?? d.id) !== k))
  const nueva = (u) => ({ _k: `n${Math.random().toString(36).slice(2)}`, nombre: u?.nombre || '', usuario_id: u?.id || null, puntos: '0' })
  const sinFila = users.filter((u) => !(edit || []).some((d) => d.usuario_id === u.id))
  const anadirPersona = (id) => {
    if (id === '__otra') setEdit((l) => [...l, nueva()])
    else if (id) setEdit((l) => [...l, nueva(users.find((u) => u.id === id))])
  }
  const errorEdit = !edit ? '' : edit.some((d) => !d.nombre.trim()) ? 'Hay alguna fila sin nombre.'
    : edit.some((d) => !/^-?\d+$/.test(String(d.puntos).trim())) ? 'Los puntos tienen que ser números enteros.'
    : new Set(edit.map((d) => d.nombre.trim().toLowerCase())).size !== edit.length ? 'Hay nombres repetidos.' : ''

  const guardar = async () => {
    if (errorEdit) return
    setBusy(true); setErr('')
    try {
      const ahora = new Date().toISOString()
      const antes = new Map((filas || []).map((d) => [d.id, d]))
      const borrar = (filas || []).filter((d) => !edit.some((e) => e.id === d.id)).map((d) => d.id)
      const cambiadas = edit.filter((d) => d.id && antes.has(d.id)).filter((d) => {
        const a = antes.get(d.id)
        return a.nombre !== d.nombre.trim() || a.puntos !== parseInt(d.puntos, 10) || (a.usuario_id || null) !== (d.usuario_id || null)
      })
      const nuevas = edit.filter((d) => !d.id)
      if (borrar.length) {
        const { error } = await supabase.from('ranking_club').delete().in('id', borrar)
        if (error) throw error
      }
      for (const d of cambiadas) {
        const { error } = await supabase.from('ranking_club').update({
          nombre: d.nombre.trim(), usuario_id: d.usuario_id || null, puntos: parseInt(d.puntos, 10), actualizado: ahora, actualizado_por_nombre: me.nombre,
        }).eq('id', d.id)
        if (error) throw error
      }
      if (nuevas.length) {
        const { error } = await supabase.from('ranking_club').insert(nuevas.map((d) => ({
          centro, nombre: d.nombre.trim(), usuario_id: d.usuario_id || null, puntos: parseInt(d.puntos, 10), actualizado: ahora, actualizado_por_nombre: me.nombre,
        })))
        if (error) throw error
      }
      setEdit(null); setRecarga((x) => x + 1)
    } catch (e) {
      setErr(`No se ha podido guardar: ${e.message}`)
    } finally {
      setBusy(false)
    }
  }

  const campo = 'px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm bg-white'
  const tarjeta = 'bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden'

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-lg font-bold flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-300" />Ranking total del club{centroNombre ? ` · ${centroNombre}` : ''}</h2>
          {puedeEditar && !edit && filas && (
            <button onClick={empezar} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-sm font-medium">
              <Pencil className="w-3.5 h-3.5" />Editar puntos
            </button>
          )}
        </div>
        <p className="mt-2 text-sm text-white/70">
          Puntos totales del club, actualizados a mano por los admins{ultima ? ` · última actualización el ${fechaCorta(ultima.actualizado.slice(0, 10))}${ultima.actualizado_por_nombre ? ` (${ultima.actualizado_por_nombre})` : ''}` : ''}.
        </p>
        {filas && !edit && yo >= 0 && (
          <p className="mt-2 text-sm text-white/80">
            Vas <strong className="text-white">{puesto(yo)}º</strong> de {lista.length} con <strong className="text-white">{lista[yo].puntos} punto{lista[yo].puntos !== 1 ? 's' : ''}</strong>
            {yo > 0 && lista[yo - 1].puntos > lista[yo].puntos && <> · te faltan {lista[yo - 1].puntos - lista[yo].puntos} para subir un puesto</>}
          </p>
        )}
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}

      {edit ? (
        <div className={`${tarjeta} p-4 space-y-3`}>
          <p className="text-xs text-slate-500">
            Escribe los puntos totales de cada persona. Enlázala con su cuenta del CRM para que se le marque como «tú»; si no está en el CRM, basta con el nombre.
          </p>
          <ul className="space-y-2">
            {edit.map((d) => {
              const k = d._k ?? d.id
              return (
                <li key={k} className="flex flex-wrap items-center gap-2">
                  <input value={d.nombre} onChange={(e) => setFila(k, 'nombre', e.target.value)} maxLength={80} placeholder="Nombre"
                    className={`${campo} flex-1 min-w-[10rem]`} />
                  <select value={d.usuario_id || ''} onChange={(e) => setFila(k, 'usuario_id', e.target.value || null)} className={`${campo} w-40`} title="Cuenta del CRM">
                    <option value="">Sin cuenta del CRM</option>
                    {users.filter((u) => u.id === d.usuario_id || !edit.some((x) => x.usuario_id === u.id)).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                  </select>
                  <input type="number" step="1" inputMode="numeric" value={d.puntos} onChange={(e) => setFila(k, 'puntos', e.target.value)}
                    className={`${campo} w-24 text-right`} title="Puntos totales" />
                  <button onClick={() => quitar(k)} title="Quitar del ranking" className="p-1.5 rounded text-[#5d6d86] hover:text-rose-600 hover:bg-rose-50">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <select value="" onChange={(e) => anadirPersona(e.target.value)} className={campo}>
              <option value="">+ Añadir persona…</option>
              {sinFila.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
              <option value="__otra">Otra persona (sin cuenta del CRM)</option>
            </select>
            {sinFila.length > 0 && (
              <button onClick={() => setEdit((l) => [...l, ...sinFila.map((u) => nueva(u))])}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50">
                Añadir a todo el equipo ({sinFila.length})
              </button>
            )}
          </div>
          {errorEdit && <p className="text-xs text-rose-600">{errorEdit}</p>}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button onClick={() => setEdit(null)} disabled={busy} className="px-3 py-1.5 rounded-lg text-sm text-slate-600 hover:bg-slate-100">Cancelar</button>
            <button onClick={guardar} disabled={busy || !!errorEdit}
              className="px-3.5 py-1.5 rounded-lg bg-[#0e2d4d] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-40">
              <Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      ) : (
        <div className={`${tarjeta} divide-y divide-slate-100`}>
          {filas === null ? (
            <p className="p-6 text-sm text-[#5d6d86]">Cargando…</p>
          ) : lista.length === 0 ? (
            <p className="p-6 text-sm text-[#5d6d86]">{puedeEditar ? 'Aún no hay puntos. Pulsa «Editar puntos» para ponerlos.' : 'Los admins todavía no han subido el ranking del club.'}</p>
          ) : lista.map((d, i) => {
            const p = puesto(i)
            const mio = d.usuario_id === me.id
            return (
              <div key={d.id} className={`flex items-center gap-3 px-5 py-3 ${mio ? 'bg-blue-50/60' : ''}`}>
                <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${p <= 3 && d.puntos > 0 ? medalla[p - 1] : 'bg-slate-100 text-slate-500'}`}>{p}</span>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm truncate ${mio ? 'font-bold text-[#0e2d4d]' : 'font-medium text-slate-800'}`}>{d.nombre}{mio && ' (tú)'}</p>
                  <div className="h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                    <div className="h-full bg-amber-400 rounded-full" style={{ width: `${(Math.max(0, d.puntos) / max) * 100}%` }} />
                  </div>
                </div>
                <span className="w-12 text-right text-sm font-bold text-slate-900 tabular-nums shrink-0">{d.puntos}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------- Reuniones: la secretaría crea la reunión y abre la lista; cada persona dice «He ido» ----------
// Mientras la lista está abierta cualquiera del centro puede apuntarse (y quitarse). La secretaría
// (o un admin) revisa la lista, quita a quien no estuvo o apunta a quien se olvidó, y la cierra.
// Cada asistencia suma los puntos de esa reunión en el ranking, el día de la reunión.
async function marcarAsistencia(reunionId, usuarioId, meId) {
  return supabase.from('asistencias').insert({ reunion_id: reunionId, usuario_id: usuarioId, marcado_por: meId })
}
async function quitarAsistencia(reunionId, usuarioId) {
  return supabase.from('asistencias').delete().eq('reunion_id', reunionId).eq('usuario_id', usuarioId)
}
const fechaLarga = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

function Reuniones({ me, users, centro, puedeGestionar, baremo = PUNTOS_DEFECTO }) {
  const [lista, setLista] = useState(null)
  const [asis, setAsis] = useState([])
  const [err, setErr] = useState('')
  const [abierta, setAbierta] = useState('')
  const [nueva, setNueva] = useState({ titulo: 'Reunión', fecha: HOY(), puntos: baremo.reunion })
  const [busy, setBusy] = useState(false)
  const [anadir, setAnadir] = useState('')
  const [recarga, setRecarga] = useState(0)
  const recargar = () => setRecarga((r) => r + 1)

  useEffect(() => { setNueva((n) => ({ ...n, puntos: baremo.reunion })) }, [baremo.reunion])
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data: rs, error } = await supabase.from('reuniones').select('*').eq('centro', centro)
        .order('fecha', { ascending: false }).order('creado', { ascending: false })
      if (!vivo) return
      if (error) {
        setErr(/relation|schema cache|does not exist/i.test(error.message) ? 'Falta ejecutar migracion_reuniones.sql en Supabase.' : error.message)
        setLista([]); return
      }
      const ids = (rs || []).map((r) => r.id)
      let as = []
      for (let i = 0; i < ids.length; i += 100) {
        const { data } = await supabase.from('asistencias').select('reunion_id, usuario_id, creado').in('reunion_id', ids.slice(i, i + 100))
        as = as.concat(data || [])
      }
      if (!vivo) return
      setErr(''); setLista(rs || []); setAsis(as)
    })()
    return () => { vivo = false }
  }, [centro, recarga])

  const nombre = (id) => users.find((u) => u.id === id)?.nombre || 'Alguien de otro centro'
  const de = (rid) => asis.filter((a) => a.reunion_id === rid)
  const fui = (rid) => asis.some((a) => a.reunion_id === rid && a.usuario_id === me.id)
  const hacer = async (fn) => {
    setBusy(true); setErr('')
    const { error } = await fn()
    setBusy(false)
    if (error) setErr(error.code === '23505' ? 'Esa persona ya estaba en la lista.' : error.message)
    recargar()
  }

  const crear = () => {
    if (!nueva.titulo.trim()) { setErr('Ponle un título a la reunión.'); return }
    hacer(() => supabase.from('reuniones').insert({
      centro, titulo: nueva.titulo.trim().slice(0, 120), fecha: nueva.fecha || HOY(),
      puntos: Math.max(0, Math.min(100, parseInt(nueva.puntos, 10) || 0)), creada_por: me.id,
    }))
    setNueva({ titulo: 'Reunión', fecha: HOY(), puntos: baremo.reunion })
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
        <h2 className="text-lg font-bold flex items-center gap-2"><CalendarCheck className="w-5 h-5 text-teal-300" />Reuniones · {centro}</h2>
        <p className="mt-1 text-sm text-white/75">
          {puedeGestionar
            ? 'Crea la reunión y su lista queda abierta: cada persona pulsa «He ido». Al acabar, revisa la lista y ciérrala.'
            : 'Si has ido a una reunión, pulsa «He ido» mientras la lista esté abierta. Cada reunión suma sus puntos en el ranking.'}
        </p>
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}

      {puedeGestionar && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[10rem] text-xs text-slate-500">Título
            <input value={nueva.titulo} onChange={(e) => setNueva({ ...nueva, titulo: e.target.value })}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900" />
          </label>
          <label className="text-xs text-slate-500">Fecha
            <input type="date" value={nueva.fecha} onChange={(e) => setNueva({ ...nueva, fecha: e.target.value })}
              className="mt-1 block px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900" />
          </label>
          <label className="text-xs text-slate-500">Puntos
            <input type="number" min="0" max="100" value={nueva.puntos} onChange={(e) => setNueva({ ...nueva, puntos: e.target.value })}
              className="mt-1 block w-20 px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 text-right" />
          </label>
          <button onClick={crear} disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0e2d4d] text-white text-sm font-semibold disabled:opacity-40">
            <Plus className="w-4 h-4" />Crear y abrir lista
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] divide-y divide-slate-100">
        {lista === null ? <p className="p-6 text-sm text-[#5d6d86]">Cargando…</p>
          : lista.length === 0 ? <p className="p-6 text-sm text-[#5d6d86]">Todavía no hay reuniones.</p>
          : lista.map((r) => {
            const gente = de(r.id)
            const yoFui = fui(r.id)
            const abiertaR = abierta === r.id
            const faltan = users.filter((u) => !gente.some((a) => a.usuario_id === u.id))
            return (
              <div key={r.id} className="px-5 py-4">
                <div className="flex items-center gap-3 flex-wrap">
                  <button onClick={() => setAbierta(abiertaR ? '' : r.id)} className="flex-1 min-w-0 text-left">
                    <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <ChevronRight className={`w-3.5 h-3.5 text-slate-400 transition-transform ${abiertaR ? 'rotate-90' : ''}`} />
                      {r.titulo}
                      <span className={`shrink-0 whitespace-nowrap text-xs font-medium px-1.5 py-0.5 rounded border ${r.abierta ? 'bg-teal-50 text-teal-700 border-teal-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                        {r.abierta ? 'Lista abierta' : 'Cerrada'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 ml-5">{fechaLarga(r.fecha)} · +{r.puntos} punto{r.puntos !== 1 ? 's' : ''} · {gente.length} asistente{gente.length !== 1 ? 's' : ''}</p>
                  </button>
                  {r.abierta && !yoFui && (
                    <button onClick={() => hacer(() => marcarAsistencia(r.id, me.id, me.id))} disabled={busy}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-40">
                      <Check className="w-4 h-4" />He ido
                    </button>
                  )}
                  {yoFui && (
                    <span className="inline-flex items-center gap-1 text-sm text-teal-700 font-medium">
                      <Check className="w-4 h-4" />Has ido
                      {r.abierta && <button onClick={() => hacer(() => quitarAsistencia(r.id, me.id))} disabled={busy} className="ml-1 text-xs text-[#5d6d86] hover:text-rose-600 underline">quitar</button>}
                    </span>
                  )}
                </div>

                {abiertaR && (
                  <div className="mt-3 ml-5 space-y-2">
                    {gente.length === 0 ? <p className="text-xs text-[#5d6d86]">Nadie apuntado todavía.</p> : (
                      <ul className="flex flex-wrap gap-1.5">
                        {gente.map((a) => (
                          <li key={a.usuario_id} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-100 text-xs text-slate-700">
                            {nombre(a.usuario_id)}
                            {puedeGestionar && (
                              <button onClick={() => hacer(() => quitarAsistencia(r.id, a.usuario_id))} disabled={busy} title="Quitar de la lista" className="text-[#5d6d86] hover:text-rose-600">
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {puedeGestionar && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select value={anadir} onChange={(e) => setAnadir(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white">
                          <option value="">Apuntar a alguien…</option>
                          {faltan.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                        </select>
                        <button onClick={() => { if (anadir) { hacer(() => marcarAsistencia(r.id, anadir, me.id)); setAnadir('') } }} disabled={busy || !anadir}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-40">Apuntar</button>
                        <span className="flex-1" />
                        <button onClick={() => hacer(() => supabase.from('reuniones').update({ abierta: !r.abierta }).eq('id', r.id))} disabled={busy}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-40">
                          {r.abierta ? <><Lock className="w-3.5 h-3.5" />Cerrar lista</> : <><LockOpen className="w-3.5 h-3.5" />Reabrir lista</>}
                        </button>
                        <button onClick={() => confirm(`¿Borrar «${r.titulo}»? Se quitan también sus asistencias y sus puntos.`) && hacer(() => supabase.from('reuniones').delete().eq('id', r.id))} disabled={busy}
                          title="Borrar reunión" className="p-1.5 rounded-lg border border-slate-300 text-[#5d6d86] hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
      </div>
    </div>
  )
}

// Aviso en Empresas: hay una reunión con la lista abierta y aún no has dicho que has ido
function AvisoReunion({ me, centro, onVer }) {
  const [pendientes, setPendientes] = useState([])
  const [recarga, setRecarga] = useState(0)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data: rs, error } = await supabase.from('reuniones').select('id, titulo, fecha, puntos').eq('centro', centro).eq('abierta', true)
      if (error || !rs?.length) { vivo && setPendientes([]); return }
      const { data: mias } = await supabase.from('asistencias').select('reunion_id').eq('usuario_id', me.id).in('reunion_id', rs.map((r) => r.id))
      const ya = new Set((mias || []).map((a) => a.reunion_id))
      vivo && setPendientes(rs.filter((r) => !ya.has(r.id)))
    })()
    return () => { vivo = false }
  }, [me.id, centro, recarga])
  if (!pendientes.length) return null
  const r = pendientes[0]
  return (
    <div className="flex items-center gap-2.5 mb-4 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900 flex-wrap">
      <CalendarCheck className="w-4 h-4 shrink-0" />
      <p className="flex-1 min-w-0">
        <strong>{r.titulo}</strong> ({fechaCorta(r.fecha)}): la lista está abierta. ¿Has ido? +{r.puntos} punto{r.puntos !== 1 ? 's' : ''}.
        {pendientes.length > 1 && <> <button onClick={onVer} className="underline">Ver las {pendientes.length}</button></>}
      </p>
      <button onClick={async () => { await marcarAsistencia(r.id, me.id, me.id); setRecarga((x) => x + 1) }}
        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700">
        <Check className="w-4 h-4" />He ido
      </button>
    </div>
  )
}

// ---------- Calendario: fechas oficiales de IAESTE, eventos del centro y reuniones de cada persona ----------
// Tabla eventos (migracion_calendario.sql). visibilidad:
//   'oficial'  → todos los centros (calendario de IAESTE España); solo lo crean/editan los admins generales
//   'centro'   → todo el centro; lo crea cualquiera del centro y lo edita quien lo creó o un admin del centro
//   'personal' → solo quien lo crea
// Cada evento sale como recordatorio en el CRM desde «avisar_dias» días antes hasta que termina.
const CATEGORIAS_EV = [
  { id: 'subasta', label: 'Subasta', chip: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500', avisar: 7 },
  { id: 'asamblea', label: 'Asamblea', chip: 'bg-violet-50 text-violet-700 border-violet-200', dot: 'bg-violet-500', avisar: 14 },
  { id: 'comision', label: 'Comisión', chip: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: 'bg-indigo-500', avisar: 7 },
  { id: 'intercambio', label: 'Intercambio', chip: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500', avisar: 7 },
  { id: 'plazo', label: 'Plazo', chip: 'bg-amber-50 text-amber-800 border-amber-300', dot: 'bg-amber-500', avisar: 3 },
  { id: 'publicacion', label: 'Publicación', chip: 'bg-teal-50 text-teal-700 border-teal-200', dot: 'bg-teal-500', avisar: 1 },
  { id: 'empresa', label: 'Reunión con empresa', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500', avisar: 1 },
  { id: 'otro', label: 'Otro', chip: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400', avisar: 1 },
]
const categoriaEv = (id) => CATEGORIAS_EV.find((c) => c.id === id) || CATEGORIAS_EV[CATEGORIAS_EV.length - 1]
const AVISAR_OPC = [[0, 'El mismo día'], [1, '1 día antes'], [2, '2 días antes'], [3, '3 días antes'], [7, '1 semana antes'], [10, '10 días antes'], [14, '2 semanas antes'], [30, '1 mes antes']]
const textoAvisar = (n) => AVISAR_OPC.find(([d]) => d === n)?.[1] || `${n} días antes`
const DIAS_SEMANA = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
// Fecha de hoy en hora de España (no en UTC), para que el aviso «hoy» cambie a medianoche
const hoyLocal = () => isoDia(new Date())
const finEv = (ev) => ev.fecha_fin || ev.fecha
const horaCorta = (h) => (h ? String(h).slice(0, 5) : '')
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const mesCorto = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')
const rangoEv = (ev) => {
  const base = ev.fecha_fin ? `${fechaCorta(ev.fecha)} – ${fechaCorta(ev.fecha_fin)}` : fechaLarga(ev.fecha)
  return ev.hora ? `${base} · ${horaCorta(ev.hora)}` : base
}
const cuandoEv = (ev, hoy) => {
  const d = diasEntre(hoy, ev.fecha)
  if (finEv(ev) < hoy) { const n = diasEntre(finEv(ev), hoy); return n === 1 ? 'ayer' : `hace ${n} días` }
  if (d < 0) return 'en curso'
  if (d === 0) return 'hoy'
  if (d === 1) return 'mañana'
  return `en ${d} días`
}
const etiquetaVis = (ev, me) => ev.visibilidad === 'oficial' ? 'IAESTE España'
  : ev.visibilidad === 'centro' ? `Todo ${ev.centro}` : (ev.creado_por === me.id ? 'Solo tú' : 'Personal')
// Qué eventos se ven en este centro (por RLS un admin general recibe los de todos los centros)
const eventoMio = (ev, me, centro) =>
  ev.visibilidad === 'oficial' || ev.creado_por === me.id || (ev.visibilidad === 'centro' && ev.centro === centro)
// Mismas reglas que las políticas de la tabla eventos
const puedeTocarEv = (ev, me) => ev.creado_por === me.id
  || (me.rol === 'superadmin' && ev.visibilidad !== 'personal')
  || (me.rol === 'admin' && ev.visibilidad === 'centro' && ev.centro === (me.centro || 'TLMA'))
const errorEventos = (m) => faltaTabla(m) ? 'Falta ejecutar migracion_calendario.sql en Supabase.'
  : /row-level security/i.test(m || '') ? 'No tienes permiso para guardar este evento así.' : m

// Enlace «Añadir a Google Calendar»: así cada uno recibe la notificación en el móvil
const googleCalUrl = (ev) => {
  const c = (iso) => iso.replace(/-/g, '')
  let dates
  if (ev.hora) {
    const [h, m] = horaCorta(ev.hora).split(':')
    const fin = String(Math.min(Number(h) + 1, 23)).padStart(2, '0')
    dates = `${c(ev.fecha)}T${h}${m}00/${c(finEv(ev))}T${fin}${m}00`
  } else {
    dates = `${c(ev.fecha)}/${c(diaMas(finEv(ev), 1))}`
  }
  const p = new URLSearchParams({ action: 'TEMPLATE', text: ev.titulo, dates, ctz: 'Europe/Madrid' })
  if (ev.lugar) p.set('location', ev.lugar)
  if (ev.descripcion) p.set('details', ev.descripcion)
  return `https://calendar.google.com/calendar/render?${p}`
}

// Avisos que cada navegador ya ha cerrado: { idEvento: 'antes' | 'dia' }.
// Cerrar un aviso los días previos lo oculta hasta el día del evento, que vuelve a salir una vez.
const CLAVE_OCULTOS = 'crm-calendario-ocultos'
const leerOcultos = () => { try { return JSON.parse(localStorage.getItem(CLAVE_OCULTOS)) || {} } catch { return {} } }
const guardarOcultos = (o) => { try { localStorage.setItem(CLAVE_OCULTOS, JSON.stringify(o)) } catch { /* sin almacenamiento: no pasa nada */ } }

// Recordatorios que salen arriba en todas las pestañas
function AvisoCalendario({ me, centro, version, mostrar = true, onVer, onContar }) {
  const [eventos, setEventos] = useState([])
  const [ocultos, setOcultos] = useState(leerOcultos)
  const hoy = hoyLocal()
  useEffect(() => {
    let vivo = true
    // Desde hace 60 días (eventos de varios días que siguen en curso) hasta dentro de 61 (el aviso más largo es de 1 mes)
    supabase.from('eventos').select('*').gte('fecha', diaMas(hoy, -60)).lte('fecha', diaMas(hoy, 61))
      .order('fecha').order('hora', { nullsFirst: true })
      .then(({ data, error }) => { if (vivo) setEventos(error ? [] : (data || [])) })
    return () => { vivo = false }
  }, [me.id, centro, version, hoy])

  const activos = eventos.filter((ev) => eventoMio(ev, me, centro) && finEv(ev) >= hoy && diasEntre(hoy, ev.fecha) <= ev.avisar_dias)
  const fase = (ev) => (ev.fecha > hoy ? 'antes' : 'dia')
  const visibles = activos.filter((ev) => ocultos[ev.id] !== fase(ev))
  useEffect(() => { onContar?.(activos.length) }, [activos.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const ocultar = (ev) => {
    const vivos = new Set(activos.map((a) => String(a.id)))
    const o = Object.fromEntries(Object.entries(leerOcultos()).filter(([id]) => vivos.has(id)))
    o[ev.id] = fase(ev)
    guardarOcultos(o); setOcultos(o)
  }

  if (!mostrar || !visibles.length) return null
  return (
    <div className="mb-4 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
      <div className="flex items-center gap-2 mb-1.5">
        <CalendarDays className="w-4 h-4 shrink-0 text-indigo-600" />
        <p className="font-semibold flex-1">Recordatorios del calendario</p>
        <button onClick={onVer} className="text-xs font-semibold text-indigo-700 underline">Ver calendario</button>
      </div>
      <ul className="space-y-1">
        {visibles.slice(0, 4).map((ev) => {
          const cuando = cuandoEv(ev, hoy)
          const urgente = cuando === 'hoy' || cuando === 'en curso'
          return (
            <li key={ev.id} className="flex items-start gap-2 min-w-0">
              <span className={`w-2 h-2 mt-1.5 rounded-full shrink-0 ${categoriaEv(ev.categoria).dot}`} />
              <p className="flex-1 min-w-0">
                <strong className={urgente ? 'text-rose-700' : ''}>{cap(cuando)}</strong> · {ev.titulo}
                {ev.hora && <> · {horaCorta(ev.hora)}</>}
                {ev.lugar && <span className="text-indigo-900/60"> · {ev.lugar}</span>}
              </p>
              <button onClick={() => ocultar(ev)} title={fase(ev) === 'antes' ? 'Ocultar hasta el día del evento' : 'Ocultar'}
                className="p-1 -mt-0.5 rounded-full text-indigo-400 hover:text-indigo-700 hover:bg-indigo-100">
                <X className="w-3.5 h-3.5" />
              </button>
            </li>
          )
        })}
      </ul>
      {visibles.length > 4 && <button onClick={onVer} className="mt-1 text-xs text-indigo-700 underline">y {visibles.length - 4} más</button>}
    </div>
  )
}

function EventoModal({ evento, fechaInicial, me, centro, companies, onSaved, onClose }) {
  const isSuper = me.rol === 'superadmin'
  const [f, setF] = useState(() => evento ? {
    titulo: evento.titulo, categoria: evento.categoria, visibilidad: evento.visibilidad, fecha: evento.fecha,
    fecha_fin: evento.fecha_fin || '', hora: horaCorta(evento.hora), lugar: evento.lugar || '',
    avisar_dias: evento.avisar_dias, descripcion: evento.descripcion || '',
  } : {
    titulo: '', categoria: 'empresa', visibilidad: 'centro', fecha: fechaInicial || hoyLocal(),
    fecha_fin: '', hora: '', lugar: '', avisar_dias: categoriaEv('empresa').avisar, descripcion: '',
  })
  const [empresa, setEmpresa] = useState(() => {
    if (!evento?.empresa_id) return null
    const c = companies.find((x) => x.id === evento.empresa_id)
    return { id: evento.empresa_id, nombre: c?.nombre || 'Empresa vinculada' }
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [inicial] = useState(() => JSON.stringify([f, empresa?.id]))
  const cerrar = useVentana(onClose, JSON.stringify([f, empresa?.id]) !== inicial)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const cambiarCategoria = (e) => { const c = categoriaEv(e.target.value); setF({ ...f, categoria: c.id, avisar_dias: c.avisar }) }
  const elegirEmpresa = (e) => {
    setEmpresa(e)
    if (e && !f.titulo.trim()) setF({ ...f, titulo: `Reunión con ${e.nombre}` })
  }

  const guardar = async () => {
    const titulo = f.titulo.trim()
    if (!titulo) { setErr('Ponle un título.'); return }
    if (!f.fecha) { setErr('Falta la fecha.'); return }
    if (f.fecha_fin && f.fecha_fin < f.fecha) { setErr('La fecha de fin no puede ser anterior a la de inicio.'); return }
    const datos = {
      titulo: titulo.slice(0, 160), categoria: f.categoria, visibilidad: f.visibilidad,
      centro: f.visibilidad === 'centro' ? (evento?.visibilidad === 'centro' ? evento.centro : centro) : null,
      fecha: f.fecha, fecha_fin: f.fecha_fin && f.fecha_fin !== f.fecha ? f.fecha_fin : null, hora: f.hora || null,
      lugar: f.lugar.trim().slice(0, 160) || null, avisar_dias: Number(f.avisar_dias) || 0,
      descripcion: f.descripcion.trim().slice(0, 2000) || null, empresa_id: empresa?.id || null,
    }
    setBusy(true); setErr('')
    const { error } = evento
      ? await supabase.from('eventos').update(datos).eq('id', evento.id)
      : await supabase.from('eventos').insert({ ...datos, creado_por: me.id })
    setBusy(false)
    if (error) { setErr(errorEventos(error.message)); return }
    onSaved(evento ? 'Evento guardado ✓' : 'Evento añadido al calendario ✓')
  }
  const borrar = async () => {
    if (!confirm(`¿Borrar «${evento.titulo}» del calendario?`)) return
    setBusy(true)
    const { error } = await supabase.from('eventos').delete().eq('id', evento.id)
    setBusy(false)
    if (error) { setErr(errorEventos(error.message)); return }
    onSaved('Evento borrado')
  }

  const sel = 'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white'
  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={cerrar}>
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#5d6d86]" />{evento ? 'Editar evento' : 'Nuevo evento'}
          </h2>
          <button onClick={cerrar} className="p-1 rounded-full text-[#5d6d86] hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Label>Título</Label>
            <Input value={f.titulo} onChange={set('titulo')} placeholder="p. ej. Reunión con Indra" autoFocus />
          </div>
          <div>
            <Label>Tipo</Label>
            <select value={f.categoria} onChange={cambiarCategoria} className={sel}>
              {CATEGORIAS_EV.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <Label>Quién lo ve</Label>
            <select value={f.visibilidad} onChange={set('visibilidad')} className={sel}>
              <option value="personal">Solo yo</option>
              <option value="centro">Todo {evento?.visibilidad === 'centro' ? evento.centro : centro}</option>
              {(isSuper || f.visibilidad === 'oficial') && <option value="oficial">Oficial · todos los centros</option>}
            </select>
          </div>
          <div>
            <Label>Fecha</Label>
            <Input type="date" value={f.fecha} onChange={set('fecha')} />
          </div>
          <div>
            <Label>Hora (opcional)</Label>
            <Input type="time" value={f.hora} onChange={set('hora')} />
          </div>
          <div>
            <Label>Hasta (si dura varios días)</Label>
            <Input type="date" value={f.fecha_fin} min={f.fecha} onChange={set('fecha_fin')} />
          </div>
          <div>
            <Label>Avisar</Label>
            <select value={f.avisar_dias} onChange={set('avisar_dias')} className={sel}>
              {AVISAR_OPC.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
              {!AVISAR_OPC.some(([d]) => d === Number(f.avisar_dias)) && <option value={f.avisar_dias}>{textoAvisar(Number(f.avisar_dias))}</option>}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label>Lugar</Label>
            <Input value={f.lugar} onChange={set('lugar')} placeholder="Dirección, sala, online…" />
          </div>
          <div className="sm:col-span-2">
            <Label>Empresa (opcional)</Label>
            <BuscadorEmpresa companies={companies} valor={empresa} onCambiar={elegirEmpresa} placeholder="Buscar empresa…" />
          </div>
          <div className="sm:col-span-2">
            <Label>Notas</Label>
            <textarea value={f.descripcion} onChange={set('descripcion')} rows={3}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
          </div>
        </div>
        {err && <p className="text-sm text-rose-600">{err}</p>}
        <div className="flex gap-2 justify-end">
          {evento && <Btn variant="danger" onClick={borrar} disabled={busy} className="mr-auto"><Trash2 className="w-4 h-4" /></Btn>}
          <Btn variant="ghost" onClick={cerrar}>Cancelar</Btn>
          <Btn onClick={guardar} disabled={busy}><Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}</Btn>
        </div>
      </div>
    </div>
  )
}

function Calendario({ me, users, centro, companies, misEmpresas, version, onCambio, onAbrirEmpresa }) {
  const hoy = hoyLocal()
  const [mes, setMes] = useState(() => hoy.slice(0, 7)) // 'AAAA-MM'
  const [eventos, setEventos] = useState(null)
  const [err, setErr] = useState('')
  const [filtro, setFiltro] = useState('todos') // todos | oficial | centro | personal
  const [dia, setDia] = useState('')            // día marcado en la cuadrícula
  const [abierto, setAbierto] = useState('')    // evento desplegado en la lista
  const [verTodos, setVerTodos] = useState(false)
  const [editando, setEditando] = useState(null) // null | { fecha } (nuevo) | evento

  useEffect(() => {
    let vivo = true
    traerTodo(() => supabase.from('eventos').select('*').order('fecha').order('hora', { nullsFirst: true }).order('id'))
      .then((d) => { if (vivo) { setErr(''); setEventos(d) } })
      .catch((e) => { if (vivo) { setErr(errorEventos(e.message)); setEventos([]) } })
    return () => { vivo = false }
  }, [centro, version])

  const mios = (eventos || []).filter((ev) => eventoMio(ev, me, centro))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || horaCorta(a.hora).localeCompare(horaCorta(b.hora)) || a.id - b.id)
  const filtrados = mios.filter((ev) => filtro === 'todos' || ev.visibilidad === filtro)
  const enDia = (iso) => filtrados.filter((ev) => ev.fecha <= iso && finEv(ev) >= iso)
  const nombre = (id) => users.find((u) => u.id === id)?.nombre

  // Cuadrícula del mes, empezando en lunes
  const [anio, m] = mes.split('-').map(Number)
  const primero = new Date(anio, m - 1, 1)
  const celdas = [
    ...Array((primero.getDay() + 6) % 7).fill(null),
    ...Array.from({ length: new Date(anio, m, 0).getDate() }, (_, i) => isoDia(new Date(anio, m - 1, i + 1))),
  ]
  while (celdas.length % 7) celdas.push(null)
  const moverMes = (n) => { setMes(isoDia(new Date(anio, m - 1 + n, 1)).slice(0, 7)); setDia('') }

  const proximos = filtrados.filter((ev) => finEv(ev) >= hoy)
  const lista = dia ? enDia(dia) : (verTodos ? proximos : proximos.slice(0, 10))

  const fila = (ev) => {
    const cat = categoriaEv(ev.categoria)
    const abiertoEv = abierto === ev.id
    const emp = ev.empresa_id && companies.find((c) => c.id === ev.empresa_id)
    const cuando = cuandoEv(ev, hoy)
    const pasado = finEv(ev) < hoy
    const pronto = !pasado && diasEntre(hoy, ev.fecha) <= ev.avisar_dias
    const autor = ev.creado_por ? nombre(ev.creado_por) : null
    return (
      <div key={ev.id} className={`px-4 sm:px-5 py-3.5 ${pasado ? 'opacity-60' : ''}`}>
        <button onClick={() => setAbierto(abiertoEv ? '' : ev.id)} className="w-full text-left flex items-start gap-3">
          <div className="w-11 shrink-0 text-center rounded-lg border border-slate-200 py-1">
            <p className="text-[10px] uppercase text-[#5d6d86] font-semibold leading-none">{mesCorto(ev.fecha)}</p>
            <p className="text-lg font-bold text-slate-900 leading-tight">{Number(ev.fecha.slice(8))}</p>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-slate-900">{ev.titulo}</p>
            <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium ${cat.chip}`}>{cat.label}</span>
              <span>{rangoEv(ev)}</span>
              {ev.lugar && <span className="inline-flex items-center gap-0.5"><MapPin className="w-3 h-3" />{ev.lugar}</span>}
              <span className="text-[#5d6d86]">· {etiquetaVis(ev, me)}</span>
            </p>
          </div>
          <span className={`shrink-0 text-xs whitespace-nowrap ${cuando === 'hoy' || cuando === 'en curso' ? 'text-rose-600 font-semibold' : pronto ? 'text-indigo-600 font-semibold' : 'text-[#5d6d86]'}`}>
            {cap(cuando)}
          </span>
        </button>
        {abiertoEv && (
          <div className="mt-2.5 ml-14 space-y-2">
            {ev.descripcion && <p className="text-sm text-slate-600 whitespace-pre-line">{ev.descripcion}</p>}
            {ev.empresa_id && (emp ? (
              <button onClick={() => onAbrirEmpresa(emp)} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50">
                <Building2 className="w-3.5 h-3.5 text-[#5d6d86]" />{emp.nombre}<ChevronRight className="w-3 h-3 text-slate-400" />
              </button>
            ) : <p className="text-xs text-[#5d6d86]">Vinculado a una empresa que no puedes ver.</p>)}
            <p className="text-xs text-[#5d6d86]">
              Aviso: {textoAvisar(ev.avisar_dias).toLowerCase()}
              {ev.visibilidad === 'oficial' ? ' · Calendario de IAESTE España' : autor ? ` · Añadido por ${autor}` : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <a href={googleCalUrl(ev)} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <ExternalLink className="w-3.5 h-3.5" />Añadir a Google Calendar
              </a>
              {puedeTocarEv(ev, me) && (
                <button onClick={() => setEditando(ev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50">
                  <Pencil className="w-3.5 h-3.5" />Editar
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  const pastilla = (activo) => `shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs border transition-colors ${
    activo ? 'bg-[#0e2d4d] text-white border-[#0e2d4d] font-bold' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 font-medium'}`
  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)] flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[14rem]">
          <h2 className="text-lg font-bold flex items-center gap-2"><CalendarDays className="w-5 h-5 text-teal-300" />Calendario · {centro}</h2>
          <p className="mt-1 text-sm text-white/75">
            Fechas oficiales de IAESTE (subastas, asambleas, comisiones, plazos de ofertas) y lo que añada cada uno.
            Si tienes una reunión con una empresa, apúntala aquí: el CRM te avisa antes.
          </p>
        </div>
        <button onClick={() => setEditando({ fecha: dia || hoy })}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-[#0e2d4d] text-sm font-semibold hover:bg-slate-100">
          <Plus className="w-4 h-4" />Añadir evento
        </button>
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}

      <div className="flex gap-1.5 overflow-x-auto sin-barra pb-0.5">
        {[['todos', 'Todo'], ['oficial', 'IAESTE España'], ['centro', `Mi centro (${centro})`], ['personal', 'Solo míos']].map(([id, label]) => (
          <button key={id} onClick={() => setFiltro(id)} className={pastilla(filtro === id)}>{label}</button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3">
          <button onClick={() => moverMes(-1)} title="Mes anterior" className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100"><ChevronLeft className="w-4 h-4" /></button>
          <p className="flex-1 text-center font-bold text-slate-900">
            {cap(primero.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))}
          </p>
          {mes !== hoy.slice(0, 7) && (
            <button onClick={() => { setMes(hoy.slice(0, 7)); setDia('') }} className="px-2.5 py-1 rounded-full border border-slate-300 text-xs text-slate-600 hover:bg-slate-50">Hoy</button>
          )}
          <button onClick={() => moverMes(1)} title="Mes siguiente" className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-7 border-t border-slate-100">
          {DIAS_SEMANA.map((d) => (
            <div key={d} className="py-1.5 text-center text-[11px] font-semibold text-[#5d6d86] border-b border-slate-100">{d}</div>
          ))}
          {celdas.map((iso, i) => {
            const borde = `${i % 7 !== 6 ? 'border-r' : ''} border-b border-slate-100`
            if (!iso) return <div key={`v${i}`} className={`min-h-[3.25rem] sm:min-h-[5.75rem] bg-slate-50/60 ${borde}`} />
            const evs = enDia(iso)
            const esHoy = iso === hoy
            const elegido = iso === dia
            return (
              <button key={iso} onClick={() => { setDia(elegido ? '' : iso); setAbierto('') }}
                className={`min-h-[3.25rem] sm:min-h-[5.75rem] p-1 text-left flex flex-col items-start gap-0.5 min-w-0 transition-colors ${borde} ${elegido ? 'bg-blue-50 ring-2 ring-inset ring-[#0e2d4d]/40' : 'hover:bg-slate-50'}`}>
                <span className={`text-xs w-6 h-6 shrink-0 inline-flex items-center justify-center rounded-full ${esHoy ? 'bg-[#0e2d4d] text-white font-bold' : 'text-slate-600'}`}>
                  {Number(iso.slice(8))}
                </span>
                <span className="sm:hidden flex flex-wrap gap-0.5 px-0.5">
                  {evs.slice(0, 4).map((ev) => <span key={ev.id} className={`w-2 h-2 rounded-full ${categoriaEv(ev.categoria).dot}`} />)}
                </span>
                <span className="hidden sm:flex flex-col gap-0.5 w-full min-w-0">
                  {evs.slice(0, 3).map((ev) => (
                    <span key={ev.id} title={ev.titulo} className={`block truncate px-1 py-px rounded border text-[11px] leading-tight ${categoriaEv(ev.categoria).chip}`}>
                      {ev.hora ? `${horaCorta(ev.hora)} ` : ''}{ev.titulo}
                    </span>
                  ))}
                  {evs.length > 3 && <span className="text-[10px] text-[#5d6d86] px-1">+{evs.length - 3} más</span>}
                </span>
              </button>
            )
          })}
        </div>
        <p className="sm:hidden px-4 pt-2.5 text-xs text-slate-600">Toca un día para ver qué hay.</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 py-2.5 text-[11px] text-slate-500">
          {CATEGORIAS_EV.filter((c) => c.id !== 'otro').map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${c.dot}`} />{c.label}</span>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)]">
        <div className="flex items-center gap-2 px-4 sm:px-5 py-3 border-b border-slate-100">
          <p className="flex-1 text-sm font-bold text-slate-900">{dia ? cap(fechaLarga(dia)) : 'Próximos eventos'}</p>
          {dia && (
            <>
              <button onClick={() => setEditando({ fecha: dia })} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-slate-300 text-xs text-slate-600 hover:bg-slate-50">
                <Plus className="w-3.5 h-3.5" />Añadir este día
              </button>
              <button onClick={() => setDia('')} title="Volver a próximos" className="p-1 rounded-full text-[#5d6d86] hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </>
          )}
        </div>
        <div className="divide-y divide-slate-100">
          {eventos === null ? <p className="p-6 text-sm text-[#5d6d86]">Cargando…</p>
            : lista.length === 0 ? <p className="p-6 text-sm text-[#5d6d86]">{dia ? 'Nada este día.' : 'No hay eventos próximos.'}</p>
            : lista.map(fila)}
        </div>
        {!dia && proximos.length > 10 && (
          <button onClick={() => setVerTodos(!verTodos)} className="w-full py-2.5 text-xs font-medium text-slate-500 hover:bg-slate-50 border-t border-slate-100 rounded-b-2xl">
            {verTodos ? 'Ver menos' : `Ver los ${proximos.length} próximos`}
          </button>
        )}
      </div>

      {editando && (
        <EventoModal
          evento={editando.id ? editando : null}
          fechaInicial={editando.id ? undefined : editando.fecha}
          me={me} centro={centro} companies={misEmpresas}
          onSaved={(msg) => { setEditando(null); onCambio(msg) }}
          onClose={() => setEditando(null)}
        />
      )}
    </div>
  )
}

// ---------- Patrocinios: empresas candidatas a patrocinar al centro ----------
// Tablas patrocinios y patrocinio_notas (migracion_patrocinios.sql). Solo las ven el equipo de
// Patrocinios del centro (profiles.patrocinios, se da en Equipo), sus admins y los admins generales.
// Cada patrocinio firmado suma baremo.patrocinio puntos en el ranking a quien lo consigue.
const ESTADOS_PAT = [
  { id: 'por_contactar', label: 'Por contactar', color: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
  { id: 'contactada', label: 'Contactada', color: 'bg-yellow-50 text-yellow-700 border-yellow-200', dot: 'bg-yellow-400' },
  { id: 'interesada', label: 'Interesada', color: 'bg-orange-50 text-orange-700 border-orange-200', dot: 'bg-orange-500' },
  { id: 'negociando', label: 'En negociación', color: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500' },
  { id: 'firmado', label: 'Firmado', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
  { id: 'mas_adelante', label: 'Para más adelante', color: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200', dot: 'bg-fuchsia-500' },
  { id: 'rechazado', label: 'No quieren', color: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' },
]
const estadoPat = (id) => ESTADOS_PAT.find((e) => e.id === id) || ESTADOS_PAT[0]
const GRUPOS_PAT = [
  { id: 'marcha', label: 'En marcha', estados: ['por_contactar', 'contactada', 'interesada', 'negociando'] },
  { id: 'firmados', label: 'Firmados', estados: ['firmado'] },
  { id: 'cerradas', label: 'Cerradas', estados: ['mas_adelante', 'rechazado'] },
  { id: 'anteriores', label: 'Ya nos patrocinaron', anteriores: true },
  { id: 'todas', label: 'Todas' },
]
const enGrupoPat = (g, p) => g.anteriores ? p.ya_patrocino : (!g.estados || g.estados.includes(p.estado))
const TIPOS_PAT = [['economico', 'Económico'], ['especie', 'En especie'], ['mixto', 'Mixto']]
const euros = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }))
const errorPat = (e) => faltaTabla(e?.message) ? 'Falta ejecutar migracion_patrocinios.sql en Supabase.'
  : e?.code === '23505' ? 'Esa empresa del CRM ya está en Patrocinios.'
  : /row-level security/i.test(e?.message || '') ? 'No tienes permiso: hace falta estar en el equipo de Patrocinios.' : e?.message
const PAT_VACIO = {
  nombre: '', sector: '', contacto: '', email: '', telefono: '', web: '', estado: 'por_contactar', responsable: '',
  tipo: '', importe: '', contrapartidas: '', ya_patrocino: false, antecedentes: '', fecha_firma: '', conseguido_por: '', proximo_contacto: '',
}

// Patrocinios firmados de un centro, para los puntos: [{ usuario_id, nombre, fecha, id }].
// Lo puede leer todo el centro (solo eso, no el resto de datos). Sin la migración, devuelve [].
async function traerPatrocinios(centro) {
  if (!centro) return []
  const { data, error } = await supabase.rpc('patrocinios_firmados', { p_centro: centro })
  return error ? [] : (data || [])
}

// Resumen del contacto de búsqueda de prácticas de las empresas del centro (pat_contactos_empresas,
// migracion_patrocinios_contactos.sql): Map(id de empresa en texto → { contactos, ultimo, ultimo_por, ultima_nota })
async function traerContactosPat(centro) {
  const { data, error } = await supabase.rpc('pat_contactos_empresas', { p_centro: centro })
  if (error) return { mapa: new Map(), falta: /function|schema cache/i.test(error.message) }
  return { mapa: new Map((data || []).map((r) => [String(r.empresa_id), r])), falta: false }
}
const textoContacto = (r) => !r
  ? 'nunca contactada'
  : `${r.contactos} contacto${r.contactos !== 1 ? 's' : ''} · el último ${haceCuanto(r.ultimo).replace('contactada ', '')}${r.ultimo_por ? ` (${r.ultimo_por})` : ''}`

// Panel de la ficha de patrocinio: qué contacto se tuvo con la empresa al buscar prácticas.
// De un vistazo el estado, quién la lleva y la última nota; el historial completo, solo si se pide.
function ContactoPracticas({ emp, resumen, nombre, onAbrirEmpresa }) {
  const [hist, setHist] = useState(null) // null = plegado
  const [cargando, setCargando] = useState(false)
  const ver = async () => {
    if (hist) { setHist(null); return }
    setCargando(true)
    const { data } = await supabase.rpc('pat_historial_empresa', { p_empresa: String(emp.id) })
    setCargando(false)
    setHist(data || [])
  }
  // Un seguimiento con cambio de estado son dos filas (estado + nota) a la misma hora: se juntan
  const entradas = []
  for (const h of hist || []) {
    const prev = entradas[entradas.length - 1]
    const e = prev && prev.creado === h.creado && prev.usuario_nombre === h.usuario_nombre ? prev
      : (entradas.push({ creado: h.creado, usuario_nombre: h.usuario_nombre, nota: '', a: null }), entradas[entradas.length - 1])
    if (h.accion === 'nota') e.nota = h.detalle || ''
    else e.a = h.estado_nuevo
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Búsqueda de prácticas</p>
      <p className="text-sm text-slate-700 flex flex-wrap items-center gap-1.5">
        <Badge estadoId={emp.estado} />
        <span>{emp.responsable ? `llevada por ${nombre(emp.responsable)}` : 'sin asignar'}</span>
        {emp.historica && (
          <span className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-700">
            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />Histórica: {textoPracticas(emp.practicas)}
          </span>
        )}
      </p>
      <p className="text-xs text-slate-500">{textoContacto(resumen)}</p>
      {resumen?.ultima_nota && <p className="text-sm text-slate-600 border-l-2 border-slate-300 pl-2">«{resumen.ultima_nota}»</p>}
      <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
        {resumen && (
          <button onClick={ver} className="text-xs font-medium text-slate-600 underline hover:text-slate-900">
            {cargando ? 'Cargando…' : hist ? 'Ocultar historial' : `Ver todo el historial (${resumen.contactos})`}
          </button>
        )}
        <button onClick={() => onAbrirEmpresa(emp)} className="text-xs font-medium text-slate-600 underline hover:text-slate-900">Abrir su ficha en Empresas</button>
      </div>
      {hist && (
        <ol className="space-y-2 border-l-2 border-slate-200 pl-3 pt-1 max-h-64 overflow-y-auto">
          {entradas.length === 0 && <li className="text-xs text-[#5d6d86]">No hay notas ni cambios de estado.</li>}
          {entradas.map((e, i) => (
            <li key={i} className={`text-sm ${esTarde(e.creado) ? 'rounded-lg bg-violet-50 border border-violet-200 px-2 py-1' : ''}`}>
              <p className={`text-xs flex flex-wrap items-center gap-1.5 ${esTarde(e.creado) ? 'text-violet-700 font-semibold' : 'text-[#5d6d86]'}`} title={esTarde(e.creado) ? TituloTarde : undefined}>
                {esTarde(e.creado) && <Moon className="w-3 h-3" />}{fecha(e.creado)} · {e.usuario_nombre || 'Alguien'}{e.a && <Badge estadoId={e.a} />}
              </p>
              {e.nota && <p className="text-slate-700 whitespace-pre-line">{e.nota}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// Importar a Patrocinios, de golpe, empresas que ya están en Empresas (enlazadas a su ficha)
const RELACION_PAT = ['interesados', 'beca', 'mas_adelante', 'segundo_plazo']
function ImportarPatrocinios({ centro, me, users, companies, yaEstan, contactos, falta, onHecho, onClose }) {
  const cerrar = useVentana(onClose)
  const [filtro, setFiltro] = useState('relacion') // relacion | contactadas | todas
  const [estado, setEstado] = useState('')
  const [busca, setBusca] = useState('')
  const [sel, setSel] = useState(() => new Set())
  const [responsable, setResponsable] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const info = (c) => contactos.get(String(c.id))
  const nombre = (id) => users.find((u) => u.id === id)?.nombre || 'otra persona'
  const ya = (c) => yaEstan.has(String(c.id))
  const FILTROS = [
    ['relacion', 'Con relación', (c) => c.historica || RELACION_PAT.includes(c.estado), 'Históricas, muy interesadas, con beca o para más adelante'],
    ['contactadas', 'Contactadas', (c) => !!info(c), 'Con alguna nota o cambio de estado'],
    ['todas', 'Todas', () => true, ''],
  ]
  const cumple = FILTROS.find(([id]) => id === filtro)[2]
  const q = busca.trim().toLowerCase()
  const lista = companies
    .filter(cumple)
    .filter((c) => !estado || c.estado === estado)
    .filter((c) => !q || [c.nombre, c.sector, c.contacto].some((v) => (v || '').toLowerCase().includes(q)))
    .sort((a, b) => (ya(a) - ya(b)) || (!!b.historica - !!a.historica)
      || ((info(b)?.contactos || 0) - (info(a)?.contactos || 0)) || (a.nombre || '').localeCompare(b.nombre || '', 'es'))
  const elegibles = lista.filter((c) => !ya(c))
  const todasMarcadas = elegibles.length > 0 && elegibles.every((c) => sel.has(c.id))
  const nSel = companies.filter((c) => sel.has(c.id) && !ya(c)).length
  const marcar = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const marcarVisibles = () => setSel((s) => {
    const n = new Set(s)
    for (const c of elegibles) { if (todasMarcadas) n.delete(c.id); else n.add(c.id) }
    return n
  })

  const importar = async () => {
    const elegidas = companies.filter((c) => sel.has(c.id) && !ya(c))
    if (!elegidas.length) return
    setBusy(true); setErr('')
    let hechas = 0
    for (let i = 0; i < elegidas.length; i += 100) {
      const filas = elegidas.slice(i, i + 100).map((c) => ({
        centro, nombre: (c.nombre || 'Sin nombre').slice(0, 160), sector: c.sector || null, contacto: c.contacto || null,
        email: c.email || null, telefono: c.telefono || null, empresa_id: c.id, estado: 'por_contactar',
        responsable: responsable || null, creado_por: me.id, actualizado_por: me.nombre,
      }))
      const { data, error } = await supabase.from('patrocinios').insert(filas).select('id')
      if (error) {
        setBusy(false)
        setErr(`${hechas ? `Se han importado ${hechas}, pero al seguir: ` : ''}${errorPat(error)}`)
        return
      }
      hechas += (data || []).length
      if (data?.length) {
        await supabase.from('patrocinio_notas').insert(data.map((d) => ({
          patrocinio_id: d.id, usuario_id: me.id, usuario_nombre: me.nombre, texto: 'Importada desde Empresas', estado_nuevo: 'por_contactar',
        })))
      }
    }
    setBusy(false)
    onHecho(`${hechas} empresa${hechas !== 1 ? 's' : ''} importada${hechas !== 1 ? 's' : ''} a Patrocinios ✓`)
  }

  const pastilla = (activo) => `shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs border transition-colors ${
    activo ? 'bg-[#0e2d4d] text-white border-[#0e2d4d] font-bold' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 font-medium'}`
  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-2 sm:p-4 z-50" onClick={cerrar}>
      <div className="w-full max-w-2xl h-[92vh] sm:h-[88vh] flex flex-col bg-white rounded-2xl shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-5 pb-3 space-y-3 border-b border-slate-100">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 flex items-center gap-2"><Building2 className="w-4 h-4 text-[#5d6d86]" />Importar desde Empresas</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Marca las que quieras llevar a Patrocinios. Entran «Por contactar», con sus datos de contacto y enlazadas a su ficha,
                así siempre se ve el contacto que tuvimos al buscar prácticas.
              </p>
            </div>
            <button onClick={cerrar} className="p-1 rounded-full text-[#5d6d86] hover:bg-slate-100 shrink-0"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto sin-barra pb-0.5">
            {FILTROS.map(([id, label, fn, title]) => (
              <button key={id} onClick={() => setFiltro(id)} title={title} className={pastilla(filtro === id)}>
                {label} · {companies.filter(fn).length}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 max-sm:basis-full min-w-[10rem]">
              <Search className="w-4 h-4 text-[#5d6d86] absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar empresa, sector…"
                className="w-full pl-9 pr-3 py-1.5 rounded-full border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
            </div>
            <select value={estado} onChange={(e) => setEstado(e.target.value)} className="px-3 py-1.5 rounded-full border border-slate-300 text-sm bg-white">
              <option value="">Cualquier estado</option>
              {ESTADOS.filter((e) => !e.oculto || companies.some((c) => c.estado === e.id)).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </div>
          {falta && <p className="text-xs text-amber-700">Falta ejecutar migracion_patrocinios_contactos.sql en Supabase: hasta entonces no se ve cuántas veces se ha contactado cada una.</p>}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {lista.length === 0 ? <p className="p-6 text-sm text-[#5d6d86]">Ninguna empresa con estos filtros.</p> : lista.map((c) => {
            const yaEsta = ya(c)
            const r = info(c)
            return (
              <label key={c.id} className={`flex items-start gap-3 px-5 py-2.5 ${yaEsta ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
                <input type="checkbox" disabled={yaEsta} checked={yaEsta || sel.has(c.id)} onChange={() => marcar(c.id)}
                  className="mt-1 w-4 h-4 accent-[#0e2d4d] shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5 flex-wrap">
                    {c.nombre}
                    {c.historica && <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-700"><Star className="w-3 h-3 fill-amber-400 text-amber-500" />Histórica {aniosPracticas(c.practicas)}</span>}
                    {yaEsta && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">Ya en Patrocinios</span>}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <Badge estadoId={c.estado} />
                    <span>{textoContacto(r)}</span>
                    <span className="text-[#5d6d86]">· {c.responsable ? nombre(c.responsable) : 'sin asignar'}</span>
                  </p>
                  {r?.ultima_nota && <p className="text-xs text-[#5d6d86] mt-0.5 truncate">«{r.ultima_nota}»</p>}
                </div>
              </label>
            )
          })}
        </div>

        <div className="border-t border-slate-100 px-5 py-3 flex flex-wrap items-center gap-2 bg-white">
          <button onClick={marcarVisibles} disabled={!elegibles.length}
            className="px-3 py-1.5 rounded-full border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40">
            {todasMarcadas ? 'Desmarcar las de la lista' : `Marcar las ${elegibles.length} de la lista`}
          </button>
          <select value={responsable} onChange={(e) => setResponsable(e.target.value)} title="A quién se le asignan en Patrocinios"
            className="px-3 py-1.5 rounded-full border border-slate-300 text-xs bg-white">
            <option value="">Sin responsable</option>
            {users.filter((u) => u.patrocinios || esAdminRol(u.rol)).map((u) => <option key={u.id} value={u.id}>Para {u.nombre}</option>)}
          </select>
          <span className="flex-1" />
          {err && <p className="w-full text-sm text-rose-600 order-last">{err}</p>}
          <Btn onClick={importar} disabled={busy || !nSel}>
            <Download className="w-4 h-4" />{busy ? 'Importando…' : `Importar ${nSel || ''}`}
          </Btn>
        </div>
      </div>
    </div>
  )
}

function FichaPatrocinio({ pat, centro, me, users, companies, contactos = new Map(), puntos, puedeBorrar, onSaved, onClose, onAbrirEmpresa }) {
  const [f, setF] = useState(() => pat
    ? { ...PAT_VACIO, ...Object.fromEntries(Object.entries(pat).map(([k, v]) => [k, v ?? PAT_VACIO[k] ?? ''])) }
    : { ...PAT_VACIO, responsable: me.id })
  const [empresa, setEmpresa] = useState(() => {
    if (!pat?.empresa_id) return null
    const c = companies.find((x) => x.id === pat.empresa_id)
    return { id: pat.empresa_id, nombre: c?.nombre || pat.nombre }
  })
  const [notas, setNotas] = useState(pat ? null : [])
  const [nota, setNota] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [inicial] = useState(() => JSON.stringify([f, empresa?.id]))
  const cerrar = useVentana(onClose, !!nota.trim() || JSON.stringify([f, empresa?.id]) !== inicial)
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  useEffect(() => {
    if (!pat) return
    supabase.from('patrocinio_notas').select('*').eq('patrocinio_id', pat.id).order('creado', { ascending: false })
      .then(({ data }) => setNotas(data || []))
  }, [pat])

  // Al enlazar una empresa del CRM se copian sus datos de contacto (sin pisar lo ya escrito)
  const enlazar = (e) => {
    setEmpresa(e)
    const c = e && companies.find((x) => x.id === e.id)
    if (c) setF((p) => ({
      ...p, nombre: p.nombre || c.nombre, sector: p.sector || c.sector || '', contacto: p.contacto || c.contacto || '',
      email: p.email || c.email || '', telefono: p.telefono || c.telefono || '',
    }))
  }
  const enCrm = empresa && companies.find((x) => x.id === empresa.id)
  const equipo = users.filter((u) => u.patrocinios || esAdminRol(u.rol) || u.id === f.responsable || u.id === f.conseguido_por)
  const nombre = (id) => users.find((u) => u.id === id)?.nombre || 'Alguien'
  const ganador = f.conseguido_por || f.responsable || me.id

  const guardar = async () => {
    if (!f.nombre.trim()) { setErr('Falta el nombre de la empresa.'); return }
    const datos = {
      nombre: f.nombre.trim().slice(0, 160), sector: f.sector.trim() || null, contacto: f.contacto.trim() || null,
      email: f.email.trim() || null, telefono: f.telefono.trim() || null, web: f.web.trim() || null,
      estado: f.estado, responsable: f.responsable || null, tipo: f.tipo || null,
      importe: f.importe === '' ? null : Math.max(0, Number(String(f.importe).replace(',', '.')) || 0),
      contrapartidas: f.contrapartidas.trim() || null, ya_patrocino: !!f.ya_patrocino, antecedentes: f.antecedentes.trim() || null,
      proximo_contacto: f.proximo_contacto || null, empresa_id: empresa?.id || null, actualizado_por: me.nombre,
      fecha_firma: f.estado === 'firmado' ? (f.fecha_firma || hoyLocal()) : (f.fecha_firma || null),
      conseguido_por: f.estado === 'firmado' ? ganador : (f.conseguido_por || null),
    }
    setBusy(true); setErr('')
    const res = pat
      ? await supabase.from('patrocinios').update(datos).eq('id', pat.id).select('id').single()
      : await supabase.from('patrocinios').insert({ ...datos, centro, creado_por: me.id }).select('id').single()
    if (res.error) { setBusy(false); setErr(errorPat(res.error)); return }
    // El cambio de estado (y lo que se haya escrito) queda en el seguimiento
    const cambio = !pat || pat.estado !== f.estado
    const texto = nota.trim() || (cambio ? (pat ? `Pasa a «${estadoPat(f.estado).label}»` : 'Añadida a Patrocinios') : '')
    if (texto) {
      await supabase.from('patrocinio_notas').insert({
        patrocinio_id: pat ? pat.id : res.data.id, usuario_id: me.id, usuario_nombre: me.nombre, texto: texto.slice(0, 2000), estado_nuevo: cambio ? f.estado : null,
      })
    }
    setBusy(false)
    onSaved(f.estado === 'firmado' && pat?.estado !== 'firmado'
      ? `¡Patrocinio firmado! +${puntos} puntos para ${nombre(ganador)} ✓`
      : pat ? 'Guardado ✓' : 'Empresa añadida a Patrocinios ✓')
  }
  const soloNota = async () => {
    if (!nota.trim()) return
    setBusy(true); setErr('')
    const { error } = await supabase.from('patrocinio_notas').insert({ patrocinio_id: pat.id, usuario_id: me.id, usuario_nombre: me.nombre, texto: nota.trim().slice(0, 2000) })
    if (!error) await supabase.from('patrocinios').update({ actualizado_por: me.nombre }).eq('id', pat.id)
    setBusy(false)
    if (error) { setErr(errorPat(error)); return }
    setNota('')
    const { data } = await supabase.from('patrocinio_notas').select('*').eq('patrocinio_id', pat.id).order('creado', { ascending: false })
    setNotas(data || [])
  }
  const borrar = async () => {
    if (!confirm(`¿Borrar ${pat.nombre} de Patrocinios? Se borra también su seguimiento. Si solo ha dicho que no, mejor márcala como «No quieren».`)) return
    setBusy(true)
    const { error } = await supabase.from('patrocinios').delete().eq('id', pat.id)
    setBusy(false)
    if (error) { setErr(errorPat(error)); return }
    onSaved('Borrada de Patrocinios')
  }

  const campo = (k, label, props = {}) => (
    <div className={props.full ? 'sm:col-span-2' : ''}>
      <Label>{label}</Label>
      <Input value={f[k]} onChange={set(k)} type={props.type || 'text'} placeholder={props.placeholder} inputMode={props.inputMode} />
    </div>
  )
  const sel = 'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white'
  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={cerrar}>
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2 min-w-0">
            <Handshake className="w-4 h-4 text-[#5d6d86] shrink-0" /><span className="truncate">{pat ? pat.nombre : 'Nueva empresa para patrocinio'}</span>
          </h2>
          <button onClick={cerrar} className="p-1 rounded-full text-[#5d6d86] hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>

        <div>
          <Label>Empresa del CRM (opcional)</Label>
          <BuscadorEmpresa companies={companies} valor={empresa} onCambiar={enlazar} placeholder="Buscar en las empresas del CRM…" />
          {enCrm && (
            <div className="mt-2">
              <ContactoPracticas emp={enCrm} resumen={contactos.get(String(enCrm.id))} nombre={nombre} onAbrirEmpresa={onAbrirEmpresa} />
            </div>
          )}
          {!empresa && <p className="mt-1 text-xs text-[#5d6d86]">Si ya la tenemos en el CRM, enlázala: se copian sus datos y se ve si ya la hemos contactado para prácticas.</p>}
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          {campo('nombre', 'Empresa', { full: true })}
          {campo('sector', 'Sector')}
          {campo('web', 'Web', { placeholder: 'empresa.com' })}
          {campo('contacto', 'Persona de contacto')}
          {campo('telefono', 'Teléfono', { inputMode: 'tel' })}
          {campo('email', 'Email', { type: 'email', full: true })}
          <div>
            <Label>Estado</Label>
            <select value={f.estado} onChange={set('estado')} className={sel}>
              {ESTADOS_PAT.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </div>
          <div>
            <Label>Responsable</Label>
            <select value={f.responsable} onChange={set('responsable')} className={sel}>
              <option value="">Nadie todavía</option>
              {equipo.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          </div>
          <div>
            <Label>Tipo de patrocinio</Label>
            <select value={f.tipo} onChange={set('tipo')} className={sel}>
              <option value="">Sin decidir</option>
              {TIPOS_PAT.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
            </select>
          </div>
          {campo('importe', 'Importe (€)', { inputMode: 'decimal', placeholder: 'p. ej. 500' })}
          {campo('proximo_contacto', 'Próximo contacto', { type: 'date' })}
          <div className="sm:col-span-2">
            <Label>Qué les ofrecemos</Label>
            <textarea value={f.contrapartidas} onChange={set('contrapartidas')} rows={2} placeholder="Logo en carteles, stand en el foro, charla…"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
          </div>

          {f.estado === 'firmado' && (
            <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <div>
                <Label>Fecha de firma</Label>
                <Input type="date" value={f.fecha_firma || hoyLocal()} onChange={set('fecha_firma')} />
              </div>
              <div>
                <Label>Lo ha conseguido</Label>
                <select value={ganador} onChange={set('conseguido_por')} className={sel}>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                </select>
              </div>
              <p className="sm:col-span-2 text-xs text-emerald-800">+{puntos} puntos en el ranking para {nombre(ganador)}, con fecha de la firma.</p>
            </div>
          )}

          <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm text-slate-800 font-medium">
              <input type="checkbox" checked={!!f.ya_patrocino} onChange={set('ya_patrocino')} className="w-4 h-4 accent-amber-600" />
              <Star className="w-4 h-4 text-amber-500" />Nos ha patrocinado algún año anterior
            </label>
            <textarea value={f.antecedentes} onChange={set('antecedentes')} rows={2}
              placeholder="Contactos de otros años: quién la llevó, qué dijo, cuánto pusieron…"
              className="w-full px-3 py-2 rounded-lg border border-amber-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-300/50" />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Seguimiento</Label>
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2}
            placeholder={pat ? 'Qué ha pasado: llamada, correo, reunión…' : 'Primera nota (opcional)'}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
          {pat && (
            <button onClick={soloNota} disabled={busy || !nota.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" />Añadir nota sin guardar cambios
            </button>
          )}
          {notas === null ? <p className="text-xs text-[#5d6d86]">Cargando…</p> : notas.length > 0 && (
            <ol className="space-y-2 border-l-2 border-slate-100 pl-3 mt-1">
              {notas.map((n) => (
                <li key={n.id} className={`text-sm ${esTarde(n.creado) ? 'rounded-lg bg-violet-50 border border-violet-200 px-2 py-1' : ''}`}>
                  <p className={`text-xs ${esTarde(n.creado) ? 'text-violet-700 font-semibold' : 'text-[#5d6d86]'}`} title={esTarde(n.creado) ? TituloTarde : undefined}>
                    {esTarde(n.creado) && <Moon className="w-3 h-3 inline -mt-0.5 mr-1" />}{fecha(n.creado)} · {n.usuario_nombre || 'Alguien'}
                    {n.estado_nuevo && <span className={`ml-1.5 px-1.5 py-0.5 rounded border text-[11px] font-medium ${estadoPat(n.estado_nuevo).color}`}>{estadoPat(n.estado_nuevo).label}</span>}
                  </p>
                  <p className="text-slate-700 whitespace-pre-line">{n.texto}</p>
                </li>
              ))}
            </ol>
          )}
        </div>

        {pat?.actualizado && <p className="text-xs text-[#5d6d86]">Última actualización: {fecha(pat.actualizado)}{pat.actualizado_por ? ` · ${pat.actualizado_por}` : ''}</p>}
        {err && <p className="text-sm text-rose-600">{err}</p>}
        <div className="flex gap-2 justify-end">
          {pat && puedeBorrar && <Btn variant="danger" onClick={borrar} disabled={busy} className="mr-auto"><Trash2 className="w-4 h-4" /></Btn>}
          <Btn variant="ghost" onClick={cerrar}>Cancelar</Btn>
          <Btn onClick={guardar} disabled={busy}><Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}</Btn>
        </div>
      </div>
    </div>
  )
}

function Patrocinios({ me, users, centro, companies, puntos, isAdmin, onAbrirEmpresa, onAviso }) {
  const [lista, setLista] = useState(null)
  const [err, setErr] = useState('')
  const [grupo, setGrupo] = useState('marcha')
  const [busca, setBusca] = useState('')
  const [persona, setPersona] = useState('')
  const [abierto, setAbierto] = useState(null) // null | 'nueva' | fila
  const [recarga, setRecarga] = useState(0)
  const [importando, setImportando] = useState(false)
  const [cont, setCont] = useState({ mapa: new Map(), falta: false }) // contacto de búsqueda de prácticas
  useEffect(() => { traerContactosPat(centro).then(setCont) }, [centro, recarga])

  useEffect(() => {
    let vivo = true
    traerTodo(() => supabase.from('patrocinios').select('*').eq('centro', centro).order('nombre').order('id'))
      .then((d) => { if (vivo) { setErr(''); setLista(d) } })
      .catch((e) => { if (vivo) { setErr(errorPat(e)); setLista([]) } })
    return () => { vivo = false }
  }, [centro, recarga])

  const nombre = (id) => users.find((u) => u.id === id)?.nombre
  const todas = lista || []
  const firmados = todas.filter((p) => p.estado === 'firmado')
  const recaudado = firmados.reduce((t, p) => t + (p.tipo !== 'especie' ? Number(p.importe) || 0 : 0), 0)
  const enNegociacion = todas.filter((p) => ['interesada', 'negociando'].includes(p.estado)).length
  const hoy = hoyLocal()
  const g = GRUPOS_PAT.find((x) => x.id === grupo) || GRUPOS_PAT[0]
  const q = busca.trim().toLowerCase()
  const visibles = todas
    .filter((p) => enGrupoPat(g, p))
    .filter((p) => !persona || (persona === '__sin' ? !p.responsable : p.responsable === persona))
    .filter((p) => !q || [p.nombre, p.sector, p.contacto, p.antecedentes, nombre(p.responsable)].some((v) => (v || '').toLowerCase().includes(q)))
  // Las que toca contactar (próximo contacto hoy o atrasado) van primero
  visibles.sort((a, b) => {
    const ta = a.proximo_contacto && a.proximo_contacto <= hoy ? 0 : 1
    const tb = b.proximo_contacto && b.proximo_contacto <= hoy ? 0 : 1
    return ta - tb || a.nombre.localeCompare(b.nombre, 'es')
  })
  const enEquipo = users.filter((u) => u.patrocinios)
  const yaEstan = new Set(todas.filter((p) => p.empresa_id != null).map((p) => String(p.empresa_id)))
  const empresaDe = (p) => p.empresa_id != null && companies.find((c) => String(c.id) === String(p.empresa_id))

  const tarjeta = (titulo, valor, sub, color) => (
    <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3">
      <p className="text-xs text-slate-500">{titulo}</p>
      <p className={`text-2xl font-bold tabular-nums ${color}`}>{valor}</p>
      {sub && <p className="text-xs text-[#5d6d86]">{sub}</p>}
    </div>
  )
  const pastilla = (activo) => `shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs border transition-colors ${
    activo ? 'bg-[#0e2d4d] text-white border-[#0e2d4d] font-bold' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 font-medium'}`

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)] flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[14rem]">
          <h2 className="text-lg font-bold flex items-center gap-2"><Handshake className="w-5 h-5 text-teal-300" />Patrocinios · {centro}</h2>
          <p className="mt-1 text-sm text-white/75">
            Empresas que pueden patrocinarnos y las que ya lo hicieron otros años. Solo lo ve el grupo de Patrocinios
            {enEquipo.length > 0 && <> ({enEquipo.map((u) => u.nombre.split(' ')[0]).join(', ')})</>} y los admins.
            Cada patrocinio firmado suma <strong className="text-white">+{puntos}</strong> puntos a quien lo consigue.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setImportando(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-[#0e2d4d] text-sm font-semibold hover:bg-slate-100">
            <Download className="w-4 h-4" />Importar de Empresas
          </button>
          <button onClick={() => setAbierto('nueva')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/40 text-white text-sm font-semibold hover:bg-white/[0.08]">
            <Plus className="w-4 h-4" />Añadir una
          </button>
        </div>
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {tarjeta('Firmados', firmados.length, recaudado ? euros(recaudado) : null, 'text-emerald-700')}
        {tarjeta('Negociando', enNegociacion, 'interesadas + en negociación', 'text-blue-700')}
        {tarjeta('En la lista', todas.length, `${todas.filter((p) => p.ya_patrocino).length} ya patrocinaron`, 'text-slate-900')}
      </div>

      <div className="flex gap-1.5 overflow-x-auto sin-barra pb-0.5">
        {GRUPOS_PAT.map((x) => (
          <button key={x.id} onClick={() => setGrupo(x.id)} className={pastilla(grupo === x.id)}>
            {x.anteriores && <Star className="w-3 h-3 inline -mt-0.5 mr-1" />}{x.label} · {todas.filter((p) => enGrupoPat(x, p)).length}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[12rem]">
          <Search className="w-4 h-4 text-[#5d6d86] absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar empresa, sector, contacto…"
            className="w-full pl-9 pr-3 py-2 rounded-full border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
        </div>
        <select value={persona} onChange={(e) => setPersona(e.target.value)} className="px-3 py-2 rounded-full border border-slate-300 text-sm bg-white">
          <option value="">Todo el equipo</option>
          <option value={me.id}>Las mías</option>
          <option value="__sin">Sin responsable</option>
          {users.filter((u) => u.id !== me.id && (u.patrocinios || esAdminRol(u.rol))).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] divide-y divide-slate-100">
        {lista === null ? <p className="p-6 text-sm text-[#5d6d86]">Cargando…</p>
          : visibles.length === 0 ? (
            <p className="p-6 text-sm text-[#5d6d86]">
              {todas.length === 0 ? 'Todavía no hay ninguna empresa. Pulsa «Importar de Empresas» para traer de golpe las que ya conocemos (históricas, muy interesadas…), o añade a mano las que nos patrocinaron otros años.' : 'Ninguna empresa con estos filtros.'}
            </p>
          ) : visibles.map((p) => {
            const e = estadoPat(p.estado)
            const toca = p.proximo_contacto && p.proximo_contacto <= hoy && !['firmado', 'rechazado'].includes(p.estado)
            return (
              <button key={p.id} onClick={() => setAbierto(p)} className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 flex items-start gap-3">
                <span className={`w-2.5 h-2.5 mt-1.5 rounded-full shrink-0 ${e.dot}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                    {p.nombre}
                    {p.ya_patrocino && <span title="Nos ha patrocinado algún año anterior" className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-700"><Star className="w-3 h-3 fill-amber-400 text-amber-500" />Ya patrocinó</span>}
                    {p.empresa_id && <Building2 title="Enlazada con una empresa del CRM" className="w-3.5 h-3.5 text-slate-400" />}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-1.5">
                    <span>{p.responsable ? nombre(p.responsable) || 'Alguien' : 'Sin responsable'}</span>
                    {p.sector && <span>· {p.sector}</span>}
                    {p.importe != null && <span className="text-slate-700 font-medium">· {euros(p.importe)}{p.tipo === 'especie' ? ' en especie' : ''}</span>}
                    {toca && <span className="text-rose-600 font-semibold">· toca contactar{p.proximo_contacto < hoy ? ` (desde el ${fechaCorta(p.proximo_contacto)})` : ' hoy'}</span>}
                  </p>
                  {empresaDe(p) && (
                    <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="text-[#5d6d86]">Prácticas:</span>
                      <Badge estadoId={empresaDe(p).estado} />
                      <span>{textoContacto(cont.mapa.get(String(p.empresa_id)))}</span>
                    </p>
                  )}
                  {p.antecedentes && <p className="text-xs text-[#5d6d86] mt-0.5 line-clamp-1">{p.antecedentes}</p>}
                </div>
                <span className={`shrink-0 whitespace-nowrap text-xs font-medium px-2 py-0.5 rounded border ${e.color}`}>{e.label}</span>
              </button>
            )
          })}
      </div>

      {abierto && (
        <FichaPatrocinio
          pat={abierto === 'nueva' ? null : abierto}
          centro={centro} me={me} users={users} companies={companies} contactos={cont.mapa} puntos={puntos} puedeBorrar={isAdmin}
          onSaved={(m) => { setAbierto(null); setRecarga((r) => r + 1); onAviso(m) }}
          onClose={() => setAbierto(null)}
          onAbrirEmpresa={(c) => { setAbierto(null); onAbrirEmpresa(c) }}
        />
      )}
      {importando && (
        <ImportarPatrocinios
          centro={centro} me={me} users={users} companies={companies} yaEstan={yaEstan} contactos={cont.mapa} falta={cont.falta}
          onHecho={(m) => { setImportando(false); setRecarga((r) => r + 1); setGrupo('marcha'); onAviso(m) }}
          onClose={() => { setImportando(false); setRecarga((r) => r + 1) }}
        />
      )}
    </div>
  )
}

// ---------- Grupos de trabajo: Eventos, Marketing y Patrocinios ----------
// Tabla grupos_miembros (migracion_grupos.sql). Los admins apuntan a la gente y le ponen los puntos
// de la rúbrica de Grupos de Trabajo (hasta RUBRICA_MAX según la dedicación), que cuentan en el
// ranking el día en que se valoran. Estar en Patrocinios da acceso a la sección Patrocinios.
const RUBRICA_MAX = 30
const GRUPOS_TRABAJO = [
  {
    id: 'eventos', label: 'Eventos', Icono: PartyPopper, color: 'text-violet-600 bg-violet-50 border-violet-200',
    titulo: 'Organiza los planes del centro',
    texto: 'Logística y coordinación de cada evento: pádel, cenas, quedadas y cualquier actividad que una al grupo. Reparto de tareas, reservas y seguimiento para que todo salga bien.',
  },
  {
    id: 'marketing', label: 'Marketing', Icono: Megaphone, color: 'text-sky-600 bg-sky-50 border-sky-200',
    titulo: 'Promociona los eventos de IAESTE',
    texto: 'Redes y LinkedIn: publicaciones, difusión y presencia online. Diseño y colocación de carteles por la universidad y material de captación.',
  },
  {
    id: 'patrocinios', label: 'Patrocinios', Icono: Handshake, color: 'text-amber-700 bg-amber-50 border-amber-200',
    titulo: 'Busca empresas patrocinadoras',
    texto: 'Identifica y contacta empresas que puedan patrocinar al centro y acompáñalas hasta la firma. Este grupo ve y trabaja la sección Patrocinios.',
  },
]
const grupoTrabajo = (id) => GRUPOS_TRABAJO.find((g) => g.id === id) || GRUPOS_TRABAJO[0]

// Puntos de la rúbrica de un centro, para el ranking: [{ id, usuario_id, grupo, puntos, valorado }]
async function traerGrupos(centro) {
  if (!centro) return []
  const { data, error } = await supabase.from('grupos_miembros').select('id, usuario_id, grupo, puntos, valorado').eq('centro', centro).gt('puntos', 0)
  return error ? [] : (data || [])
}

function GruposTrabajo({ me, users, centro, miembros, isAdmin, puntosPatrocinio, onCambio }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [anadir, setAnadir] = useState({})    // grupo → usuario elegido para apuntar
  const [borrador, setBorrador] = useState({}) // id de fila → puntos escritos sin guardar

  const hacer = async (fn, msg) => {
    setBusy(true); setErr('')
    const { error } = await fn()
    setBusy(false)
    if (error) { setErr(faltaTabla(error.message) ? 'Falta ejecutar migracion_grupos.sql en Supabase.' : error.code === '23505' ? 'Esa persona ya está en el grupo.' : error.message); return false }
    onCambio(msg)
    return true
  }
  const apuntar = (g) => {
    const uid = anadir[g]; if (!uid) return
    const u = users.find((x) => x.id === uid)
    hacer(() => supabase.from('grupos_miembros').insert({ centro: u?.centro || centro, grupo: g, usuario_id: uid }), `${u?.nombre || 'Apuntado'} → ${grupoTrabajo(g).label} ✓`)
    setAnadir((p) => ({ ...p, [g]: '' }))
  }
  const quitar = (m, nombre) => confirm(`¿Sacar a ${nombre} del grupo de ${grupoTrabajo(m.grupo).label}?${m.puntos ? ` Pierde sus ${m.puntos} puntos de la rúbrica.` : ''}${m.grupo === 'patrocinios' ? ' Dejará de ver la sección Patrocinios.' : ''}`)
    && hacer(() => supabase.from('grupos_miembros').delete().eq('id', m.id), 'Quitado del grupo')
  const guardarPuntos = async (m) => {
    const v = Math.max(0, Math.min(RUBRICA_MAX, parseInt(borrador[m.id], 10) || 0))
    if (await hacer(() => supabase.from('grupos_miembros').update({ puntos: v, valorado: hoyLocal() }).eq('id', m.id), 'Puntos guardados ✓')) {
      setBorrador((p) => { const n = { ...p }; delete n[m.id]; return n })
    }
  }

  const nombre = (id) => users.find((u) => u.id === id)?.nombre || 'Alguien'
  const mios = miembros.filter((m) => m.usuario_id === me.id)

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
        <h2 className="text-lg font-bold flex items-center gap-2"><Star className="w-5 h-5 text-teal-300" />Grupos de trabajo · {centro}</h2>
        <p className="mt-1 text-sm text-white/75">
          Cada grupo se valora con la rúbrica de Grupos de Trabajo: hasta <strong className="text-white">{RUBRICA_MAX} puntos</strong> según
          la dedicación, que suman en el ranking. En Patrocinios, además, cada patrocinio firmado suma <strong className="text-white">+{puntosPatrocinio}</strong> a quien lo cierra.
        </p>
        {!isAdmin && (
          <p className="mt-2 text-sm text-white/90">
            {mios.length
              ? <>Estás en {mios.map((m) => grupoTrabajo(m.grupo).label).join(' y ')}.</>
              : <>Todavía no estás en ningún grupo. Si quieres entrar en uno, díselo a un admin.</>}
          </p>
        )}
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}

      {GRUPOS_TRABAJO.map((g) => {
        const de = miembros.filter((m) => m.grupo === g.id && users.some((u) => u.id === m.usuario_id))
          .sort((a, b) => nombre(a.usuario_id).localeCompare(nombre(b.usuario_id), 'es'))
        const libres = users.filter((u) => !de.some((m) => m.usuario_id === u.id))
        const estoy = de.some((m) => m.usuario_id === me.id)
        return (
          <div key={g.id} className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden">
            <div className="p-5 flex items-start gap-3">
              <span className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${g.color}`}><g.Icono className="w-5 h-5" /></span>
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                  {g.label}
                  <span className="text-xs font-medium text-[#5d6d86]">{de.length} persona{de.length !== 1 ? 's' : ''}</span>
                  {estoy && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">Estás aquí</span>}
                </h3>
                <p className="text-sm font-medium text-slate-700 mt-0.5">{g.titulo}</p>
                <p className="text-sm text-slate-500 mt-0.5">{g.texto}</p>
                <p className="text-xs text-[#5d6d86] mt-1.5">
                  Hasta {RUBRICA_MAX} puntos por la rúbrica{g.id === 'patrocinios' && <> · +{puntosPatrocinio} por cada patrocinio firmado</>}
                </p>
              </div>
            </div>

            {isAdmin ? (
              <div className="border-t border-slate-100">
                {de.length === 0 && <p className="px-5 py-3 text-sm text-[#5d6d86]">Nadie en este grupo todavía.</p>}
                {de.map((m) => {
                  const n = nombre(m.usuario_id)
                  const editado = borrador[m.id] !== undefined
                  return (
                    <div key={m.id} className="px-5 py-2.5 flex items-center gap-3 border-b border-slate-100 last:border-0 flex-wrap">
                      <span className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">{n[0]?.toUpperCase()}</span>
                      <span className="flex-1 min-w-[8rem] text-sm text-slate-800">
                        {n}{m.usuario_id === me.id && <span className="text-[#5d6d86]"> (tú)</span>}
                        <span className="block text-xs text-[#5d6d86]">{m.valorado ? `Valorado el ${fechaCorta(m.valorado)}` : 'Sin valorar'}</span>
                      </span>
                      <label className="flex items-center gap-1.5 text-xs text-slate-500">
                        Rúbrica
                        <input type="number" min="0" max={RUBRICA_MAX} value={editado ? borrador[m.id] : m.puntos}
                          onChange={(e) => setBorrador((p) => ({ ...p, [m.id]: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') guardarPuntos(m) }}
                          className="w-14 px-2 py-1 rounded-lg border border-slate-300 text-sm text-right tabular-nums text-slate-900" />
                        / {RUBRICA_MAX}
                      </label>
                      {editado && (
                        <button onClick={() => guardarPuntos(m)} disabled={busy}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0e2d4d] text-white text-xs font-semibold disabled:opacity-40">
                          <Save className="w-3.5 h-3.5" />Guardar
                        </button>
                      )}
                      <button onClick={() => quitar(m, n)} disabled={busy} title="Sacar del grupo"
                        className="p-1.5 rounded-lg text-[#5d6d86] hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )
                })}
                <div className="px-5 py-3 bg-slate-50/70 flex flex-wrap items-center gap-2">
                  <select value={anadir[g.id] || ''} onChange={(e) => setAnadir((p) => ({ ...p, [g.id]: e.target.value }))}
                    className="flex-1 min-w-[10rem] px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white">
                    <option value="">Apuntar a alguien…</option>
                    {libres.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                  </select>
                  <button onClick={() => apuntar(g.id)} disabled={busy || !anadir[g.id]}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-slate-300 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                    <UserPlus className="w-4 h-4" />Apuntar
                  </button>
                </div>
              </div>
            ) : (
              <div className="border-t border-slate-100 px-5 py-3 flex flex-wrap gap-1.5">
                {de.length === 0 ? <p className="text-sm text-[#5d6d86]">Nadie en este grupo todavía.</p> : de.map((m) => (
                  <span key={m.id} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs ${m.usuario_id === me.id ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold' : 'bg-slate-100 text-slate-700'}`}>
                    {nombre(m.usuario_id)}
                    {m.usuario_id === me.id && m.valorado && <span className="font-normal text-emerald-700">· {m.puntos}/{RUBRICA_MAX} pts</span>}
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------- Plantilla de correo del centro (admin de centro o admin general) ----------
function PlantillaCorreo({ centro, centros, me, onChanged }) {
  const pl = plantillaDe(centros, centro)
  const CAMPOS = ['asunto', 'cuerpo', 'equipo', 'entidad', 'direccion', 'web', 'correo']
  const inicial = () => Object.fromEntries(CAMPOS.map((k) => [k, pl[k] || '']))
  const [f, setF] = useState(inicial)
  const [abierta, setAbierta] = useState(false)
  const [ver, setVer] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const clave = JSON.stringify([centro, CAMPOS.map((k) => pl[k])])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setF(inicial()); setMsg(''); setErr('') }, [clave])
  const cambiado = CAMPOS.some((k) => (f[k] || '') !== (pl[k] || ''))
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }))

  const guardar = async (valor) => {
    setBusy(true); setErr(''); setMsg('')
    const { error } = await supabase.rpc('guardar_plantilla_centro', { p_centro: centro, p_plantilla: valor })
    setBusy(false)
    if (error) {
      setErr(/function|schema cache/i.test(error.message) ? 'Falta ejecutar migracion_plantillas_correo.sql en Supabase.' : error.message)
      return
    }
    setMsg(valor ? 'Plantilla guardada ✓' : 'Vuelve a usar la plantilla por defecto ✓')
    onChanged()
  }
  const campo = 'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900'
  const etiqueta = 'block text-xs font-medium text-slate-500 mb-1'

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-5">
      <button onClick={() => setAbierta(!abierta)} className="w-full flex items-center justify-between gap-2 text-left">
        <h3 className="font-bold text-slate-900 flex items-center gap-2"><Send className="w-4 h-4 text-blue-600" />Plantilla de correo de {centro}</h3>
        <ChevronRight className={`w-4 h-4 text-[#5d6d86] transition-transform ${abierta ? 'rotate-90' : ''}`} />
      </button>
      <p className="text-xs text-slate-500 mt-1">
        Es lo que se copia al pulsar «Plantilla de contacto» en una empresa. Cada persona de {centro} la envía con su nombre en la firma.
        {!pl.propia && ' Ahora mismo usa la plantilla por defecto.'}
      </p>
      {abierta && (
        <div className="mt-4 space-y-3">
          <div>
            <label className={etiqueta}>Asunto</label>
            <input value={f.asunto} onChange={set('asunto')} className={campo} />
          </div>
          <div>
            <label className={etiqueta}>Texto del correo</label>
            <textarea value={f.cuerpo} onChange={set('cuerpo')} rows={14} className={`${campo} font-mono text-xs leading-relaxed`} />
            <p className="text-xs text-[#5d6d86] mt-1">
              Una línea en blanco separa párrafos · «- » al principio de la línea hace una viñeta · **texto** va en negrita · «---» es una línea separadora.
              Se rellenan solos: {'{contacto}'}, {'{mi_nombre}'}, {'{empresa}'}, {'{correo_centro}'}, {'{centro}'}.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={etiqueta}>Firma: equipo</label>
              <input value={f.equipo} onChange={set('equipo')} className={campo} placeholder="Equipo de Empresas IAESTE {centro}" />
            </div>
            <div>
              <label className={etiqueta}>Firma: nombre del comité</label>
              <input value={f.entidad} onChange={set('entidad')} className={campo} placeholder="IAESTE Telecomunicación Madrid" />
            </div>
            <div className="sm:col-span-2">
              <label className={etiqueta}>Firma: dirección (una línea por renglón)</label>
              <textarea value={f.direccion} onChange={set('direccion')} rows={2} className={campo} />
            </div>
            <div>
              <label className={etiqueta}>Firma: web</label>
              <input value={f.web} onChange={set('web')} className={campo} />
            </div>
            <div>
              <label className={etiqueta}>Correo del comité ({'{correo_centro}'})</label>
              <input value={f.correo} onChange={set('correo')} className={campo} placeholder="comite@gmail.com" />
            </div>
          </div>
          {err && <p className="text-sm text-rose-600">{err}</p>}
          {msg && <p className="text-sm text-emerald-700">{msg}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => guardar(f)} disabled={busy || !cambiado}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0e2d4d] text-white text-sm font-semibold disabled:opacity-40">
              <Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}
            </button>
            <button onClick={() => setVer(!ver)} className="px-4 py-2 rounded-full border border-slate-300 text-sm text-slate-600 hover:bg-slate-50">
              {ver ? 'Ocultar vista previa' : 'Vista previa'}
            </button>
            {pl.propia && (
              <button onClick={() => confirm(`¿Volver a la plantilla por defecto en ${centro}?`) && guardar(null)} disabled={busy}
                className="px-4 py-2 rounded-full border border-slate-300 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-40">
                Volver a la de por defecto
              </button>
            )}
          </div>
          {ver && (
            <div className="border border-slate-200 rounded-xl p-4 max-h-[32rem] overflow-y-auto bg-white">
              <p className="text-xs text-slate-500 mb-3"><strong>Asunto:</strong> {asuntoPlantilla({ nombre: 'Empresa de ejemplo' }, { ...pl, ...f })}</p>
              <div className="[&_ul]:list-disc [&_ul]:pl-6 [&_a]:text-blue-700 [&_a]:underline" dangerouslySetInnerHTML={{ __html: plantillaHtml({ nombre: 'Empresa de ejemplo', contacto: 'Laura' }, me.nombre, { ...pl, ...f }) }} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- Sistema de puntos del centro (admin de centro o admin general) ----------
function BaremoPuntos({ centro, baremo, onChanged }) {
  const inicial = () => ({ estados: { ...baremo.estados }, quincena: baremo.quincena, reunion: baremo.reunion, patrocinio: baremo.patrocinio })
  const [f, setF] = useState(inicial)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const clave = JSON.stringify([centro, baremo.estados, baremo.quincena, baremo.reunion, baremo.patrocinio])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setF(inicial()); setMsg(''); setErr('') }, [clave])
  const num = (v) => Math.max(0, Math.min(100, parseInt(v, 10) || 0))
  const cambiado = JSON.stringify([f.estados, f.quincena, f.reunion, f.patrocinio]) !== JSON.stringify([baremo.estados, baremo.quincena, baremo.reunion, baremo.patrocinio])

  const guardar = async (valor) => {
    setBusy(true); setErr(''); setMsg('')
    const { error } = await supabase.rpc('guardar_puntos_centro', { p_centro: centro, p_puntos: valor })
    setBusy(false)
    if (error) {
      setErr(/function|schema cache/i.test(error.message)
        ? 'Falta ejecutar migracion_puntos_por_centro.sql en Supabase.'
        : error.message)
      return
    }
    setMsg(valor ? 'Sistema de puntos guardado ✓' : 'Vuelve a usar el baremo por defecto ✓')
    onChanged()
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-5">
      <h3 className="font-bold text-slate-900 flex items-center gap-2"><Trophy className="w-4 h-4 text-amber-500" />Sistema de puntos de {centro}</h3>
      <p className="text-xs text-slate-500 mt-1">
        Puntos que vale cada empresa según su estado actual, para quien la tiene asignada. Solo afecta a {centro}: cada centro tiene el suyo.
        {!baremo.propio && ' Ahora mismo usa el baremo por defecto.'}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mt-4">
        {ESTADOS.filter((e) => !e.oculto).map((e) => (
          <label key={e.id} className="flex items-center justify-between gap-3 text-sm">
            <span className={`px-2 py-0.5 rounded border text-xs font-medium ${e.color}`}>{e.label}</span>
            <input type="number" min="0" max="100" value={f.estados[e.id] ?? 0}
              onChange={(ev) => setF((p) => ({ ...p, estados: { ...p.estados, [e.id]: num(ev.target.value) } }))}
              className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-sm text-right tabular-nums" />
          </label>
        ))}
        <label className="flex items-center justify-between gap-3 text-sm sm:col-span-2 border-t border-slate-100 pt-3 mt-1">
          <span className="text-slate-700">Seguimiento quincenal cumplido <span className="text-[#5d6d86]">(0 = desactivado en este centro: sin aviso ni puntos)</span></span>
          <input type="number" min="0" max="100" value={f.quincena}
            onChange={(ev) => setF((p) => ({ ...p, quincena: num(ev.target.value) }))}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-sm text-right tabular-nums" />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm sm:col-span-2">
          <span className="text-slate-700">Ir a una reunión <span className="text-[#5d6d86]">(valor por defecto al crearla)</span></span>
          <input type="number" min="0" max="100" value={f.reunion}
            onChange={(ev) => setF((p) => ({ ...p, reunion: num(ev.target.value) }))}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-sm text-right tabular-nums" />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm sm:col-span-2">
          <span className="text-slate-700">Patrocinio firmado <span className="text-[#5d6d86]">(para quien lo consigue)</span></span>
          <input type="number" min="0" max="500" value={f.patrocinio}
            onChange={(ev) => setF((p) => ({ ...p, patrocinio: Math.max(0, Math.min(500, parseInt(ev.target.value, 10) || 0)) }))}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-sm text-right tabular-nums" />
        </label>
      </div>
      {err && <p className="text-sm text-rose-600 mt-3">{err}</p>}
      {msg && <p className="text-sm text-emerald-700 mt-3">{msg}</p>}
      <div className="flex flex-wrap gap-2 mt-4">
        <button onClick={() => guardar({ estados: f.estados, quincena: f.quincena, reunion: f.reunion, patrocinio: f.patrocinio })} disabled={busy || !cambiado}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0e2d4d] text-white text-sm font-semibold disabled:opacity-40">
          <Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}
        </button>
        {baremo.propio && (
          <button onClick={() => confirm(`¿Volver al baremo por defecto en ${centro}?`) && guardar(null)} disabled={busy}
            className="px-4 py-2 rounded-full border border-slate-300 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-40">
            Volver al de por defecto
          </button>
        )}
      </div>
      <p className="text-xs text-[#5d6d86] mt-3">Al cambiarlo se recalculan los puntos de todo el periodo con el baremo nuevo.</p>
    </div>
  )
}

// ---------- Equipo (solo admin) ----------
function Equipo({ users, pendientes = [], centro, isSuper, centros = [], companies, me, baremo = PUNTOS_DEFECTO, onChanged }) {
  const [err, setErr] = useState('')
  const [asignando, setAsignando] = useState('')
  const cuenta = (id) => companies.filter((c) => c.responsable === id).length
  const sinContactar = (id) => companies.filter((c) => c.responsable === id && c.estado === 'sin_contactar').length
  // Los lotes salen primero de las libres del centro de la persona y, si no llegan, se completan con el bote común.
  // Las históricas no entran en los lotes: solo se asignan a mano desde la ficha
  const sinDueno = companies.filter((c) => !c.responsable && c.estado === 'sin_contactar' && !c.historica)
  const libresBote = sinDueno.filter((c) => !c.centro)
  const libresDe = (cen) => sinDueno.filter((c) => c.centro === cen)
  const barajar = (lista) => {
    const azar = [...lista]
    for (let i = azar.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [azar[i], azar[j]] = [azar[j], azar[i]] }
    return azar
  }

  const asignarLote = async (u) => {
    setErr(''); setAsignando(u.id)
    // Se eligen al azar (no por orden alfabético), para que no se agoten primero las que empiezan por A
    const ids = [...barajar(libresDe(u.centro || 'TLMA')), ...barajar(libresBote)].slice(0, LOTE).map((c) => c.id)
    if (ids.length === 0) {
      setErr('No quedan empresas sin asignar en estado «Sin contactar».')
      setAsignando('')
      return
    }
    const { error } = await supabase
      .from('empresas')
      .update({ responsable: u.id, actualizado_por: me.nombre })
      .in('id', ids)
      .is('responsable', null)
    setAsignando('')
    if (error) setErr(error.message)
    else onChanged()
  }

  // Quitar lote: devuelve al bote común hasta LOTE empresas que esa persona tenga
  // «Sin contactar». Las que ya tienen seguimiento y las históricas no se tocan.
  const quitables = (id) => companies.filter((c) => c.responsable === id && c.estado === 'sin_contactar' && !c.historica)
  const quitarLote = async (u) => {
    setErr('')
    const ids = quitables(u.id).slice(-LOTE).map((c) => c.id)
    if (ids.length === 0) {
      setErr(`${u.nombre} no tiene empresas «Sin contactar» que se le puedan quitar.`)
      return
    }
    if (!confirm(`¿Quitar ${ids.length} empresa${ids.length !== 1 ? 's' : ''} sin contactar a ${u.nombre}? Volverán al bote común.`)) return
    setAsignando(u.id)
    const { error } = await supabase
      .from('empresas')
      .update({ responsable: null, actualizado_por: me.nombre })
      .in('id', ids)
      .eq('estado', 'sin_contactar')
    setAsignando('')
    if (error) setErr(error.message)
    else onChanged()
  }

  const [passDe, setPassDe] = useState(null)   // usuario al que se le pone contraseña temporal
  const [passTmp, setPassTmp] = useState('')
  const [passOk, setPassOk] = useState('')
  const [passErr, setPassErr] = useState('') // el error va dentro de la ventana (si no, queda tapado detrás)
  const [passBusy, setPassBusy] = useState(false)
  const abrirTemporal = (u) => { setPassDe(u); setPassTmp(''); setPassOk(''); setPassErr('') }
  const ponerTemporal = async () => {
    if (passBusy) return
    setErr(''); setPassOk(''); setPassErr('')
    { const prob = problemaPass(passTmp); if (prob) { setPassErr(prob); return } }
    setPassBusy(true)
    const { error } = await supabase.rpc('admin_poner_contrasena', { p_usuario: passDe.id, p_contrasena: passTmp })
    setPassBusy(false)
    if (error) { setPassErr(`No se ha podido cambiar: ${error.message}`); return }
    setPassOk(`Listo: ${passDe.nombre} ya puede entrar con «${passTmp}». Dile que la cambie con el icono de la llave, arriba a la derecha.`)
    setPassDe(null); setPassTmp('')
  }

  const cambiarPerfil = async (u, patch) => {
    setErr('')
    if (patch.centro && !confirm(`¿Pasar a ${u.nombre} a ${patch.centro}? Sus empresas asignadas se irán con esa persona a ${patch.centro}.`)) return
    const { error } = await supabase.from('profiles').update(patch).eq('id', u.id)
    if (error) setErr(error.message)
    else onChanged()
  }
  const cambiarRol = (u, rol) => cambiarPerfil(u, { rol })
  // Patrocinios es un grupo de trabajo (migracion_grupos.sql); sin esa tabla, se usa la casilla del perfil
  const cambiarGrupoPat = async (u) => {
    setErr('')
    const { error } = u.patrocinios
      ? await supabase.from('grupos_miembros').delete().eq('grupo', 'patrocinios').eq('usuario_id', u.id)
      : await supabase.from('grupos_miembros').insert({ centro: u.centro || 'TLMA', grupo: 'patrocinios', usuario_id: u.id })
    if (error && faltaTabla(error.message)) return cambiarPerfil(u, { patrocinios: !u.patrocinios })
    if (error) setErr(error.message)
    else onChanged()
  }
  // Borra la cuenta entera (perfil + email): podrá volver a registrarse con el mismo email.
  // Sus empresas vuelven a quedar sin asignar y su historial se conserva.
  const borrarUsuario = async (u) => {
    if (!confirm(`¿Borrar a ${u.nombre} del CRM?\n\nSe borra su cuenta y su email, y sus ${cuenta(u.id)} empresas quedan sin asignar. El historial de las empresas se conserva. Podrá volver a registrarse con el mismo email.`)) return
    setErr('')
    const { error } = await supabase.rpc('admin_borrar_usuario', { p_usuario: u.id })
    if (error) setErr(/function|schema cache/i.test(error.message) ? 'Falta ejecutar migracion_borrar_usuarios.sql en Supabase.' : error.message)
    else onChanged()
  }
  // Cuentas nuevas: hasta que se aprueban no ven nada (lo impide la base de datos, no solo la web)
  const aprobar = async (u) => {
    setErr('')
    const { data, error } = await supabase.from('profiles').update({ aprobado: true }).eq('id', u.id).select('id')
    if (error) setErr(error.message)
    else if (!data?.length) setErr(`No tienes permiso para aprobar a ${u.nombre}.`)
    else onChanged()
  }
  const rechazar = async (u) => {
    if (!confirm(`¿Rechazar a ${u.nombre}? Se borra su cuenta. Podrá volver a registrarse, pero tendrás que aprobarla.`)) return
    setErr('')
    const { error } = await supabase.rpc('admin_borrar_usuario', { p_usuario: u.id })
    if (error) setErr(error.message)
    else onChanged()
  }
  const selCentro = (u) => isSuper && centros.length > 1 && (
    <select value={u.centro || ''} onChange={(e) => cambiarPerfil(u, { centro: e.target.value })} disabled={u.id === me.id}
      title="Centro de esta persona" className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white disabled:opacity-50">
      {centros.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}
    </select>
  )
  const miCentro = centro || me.centro || 'TLMA'
  const deMiCentro = companies.filter((c) => !c.centro || c.centro === miCentro)
  // Un admin de centro no puede tocar a un admin general ni nombrarlo
  const rolesQuePuedo = ROLES.filter(([id]) => isSuper || id !== 'superadmin')

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <Cabecera Icono={Users} titulo={`Equipo · ${miCentro}`}>
        <details className="mt-1 text-sm text-white/80">
          <summary className="cursor-pointer select-none font-medium">Cómo funciona esta pestaña</summary>
          <p className="mt-2">
        {isSuper
          ? <>Eres <strong>admin general</strong>: estás viendo <strong>{miCentro}</strong>; cambia de centro con las pestañas de centro en Empresas. Puedes mover gente de centro y nombrar admins de centro o generales. </>
          : <>Eres <strong>admin de centro</strong> de {miCentro}: gestionas a tu gente y repartes empresas del bote solo a personas de {miCentro}. </>}
        Para incorporar a alguien: pídele que se <strong>registre</strong> en esta misma página. Aparecerá aquí
        como pendiente y no verá nada hasta que pulses <strong>Aprobar</strong>. Después podrás asignarle empresas o hacerle admin. Si alguien olvida su contraseña,
        pulsa la llave junto a su nombre para ponerle una temporal. Para borrar a alguien, pulsa la papelera: se borra su cuenta y podrá volver a registrarse con el mismo email.
          </p>
        </details>
      </Cabecera>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {passOk && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{passOk}</p>}

      {pendientes.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-3">
          <div>
            <h3 className="font-bold text-amber-900">Cuentas por aprobar · {pendientes.length}</h3>
            <p className="text-xs text-amber-900/80 mt-0.5">Aprueba solo a quien conozcas: el nombre lo escribe cada uno al registrarse.</p>
          </div>
          {pendientes.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 bg-white border border-amber-200 rounded-xl px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">{u.nombre}</p>
                <p className="text-xs text-slate-500">{u.centro || 'Sin centro'}{u.creado ? ` · se registró el ${new Date(u.creado).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => rechazar(u)} className="px-3 py-1.5 rounded-full border border-slate-300 text-sm text-slate-600 hover:bg-slate-50">Rechazar</button>
                <button onClick={() => aprobar(u)} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#0e2d4d] text-white text-sm font-semibold"><Check className="w-4 h-4" />Aprobar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <GraficaEmpresas users={users} companies={deMiCentro} />

      <Actividad users={users} companies={companies} baremo={baremo} centro={miCentro} />

      {centros.length > 0 && <BaremoPuntos centro={miCentro} baremo={baremo} onChanged={onChanged} />}

      <PlantillaCorreo centro={miCentro} centros={centros} me={me} onChanged={onChanged} />

      <p className="text-xs text-slate-500 px-1">
        Empresas libres «Sin contactar»: <strong>{libresDe(miCentro).length}</strong> de {miCentro} y <strong>{libresBote.length}</strong> en el bote común, compartido con todos los centros (sin contar las históricas, que se asignan a mano desde su ficha).
        El botón <strong>+{LOTE}</strong> reparte {LOTE} al azar a esa persona, primero de las libres de {miCentro} y, si no llegan, del bote común; <strong>−{LOTE}</strong> le quita {LOTE} de las que aún tiene sin contactar (vuelven al bote).
      </p>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden">
        {users.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-100 last:border-0">
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold ${u.rol === 'superadmin' ? 'bg-[#0e2d4d] text-white' : u.rol === 'admin' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                {u.nombre[0]?.toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                  {u.nombre}
                  {esAdminRol(u.rol) && <Shield className={`w-3.5 h-3.5 ${u.rol === 'superadmin' ? 'text-[#0e2d4d] fill-[#0e2d4d]/20' : 'text-blue-600'}`} />}
                  {u.rol === 'superadmin' && <span className="text-xs text-[#0e2d4d] font-semibold">General</span>}
                  {u.id === me.id && <span className="text-xs text-[#5d6d86]">(tú)</span>}
                </p>
                <p className="text-xs text-slate-500">
                  {cuenta(u.id)} asignada{cuenta(u.id) !== 1 ? 's' : ''} ·{' '}
                  <span className={sinContactar(u.id) === 0 ? 'text-amber-700 font-semibold' : ''}>
                    {sinContactar(u.id)} sin contactar
                  </span>
                </p>
              </div>
            </div>
            <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
              <button
                onClick={() => asignarLote(u)}
                disabled={asignando === u.id || libresDe(u.centro || 'TLMA').length + libresBote.length === 0}
                title={`Asignarle ${LOTE} empresas sin contactar: primero las libres del centro y, si faltan, del bote común`}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 ${
                  sinContactar(u.id) === 0
                    ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />+{LOTE}
              </button>
              <button
                onClick={() => quitarLote(u)}
                disabled={asignando === u.id || quitables(u.id).length === 0}
                title={`Quitarle ${LOTE} empresas sin contactar y devolverlas al bote común`}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
              >
                <UserMinus className="w-3.5 h-3.5" />−{LOTE}
              </button>
              {u.id !== me.id && (
                <button onClick={() => abrirTemporal(u)} title="Ponerle una contraseña temporal"
                  className="p-1.5 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50">
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
              )}
            <button onClick={() => cambiarPerfil(u, { secretaria: !u.secretaria })}
              title={u.secretaria ? 'Quitarle la secretaría (deja de poder crear reuniones y pasar lista)' : 'Hacerle secretaria/o: podrá crear reuniones y pasar lista'}
              className={`px-2 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${u.secretaria ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-slate-300 text-slate-500 hover:bg-slate-50'}`}>
              <CalendarCheck className="w-3.5 h-3.5" />Secretaría
            </button>
            <button onClick={() => cambiarGrupoPat(u)}
              title={u.patrocinios ? 'Sacarle del grupo de Patrocinios (deja de ver Comité → Patrocinios)' : 'Meterle en el grupo de Patrocinios: verá y editará Comité → Patrocinios'}
              className={`px-2 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${u.patrocinios ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-slate-300 text-slate-500 hover:bg-slate-50'}`}>
              <Handshake className="w-3.5 h-3.5" />Patrocinios
            </button>
            {selCentro(u)}
            <select
              value={u.rol}
              onChange={(e) => cambiarRol(u, e.target.value)}
              disabled={u.id === me.id || (!isSuper && u.rol === 'superadmin')}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white disabled:opacity-50"
            >
              {(u.rol === 'superadmin' && !isSuper ? ROLES : rolesQuePuedo).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            {u.id !== me.id && (isSuper || u.rol !== 'superadmin') && (
              <button onClick={() => borrarUsuario(u)} title="Borrar del CRM (podrá volver a registrarse)"
                className="ml-auto sm:ml-0 w-10 sm:w-auto inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-300 text-[#5d6d86] hover:text-rose-600 hover:bg-rose-50">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            </div>
          </div>
        ))}
      </div>

      {passDe && (
        <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={() => setPassDe(null)}>
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-bold text-slate-900">Contraseña temporal para {passDe.nombre}</h2>
            <p className="text-xs text-slate-500">Su contraseña actual dejará de valer. Pásale la temporal por privado y pídele que la cambie al entrar.</p>
            <Input value={passTmp} autoFocus onChange={(e) => { setPassTmp(e.target.value); setPassErr('') }} placeholder={`Mínimo ${PASS_MIN} caracteres, con letras y números`} onKeyDown={(e) => e.key === 'Enter' && ponerTemporal()} />
            {passErr && <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{passErr}</p>}
            <div className="flex gap-2 justify-end">
              <Btn variant="ghost" onClick={() => setPassDe(null)}>Cancelar</Btn>
              <Btn onClick={ponerTemporal} disabled={passBusy}>{passBusy ? 'Cambiando…' : 'Cambiar contraseña'}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------- Aviso de la quincena en curso (para cada persona) ----------
function MiQuincena({ me, companies, onAbrir, puntos = PUNTOS.quincena }) {
  const mias = companies.filter((c) => c.responsable === me.id)
  const clave = mias.map((c) => `${c.id}:${c.estado}:${c.actualizado || ''}`).join('|')
  const [q, setQ] = useState(null)

  useEffect(() => {
    let vivo = true
    const hoy = HOY()
    const ids = mias.map((c) => c.id)
    if (ids.length === 0) { setQ(null); return }
    const trozos = []
    for (let i = 0; i < ids.length; i += 100) trozos.push(ids.slice(i, i + 100))
    Promise.all([traerIdsResponsable(), ...trozos.map((t) => traerTodo(() => supabase
      .from('historial')
      .select('id, empresa_id, usuario_id, accion, detalle, estado_nuevo, creado')
      .in('empresa_id', t)
      .order('creado', { ascending: true })
      .order('id', { ascending: true })))])
      .then(([ids, ...partes]) => {
        if (!vivo) return
        const qs = evaluarQuincenas(conIds(partes.flat(), ids), mias, hoy, [me])[me.id] || []
        setQ(qs.find((x) => x.enCurso) || null)
      })
      .catch(() => vivo && setQ(null))
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id, clave])

  if (!q || q.total === 0 || !puntos) return null
  const ultimo = diaMas(q.fin, -1)
  const dia = new Date(ultimo + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
  return q.cumple ? (
    <div className="flex items-start gap-2.5 mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      <Trophy className="w-4 h-4 mt-0.5 shrink-0" />
      <p>
        <strong>Seguimiento de la quincena hecho</strong> ({q.hechas}/{q.total} empresas).
        Los +{puntos} puntos se suman al cerrar la quincena, el {dia}.
      </p>
    </div>
  ) : (
    <div className="flex items-start gap-2.5 mb-4 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
      <CalendarClock className="w-4 h-4 mt-0.5 shrink-0" />
      <div>
        <p>
          <strong>Seguimiento quincenal: {q.hechas}/{q.total}.</strong>{' '}
          Vuelve a llamar (y apúntalo con una nota o un cambio de estado) a estas empresas antes del final del {dia} y te llevas +{puntos}:
        </p>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {q.faltan.map((c) => (
            <button key={c.id} onClick={() => onAbrir(companies.find((x) => x.id === c.id) || c)}
              className="px-2.5 py-1 rounded-full border border-indigo-200 bg-white text-xs font-medium text-indigo-700 hover:bg-indigo-100">
              {c.nombre}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------- Seguimiento (solo admin): últimos cambios del CRM ----------
// Sale del historial, así que cada entrada conserva la nota que se escribió EN ESE MOMENTO:
// aunque la empresa cambie luego de estado o tenga notas nuevas, lo ya escrito no cambia.
// Selector de empresa con búsqueda por nombre o CIF (hay cientos: un <select> sería inmanejable)
function BuscadorEmpresa({ companies, valor, onCambiar, placeholder = 'Todas las empresas' }) {
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)
  if (valor) {
    return (
      <span className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg border border-blue-600 bg-blue-50 text-blue-700 text-xs font-medium max-w-[16rem]">
        <Building2 className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">{valor.nombre}</span>
        <button onClick={() => { onCambiar(null); setTexto('') }} title="Quitar filtro de empresa" className="p-0.5 rounded hover:bg-blue-100">
          <X className="w-3.5 h-3.5" />
        </button>
      </span>
    )
  }
  const q = texto.trim().toLowerCase()
  const qCif = cifNorm(texto)
  const sugerencias = q
    ? companies.filter((c) => (c.nombre || '').toLowerCase().includes(q) || (qCif.length >= 3 && cifNorm(c.cif).includes(qCif))).slice(0, 8)
    : []
  return (
    <div className="relative min-w-[11rem]">
      <Building2 className="w-3.5 h-3.5 text-[#5d6d86] absolute left-2.5 top-1/2 -translate-y-1/2" />
      <input value={texto} onChange={(e) => { setTexto(e.target.value); setAbierto(true) }}
        onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={(e) => { if (e.key === 'Enter' && sugerencias[0]) onCambiar({ id: sugerencias[0].id, nombre: sugerencias[0].nombre }) }}
        placeholder={placeholder}
        className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
      {abierto && q && (
        <ul className="absolute z-20 mt-1 left-0 w-72 max-w-[80vw] bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-xs">
          {sugerencias.length === 0 ? (
            <li className="px-3 py-2 text-[#5d6d86]">Ninguna empresa coincide</li>
          ) : sugerencias.map((c) => (
            <li key={c.id}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => onCambiar({ id: c.id, nombre: c.nombre })}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full shrink-0 ${estadoDe(c.estado).dot}`} />
                <span className="truncate text-slate-800">{c.nombre}</span>
                {c.cif && <span className="ml-auto text-[#5d6d86] shrink-0">{c.cif}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Con una empresa elegida se ve TODO su historial (sin límite de días): cuándo la contactó cada
// persona y cómo (el estado al que la pasó —mail, llamada sin respuesta…— y la nota que escribió).
// Se puede combinar con el filtro de persona.
function Seguimiento({ users, companies, nombreDe, version, onAbrir }) {
  const [dias, setDias] = useState(7)
  const [persona, setPersona] = useState('')
  const [empresa, setEmpresa] = useState(null) // { id, nombre } | null
  const [tipo, setTipo] = useState('seguimientos') // 'seguimientos' (notas y estados) | 'todo'
  const [soloTarde, setSoloTarde] = useState(false)  // solo los seguimientos de a partir de las 18:00
  const [busca, setBusca] = useState('')
  const [filas, setFilas] = useState(null)
  const [err, setErr] = useState('')
  const [recarga, setRecarga] = useState(0) // sube al corregir un seguimiento
  const [tope, setTope] = useState(60) // cuántos se pintan; «Ver más» enseña el resto
  useEffect(() => setTope(60), [dias, persona, empresa?.id, tipo, soloTarde, busca])

  useEffect(() => {
    // Al recargar tras corregir una nota no se vacía la lista, para no perder el sitio
    if (!recarga) setFilas(null)
    setErr('')
    traerTodo(() => {
      let q = supabase
        .from('historial')
        .select('*') // incluye editado / editado_por si ya se ha ejecutado migracion_editar_seguimiento.sql
      q = empresa ? q.eq('empresa_id', empresa.id) : q.gte('creado', sumarDias(dias === 1 ? -1 : 1 - dias) + 'T00:00:00')
      return q.order('creado', { ascending: false }).order('id', { ascending: false })
    })
      .then(setFilas)
      .catch((e) => { setErr(e.message); setFilas([]) })
  }, [dias, empresa?.id, version, recarga])

  const esSeguimiento = (h) => h.accion === 'estado' || h.accion === 'nota'
  // Un cambio de estado y su nota se guardan como dos filas con la misma clave: se juntan en una
  const entradas = (() => {
    if (!filas) return []
    const notaDe = new Map(filas.filter((h) => h.accion === 'nota').map((h) => [claveSeg(h), h]))
    const conEstado = new Set(filas.filter((h) => h.accion === 'estado').map(claveSeg))
    const out = []
    for (const h of filas) {
      if (h.accion === 'estado') { const n = notaDe.get(claveSeg(h)); out.push({ ...h, texto: n?.detalle || '', nota: n }) }
      else if (h.accion === 'nota') { if (!conEstado.has(claveSeg(h))) out.push({ ...h, texto: h.detalle, nota: h }) }
      else out.push(h)
    }
    const q = busca.trim().toLowerCase()
    const equipo = new Set(users.map((u) => u.id)) // solo movimientos de la gente del centro
    return out
      // Con una empresa elegida se ve todo su historial, aunque la llevara alguien de otro centro antes
      .filter((h) => empresa || equipo.has(h.usuario_id))
      .filter((h) => tipo === 'todo' || h.accion === 'estado' || h.accion === 'nota')
      .filter((h) => !persona || h.usuario_id === persona)
      .filter((h) => !q || (h.empresa_nombre || '').toLowerCase().includes(q) || (h.texto || '').toLowerCase().includes(q))
      .filter((h) => !soloTarde || (esSeguimiento(h) && esTarde(h.creado)))
  })()
  const nTarde = entradas.filter((h) => esSeguimiento(h) && esTarde(h.creado)).length

  // Agrupadas por día
  const totalDia = {}
  for (const h of entradas) { const d = isoDia(new Date(h.creado)); totalDia[d] = (totalDia[d] || 0) + 1 }
  const porDia = []
  for (const h of entradas.slice(0, tope)) {
    const d = isoDia(new Date(h.creado))
    if (!porDia.length || porDia[porDia.length - 1].dia !== d) porDia.push({ dia: d, items: [] })
    porDia[porDia.length - 1].items.push(h)
  }
  const tituloDia = (d) => d === HOY() ? 'Hoy' : d === sumarDias(-1) ? 'Ayer'
    : new Date(d + 'T00:00:00').toLocaleDateString('es-ES', {
      weekday: 'long', day: 'numeric', month: 'long',
      ...(d.slice(0, 4) !== HOY().slice(0, 4) ? { year: 'numeric' } : {}), // con todo el historial puede haber otros años
    })
  const hora = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  const empresaDe = (id) => companies.find((c) => c.id === id)
  const fechaHora = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  // Resumen de la empresa elegida: contactos (notas y cambios de estado) por persona
  const resumen = (() => {
    if (!empresa || !filas) return null
    const contactos = entradas.filter((h) => h.accion === 'estado' || h.accion === 'nota') // ya vienen de más nuevo a más viejo
    const porPersona = new Map()
    for (const h of contactos) {
      const p = porPersona.get(h.usuario_id) || { nombre: h.usuario_nombre || 'Alguien', n: 0, ultimo: h, primero: h }
      p.n++; p.primero = h
      porPersona.set(h.usuario_id, p)
    }
    return {
      total: contactos.length,
      primero: contactos[contactos.length - 1] || null,
      ultimo: contactos[0] || null,
      personas: [...porPersona.values()],
    }
  })()
  const empActual = empresa && empresaDe(empresa.id)
  const elegirEmpresa = (id, nombre) => { setEmpresa({ id, nombre }); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <Cabecera Icono={History} titulo="Últimos cambios del CRM">
        <p className="mt-1 text-sm text-white/75">Quién ha contactado con cada empresa y qué se apuntó en ese momento.</p>
      </Cabecera>
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-5">
        <div className="flex flex-wrap items-center gap-2">
          {empresa ? (
            <span className="px-2.5 py-1 rounded-lg border border-[#0e2d4d] bg-[#0e2d4d] text-white font-medium text-xs">Todo su historial</span>
          ) : [[1, 'Hoy y ayer'], [7, '7 días'], [30, '30 días']].map(([n, label]) => (
            <button key={n} onClick={() => setDias(n)}
              className={`px-2.5 py-1 rounded-lg border text-xs ${dias === n ? 'border-[#0e2d4d] bg-[#0e2d4d] text-white font-medium' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
              {label}
            </button>
          ))}
          <span className="hidden sm:block w-px h-5 bg-slate-200 mx-1" />
          <BuscadorEmpresa companies={companies} valor={empresa} onCambiar={setEmpresa} />
          <select value={persona} onChange={(e) => setPersona(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white">
            <option value="">Todo el equipo</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white">
            <option value="seguimientos">Notas y cambios de estado</option>
            <option value="todo">Todos los movimientos</option>
          </select>
          <div className="relative flex-1 max-sm:basis-full min-w-[10rem]">
            <Search className="w-3.5 h-3.5 text-[#5d6d86] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={empresa ? 'Buscar en las notas…' : 'Buscar empresa o nota…'}
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1"><Moon className="w-3.5 h-3.5 text-violet-600" />En morado, los seguimientos registrados a partir de las {HORA_TARDE}:00.</span>
          {(nTarde > 0 || soloTarde) && (
            <button onClick={() => setSoloTarde(!soloTarde)}
              className={`px-2.5 py-1 rounded-full border font-medium ${soloTarde ? 'bg-violet-600 text-white border-violet-600' : 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100'}`}>
              {soloTarde ? 'Ver todos' : `Ver solo esos · ${nTarde}`}
            </button>
          )}
        </div>
      </div>

      {resumen && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="w-4 h-4 text-[#5d6d86]" />
            {empActual ? (
              <button onClick={() => onAbrir(empActual)} className="font-bold text-slate-900 hover:underline text-left">{empActual.nombre}</button>
            ) : (
              <span className="font-bold text-[#5d6d86] line-through" title="Empresa eliminada">{empresa.nombre}</span>
            )}
            {empActual && (
              <span className={`px-1.5 py-0.5 rounded border text-xs font-medium ${estadoDe(empActual.estado).color}`}>{estadoDe(empActual.estado).label}</span>
            )}
            {empActual && <span className="text-xs text-slate-500">· Responsable: {empActual.responsable ? nombreDe(empActual.responsable) : 'sin asignar'}</span>}
          </div>
          {resumen.total === 0 ? (
            <p className="text-sm text-[#5d6d86]">{persona ? 'Esta persona no ha registrado' : 'Nadie ha registrado todavía'} ningún contacto con esta empresa.</p>
          ) : (
            <>
              <p className="text-sm text-slate-600">
                <strong className="text-slate-900">{resumen.total}</strong> contacto{resumen.total !== 1 ? 's' : ''} registrado{resumen.total !== 1 ? 's' : ''}
                {resumen.total > 1 && <> · primero el {fechaHora(resumen.primero.creado)}</>}
                {' '}· último el {fechaHora(resumen.ultimo.creado)}
              </p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-[#5d6d86]">
                    <th className="font-medium pb-1">Persona</th>
                    <th className="font-medium pb-1 text-right">Contactos</th>
                    <th className="font-medium pb-1 pl-3">Último</th>
                    <th className="font-medium pb-1 pl-3 hidden sm:table-cell">Cómo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resumen.personas.map((p) => (
                    <tr key={p.ultimo.usuario_id}>
                      <td className="py-1.5 text-slate-800">{p.nombre}</td>
                      <td className="py-1.5 text-right tabular-nums">{p.n}</td>
                      <td className="py-1.5 pl-3 text-slate-600 whitespace-nowrap">{fechaHora(p.ultimo.creado)}</td>
                      <td className="py-1.5 pl-3 hidden sm:table-cell">
                        {p.ultimo.accion === 'estado' && p.ultimo.estado_nuevo
                          ? <span className={`px-1.5 py-0.5 rounded border text-xs font-medium ${estadoDe(p.ultimo.estado_nuevo).color}`}>{estadoDe(p.ultimo.estado_nuevo).label}</span>
                          : <span className="text-xs text-slate-500">Nota</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      {err && <p className="text-sm text-rose-600">{err}</p>}
      {filas === null ? (
        <p className="text-sm text-[#5d6d86] px-1">Cargando…</p>
      ) : porDia.length === 0 ? (
        empresa ? null : <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-sm text-[#5d6d86]">No hay cambios en este periodo.</div>
      ) : porDia.map(({ dia, items }) => (
        <div key={dia}>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1 mb-2 first-letter:uppercase">
            {tituloDia(dia)} <span className="text-[#5d6d86] font-normal normal-case">· {totalDia[dia]}</span>
          </p>
          <ol className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] divide-y divide-slate-100 overflow-hidden">
            {items.map((h) => {
              const emp = empresaDe(h.empresa_id)
              const tarde = esSeguimiento(h) && esTarde(h.creado)
              return (
                <li key={h.id} className={`px-4 py-3 text-sm ${tarde ? 'bg-violet-50 border-l-4 border-violet-500 pl-3' : ''}`}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {tarde
                      ? <span className="text-xs text-violet-700 font-bold tabular-nums w-10 shrink-0 inline-flex items-center gap-0.5" title={TituloTarde}>{hora(h.creado)}<Moon className="w-3 h-3" /></span>
                      : <span className="text-xs text-[#5d6d86] tabular-nums w-10 shrink-0">{hora(h.creado)}</span>}
                    {emp ? (
                      <button onClick={() => onAbrir(emp)} className="font-semibold text-slate-900 hover:underline text-left">{h.empresa_nombre || emp.nombre}</button>
                    ) : (
                      <span className="font-semibold text-[#5d6d86] line-through" title="Empresa eliminada">{h.empresa_nombre || '(empresa eliminada)'}</span>
                    )}
                    {!empresa && (
                      <button onClick={() => elegirEmpresa(h.empresa_id, h.empresa_nombre || emp?.nombre || '(empresa eliminada)')}
                        title="Ver todo el seguimiento de esta empresa"
                        className="px-2 sm:px-0.5 py-0.5 rounded text-[#5d6d86] hover:text-blue-700 hover:bg-blue-50">
                        <History className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {h.accion === 'estado' && h.estado_nuevo ? (
                      <span className={`px-1.5 py-0.5 rounded border text-xs font-medium ${estadoDe(h.estado_nuevo).color}`}>
                        {h.estado_anterior ? `${estadoDe(h.estado_anterior).label} → ` : ''}{estadoDe(h.estado_nuevo).label}
                      </span>
                    ) : (
                      <span className={`px-1.5 py-0.5 rounded border text-xs font-medium ${accionDe(h.accion).color}`}>{accionDe(h.accion).label}</span>
                    )}
                    <span className="text-xs text-slate-500 ml-auto">{h.usuario_nombre}</span>
                  </div>
                  {(h.accion === 'estado' || h.accion === 'nota') ? (
                    <TextoSeguimiento h={h} puede className="mt-1 sm:pl-12" onGuardado={() => setRecarga((r) => r + 1)} />
                  ) : h.detalle ? (
                    <p className="mt-1 sm:pl-12 text-xs text-slate-600 break-words">{detalleLegible(h)}</p>
                  ) : null}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
      {filas !== null && entradas.length > tope && (
        <Btn variant="ghost" onClick={() => setTope(tope + 60)} className="w-full">Ver más · quedan {entradas.length - tope}</Btn>
      )}
    </div>
  )
}

// ---------- Estadísticas de contacto (por centro) ----------
// Salen del historial. Un «contacto» es un seguimiento CON NOTA escrita: un cambio de estado sin nota
// (p. ej. el primer paso desde «Sin contactar» o clics de prueba) no cuenta. Un seguimiento con cambio
// de estado deja dos filas (estado + nota) con la misma hora y cuenta como UN contacto (claveSeg).
// Cada contacto cuenta para el centro de la persona que lo hizo, aunque la empresa sea del bote.
// Colores fijos por centro (según su orden en la tabla centros): el mismo centro, el mismo color.
const COLORES_SERIE = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']
const COLOR_BORRADOS = '#94a3b8'
const TODOS = '__todos'
const lunesDe = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const recorta = (s, n = 24) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s }
const diaLargo = (iso) => iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const FUENTE = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'

// Descarga una gráfica SVG como PNG, con su título, el periodo y la leyenda encima
// (fondo blanco, el doble de resolución para que se vea nítida)
function descargarPng(svg, nombre, { titulo = '', sub = '', leyenda = [] } = {}) {
  if (!svg) return
  const W0 = svg.viewBox.baseVal.width, H0 = svg.viewBox.baseVal.height
  const M = 24, CAB = 62 + (leyenda.length > 1 ? 24 : 0)
  const width = W0 + M * 2, height = H0 + CAB + M
  let lx = M
  const ley = leyenda.length > 1 ? leyenda.map((l) => {
    const t = `<circle cx="${lx + 5}" cy="${CAB - 18}" r="5" fill="${l.color}"/><text x="${lx + 15}" y="${CAB - 14}" font-size="12" fill="#475569">${esc(l.nombre)}</text>`
    lx += 30 + String(l.nombre).length * 7
    return t
  }).join('') : ''
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FUENTE}">` +
    `<rect width="${width}" height="${height}" fill="#ffffff"/>` +
    `<text x="${M}" y="34" font-size="17" font-weight="700" fill="#0f172a">${esc(titulo)}</text>` +
    `<text x="${M}" y="54" font-size="12" fill="#64748b">${esc(sub)}</text>${ley}` +
    `<g transform="translate(${M},${CAB})">${svg.innerHTML}</g></svg>`
  const E = 2
  const img = new Image()
  img.onload = () => {
    const cv = document.createElement('canvas')
    cv.width = width * E
    cv.height = height * E
    const g = cv.getContext('2d')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, cv.width, cv.height)
    g.drawImage(img, 0, 0, cv.width, cv.height)
    cv.toBlob((b) => {
      const url = URL.createObjectURL(b)
      const a = document.createElement('a')
      a.href = url
      a.download = `${nombre}.png`
      a.click()
      URL.revokeObjectURL(url)
    }, 'image/png')
  }
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
}

// Ancho real del contenedor, para que la gráfica se dibuje a su tamaño y el texto no se agrande ni encoja
function useAncho(min = 300) {
  const ref = useRef(null)
  const [ancho, setAncho] = useState(720)
  // Se mide antes de pintar: si no, en el móvil la gráfica salía un momento a 720 px y ensanchaba la página
  useLayoutEffect(() => {
    const el = ref.current
    if (el?.clientWidth) setAncho(Math.max(min, el.clientWidth))
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setAncho(Math.max(min, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [min])
  return [ref, ancho]
}

const BtnMini = ({ children, ...props }) => (
  <button {...props}
    className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 disabled:opacity-50">
    {children}
  </button>
)

function Tarjeta({ titulo, sub, acciones, children }) {
  return (
    <div className="min-w-0 bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div className="min-w-0">
          <h3 className="font-bold text-slate-900">{titulo}</h3>
          {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
        </div>
        {acciones && <div className="flex items-center gap-2 shrink-0">{acciones}</div>}
      </div>
      {children}
    </div>
  )
}

// Barras horizontales. datos: [{ id, label, valor, tip?, color?, apagado? }]. El valor va escrito al
// final de cada barra, así que la gráfica se lee sin pasar el ratón; el ratón da el detalle (tip).
function BarrasSvg({ datos, svgRef, color = COLORES_SERIE[0], vacio = 'No hay datos en este periodo.' }) {
  const [hover, setHover] = useState(null)
  const [caja, W] = useAncho()
  const F = 30, IZQ = Math.round(Math.min(168, W * 0.38)), DER = 44, TOP = 4
  const H = TOP + datos.length * F + 4
  const max = Math.max(1, ...datos.map((d) => d.valor))
  const ancho = W - IZQ - DER
  const d = hover !== null ? datos[hover] : null
  const cabe = Math.max(8, Math.floor((IZQ - 14) / 7)) // caracteres que caben en la columna de nombres
  return (
    <div ref={caja} className="relative">
      {!datos.length ? <p className="text-sm text-[#5d6d86]">{vacio}</p> : (
      <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" fontFamily={FUENTE} role="img"
        onMouseLeave={() => setHover(null)}>
        {datos.map((x, i) => {
          const y = TOP + i * F
          const w = x.valor ? Math.max(4, (x.valor / max) * ancho) : 0
          return (
            <g key={x.id} onMouseEnter={() => setHover(i)}>
              <rect x={0} y={y} width={W} height={F} rx="6" fill={hover === i ? '#f1f5f9' : '#ffffff'} />
              <text x={IZQ - 10} y={y + F / 2 + 4.5} textAnchor="end" fontSize="13"
                fill={x.apagado ? '#64748b' : '#334155'} fontStyle={x.apagado ? 'italic' : 'normal'}>{recorta(x.label, cabe)}</text>
              {w > 0 && <rect x={IZQ} y={y + 7} width={w} height={F - 14} rx="4" fill={x.color || color} />}
              <text x={IZQ + w + 8} y={y + F / 2 + 4.5} fontSize="13" fontWeight="700" fill={x.valor ? '#0f172a' : '#64748b'}>{x.texto ?? x.valor}</text>
            </g>
          )
        })}
      </svg>
      )}
      {d?.tip && (
        <div className="absolute z-10 pointer-events-none rounded-lg bg-[#0d2b45] text-white text-xs px-2.5 py-1.5 shadow-lg max-w-xs"
          style={{ left: `${(IZQ / W) * 100}%`, top: `${((TOP + (hover + 1) * F) / H) * 100}%` }}>
          <p className="font-semibold">{d.label}</p>
          <p className="text-white/80">{d.tip}</p>
        </div>
      )}
    </div>
  )
}

// Líneas por semana. series: [{ id, nombre, color, valores: [n por semana] }]
function LineasSvg({ etiquetas, series, svgRef }) {
  const [hover, setHover] = useState(null)
  const [caja, W] = useAncho()
  const H = 240, IZQ = 34, DER = 14, TOP = 12, ABAJO = 26
  const n = etiquetas.length
  const ancho = W - IZQ - DER, alto = H - TOP - ABAJO
  const max = Math.max(1, ...series.flatMap((s) => s.valores))
  const paso = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((p) => max / p <= 4) || 2000
  const tope = Math.ceil(max / paso) * paso
  const x = (i) => IZQ + (n === 1 ? ancho / 2 : (i * ancho) / (n - 1))
  const y = (v) => TOP + alto - (v / tope) * alto
  const cada = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(W / 80))))
  const col = n === 1 ? ancho : ancho / (n - 1)
  const marcas = n <= 30
  return (
    <div ref={caja} className="relative">
      <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" fontFamily={FUENTE} role="img"
        onMouseLeave={() => setHover(null)}>
        <rect x="0" y="0" width={W} height={H} fill="#ffffff" />
        {Array.from({ length: tope / paso + 1 }, (_, k) => k * paso).map((v) => (
          <g key={v}>
            <line x1={IZQ} x2={W - DER} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#cbd5e1' : '#eef2f6'} strokeWidth="1" />
            <text x={IZQ - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#64748b">{v}</text>
          </g>
        ))}
        {etiquetas.map((e, i) => i % cada === 0 ? (
          <text key={i} x={x(i)} y={H - 8} textAnchor={n > 1 && i === 0 ? 'start' : n > 1 && x(i) > W - DER - 30 ? 'end' : 'middle'} fontSize="11" fill="#64748b">{e}</text>
        ) : null)}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={TOP + alto} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3 3" />}
        {series.map((s) => (
          <g key={s.id}>
            <path d={s.valores.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
              fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {s.valores.map((v, i) => (marcas || hover === i) && (
              <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 4} fill={s.color} stroke="#ffffff" strokeWidth="2" />
            ))}
          </g>
        ))}
        {etiquetas.map((_, i) => (
          <rect key={i} x={x(i) - col / 2} y={TOP} width={col} height={alto} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <div className="absolute z-10 pointer-events-none rounded-lg bg-[#0d2b45] text-white text-xs px-2.5 py-1.5 shadow-lg whitespace-nowrap"
          style={{ left: `${(x(hover) / W) * 100}%`, top: 0, transform: `translateX(${x(hover) > W * 0.6 ? 'calc(-100% - 10px)' : '10px'})` }}>
          <p className="font-semibold mb-0.5">Semana del {etiquetas[hover]}</p>
          {series.map((s) => (
            <p key={s.id} className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: s.color }} />
              {series.length > 1 && <span className="text-white/80">{s.nombre}</span>}
              <span className="ml-auto pl-3 font-semibold tabular-nums">{s.valores[hover]} contacto{s.valores[hover] !== 1 ? 's' : ''}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

function Estadisticas({ users, companies, centros = [], miCentro, isSuper }) {
  const [desde, setDesde] = useState(INICIO_CURSO())
  const [hasta, setHasta] = useState(HOY())
  const [ver, setVer] = useState(isSuper && centros.length > 1 ? TODOS : miCentro)
  const [hist, setHist] = useState(null)
  const [err, setErr] = useState('')
  const refSemanas = useRef(null), refGente = useRef(null), refPersonas = useRef(null), refVeces = useRef(null), refEstados = useRef(null)

  useEffect(() => {
    let vivo = true
    setHist(null); setErr('')
    traerTodo(() => supabase
      .from('historial')
      .select('id, empresa_id, usuario_id, usuario_nombre, empresa_nombre, accion, estado_nuevo, detalle, creado')
      .in('accion', ['nota', 'estado'])
      .gte('creado', new Date(desde + 'T00:00:00').toISOString())
      .lt('creado', new Date(diaMas(hasta, 1) + 'T00:00:00').toISOString())
      .order('id'))
      .then((d) => { if (vivo) setHist(d) })
      .catch((e) => { if (vivo) { setErr(e.message); setHist([]) } })
    return () => { vivo = false }
  }, [desde, hasta])

  // Un admin de centro solo ve el suyo; el admin general puede ver todos o uno concreto
  const verEf = isSuper ? (ver === TODOS || centros.some((c) => c.id === ver) ? ver : miCentro) : miCentro
  const todos = verEf === TODOS
  const idsCentro = centros.length ? centros.map((c) => c.id) : [miCentro]
  const colorCentro = (id) => id ? COLORES_SERIE[Math.max(0, idsCentro.indexOf(id)) % COLORES_SERIE.length] : COLOR_BORRADOS
  const porId = new Map(users.map((u) => [u.id, u]))
  const centroDeUsuario = (id) => { const u = porId.get(id); return u ? (u.centro || 'TLMA') : null } // null = ya no está en el CRM
  const empresaPorId = new Map(companies.map((c) => [c.id, c]))

  // Contacto = una empresa, una persona y un día, con nota o cambio de estado (guardar varias veces el
  // mismo día cuenta una). Es la misma definición que usa la quincena.
  const contactos = (() => {
    const m = new Map()
    for (const h of hist || []) {
      const k = `${h.empresa_id}|${h.usuario_id}|${isoDia(new Date(h.creado))}`
      const c = m.get(k) || {
        empresa_id: h.empresa_id, empresa_nombre: h.empresa_nombre, usuario_id: h.usuario_id,
        usuario_nombre: porId.get(h.usuario_id)?.nombre || h.usuario_nombre || 'Alguien que ya no está',
        creado: h.creado, centro: centroDeUsuario(h.usuario_id), estado_nuevo: null, conNota: false,
      }
      if (h.accion === 'estado' && h.estado_nuevo) c.estado_nuevo = h.estado_nuevo
      if (h.accion === 'nota' && String(h.detalle ?? '').trim()) c.conNota = true
      m.set(k, c)
    }
    return [...m.values()].sort((a, b) => a.creado.localeCompare(b.creado))
  })()
  const enVista = todos ? contactos : contactos.filter((c) => c.centro === verEf)
  const miembros = todos ? users : users.filter((u) => (u.centro || 'TLMA') === verEf)

  // Cifras de cabecera
  const activos = new Set(enVista.filter((c) => porId.has(c.usuario_id)).map((c) => c.usuario_id))
  const empresasTocadas = new Set(enVista.map((c) => c.empresa_id))
  // Becas del periodo: prácticas registradas por un admin entre las dos fechas, en las empresas del centro,
  // estén en el estado que estén (una empresa puede dar varias)
  const iniP = new Date(desde + 'T00:00:00'), finP = new Date(diaMas(hasta, 1) + 'T00:00:00')
  const sumaBecas = (centro) => companies
    .filter((c) => (centro === TODOS ? !!c.centro : c.centro === centro))
    .reduce((t, c) => t + (c.practicas || []).filter((p) => p.creado && new Date(p.creado) >= iniP && new Date(p.creado) < finP)
      .reduce((u, p) => u + (p.num_practicas || 0), 0), 0)
  const becas = sumaBecas(verEf)
  const media = empresasTocadas.size ? (enVista.length / empresasTocadas.size).toLocaleString('es-ES', { maximumFractionDigits: 1 }) : '0'
  const pct = (a, b) => b ? Math.round((a / b) * 100) : 0

  // Por persona (con quien no ha contactado, para ver quién falta)
  const porPersona = miembros.map((u) => {
    const suyos = enVista.filter((c) => c.usuario_id === u.id)
    return { u, n: suyos.length, empresas: new Set(suyos.map((c) => c.empresa_id)).size, ultimo: suyos.length ? suyos[suyos.length - 1].creado : null }
  }).sort((a, b) => b.n - a.n || a.u.nombre.localeCompare(b.u.nombre, 'es'))
  const deBorrados = enVista.filter((c) => !porId.has(c.usuario_id))

  // Por centro (vista de todos los centros)
  const porCentro = [...idsCentro, null].map((id) => {
    const suyos = contactos.filter((c) => c.centro === id)
    const gente = id ? users.filter((u) => (u.centro || 'TLMA') === id) : []
    const act = new Set(suyos.map((c) => c.usuario_id))
    return {
      id, nombre: id ? (centros.find((c) => c.id === id)?.nombre || id) : 'Gente que ya no está en el CRM',
      miembros: gente.length, activos: id ? act.size : 0, contactos: suyos.length,
      empresas: new Set(suyos.map((c) => c.empresa_id)).size,
      becas: id ? sumaBecas(id) : 0,
    }
  }).filter((r) => r.id || r.contactos)

  // Contactos por semana
  const semanas = []
  for (let d = lunesDe(new Date(desde + 'T00:00:00')); isoDia(d) <= hasta; d.setDate(d.getDate() + 7)) semanas.push(isoDia(d))
  const idxSemana = new Map(semanas.map((s, i) => [s, i]))
  const serie = (filtro) => {
    const v = semanas.map(() => 0)
    for (const c of contactos) if (filtro(c)) { const i = idxSemana.get(isoDia(lunesDe(c.creado))); if (i !== undefined) v[i]++ }
    return v
  }
  const series = todos
    ? porCentro.filter((r) => r.contactos > 0 || r.id).map((r) => ({ id: r.id || 'borrados', nombre: r.id || 'Ya no están', color: colorCentro(r.id), valores: serie((c) => c.centro === r.id) }))
        .filter((s) => s.id !== 'borrados' || s.valores.some(Boolean))
    : [{ id: verEf, nombre: verEf, color: colorCentro(verEf), valores: serie((c) => c.centro === verEf) }]
  const etiquetasSemana = semanas.map((s) => new Date(s + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }))

  // Veces que se ha contactado cada empresa
  const porEmpresa = (() => {
    const m = new Map()
    for (const c of enVista) {
      const e = m.get(c.empresa_id) || { id: c.empresa_id, nombre: empresaPorId.get(c.empresa_id)?.nombre || c.empresa_nombre || '(empresa borrada)', n: 0, gente: new Set(), ultimo: null }
      e.n++; e.gente.add(c.usuario_nombre); e.ultimo = c.creado
      m.set(c.empresa_id, e)
    }
    return [...m.values()].sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, 'es'))
  })()
  const tramos = [[1, '1 vez'], [2, '2 veces'], [3, '3 veces'], [4, '4 veces'], [5, '5 veces o más']]
  const veces = tramos.map(([t, label]) => {
    const n = porEmpresa.filter((e) => (t === 5 ? e.n >= 5 : e.n === t)).length
    return { id: String(t), label, valor: n, tip: `${n} empresa${n !== 1 ? 's' : ''} (${pct(n, porEmpresa.length)} % de las contactadas)` }
  })

  // Estado actual de las empresas (no depende de las fechas)
  const empresasVista = todos ? companies.filter((c) => c.centro) : companies.filter((c) => c.centro === verEf)
  const estados = ESTADOS
    .map((e) => ({ id: e.id, label: e.label, valor: empresasVista.filter((c) => c.estado === e.id).length, oculto: e.oculto }))
    .filter((e) => !e.oculto || e.valor)
    .map((e) => {
      const tip = `${pct(e.valor, empresasVista.length)} % de las ${empresasVista.length} empresas`
      if (e.id !== 'beca' || !e.valor) return { ...e, tip }
      // En «Beca conseguida» se ven las becas, no solo las empresas (una puede dar varias)
      const nBecas = empresasVista.filter((c) => c.estado === 'beca').reduce((t, c) => t + practicasTotales(c), 0)
      return nBecas === e.valor ? { ...e, tip } : {
        ...e, texto: `${e.valor} · ${nBecas} becas`,
        tip: `${e.valor} empresa${e.valor !== 1 ? 's' : ''} con ${nBecas} becas en total (${tip})`,
      }
    })

  // Empresas que están ahora en «Beca conseguida», con su nombre (tampoco depende de las fechas)
  const conBeca = empresasVista.filter((c) => c.estado === 'beca')
    .map((c) => ({ id: c.id, nombre: c.nombre, centro: c.centro, persona: porId.get(c.responsable)?.nombre || '', n: practicasTotales(c) }))
    .sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, 'es'))
  const totalConBeca = conBeca.reduce((t, e) => t + e.n, 0)

  const sufijo = `${todos ? 'todos' : verEf}-${desde}_${hasta}`
  const exportarContactos = () => descargarCsv(`contactos-${sufijo}`,
    ['Fecha', 'Centro', 'Persona', 'Empresa', 'Tipo', 'Estado nuevo'],
    enVista.map((c) => [new Date(c.creado).toLocaleString('es-ES'), c.centro || '—', c.usuario_nombre,
      empresaPorId.get(c.empresa_id)?.nombre || c.empresa_nombre || '', c.estado_nuevo ? 'Cambio de estado' : 'Nota',
      c.estado_nuevo ? estadoDe(c.estado_nuevo).label : '']))
  const exportarPersonas = () => descargarCsv(`contactos-por-persona-${sufijo}`,
    ['Centro', 'Persona', 'Contactos', 'Empresas distintas', 'Último contacto'],
    porPersona.map((p) => [p.u.centro || 'TLMA', p.u.nombre, p.n, p.empresas, p.ultimo ? diaLargo(p.ultimo) : '']))
  const exportarEmpresas = () => descargarCsv(`contactos-por-empresa-${sufijo}`,
    ['Empresa', 'Centro de la empresa', 'Veces contactada', 'Personas que la han contactado', 'Último contacto', 'Estado actual'],
    porEmpresa.map((e) => { const c = empresaPorId.get(e.id); return [e.nombre, c ? (c.centro || 'Bote común') : 'Borrada', e.n, [...e.gente].join(', '), diaLargo(e.ultimo), c ? estadoDe(c.estado).label : ''] }))

  const exportarBecas = () => descargarCsv(`empresas-con-beca-${todos ? 'todos' : verEf}`,
    ['Empresa', 'Centro', 'Quién la lleva', 'Becas'],
    conBeca.map((e) => [e.nombre, e.centro, e.persona || 'Sin asignar', e.n]))

  const atajo = (label, d) => (
    <button key={label} onClick={() => { setDesde(d); setHasta(HOY()) }}
      className={`px-2.5 py-1 rounded-lg border text-xs ${desde === d && hasta === HOY() ? 'border-white bg-white text-[#0e2d4d] font-semibold' : 'border-white/25 text-white/80 hover:bg-white/10'}`}>
      {label}
    </button>
  )
  const Cifra = ({ valor, label, sub }) => (
    <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3">
      <p className="text-2xl font-bold text-slate-900 tabular-nums">{valor}</p>
      <p className="text-xs font-medium text-slate-600">{label}</p>
      {sub && <p className="text-[11px] text-[#5d6d86] mt-0.5">{sub}</p>}
    </div>
  )
  const subPng = `CRM IAESTE · ${todos ? 'Todos los centros' : (centros.find((c) => c.id === verEf)?.nombre || verEf)} · del ${diaLargo(desde + 'T00:00:00')} al ${diaLargo(hasta + 'T00:00:00')}`
  const png = (ref, nombre, titulo, leyenda) => (
    <BtnMini onClick={() => descargarPng(ref.current, `${nombre}-${sufijo}`, { titulo, sub: subPng, leyenda })}><Download className="w-3.5 h-3.5" />PNG</BtnMini>
  )

  return (
    <div className="space-y-4">
      <div className="bg-[#0e2d4d] text-white rounded-2xl p-5 shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2"><BarChart3 className="w-5 h-5 text-teal-300" />Estadísticas de contacto</h2>
            <p className="text-sm text-white/70 mt-0.5">Quién contacta, cuánto y con qué empresas, {todos ? 'por centro' : `en ${centros.find((c) => c.id === verEf)?.nombre || verEf}`}.</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {[['Contactos', exportarContactos], ['Por persona', exportarPersonas], ['Por empresa', exportarEmpresas]].map(([l, fn]) => (
              <button key={l} onClick={fn} disabled={!hist}
                className="px-2.5 py-1 rounded-lg border border-white/25 text-xs font-medium text-white/90 hover:bg-white/10 inline-flex items-center gap-1 disabled:opacity-50">
                <FileSpreadsheet className="w-3.5 h-3.5" />CSV · {l}
              </button>
            ))}
          </div>
        </div>
        {isSuper && centros.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto sin-barra mt-4 pb-0.5">
            {[{ id: TODOS, label: 'Todos los centros' }, ...centros.map((c) => ({ id: c.id, label: c.id, title: c.nombre }))].map((t) => (
              <button key={t.id} onClick={() => setVer(t.id)} title={t.title}
                className={`shrink-0 px-3 py-1 rounded-full text-sm font-semibold inline-flex items-center gap-1.5 ${verEf === t.id ? 'bg-white text-[#0e2d4d]' : 'text-white/80 hover:bg-white/10'}`}>
                {t.id !== TODOS && <span className="w-2 h-2 rounded-full" style={{ background: colorCentro(t.id) }} />}
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-4">
          <input type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-white/20 text-sm bg-white text-slate-900" />
          <span className="text-white/60 text-sm">a</span>
          <input type="date" value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-white/20 text-sm bg-white text-slate-900" />
          <span className="flex gap-1.5">{atajo('Curso', INICIO_CURSO())}{atajo('30 días', sumarDias(-29))}{atajo('7 días', sumarDias(-6))}</span>
        </div>
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}
      {hist === null ? (
        <p className="text-sm text-[#5d6d86] px-1">Cargando…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Cifra valor={`${activos.size}/${miembros.length}`} label="Personas que han contactado" sub={`${pct(activos.size, miembros.length)} % del ${todos ? 'total' : 'centro'}`} />
            <Cifra valor={enVista.length} label="Contactos" sub="empresa, persona y día" />
            <Cifra valor={empresasTocadas.size} label="Empresas contactadas" sub="distintas" />
            <Cifra valor={media} label="Contactos por empresa" sub="de media" />
            <Cifra valor={becas} label="Becas registradas" sub="en el periodo" />
          </div>

          <Tarjeta titulo="Contactos por semana" sub={todos ? 'Cada línea es un centro. Pasa el ratón (o toca) para ver los números de cada semana.' : 'Pasa el ratón (o toca) para ver los números de cada semana.'}
            acciones={png(refSemanas, 'contactos-por-semana', 'Contactos por semana', series)}>
            {series.length > 1 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs text-slate-600">
                {series.map((s) => (
                  <span key={s.id} className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.color }} />{s.nombre}
                    <span className="text-[#5d6d86] tabular-nums">· {s.valores.reduce((a, b) => a + b, 0)}</span>
                  </span>
                ))}
              </div>
            )}
            <LineasSvg etiquetas={etiquetasSemana} series={series} svgRef={refSemanas} />
          </Tarjeta>

          {todos ? (
            <Tarjeta titulo="Por centro" sub="Personas que han contactado al menos una vez en el periodo, sobre el total de miembros de cada centro."
              acciones={png(refGente, 'gente-que-contacta-por-centro', 'Personas que han contactado, por centro')}>
              <BarrasSvg svgRef={refGente}
                datos={porCentro.filter((r) => r.id).map((r) => ({ id: r.id, label: r.id, valor: r.activos, color: colorCentro(r.id),
                  tip: `${r.nombre}: ${r.activos} de ${r.miembros} miembros (${pct(r.activos, r.miembros)} %) · ${r.contactos} contactos` }))} />
              <div className="overflow-x-auto mt-4">
                <table className="w-full text-sm [&_th]:px-2 [&_td]:px-2 [&_th]:whitespace-nowrap [&_td:first-child]:pl-0 [&_th:first-child]:pl-0">
                  <thead>
                    <tr className="text-xs text-[#5d6d86] uppercase tracking-wide text-right">
                      <th className="text-left font-medium pb-2">Centro</th>
                      <th className="font-medium pb-2">Miembros</th>
                      <th className="font-medium pb-2" title="Han hecho al menos un contacto en el periodo">Activos</th>
                      <th className="font-medium pb-2">Contactos</th>
                      <th className="font-medium pb-2">Empresas</th>
                      <th className="font-medium pb-2" title="Contactos por persona activa">Por persona</th>
                      <th className="font-medium pb-2">Becas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {porCentro.map((r) => (
                      <tr key={r.id || 'na'} className="border-t border-slate-100 text-right tabular-nums">
                        <td className={`text-left py-2 ${r.id ? 'whitespace-nowrap' : 'min-w-[8rem]'} ${r.id ? 'text-slate-800 font-medium' : 'text-[#5d6d86] italic'}`}>
                          <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: colorCentro(r.id) }} />{r.id || r.nombre}
                        </td>
                        <td className="text-slate-500">{r.id ? r.miembros : '—'}</td>
                        <td className="text-slate-700 whitespace-nowrap">{r.id ? <>{r.activos} <span className="text-[#5d6d86] text-xs">({pct(r.activos, r.miembros)} %)</span></> : '—'}</td>
                        <td className="text-slate-900 font-semibold">{r.contactos}</td>
                        <td className="text-slate-500">{r.empresas}</td>
                        <td className="text-slate-500">{r.activos ? (r.contactos / r.activos).toLocaleString('es-ES', { maximumFractionDigits: 1 }) : '—'}</td>
                        <td className={r.becas ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>{r.becas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Tarjeta>
          ) : (
            <Tarjeta titulo="Contactos por persona"
              sub={`${activos.size} de ${miembros.length} personas han contactado en el periodo. En gris, quien aún no ha hecho ninguno.`}
              acciones={png(refPersonas, 'contactos-por-persona', 'Contactos por persona')}>
              <BarrasSvg svgRef={refPersonas} color={colorCentro(verEf)} vacio="No hay nadie en este centro todavía."
                datos={porPersona.map((p) => ({ id: p.u.id, label: p.u.nombre, valor: p.n, apagado: !p.n,
                  tip: p.n ? `${p.empresas} empresa${p.empresas !== 1 ? 's' : ''} distinta${p.empresas !== 1 ? 's' : ''} · último contacto el ${diaLargo(p.ultimo)}` : 'Ningún contacto en este periodo' }))} />
              {deBorrados.length > 0 && (
                <p className="text-xs text-[#5d6d86] mt-3">Además hay {deBorrados.length} contactos de gente que ya no está en el CRM; cuentan en las cifras de empresas pero no en esta lista.</p>
              )}
            </Tarjeta>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Tarjeta titulo="Veces que se ha contactado cada empresa" sub={`${porEmpresa.length} empresas contactadas en el periodo.`}
              acciones={png(refVeces, 'veces-por-empresa', 'Veces que se ha contactado cada empresa')}>
              <BarrasSvg svgRef={refVeces} datos={porEmpresa.length ? veces : []} color={todos ? COLORES_SERIE[0] : colorCentro(verEf)} />
            </Tarjeta>
            <Tarjeta titulo="Estado actual de las empresas" sub={`${empresasVista.length} empresas ${todos ? 'asignadas a algún centro' : 'del centro'}. Es la foto de hoy: no depende de las fechas.`}
              acciones={png(refEstados, 'estado-empresas', 'Estado actual de las empresas')}>
              <BarrasSvg svgRef={refEstados} datos={empresasVista.length ? estados : []} color={todos ? COLORES_SERIE[0] : colorCentro(verEf)} vacio="Este centro no tiene empresas todavía." />
            </Tarjeta>
          </div>

          <Tarjeta titulo="Empresas con becas conseguidas"
            sub={`${conBeca.length ? `${conBeca.length} empresa${conBeca.length !== 1 ? 's' : ''} · ${totalConBeca} beca${totalConBeca !== 1 ? 's' : ''}. ` : ''}Las que están ahora en «Beca conseguida», con todas sus prácticas registradas: no depende de las fechas.`}
            acciones={conBeca.length > 0 && <BtnMini onClick={exportarBecas}><FileSpreadsheet className="w-3.5 h-3.5" />CSV</BtnMini>}>
            {conBeca.length === 0 ? <p className="text-sm text-[#5d6d86]">Todavía no hay ninguna empresa con beca conseguida.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm [&_th]:px-2 [&_td]:px-2 [&_th]:whitespace-nowrap [&_td:first-child]:pl-0 [&_th:first-child]:pl-0">
                  <thead>
                    <tr className="text-xs text-[#5d6d86] uppercase tracking-wide text-left">
                      <th className="font-medium pb-2">Empresa</th>
                      {todos && <th className="font-medium pb-2">Centro</th>}
                      <th className="font-medium pb-2">Quién la lleva</th>
                      <th className="font-medium pb-2 text-right">Becas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conBeca.map((e) => (
                      <tr key={e.id} className="border-t border-slate-100">
                        <td className="py-2 pr-3 min-w-[9rem] text-slate-800 font-medium">{e.nombre}</td>
                        {todos && (
                          <td className="pr-3 text-slate-600 whitespace-nowrap">
                            <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: colorCentro(e.centro) }} />{e.centro}
                          </td>
                        )}
                        <td className={`pr-3 ${e.persona ? 'text-slate-500' : 'text-[#5d6d86] italic'}`}>{e.persona || 'Sin asignar'}</td>
                        <td className={`text-right tabular-nums ${e.n ? 'font-bold text-emerald-700' : 'text-amber-700 text-xs'}`}>{e.n || 'sin registrar'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          <Tarjeta titulo="Empresas más contactadas" sub="Las diez con más contactos en el periodo.">
            {porEmpresa.length === 0 ? <p className="text-sm text-[#5d6d86]">No hay contactos en este periodo.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm [&_th]:px-2 [&_td]:px-2 [&_th]:whitespace-nowrap [&_td:first-child]:pl-0 [&_th:first-child]:pl-0">
                  <thead>
                    <tr className="text-xs text-[#5d6d86] uppercase tracking-wide text-left">
                      <th className="font-medium pb-2">Empresa</th>
                      <th className="font-medium pb-2 text-right pr-4">Veces</th>
                      <th className="font-medium pb-2">Quién</th>
                      <th className="font-medium pb-2">Último</th>
                      <th className="font-medium pb-2">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {porEmpresa.slice(0, 10).map((e) => {
                      const c = empresaPorId.get(e.id)
                      return (
                        <tr key={e.id} className="border-t border-slate-100">
                          <td className="py-2 pr-3 min-w-[9rem] text-slate-800 font-medium">{e.nombre}</td>
                          <td className="text-right pr-4 font-bold tabular-nums text-slate-900">{e.n}</td>
                          <td className="pr-3 text-slate-500 text-xs">{[...e.gente].join(', ')}</td>
                          <td className="pr-3 text-slate-500 text-xs whitespace-nowrap">{diaLargo(e.ultimo)}</td>
                          <td>{c ? <Badge estadoId={c.estado} /> : <span className="text-xs text-[#5d6d86] italic">borrada</span>}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          <p className="text-xs text-[#5d6d86] leading-relaxed px-1">
            Un contacto es un seguimiento con nota escrita en una empresa; un cambio de estado sin nota no cuenta, y si se cambia el estado y se escribe la nota a la vez, cuenta como uno.
            Cada contacto cuenta para el centro de la persona que lo hizo, aunque la empresa venga del bote común. Los cambios de datos
            (teléfono, dirección…), las altas y las asignaciones no cuentan. Los CSV llevan exactamente lo que se ve con el centro y las fechas elegidas.
          </p>
        </>
      )}
    </div>
  )
}

// ---------- Descargar un CSV (se abre en Excel) ----------
function descargarCsv(nombre, cab, filas) {
  const csv = [cab, ...filas]
    .map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';'))
    .join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${nombre}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

// ---------- Mejoras: buzón de ideas para el CRM ----------
// Cualquiera propone; los admins generales marcan en qué estado está cada idea y pueden responder.
const ESTADOS_MEJORA = [
  { id: 'nueva', label: 'Nueva', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { id: 'en_marcha', label: 'En marcha', color: 'bg-amber-50 text-amber-800 border-amber-300' },
  { id: 'hecha', label: 'Hecha', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'descartada', label: 'Descartada', color: 'bg-slate-100 text-slate-500 border-slate-200' },
]
const estadoMejora = (id) => ESTADOS_MEJORA.find((e) => e.id === id) || ESTADOS_MEJORA[0]

// ---------- Novedades: lo último que se ha cambiado en el CRM ----------
// Tabla novedades (migracion_novedades.sql). Las escriben los admins generales; además, al marcar una
// idea del buzón como «Hecha» se publica sola como novedad (con quién la propuso).
// Cada navegador recuerda la última novedad que ha visto, para avisar en la bombilla cuando hay otra.
const CLAVE_VISTA = 'crm-novedades-vista'
const leerVista = () => { try { return Number(localStorage.getItem(CLAVE_VISTA)) || 0 } catch { return 0 } }
const guardarVista = (id) => { try { localStorage.setItem(CLAVE_VISTA, String(id)) } catch { /* sin almacenamiento: no pasa nada */ } }
const fechaNovedad = (f) => f ? new Date(f + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
const faltaTabla = (m) => /relation|schema cache|does not exist/i.test(m || '')

// Botón de la cabecera: a los admins generales les marca las ideas nuevas sin revisar; a todo el
// mundo, un punto verde si hay novedades que aún no ha visto.
function BotonMejoras({ me, onAbrir, version }) {
  const [nuevas, setNuevas] = useState(0)
  const [hayNovedad, setHayNovedad] = useState(false)
  useEffect(() => {
    if (me.rol === 'superadmin') {
      supabase.from('mejoras').select('id', { count: 'exact', head: true }).eq('estado', 'nueva')
        .then(({ count }) => setNuevas(count || 0))
    }
    supabase.from('novedades').select('id').order('id', { ascending: false }).limit(1)
      .then(({ data }) => setHayNovedad(!!data?.[0] && data[0].id > leerVista()))
  }, [me.rol, version])
  return (
    <button onClick={() => onAbrir(hayNovedad ? 'novedades' : 'ideas')} title={hayNovedad ? 'Hay novedades en el CRM' : 'Novedades e ideas de mejora'}
      className="relative p-2 rounded-full hover:bg-white/[0.08] text-white/70 hover:text-white">
      <Lightbulb className="w-4 h-4" />
      {nuevas > 0 ? (
        <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-amber-400 text-[#0d2b45] text-[10px] font-bold flex items-center justify-center">{nuevas}</span>
      ) : hayNovedad && (
        <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0d2b45]" />
      )}
    </button>
  )
}

function Novedades({ me, recarga, onCambio }) {
  const [lista, setLista] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [editando, setEditando] = useState(null) // null | 'nueva' | id
  const [f, setF] = useState({ titulo: '', descripcion: '', fecha: HOY() })
  const gestiona = me.rol === 'superadmin'

  useEffect(() => {
    let vivo = true
    supabase.from('novedades').select('*, mejora:mejoras(usuario_nombre, centro)')
      .order('fecha', { ascending: false }).order('id', { ascending: false })
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) setErr(faltaTabla(error.message) ? 'Falta ejecutar migracion_novedades.sql en Supabase.' : error.message)
        setLista(data || [])
        if (data?.length) guardarVista(Math.max(...data.map((n) => n.id)))
      })
    return () => { vivo = false }
  }, [recarga])

  const hacer = async (fn) => {
    setBusy(true); setErr('')
    const { error } = await fn()
    setBusy(false)
    if (error) { setErr(error.message); return }
    setEditando(null); onCambio()
  }
  const abrir = (n) => {
    setEditando(n ? n.id : 'nueva')
    setF(n ? { titulo: n.titulo, descripcion: n.descripcion || '', fecha: n.fecha } : { titulo: '', descripcion: '', fecha: HOY() })
  }
  const guardar = () => {
    const datos = { titulo: f.titulo.trim().slice(0, 120), descripcion: f.descripcion.trim().slice(0, 1000) || null, fecha: f.fecha || HOY() }
    if (!datos.titulo) { setErr('Ponle un título.'); return }
    hacer(() => editando === 'nueva'
      ? supabase.from('novedades').insert(datos)
      : supabase.from('novedades').update(datos).eq('id', editando))
  }

  const formulario = (
    <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-2">
      <input value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} maxLength={120} placeholder="Qué ha cambiado (ej.: Nueva pestaña de Estadísticas)"
        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white" />
      <textarea value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} rows={2} maxLength={1000} placeholder="Explicación corta para el equipo (opcional)"
        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white" />
      <div className="flex items-center gap-2">
        <input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm bg-white" />
        <span className="flex-1" />
        <button onClick={() => setEditando(null)} className="text-xs text-slate-500 hover:underline">Cancelar</button>
        <Btn onClick={guardar} disabled={busy}><Save className="w-4 h-4" />Publicar</Btn>
      </div>
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-3">
      <p className="text-xs text-slate-500">Lo último que hemos cambiado en el CRM. Muchas cosas salen de vuestras ideas: gracias.</p>
      {err && <p className="text-xs text-rose-600">{err}</p>}
      {gestiona && (editando === 'nueva' ? formulario : (
        <button onClick={() => abrir(null)} className="w-full rounded-xl border border-dashed border-slate-300 py-2 text-sm text-slate-500 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5">
          <Plus className="w-4 h-4" />Añadir novedad
        </button>
      ))}
      {lista === null ? <p className="text-sm text-[#5d6d86]">Cargando…</p>
        : lista.length === 0 ? <p className="text-sm text-[#5d6d86]">Aún no hay novedades publicadas.</p>
        : (
          <ol className="relative border-l border-slate-200 ml-1.5 space-y-4">
            {lista.map((n) => editando === n.id ? <li key={n.id} className="pl-4">{formulario}</li> : (
              <li key={n.id} className="pl-4 relative">
                <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-white" />
                <p className="text-[11px] font-medium text-[#5d6d86] uppercase tracking-wide">{fechaNovedad(n.fecha)}</p>
                <p className="text-sm font-semibold text-slate-900">{n.titulo}</p>
                {n.descripcion && <p className="text-sm text-slate-600 whitespace-pre-wrap mt-0.5">{n.descripcion}</p>}
                {n.mejora && (
                  <p className="text-xs text-amber-700 mt-1 inline-flex items-center gap-1">
                    <Lightbulb className="w-3 h-3" />Idea de {n.mejora.usuario_nombre || 'alguien del equipo'}{n.mejora.centro ? ` · ${n.mejora.centro}` : ''}
                  </p>
                )}
                {gestiona && (
                  <p className="mt-1 text-xs text-[#5d6d86] space-x-2">
                    <button onClick={() => abrir(n)} className="underline hover:text-slate-600">editar</button>
                    <button onClick={() => confirm('¿Quitar esta novedad?') && hacer(() => supabase.from('novedades').delete().eq('id', n.id))}
                      className="underline hover:text-rose-600">quitar</button>
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
    </div>
  )
}

function Mejoras({ me, inicial = 'ideas', onClose, onChanged }) {
  const [seccion, setSeccion] = useState(inicial === 'novedades' ? 'novedades' : 'ideas')
  const [lista, setLista] = useState(null)
  const [texto, setTexto] = useState('')
  const [ver, setVer] = useState('abiertas') // 'abiertas' | 'cerradas'
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)
  const [respuestas, setRespuestas] = useState({})
  const [recarga, setRecarga] = useState(0)
  const cerrar = useVentana(onClose, !!texto.trim(), 'Tienes una idea escrita sin enviar. ¿Cerrar y perderla?')
  const gestiona = me.rol === 'superadmin'

  useEffect(() => {
    let vivo = true
    supabase.from('mejoras').select('*').order('creado', { ascending: false }).then(({ data, error }) => {
      if (!vivo) return
      if (error) setErr(faltaTabla(error.message) ? 'Falta ejecutar migracion_intercambios_mejoras.sql en Supabase.' : error.message)
      setLista(data || [])
    })
    return () => { vivo = false }
  }, [recarga])

  const hacer = async (fn, msg) => {
    setBusy(true); setErr(''); setOk('')
    const { error } = await fn()
    setBusy(false)
    if (error) { setErr(error.message); return false }
    if (msg) setOk(msg)
    setRecarga((r) => r + 1); onChanged?.()
    return true
  }
  const enviar = async () => {
    const t = texto.trim()
    if (t.length < 3) { setErr('Cuéntanos un poco más la idea.'); return }
    if (await hacer(() => supabase.from('mejoras').insert({ usuario_id: me.id, texto: t.slice(0, 1000) }), '¡Gracias! Idea enviada ✓')) setTexto('')
  }
  // Al marcar una idea como «Hecha» se publica sola en Novedades (una vez; luego se puede editar)
  const cambiarEstado = (m, estado) => hacer(async () => {
    const r = await supabase.from('mejoras').update({ estado }).eq('id', m.id)
    if (r.error || estado !== 'hecha') return r
    const { data: ya, error: e1 } = await supabase.from('novedades').select('id').eq('mejora_id', m.id).limit(1)
    if (e1 || ya?.length) return r
    const primera = m.texto.split('\n')[0].trim()
    return supabase.from('novedades').insert({
      titulo: primera.length > 120 ? primera.slice(0, 119) + '…' : primera,
      descripcion: m.respuesta || (primera.length < m.texto.trim().length ? m.texto.trim().slice(0, 1000) : null),
      mejora_id: m.id,
    })
  }, estado === 'hecha' ? 'Marcada como hecha y publicada en Novedades ✓' : '')

  const abiertas = (lista || []).filter((m) => m.estado === 'nueva' || m.estado === 'en_marcha')
  const cerradas = (lista || []).filter((m) => m.estado === 'hecha' || m.estado === 'descartada')
  const mostradas = ver === 'abiertas' ? abiertas : cerradas

  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={cerrar}>
      <div className="w-full max-w-lg h-[85vh] flex flex-col bg-white rounded-2xl shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-4 pb-3 border-b border-slate-100 flex items-center gap-2">
          <div className="flex p-0.5 rounded-full bg-slate-100 text-sm">
            {[['novedades', 'Novedades', Sparkles], ['ideas', 'Ideas de mejora', Lightbulb]].map(([id, label, Icono]) => (
              <button key={id} onClick={() => setSeccion(id)}
                className={`px-3 py-1.5 rounded-full font-semibold inline-flex items-center gap-1.5 ${seccion === id ? 'bg-[#0e2d4d] text-white' : 'text-slate-600 hover:text-slate-900'}`}>
                <Icono className="w-3.5 h-3.5" />{label}
              </button>
            ))}
          </div>
          <span className="flex-1" />
          <button onClick={cerrar} className="p-1 rounded-full text-[#5d6d86] hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>

        {seccion === 'novedades' ? (
          <Novedades me={me} recarga={recarga} onCambio={() => { setRecarga((r) => r + 1); onChanged?.() }} />
        ) : (
          <>
            <div className="p-5 pb-3 space-y-3 border-b border-slate-100">
              <p className="text-xs text-slate-500">¿Echas algo en falta en el CRM o hay algo que te estorba? Apúntalo aquí y lo vamos implementando. Lo que se haga saldrá en Novedades.</p>
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={1000}
                placeholder="Ej.: que en Seguimiento activo salgan primero las empresas que hace más tiempo que no llamamos"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30 focus:border-[#0e2d4d]" />
              <div className="flex items-center gap-2">
                {err && <p className="text-xs text-rose-600 flex-1">{err}</p>}
                {ok && !err && <p className="text-xs text-emerald-700 flex-1">{ok}</p>}
                <span className="flex-1" />
                <Btn onClick={enviar} disabled={busy || !texto.trim()}><Send className="w-4 h-4" />Enviar idea</Btn>
              </div>
            </div>

            <div className="px-5 pt-3 flex gap-1.5">
              {[['abiertas', `Pendientes · ${abiertas.length}`], ['cerradas', `Hechas o descartadas · ${cerradas.length}`]].map(([id, label]) => (
                <button key={id} onClick={() => setVer(id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium border ${ver === id ? 'bg-[#0e2d4d] text-white border-[#0e2d4d]' : 'bg-white text-slate-600 border-slate-200'}`}>
                  {label}
                </button>
              ))}
            </div>

            <ul className="flex-1 overflow-y-auto p-5 pt-3 space-y-2">
              {lista === null ? <li className="text-sm text-[#5d6d86]">Cargando…</li>
                : mostradas.length === 0 ? <li className="text-sm text-[#5d6d86]">{ver === 'abiertas' ? 'No hay ideas pendientes. ¡Lanza la primera!' : 'Todavía no hay ninguna cerrada.'}</li>
                : mostradas.map((m) => {
                  const e = estadoMejora(m.estado)
                  const mia = m.usuario_id === me.id
                  return (
                    <li key={m.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                      <div className="flex items-start gap-2">
                        <p className="flex-1 text-slate-800 whitespace-pre-wrap break-words">{m.texto}</p>
                        <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[11px] font-medium ${e.color}`}>{e.label}</span>
                      </div>
                      <p className="mt-1 text-xs text-[#5d6d86]">
                        {mia ? 'Tú' : (m.usuario_nombre || 'Alguien')}{m.centro ? ` · ${m.centro}` : ''} · {fecha(m.creado)}
                        {(gestiona || (mia && m.estado === 'nueva')) && (
                          <button onClick={() => confirm('¿Borrar esta idea?') && hacer(() => supabase.from('mejoras').delete().eq('id', m.id))}
                            disabled={busy} className="ml-2 underline hover:text-rose-600">borrar</button>
                        )}
                      </p>
                      {m.respuesta && <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600"><strong>Respuesta:</strong> {m.respuesta}</p>}
                      {gestiona && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {ESTADOS_MEJORA.filter((x) => x.id !== m.estado).map((x) => (
                            <button key={x.id} disabled={busy} onClick={() => cambiarEstado(m, x.id)}
                              className="px-2 py-0.5 rounded-full border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50">
                              → {x.label}
                            </button>
                          ))}
                          <input value={respuestas[m.id] ?? m.respuesta ?? ''} maxLength={500}
                            onChange={(ev) => setRespuestas({ ...respuestas, [m.id]: ev.target.value })}
                            placeholder="Responder…"
                            className="flex-1 min-w-[8rem] px-2 py-1 rounded-lg border border-slate-200 text-xs" />
                          {respuestas[m.id] !== undefined && respuestas[m.id] !== (m.respuesta || '') && (
                            <button disabled={busy}
                              onClick={() => hacer(() => supabase.from('mejoras').update({ respuesta: respuestas[m.id].trim() || null }).eq('id', m.id), 'Respuesta guardada ✓')}
                              className="px-2 py-1 rounded-lg bg-[#0e2d4d] text-white text-[11px] font-semibold">Guardar</button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}

// ---------- Intercambios: incomings y outgoings ----------
// Quién se va de prácticas fuera (outgoing), quién viene (incoming), adónde y cuándo.
// Los outgoings los ve todo el comité del centro; los incomings, solo los admins. Lo gestionan los admins.
// (La base de datos también lo impone: a un miembro no le llegan las filas de incomings.)
const TIPOS_INTER = {
  outgoing: {
    label: 'Outgoings', sing: 'outgoing', Icono: PlaneTakeoff,
    desc: 'Gente de aquí que se va de prácticas al extranjero.',
    pais: 'País de destino', org: 'Empresa / institución de acogida', inicio: 'Se va', fin: 'Vuelve',
    encargado: 'Persona de contacto en el comité', ahora: 'Fuera ahora', pronto: 'Se van en 30 días',
  },
  incoming: {
    label: 'Incomings', sing: 'incoming', Icono: PlaneLanding,
    desc: 'Trainees de otros países que vienen a hacer prácticas con nosotros.',
    pais: 'País de origen', org: 'Empresa donde hace las prácticas', inicio: 'Llega', fin: 'Se va',
    encargado: 'Buddy / responsable', ahora: 'Aquí ahora', pronto: 'Llegan en 30 días',
  },
}
const ESTADOS_INTER = [
  { id: 'nominado', label: 'Nominado', color: 'bg-slate-100 text-slate-600 border-slate-200' },
  { id: 'aceptado', label: 'Aceptado', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { id: 'tramites', label: 'Papeles / visado', color: 'bg-amber-50 text-amber-800 border-amber-300' },
  { id: 'listo', label: 'Todo listo', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'cancelado', label: 'Cancelado', color: 'bg-rose-50 text-rose-700 border-rose-200 line-through' },
]
const estadoInter = (id) => ESTADOS_INTER.find((e) => e.id === id) || ESTADOS_INTER[0]
// En qué momento está, según las fechas
const faseInter = (x, hoy) =>
  x.estado === 'cancelado' ? 'cancelado'
    : !x.inicio ? 'sin_fechas'
      : hoy < x.inicio ? 'proximo'
        : x.fin && hoy > x.fin ? 'terminado'
          : 'en_curso'
const diasEntre = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5)
const fechaInter = (iso) => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '¿?'
const mesInter = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })

const INTER_VACIO = { nombre: '', email: '', telefono: '', pais: '', ciudad: '', organizacion: '', referencia: '', inicio: '', fin: '', estado: 'nominado', alojamiento: '', encargado: '', notas: '' }

function FichaIntercambio({ inter, tipo, centro, users, me, puedeGestionar, onSaved, onClose }) {
  const t = TIPOS_INTER[tipo]
  const [f, setF] = useState(() => inter ? { ...INTER_VACIO, ...Object.fromEntries(Object.entries(inter).map(([k, v]) => [k, v ?? ''])) } : { ...INTER_VACIO })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [inicial] = useState(() => JSON.stringify(f))
  const cerrar = useVentana(onClose, JSON.stringify(f) !== inicial)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const lectura = !puedeGestionar

  const guardar = async () => {
    if (!f.nombre.trim()) { setErr('Falta el nombre.'); return }
    if (f.inicio && f.fin && f.fin < f.inicio) { setErr(`La fecha de «${t.fin}» no puede ser anterior a la de «${t.inicio}».`); return }
    const datos = {
      nombre: f.nombre.trim().slice(0, 120), email: f.email.trim() || null, telefono: f.telefono.trim() || null,
      pais: f.pais.trim() || null, ciudad: f.ciudad.trim() || null, organizacion: f.organizacion.trim() || null,
      referencia: f.referencia.trim() || null, inicio: f.inicio || null, fin: f.fin || null, estado: f.estado,
      alojamiento: f.alojamiento.trim() || null, encargado: f.encargado || null, notas: f.notas.trim() || null,
      actualizado_por: me.nombre,
    }
    setBusy(true); setErr('')
    const { error } = inter
      ? await supabase.from('intercambios').update(datos).eq('id', inter.id)
      : await supabase.from('intercambios').insert({ ...datos, tipo, centro })
    setBusy(false)
    if (error) { setErr(error.message); return }
    onSaved(inter ? 'Guardado ✓' : `${t.sing.charAt(0).toUpperCase() + t.sing.slice(1)} añadido ✓`)
  }
  const borrar = async () => {
    if (!confirm(`¿Borrar a ${inter.nombre} de los ${t.label.toLowerCase()}? Si solo se ha caído, mejor márcalo como «Cancelado».`)) return
    setBusy(true)
    const { error } = await supabase.from('intercambios').delete().eq('id', inter.id)
    setBusy(false)
    if (error) { setErr(error.message); return }
    onSaved('Borrado')
  }

  const campo = (k, label, props = {}) => (
    <div className={props.full ? 'sm:col-span-2' : ''}>
      <Label>{label}</Label>
      <Input value={f[k]} onChange={set(k)} disabled={lectura} type={props.type || 'text'} placeholder={props.placeholder} />
    </div>
  )
  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center p-4 z-50" onClick={cerrar}>
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <t.Icono className="w-4 h-4 text-[#5d6d86]" />
            {inter ? inter.nombre : `Nuevo ${t.sing}`}
          </h2>
          <button onClick={cerrar} className="p-1 rounded-full text-[#5d6d86] hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {campo('nombre', 'Nombre y apellidos', { full: true })}
          {campo('email', 'Email', { type: 'email' })}
          {campo('telefono', 'Teléfono')}
          {campo('pais', t.pais)}
          {campo('ciudad', 'Ciudad')}
          {campo('organizacion', t.org, { full: true })}
          {campo('referencia', 'Ref. de la oferta', { placeholder: 'p. ej. IN-2026-1172' })}
          <div>
            <Label>Estado</Label>
            <select value={f.estado} onChange={set('estado')} disabled={lectura}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
              {ESTADOS_INTER.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </div>
          {campo('inicio', t.inicio, { type: 'date' })}
          {campo('fin', t.fin, { type: 'date' })}
          {tipo === 'incoming' && campo('alojamiento', 'Alojamiento', { full: true, placeholder: 'Residencia, piso, dirección…' })}
          <div className="sm:col-span-2">
            <Label>{t.encargado}</Label>
            <select value={f.encargado} onChange={set('encargado')} disabled={lectura}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
              <option value="">Nadie todavía</option>
              <OpcionesPersonas users={users} />
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label>Notas</Label>
            <textarea value={f.notas} onChange={set('notas')} disabled={lectura} rows={3}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0e2d4d]/30" />
          </div>
        </div>
        {inter?.actualizado && <p className="text-xs text-[#5d6d86]">Última actualización: {fecha(inter.actualizado)}{inter.actualizado_por ? ` · ${inter.actualizado_por}` : ''}</p>}
        {err && <p className="text-sm text-rose-600">{err}</p>}
        {puedeGestionar ? (
          <div className="flex gap-2 justify-end">
            {inter && <Btn variant="danger" onClick={borrar} disabled={busy} className="mr-auto"><Trash2 className="w-4 h-4" /></Btn>}
            <Btn variant="ghost" onClick={cerrar}>Cancelar</Btn>
            <Btn onClick={guardar} disabled={busy}><Save className="w-4 h-4" />{busy ? 'Guardando…' : 'Guardar'}</Btn>
          </div>
        ) : (
          <p className="text-xs text-[#5d6d86]">Solo los admins pueden cambiar estos datos.</p>
        )}
      </div>
    </div>
  )
}

function Intercambios({ me, users, centro, puedeGestionar }) {
  const [tipo, setTipo] = useState('outgoing')
  const [lista, setLista] = useState(null)
  const [err, setErr] = useState('')
  const [busca, setBusca] = useState('')
  const [abierto, setAbierto] = useState(null) // null | 'nuevo' | fila
  const [verPasados, setVerPasados] = useState(false)
  const [aviso, setAviso] = useState('')
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    let vivo = true
    setLista(null)
    supabase.from('intercambios').select('*').eq('centro', centro).order('inicio', { ascending: true, nullsFirst: false }).order('nombre')
      .then(({ data, error }) => {
        if (!vivo) return
        setErr(error ? (/relation|schema cache|does not exist/i.test(error.message) ? 'Falta ejecutar migracion_intercambios_mejoras.sql en Supabase.' : error.message) : '')
        setLista(data || [])
      })
    return () => { vivo = false }
  }, [centro, recarga])

  // Los incomings solo los ven los admins
  const tiposVisibles = Object.entries(TIPOS_INTER).filter(([id]) => puedeGestionar || id === 'outgoing')
  const tipoEf = tiposVisibles.some(([id]) => id === tipo) ? tipo : 'outgoing'
  const t = TIPOS_INTER[tipoEf]
  const hoy = HOY()
  const en30 = sumarDias(30)
  const nombre = (id) => users.find((u) => u.id === id)?.nombre || ''
  const delTipo = (lista || []).filter((x) => x.tipo === tipoEf)
  const q = busca.trim().toLowerCase()
  const filtrados = delTipo.filter((x) => !q || [x.nombre, x.pais, x.ciudad, x.organizacion, x.referencia, nombre(x.encargado)]
    .some((v) => (v || '').toLowerCase().includes(q)))
  const porFase = (fase) => filtrados.filter((x) => faseInter(x, hoy) === fase)
  const enCurso = porFase('en_curso')
  const proximos = porFase('proximo')
  const sinFechas = porFase('sin_fechas')
  const pasados = [...porFase('terminado'), ...porFase('cancelado')].sort((a, b) => (b.inicio || '').localeCompare(a.inicio || ''))
  const nAhora = delTipo.filter((x) => faseInter(x, hoy) === 'en_curso').length
  const nPronto = delTipo.filter((x) => faseInter(x, hoy) === 'proximo' && x.inicio <= en30).length
  // Próximos agrupados por el mes en que se van / llegan
  const porMes = []
  for (const x of proximos) {
    const m = x.inicio.slice(0, 7)
    if (!porMes.length || porMes[porMes.length - 1].mes !== m) porMes.push({ mes: m, items: [] })
    porMes[porMes.length - 1].items.push(x)
  }

  const exportar = () => descargarCsv(`${tipoEf}s-iaeste-${centro}`,
    ['Nombre', 'Email', 'Telefono', t.pais, 'Ciudad', t.org, 'Referencia', t.inicio, t.fin, 'Estado', ...(tipoEf === 'incoming' ? ['Alojamiento'] : []), t.encargado, 'Notas'],
    delTipo.map((x) => [x.nombre, x.email, x.telefono, x.pais, x.ciudad, x.organizacion, x.referencia, x.inicio, x.fin, estadoInter(x.estado).label,
      ...(tipoEf === 'incoming' ? [x.alojamiento] : []), nombre(x.encargado), (x.notas || '').replace(/\n/g, ' | ')]))

  const Fila = ({ x }) => {
    const fase = faseInter(x, hoy)
    const e = estadoInter(x.estado)
    const cuando = fase === 'proximo' ? `${tipoEf === 'outgoing' ? 'se va' : 'llega'} en ${diasEntre(hoy, x.inicio)} días`
      : fase === 'en_curso' && x.fin ? `${tipoEf === 'outgoing' ? 'vuelve' : 'se va'} en ${diasEntre(hoy, x.fin)} días`
        : fase === 'en_curso' ? 'sin fecha de fin' : ''
    const semanas = x.inicio && x.fin ? Math.max(1, Math.round((diasEntre(x.inicio, x.fin) + 1) / 7)) : null
    return (
      <button onClick={() => setAbierto(x)} className={`w-full flex items-center gap-4 px-5 py-3.5 text-left hover:bg-slate-50 ${fase === 'cancelado' || fase === 'terminado' ? 'opacity-70' : ''}`}>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-slate-900 truncate">{x.nombre}</p>
          <p className="text-xs text-slate-500 truncate">
            {[[x.ciudad, x.pais].filter(Boolean).join(', '), x.organizacion, x.referencia].filter(Boolean).join(' · ') || '—'}
          </p>
          {x.encargado && <p className="text-xs text-[#5d6d86] truncate"><User className="w-3 h-3 inline -mt-0.5 mr-0.5" />{nombre(x.encargado) || 'Alguien de otro centro'}</p>}
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
            {x.inicio || x.fin ? <>{fechaInter(x.inicio)} → {fechaInter(x.fin)}</> : <span className="text-amber-700">Faltan fechas</span>}
          </p>
          <p className="text-[11px] text-[#5d6d86] whitespace-nowrap">{[cuando, semanas ? `${semanas} sem.` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`hidden sm:inline-flex shrink-0 px-2 py-0.5 rounded-full border text-xs font-medium ${e.color}`}>{e.label}</span>
        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
      </button>
    )
  }
  const Bloque = ({ titulo, items, nota }) => items.length === 0 ? null : (
    <div>
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1 mb-2 first-letter:uppercase">
        {titulo} <span className="text-[#5d6d86] font-normal normal-case">· {items.length}{nota ? ` · ${nota}` : ''}</span>
      </p>
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden divide-y divide-slate-100">
        {items.map((x) => <Fila key={x.id} x={x} />)}
      </div>
    </div>
  )

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="bg-[#0e2d4d] rounded-2xl p-5 text-white shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
        <h2 className="text-lg font-bold flex items-center gap-2"><PlaneTakeoff className="w-5 h-5 text-teal-300" />Intercambios · {centro}</h2>
        <p className="mt-1 text-sm text-white/75">
          Quién se va, quién viene y cuándo. {puedeGestionar ? 'Pulsa en una persona para actualizar sus datos.' : 'Si ves algo que no cuadra, avisa a un admin.'}
        </p>
        {tiposVisibles.length > 1 && <div className="mt-4 flex gap-1.5 bg-white/10 rounded-full p-1 w-fit">
          {tiposVisibles.map(([id, x]) => (
            <button key={id} onClick={() => { setTipo(id); setVerPasados(false) }}
              className={`inline-flex items-center whitespace-nowrap gap-1.5 px-3 sm:px-4 py-1.5 rounded-full text-sm transition-colors ${tipoEf === id ? 'bg-white text-[#0e2d4d] font-bold' : 'text-white/85 font-medium hover:bg-white/[0.08]'}`}>
              <x.Icono className="w-4 h-4" />{x.label}
              <span className={tipoEf === id ? 'text-[#0e2d4d]/50' : 'text-white/50'}>· {(lista || []).filter((y) => y.tipo === id && y.estado !== 'cancelado').length}</span>
            </button>
          ))}
        </div>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{t.ahora}</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums">{nAhora}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{t.pronto}</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums">{nPronto}</p>
        </div>
      </div>

      <div className="flex flex-wrap sm:flex-nowrap gap-2">
        <div className="relative flex-1 basis-full sm:basis-auto">
          <Search className="w-4 h-4 text-[#5d6d86] absolute left-3 top-1/2 -translate-y-1/2" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar persona, país, empresa o referencia…" className="pl-9" />
        </div>
        {puedeGestionar && (
          <button onClick={exportar} title="Exportar a Excel"
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5">
            <FileSpreadsheet className="w-4 h-4" /><span className="hidden lg:inline">Exportar</span>
          </button>
        )}
        {puedeGestionar && <Btn onClick={() => setAbierto('nuevo')}><Plus className="w-4 h-4" /><span className="hidden sm:inline">Añadir {t.sing}</span></Btn>}
      </div>

      {err && <p className="text-sm text-rose-600">{err}</p>}
      {aviso && <p className="text-sm text-emerald-700">{aviso}</p>}

      {lista === null ? <p className="text-sm text-[#5d6d86] px-1">Cargando…</p>
        : delTipo.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-sm text-[#5d6d86]">
            {t.desc} Todavía no hay ninguno{puedeGestionar ? `: añade el primero con «Añadir ${t.sing}».` : '.'}
          </div>
        ) : (
          <>
            <Bloque titulo={tipoEf === 'outgoing' ? 'Fuera ahora' : 'Aquí ahora'} items={enCurso} />
            {porMes.map(({ mes, items }) => (
              <Bloque key={mes} titulo={`${tipoEf === 'outgoing' ? 'Se van' : 'Llegan'} en ${mesInter(mes + '-01')}`} items={items} />
            ))}
            <Bloque titulo="Sin fechas todavía" items={sinFechas} nota="ponles fecha en cuanto se sepa" />
            {pasados.length > 0 && (
              <div>
                <button onClick={() => setVerPasados(!verPasados)} className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1 mb-2 inline-flex items-center gap-1">
                  <ChevronRight className={`w-3.5 h-3.5 transition-transform ${verPasados ? 'rotate-90' : ''}`} />
                  Terminados y cancelados <span className="text-[#5d6d86] font-normal normal-case">· {pasados.length}</span>
                </button>
                {verPasados && (
                  <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden divide-y divide-slate-100">
                    {pasados.map((x) => <Fila key={x.id} x={x} />)}
                  </div>
                )}
              </div>
            )}
            {filtrados.length === 0 && <p className="text-sm text-[#5d6d86] px-1">Nadie coincide con la búsqueda.</p>}
          </>
        )}

      {abierto && (
        <FichaIntercambio
          inter={abierto === 'nuevo' ? null : abierto}
          tipo={abierto === 'nuevo' ? tipoEf : abierto.tipo}
          centro={centro} users={users} me={me} puedeGestionar={puedeGestionar}
          onClose={() => setAbierto(null)}
          onSaved={(m) => { setAbierto(null); setAviso(m); setTimeout(() => setAviso(''), 3000); setRecarga((r) => r + 1) }}
        />
      )}
    </div>
  )
}

// ---------- Exportar empresas a CSV (se abre en Excel) ----------
function exportarEmpresas(lista, nombreDe) {
  const cab = ['Empresa', 'CIF', 'Sector', 'Contacto', 'Telefono', 'Email', 'Direccion', 'Practicas', 'Estado', 'Responsable', 'Proximo contacto', 'Notas']
  const filas = lista.map((c) => [
    c.nombre, c.cif || '', c.sector || '', c.contacto || '', c.telefono || '', c.email || '', c.direccion || '', textoPracticas(c.practicas),
    estadoDe(c.estado).label, nombreDe(c.responsable), c.proximo_contacto || '',
    (c.notas || '').replace(/\n/g, ' | '),
  ])
  descargarCsv('empresas-iaeste', cab, filas)
}

// ---------- App ----------
// Logo de la cabecera: public/logo-iaeste.png (logotipo blanco de IAESTE con el texto incluido).
// Si no se encuentra el archivo, se muestra un icono y el texto «IAESTE» de reserva.
function LogoIaeste() {
  const [falla, setFalla] = useState(false)
  if (falla) {
    return (
      <>
        <div className="w-8 h-8 rounded-full border border-white/40 flex items-center justify-center shrink-0">
          <Building2 className="w-4 h-4 text-white" />
        </div>
        <span className="text-base sm:text-lg tracking-[0.12em] font-light">IAESTE</span>
      </>
    )
  }
  return <img src="/logo-iaeste.png" alt="IAESTE" onError={() => setFalla(true)} className="h-8 sm:h-9 w-auto shrink-0 select-none" draggable={false} />
}

export default function App() {
  const [session, setSession] = useState(undefined) // undefined = cargando
  const [me, setMe] = useState(null)
  const [users, setUsers] = useState([])
  const [pendientes, setPendientes] = useState([]) // cuentas registradas que ningún admin ha aprobado todavía
  const [companies, setCompanies] = useState([])
  const [tab, setTab] = useState('empresas')
  const [busca, setBusca] = useState('')
  const [filtroEstado, setFiltroEstado] = useState('')
  const [grupo, setGrupo] = useState('activo')
  const [filtroPersona, setFiltroPersona] = useState('') // '' | '__sin' | id de usuario
  const [selec, setSelec] = useState([])                   // empresas marcadas para asignar (admin)
  const [asignarA, setAsignarA] = useState('')
  const [asignando, setAsignando] = useState(false)
  const [agenda, setAgenda] = useState('') // '' | 'hoy' | 'atrasadas'
  const [modal, setModal] = useState(null) // null | 'nueva' | empresa
  const [aviso, setAviso] = useState('')
  const [cambiarPass, setCambiarPass] = useState('') // '' | 'normal' | 'recuperacion'
  const [errorEnlace, setErrorEnlace] = useState('') // error al canjear el enlace de un correo
  const [ultimos, setUltimos] = useState(null) // Map empresa_id → fecha (ISO) de su última nota o cambio de estado
  const [hechos, setHechos] = useState([]) // ids con «Seguimiento hecho» pulsado desde la última recarga
  const [apuntando, setApuntando] = useState('') // id de la empresa cuyo «Seguimiento hecho» se está guardando
  const [tope, setTope] = useState(30) // cuántas empresas se pintan; «Ver más» enseña el resto
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false) // móvil: estados, orden y persona
  const [masAbierto, setMasAbierto] = useState(false) // móvil: menú «Más» de la barra de abajo
  const navRef = useRef(null)
  const [orden, setOrden] = useState('') // '' = automático | 'antiguedad' | 'nombre'
  const [mejorasAbierto, setMejorasAbierto] = useState(false) // false | 'novedades' | 'ideas'
  const [centros, setCentros] = useState([])
  const [vista, setVista] = useState('') // '' = mi centro | id de otro centro (solo lectura) | BOTE
  const [centroSel, setCentroSel] = useState('') // admin general: centro que está gestionando
  const [calVersion, setCalVersion] = useState(0) // sube al guardar un evento: recarga calendario y avisos
  const [nAvisosCal, setNAvisosCal] = useState(0) // eventos que están avisando ahora (contador de la pestaña)
  const [subComite, setSubComite] = useState('calendario') // apartado de la pestaña Comité
  const [verPorPersona, setVerPorPersona] = useState(false) // admin: seguimiento pendiente desglosado por persona
  const [miembrosGrupos, setMiembrosGrupos] = useState([]) // filas de grupos_miembros (las de mi centro; un admin general, todas)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      setSession(s)
      // Al entrar desde el enlace del correo de recuperación, se pide la contraseña nueva
      if (evento === 'PASSWORD_RECOVERY') setCambiarPass('recuperacion')
    })
    if (ENLACE_CORREO) {
      supabase.auth.verifyOtp(ENLACE_CORREO).then(({ error }) => {
        if (!error) { if (ENLACE_CORREO.type === 'recovery') setCambiarPass('recuperacion'); return }
        setErrorEnlace(/expired|invalid|not found/i.test(error.message || '') || error.code === 'otp_expired'
          ? 'El enlace ha caducado o ya se ha usado. Pide uno nuevo.'
          : `El enlace no es válido: ${error.message}`)
      })
    }
    return () => sub.subscription.unsubscribe()
  }, [])

  // Al cambiar de persona (salir, o entrar con otra cuenta en la misma pestaña) se vacía todo lo de la
  // anterior: si no, la nueva veía el nombre y las empresas de la otra hasta que acababa la carga.
  const uid = session?.user?.id || null
  const uidActual = useRef(null)
  uidActual.current = uid
  useEffect(() => {
    setMe(null); setUsers([]); setPendientes([]); setCompanies([]); setMiembrosGrupos([])
    setUltimos(null); setHechos([]); setApuntando(''); setModal(null); setAviso(''); setMejorasAbierto(false)
    setTab('empresas'); setBusca(''); setFiltroEstado(''); setGrupo('activo'); setFiltroPersona('')
    setSelec([]); setAsignarA(''); setAgenda(''); setOrden(''); setVista(''); setCentroSel('')
    setNAvisosCal(0); setSubComite('calendario'); setVerPorPersona(false)
    setCambiarPass((c) => (c === 'recuperacion' ? c : '')) // la de recuperación se abre justo al entrar
  }, [uid])

  const cargar = useCallback(async () => {
    if (!session) return
    // Supabase devuelve como máximo 1000 filas por consulta: empresas y prácticas se piden por páginas
    // (si fallan, se quedan vacías como antes en vez de romper la carga)
    const todas = (consulta) => traerTodo(consulta).then((data) => ({ data }), () => ({ data: null }))
    const [{ data: perfilesBd }, { data: emps }, { data: pracs }, { data: cents }, { data: grupos, error: errGrupos }] = await Promise.all([
      supabase.from('profiles').select('*').order('nombre'),
      todas(() => supabase.from('empresas').select('*').order('nombre').order('id')),
      // Si la tabla practicas aún no existe, esto devuelve error y simplemente no hay históricas
      todas(() => supabase.from('practicas').select('*').order('anio').order('id')),
      // Si aún no se ha ejecutado migracion_multicentro.sql, no hay centros y todo funciona como antes
      supabase.from('centros').select('*').order('orden'),
      // Si aún no se ha ejecutado migracion_grupos.sql, el acceso a Patrocinios sale de la casilla del perfil
      supabase.from('grupos_miembros').select('*').order('id'),
    ])
    // Si mientras cargaba ha salido o ha entrado otra persona, estos datos ya no son suyos: se descartan
    if (uidActual.current !== session.user.id) return
    const hayGrupos = !errGrupos
    setMiembrosGrupos(grupos || [])
    // «patrocinios» = está en el grupo de Patrocinios (es lo que usa el resto de la app)
    const perfiles = (perfilesBd || []).map((p) => hayGrupos
      ? { ...p, patrocinios: (grupos || []).some((g) => g.usuario_id === p.id && g.grupo === 'patrocinios') }
      : p)
    setCentros(cents || [])
    const porEmpresa = {}
    for (const p of pracs || []) (porEmpresa[p.empresa_id] ||= []).push(p)
    // Cuentas sin aprobar (migracion_aprobar_cuentas.sql): solo salen en Equipo. Sin esa columna, todas valen.
    setUsers((perfiles || []).filter((p) => p.aprobado !== false))
    setPendientes((perfiles || []).filter((p) => p.aprobado === false))
    setCompanies((emps || []).map((c) => ({ ...c, practicas: porEmpresa[c.id] || [] })))
    setMe((perfiles || []).find((p) => p.id === session.user.id) || null)
  }, [session])

  useEffect(() => { cargar() }, [cargar])

  // Último contacto de cada empresa (su nota o cambio de estado más reciente): sirve para ordenar
  // por «más tiempo sin contactar» y para el aviso «Realizar seguimiento».
  // Se vuelve a calcular cada vez que cambian las empresas (al guardar una ficha, etc.).
  const claveEmpresas = companies.map((c) => `${c.id}:${c.estado}:${c.actualizado || ''}`).join('|')
  useEffect(() => {
    if (!session) return
    let vivo = true
    traerTodo(() => supabase
      .from('historial')
      .select('id, empresa_id, creado')
      .in('accion', ['nota', 'estado'])
      .order('id'))
      .then((filas) => {
        if (!vivo) return
        const m = new Map()
        for (const h of filas) if (!m.has(h.empresa_id) || h.creado > m.get(h.empresa_id)) m.set(h.empresa_id, h.creado)
        setUltimos(m)
        setHechos([])
      })
      .catch(() => vivo && setUltimos(null))
    return () => { vivo = false }
  }, [session, claveEmpresas])
  const desdeSinMover = new Date(Date.now() - SIN_MOVER.dias * 864e5).toISOString()
  const movidas = ultimos && new Set([...ultimos].filter(([, f]) => f >= desdeSinMover).map(([id]) => id))
  const ultimoDe = (c) => ultimos?.get(c.id) || null

  // Al pulsar «Seguimiento hecho» la lista no se recarga ni se reordena, para poder ir marcando una detrás
  // de otra sin que se muevan las filas. Se pone al día al cambiar de apartado, de filtro o de pestaña.
  useEffect(() => { if (hechos.length) cargar() }, [tab, grupo, agenda]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setTope(30), [tab, vista, centroSel, grupo, filtroEstado, filtroPersona, agenda, busca, orden])
  // Al cambiar de pestaña se empieza por arriba y la pestaña activa queda a la vista en la barra
  useEffect(() => {
    window.scrollTo(0, 0)
    const nav = navRef.current, act = nav?.querySelector('[data-activa]')
    if (act) nav.scrollLeft = act.offsetLeft - (nav.clientWidth - act.offsetWidth) / 2
  }, [tab])

  const flash = (m, ms = 2500) => { setAviso(m); setTimeout(() => setAviso(''), ms) }

  // Atajo «Seguimiento hecho» de la lista (ver notaSeguimientoHecho)
  const seguimientoHecho = async (c) => {
    if (apuntando) return
    setApuntando(c.id)
    const cambios = { notas: notaSeguimientoHecho(), proximo_contacto: recordatorioTrasSeguimiento(c.proximo_contacto) }
    const { data, error } = await supabase.from('empresas')
      .update({ ...cambios, actualizado_por: me.nombre })
      .eq('id', c.id).eq('responsable', me.id).select('id')
    setApuntando('')
    if (error) { flash(`No se ha podido apuntar: ${error.message}`, 6000); return }
    if (!data?.length) { flash('Esta empresa ya no la llevas tú. Recarga la página.', 6000); return }
    setCompanies((p) => p.map((x) => (x.id === c.id ? { ...x, ...cambios } : x)))
    setHechos((p) => [...p, c.id])
    flash(`Seguimiento apuntado en ${c.nombre} ✓`)
  }

  // Asignación rápida (admin): filtra «Sin asignar», marca empresas y asígnalas de golpe
  const marcar = (id) => setSelec((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const asignarSeleccion = async () => {
    if (!selec.length || !asignarA) return
    setAsignando(true)
    const quien = users.find((u) => u.id === asignarA)?.nombre || ''
    const { error } = await supabase.from('empresas')
      .update({ responsable: asignarA, actualizado_por: me?.nombre })
      .in('id', selec)
    setAsignando(false)
    if (error) { flash(`No se ha podido asignar: ${error.message}`, 6000); return }
    flash(`${selec.length} empresa${selec.length !== 1 ? 's' : ''} asignada${selec.length !== 1 ? 's' : ''} a ${quien} ✓`, 4000)
    setSelec([])
    cargar()
  }

  if (session === undefined) {
    return <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center text-[#5d6d86] text-sm">Cargando…</div>
  }
  if (!session) return <Auth errorEnlace={errorEnlace} />
  // «me» tiene que ser siempre el perfil de la sesión abierta; si no lo es, aún se está cargando
  if (me && me.id === uid && me.aprobado === false) {
    return (
      <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-2xl shadow-[0_4px_16px_rgba(13,43,69,0.10)] p-6 space-y-3 text-center">
          <h1 className="text-lg font-bold text-[#0d2b45]">Tu cuenta está pendiente</h1>
          <p className="text-sm text-slate-600">Hola, {me.nombre}. Ya tienes cuenta{me.centro ? <> en <strong>{me.centro}</strong></> : null}, pero un admin de tu comité tiene que aprobarla antes de que puedas entrar al CRM. Avísale por WhatsApp.</p>
          <div className="flex justify-center gap-2 pt-1">
            <Btn variant="ghost" onClick={() => supabase.auth.signOut()}>Salir</Btn>
            <Btn onClick={cargar}>Comprobar de nuevo</Btn>
          </div>
        </div>
      </div>
    )
  }
  if (!me || me.id !== uid) {
    return <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center text-[#5d6d86] text-sm">Preparando tu perfil…</div>
  }

  const isSuper = me.rol === 'superadmin'
  const isAdmin = esAdminRol(me.rol)
  const nombreDe = (id) => users.find((u) => u.id === id)?.nombre || 'Sin asignar'

  // ---- Centros ----
  // Cada empresa tiene un centro (el de su responsable) o ninguno = bote común, compartido por todos.
  // En la pestaña de mi centro todo funciona como siempre; la de otro centro es de solo lectura;
  // en «Bote común» los admins reparten empresas a gente de su centro.
  // Centro activo: el propio; un admin general puede cambiarlo y entonces todo se ve de ese centro
  const miCentro = (isSuper && centroSel && centros.some((c) => c.id === centroSel)) ? centroSel : (me.centro || 'TLMA')
  const centroNombre = (id) => centros.find((c) => c.id === id)?.nombre || id
  const baremo = baremoDe(centros, miCentro)
  // Los miembros solo ven su centro; las pestañas de otros centros y del bote son solo para admins
  const vistaEf = isAdmin && vista && (vista === BOTE || centros.some((c) => c.id === vista)) ? vista : miCentro
  const enBote = vistaEf === BOTE
  const ajena = !enBote && vistaEf !== miCentro
  const usersCentro = users.filter((u) => (u.centro || 'TLMA') === miCentro)
  const companiesCentro = companies.filter((c) => c.centro === miCentro)
  const bote = companies.filter((c) => !c.centro)
  const companiesVista = enBote ? bote : companies.filter((c) => c.centro === vistaEf)
  const usersVista = enBote ? usersCentro : users.filter((u) => (u.centro || 'TLMA') === vistaEf)
  // Un admin solo puede editar empresas de su centro o del bote común (también lo impone la base de datos)
  const puedeEditar = (c) => isAdmin && (isSuper || !c || !c.centro || c.centro === miCentro)
  // A quién se puede asignar: admin de centro, a su gente; admin general, a todo el mundo
  const asignables = isSuper ? users : usersCentro
  // En el bote o en otro centro se ven todas las empresas de esa pestaña, no solo las mías
  const verTodo = isAdmin || enBote || ajena
  const cambiarCentro = (c) => { setCentroSel(c); setVista(''); setSelec([]); setFiltroPersona(''); setFiltroEstado(''); setAgenda('') }
  const cambiarVista = (v) => { setVista(v); setSelec([]); setFiltroPersona(''); setFiltroEstado(''); setAgenda(''); if (v === BOTE) setGrupo('disponibles') }

  const nFiltros = (filtroEstado ? 1 : 0) + (filtroPersona ? 1 : 0) + (orden ? 1 : 0)
  const plegado = filtrosAbiertos ? 'block basis-full sm:basis-auto' : 'hidden sm:block'
  const hoy = HOY()
  const misSinContactar = companies.filter((c) => c.responsable === me.id && c.estado === 'sin_contactar').length
  // Recordatorios: un miembro solo cuenta los de sus empresas
  const deAgenda = isAdmin ? companiesCentro : companies.filter((c) => c.responsable === me.id)
  const nAtrasadas = deAgenda.filter((c) => c.proximo_contacto && c.proximo_contacto < hoy).length
  const nHoy = deAgenda.filter((c) => c.proximo_contacto === hoy).length
  // Empresas en seguimiento sin nota ni cambio de estado en SIN_MOVER.dias (y sin próximo contacto a futuro)
  const sinMover = (c) => !!movidas && !!c.responsable && SIN_MOVER.estados.includes(c.estado) &&
    !(c.proximo_contacto && c.proximo_contacto > hoy) && !movidas.has(c.id) && !hechos.includes(c.id) && (isAdmin ? c.centro === miCentro : c.responsable === me.id)
  const nSinMover = deAgenda.filter(sinMover).length
  const desdeLargo = new Date(Date.now() - LARGO_SIN_CONTACTO * 864e5).toISOString()
  const sinContactoLargo = (c) => !!ultimos && !!c.responsable && SIN_MOVER.estados.includes(c.estado) &&
    !hechos.includes(c.id) && !((ultimoDe(c) || '') >= desdeLargo) && (isAdmin ? c.centro === miCentro : c.responsable === me.id)
  const nLargo = deAgenda.filter(sinContactoLargo).length
  // Admin: lo mismo que los avisos de arriba, pero por persona, para ver quién va más atrasado
  const pendientesPorPersona = isAdmin ? usersCentro.map((u) => {
    const suyas = deAgenda.filter((c) => c.responsable === u.id)
    return {
      u,
      seg: suyas.filter(sinMover).length,
      hoy: suyas.filter((c) => c.proximo_contacto === hoy).length,
      atr: suyas.filter((c) => c.proximo_contacto && c.proximo_contacto < hoy).length,
      activas: suyas.filter((c) => SIN_MOVER.estados.includes(c.estado)).length,
    }
  }).filter((r) => r.seg + r.hoy + r.atr > 0).sort((a, b) => (b.seg + b.atr) - (a.seg + a.atr) || b.hoy - a.hoy || a.u.nombre.localeCompare(b.u.nombre, 'es')) : []
  const verPendientes = (uid, a) => { setFiltroPersona(uid); setAgenda(a); setSelec([]) }

  // Los miembros ven Disponibles / Seguimiento / Cerradas (solo las suyas) y Todas (todas, en solo lectura)
  const gruposVisibles = GRUPOS.filter((g) => isAdmin || !g.soloAdmin)
  const grupoEf = gruposVisibles.some((g) => g.id === grupo) ? grupo : gruposVisibles[0].id
  const modoAsignar = isAdmin && !ajena && (enBote || filtroPersona === '__sin')
  const agendaVisible = !enBote && !ajena
  const visibles = companiesVista
    .filter((c) => {
      if (agenda && !isAdmin && c.responsable !== me.id) return false
      if (agenda && hechos.includes(c.id)) return true // recién marcada: se queda en su sitio hasta recargar
      if (agenda === 'hoy') return c.proximo_contacto === hoy
      if (agenda === 'atrasadas') return c.proximo_contacto && c.proximo_contacto < hoy
      if (agenda === 'seguimiento') return sinMover(c)
      if (agenda === 'tres_semanas') return sinContactoLargo(c)
      return true
    })
    // Con «Para hoy» / «Atrasadas» activo se ven todas las que tocan, sea cual sea el apartado
    .filter((c) => (agenda && agendaVisible) || enGrupo(grupoDe(grupoEf), c, me.id, verTodo))
    .filter((c) => !filtroEstado || c.estado === filtroEstado)
    .filter((c) => !filtroPersona || (filtroPersona === '__sin' ? !c.responsable : c.responsable === filtroPersona))
    .filter((c) => {
      const q = busca.toLowerCase()
      if (!q) return true
      const qCif = cifNorm(q)
      return [c.nombre, c.contacto, c.sector, c.cif, c.direccion, c.email, c.responsable ? nombreDe(c.responsable) : '']
        .some((v) => (v || '').toLowerCase().includes(q)) || (qCif.length >= 4 && cifNorm(c.cif).includes(qCif))
    })
  // Orden: en «Seguimiento activo» y en los avisos, primero las que hace más tiempo que nadie contacta
  // (la que se llamó por última vez, abajo del todo). En el resto, por nombre. Se puede cambiar a mano.
  const ordenAuto = (grupoEf === 'activo' || (agenda && agendaVisible)) ? 'antiguedad' : 'nombre'
  const ordenEf = orden || ordenAuto
  if (ordenEf === 'antiguedad') {
    visibles.sort((a, b) => (ultimoDe(a) || '').localeCompare(ultimoDe(b) || '') || a.nombre.localeCompare(b.nombre, 'es'))
  }

  // Un admin general ve todas las cuentas por aprobar; uno de centro, las del suyo
  const misPendientes = pendientes.filter((p) => isSuper || p.centro === miCentro)
  const pestanas = [['empresas', 'Empresas'], ['comite', 'Comité'], ...(isAdmin ? [['seguimiento', 'Seguimiento'], ['equipo', 'Equipo'], ['estadisticas', 'Estadísticas']] : []), ['intercambios', 'Intercambios'], ['reuniones', 'Reuniones'], ['ranking', 'Ranking']]
  const botonesPestanas = pestanas.map(([id, label]) => (
    <button
      key={id}
      data-activa={tab === id || undefined}
      onClick={() => setTab(id)}
      className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-sm font-semibold transition-colors ${tab === id ? 'bg-white text-[#0e2d4d]' : 'text-white/80 hover:text-[#e2e8f0] hover:bg-white/[0.08]'}`}
    >
      {label}
      {id === 'equipo' && misPendientes.length > 0 && (
        <span title="Cuentas nuevas por aprobar" className={`ml-1.5 inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full text-[10px] font-bold align-[1px] ${tab === id ? 'bg-[#0e2d4d] text-white' : 'bg-amber-400 text-[#0d2b45]'}`}>
          {misPendientes.length}
        </span>
      )}
      {id === 'comite' && nAvisosCal > 0 && (
        <span className={`ml-1.5 inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full text-[10px] font-bold align-[1px] ${tab === id ? 'bg-[#0e2d4d] text-white' : 'bg-amber-400 text-[#0d2b45]'}`}>
          {nAvisosCal}
        </span>
      )}
    </button>
  ))
  // Móvil: las tres más usadas en la barra de abajo y el resto en «Más»
  const ICONO_TAB = { empresas: Building2, comite: CalendarDays, ranking: Trophy, seguimiento: History, equipo: Users, estadisticas: BarChart3, intercambios: PlaneTakeoff, reuniones: CalendarCheck }
  const enBarra = ['empresas', 'comite', 'ranking'].map((id) => pestanas.find(([p]) => p === id))
  const enMas = pestanas.filter(([id]) => !['empresas', 'comite', 'ranking'].includes(id))
  const tabEnMas = enMas.find(([id]) => id === tab)
  const irA = (id) => { setMasAbierto(false); setTab(id) }
  const globo = (n) => n > 0 && <span className="absolute -top-1 left-1/2 ml-1.5 inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full text-[10px] font-bold bg-amber-400 text-[#0d2b45]">{n}</span>
  // Con muchas pestañas (admins) no caben junto al logo: van siempre en su propia fila
  const pocasPestanas = pestanas.length <= 5
  // Pestaña Comité: Calendario, Grupos de trabajo y (para su grupo y los admins) Patrocinios
  const subsComite = [['calendario', 'Calendario', CalendarDays], ['grupos', 'Grupos de trabajo', Users],
    ...(isAdmin || me.patrocinios ? [['patrocinios', 'Patrocinios', Handshake]] : [])]
  const subComiteEf = subsComite.some(([id]) => id === subComite) ? subComite : 'calendario'

  return (
    <div className="min-h-screen bg-[#f4f6fa]">
      <style>{CSS_MOVIL}</style>
      <header className="bg-[#0d2b45] text-white sticky top-0 z-40 shadow-[0_2px_12px_rgba(13,43,69,0.25)]">
        {/* En el móvil las pestañas van en una segunda fila que se desliza; en pantallas grandes, todo en una */}
        <div className="max-w-5xl mx-auto px-4">
          <div className="h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <LogoIaeste />
              <span className="text-sm text-white/60 font-medium border-l border-white/20 pl-2.5 truncate">
                <span className={`hidden sm:inline ${pocasPestanas ? 'lg:hidden' : ''}`}>Madrid · CRM</span>
                {centros.length > 0 && <><span className={`hidden sm:inline ${pocasPestanas ? 'lg:hidden' : ''}`}> · </span><span className="text-white/90">{miCentro}</span></>}
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
              {pocasPestanas && <nav className="hidden lg:flex gap-1">{botonesPestanas}</nav>}
              <div className="flex items-center gap-1 sm:gap-2 text-sm text-white/80 shrink-0">
                <span className="hidden sm:flex items-center gap-1.5">
                  {isAdmin && <Shield className="w-3.5 h-3.5 text-white/70" />}
                  {me.nombre}
                </span>
                <div className="hidden sm:flex w-8 h-8 rounded-full bg-white text-[#0d2b45] font-bold text-sm items-center justify-center" title={me.nombre}>
                  {(me.nombre || '?').trim().charAt(0).toUpperCase()}
                </div>
                <BotonMejoras me={me} onAbrir={setMejorasAbierto} version={mejorasAbierto} />
                <button
                  onClick={() => setCambiarPass('normal')}
                  title="Cambiar mi contraseña"
                  className="p-2 rounded-full hover:bg-white/[0.08] text-white/70 hover:text-white"
                >
                  <KeyRound className="w-4 h-4" />
                </button>
                <button
                  onClick={() => supabase.auth.signOut()}
                  title="Salir"
                  className="p-2 rounded-full hover:bg-white/[0.08] text-white/70 hover:text-white"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          <nav ref={navRef} className={`relative hidden sm:flex ${pocasPestanas ? 'lg:hidden' : ''} gap-1 overflow-x-auto pb-2.5 -mx-4 px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>{botonesPestanas}</nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-4 pb-28 sm:py-6">
        <AvisoCalendario me={me} centro={miCentro} version={calVersion} mostrar={!(tab === 'comite' && subComiteEf === 'calendario')}
          onVer={() => { setTab('comite'); setSubComite('calendario') }} onContar={setNAvisosCal} />
        {tab === 'comite' ? (
          <>
            <div className="max-w-5xl mx-auto flex gap-1.5 overflow-x-auto sin-barra bg-[#0e2d4d] rounded-xl p-1.5 mb-4 shadow-[0_4px_16px_rgba(13,43,69,0.18)]">
              {subsComite.map(([id, label, Icono]) => (
                <button key={id} onClick={() => setSubComite(id)}
                  className={`flex-1 shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-4 py-2 rounded-full text-sm transition-colors ${
                    subComiteEf === id ? 'bg-white text-[#0e2d4d] font-bold shadow-sm' : 'text-white/85 font-medium hover:bg-white/[0.08]'}`}>
                  <Icono className="w-4 h-4" />{id === 'grupos' ? <><span className="sm:hidden">Grupos</span><span className="hidden sm:inline">{label}</span></> : label}
                  {id === 'calendario' && nAvisosCal > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full text-[10px] font-bold bg-amber-400 text-[#0d2b45]">{nAvisosCal}</span>
                  )}
                </button>
              ))}
            </div>
            {subComiteEf === 'grupos' ? (
              <GruposTrabajo me={me} users={usersCentro} centro={miCentro} isAdmin={isAdmin} puntosPatrocinio={baremo.patrocinio}
                miembros={miembrosGrupos.filter((m) => m.centro === miCentro)} onCambio={(m) => { cargar(); if (m) flash(m) }} />
            ) : subComiteEf === 'patrocinios' ? (
              <Patrocinios me={me} users={usersCentro} centro={miCentro} puntos={baremo.patrocinio} isAdmin={isAdmin}
                companies={companies.filter((c) => !c.centro || c.centro === miCentro)}
                onAbrirEmpresa={setModal} onAviso={(m) => flash(m, 4000)} />
            ) : (
              <Calendario me={me} users={users} centro={miCentro} companies={companies}
                misEmpresas={companies.filter((c) => c.centro === miCentro || c.responsable === me.id)}
                version={calVersion} onCambio={(m) => { setCalVersion((v) => v + 1); if (m) flash(m) }} onAbrirEmpresa={setModal} />
            )}
          </>
        ) : tab === 'ranking' ? (
          <PestanaRanking users={usersCentro} me={me} centroNombre={centros.length ? centroNombre(miCentro) : ''} baremo={baremo} centro={miCentro} />
        ) : tab === 'intercambios' ? (
          <Intercambios me={me} users={usersCentro} centro={miCentro} puedeGestionar={isAdmin} />
        ) : tab === 'reuniones' ? (
          <Reuniones me={me} users={usersCentro} centro={miCentro} puedeGestionar={isAdmin || !!me.secretaria} baremo={baremo} />
        ) : tab === 'seguimiento' && isAdmin ? (
          <Seguimiento users={usersCentro} companies={companies} nombreDe={nombreDe} version={claveEmpresas} onAbrir={setModal} />
        ) : tab === 'estadisticas' && isAdmin ? (
          <Estadisticas users={users} companies={companies} centros={centros} miCentro={miCentro} isSuper={isSuper} />
        ) : tab === 'equipo' && isAdmin ? (
          <Equipo users={usersCentro} pendientes={misPendientes} centro={miCentro} isSuper={isSuper} centros={centros} companies={companies} me={me} baremo={baremo} onChanged={cargar} />
        ) : (
          <>
            {isAdmin && centros.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto sin-barra mb-3 sm:mb-4 pb-0.5 -mx-4 px-4 sm:mx-0 sm:px-0">
                {[...centros.map((c) => ({ id: c.id, label: c.id, title: c.nombre, n: companies.filter((x) => x.centro === c.id).length })),
                  { id: BOTE, label: 'Bote común', title: 'Empresas sin asignar, compartidas por todos los centros', n: bote.length }].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => isSuper && t.id !== BOTE ? cambiarCentro(t.id) : cambiarVista(t.id === miCentro ? '' : t.id)}
                    title={t.title}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm border transition-colors ${
                      vistaEf === t.id
                        ? 'bg-[#0e2d4d] text-white border-[#0e2d4d] font-bold'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 font-medium'
                    }`}
                  >
                    {t.id === BOTE && <Inbox className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />}
                    {t.label}{t.id === (me.centro || 'TLMA') && <span className={vistaEf === t.id ? 'text-white/60' : 'text-[#5d6d86]'}> (tu centro)</span>}
                    <span className={vistaEf === t.id ? 'text-white/70' : 'text-[#5d6d86]'}> · {t.n}</span>
                  </button>
                ))}
              </div>
            )}
            {ajena && (
              <p className="mb-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                Estás viendo las empresas de <strong>{centroNombre(vistaEf)}</strong>. Solo lectura: las gestiona su comité.
              </p>
            )}
            {enBote && (
              <p className="mb-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                <strong>Bote común:</strong> empresas sin asignar que comparten todos los centros. En cuanto se asigna una a alguien, pasa al centro de esa persona; si se le quita, vuelve aquí.
                {isAdmin && (isSuper ? <> Marca las que quieras y asígnalas a quien quieras.</> : <> Marca las que quieras y asígnalas a gente de {miCentro}.</>)}
              </p>
            )}
            {!agendaVisible ? null : misSinContactar === 0 ? (
              <div className="flex items-start gap-2.5 mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <Inbox className="w-4 h-4 mt-0.5 shrink-0" />
                <p>
                  <strong>No te queda ninguna empresa sin contactar.</strong>{' '}
                  {isAdmin
                    ? `Asígnate ${LOTE} más desde la pestaña Equipo.`
                    : `Pídele a un admin que te asigne ${LOTE} más.`}
                </p>
              </div>
            ) : misSinContactar <= AVISO_POCAS && (
              <div className="flex items-start gap-2.5 mb-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                <Inbox className="w-4 h-4 mt-0.5 shrink-0 text-[#5d6d86]" />
                <p>Te quedan <strong>{misSinContactar}</strong> empresas sin contactar. Ve pidiendo el siguiente lote.</p>
              </div>
            )}
            <AvisoReunion me={me} centro={miCentro} onVer={() => setTab('reuniones')} />
            {agendaVisible && <MiQuincena me={me} companies={companies} onAbrir={setModal} puntos={baremo.quincena} />}
            {agendaVisible && ((nHoy + nAtrasadas + nSinMover + nLargo) > 0 || agenda) && (
              <div className="flex sm:flex-wrap gap-2 mb-3 sm:mb-4 overflow-x-auto sin-barra -mx-4 px-4 sm:mx-0 sm:px-0 [&>button]:shrink-0">
                {(nSinMover > 0 || agenda === 'seguimiento') && (
                  <button
                    onClick={() => setAgenda(agenda === 'seguimiento' ? '' : 'seguimiento')}
                    title={`Empresas en seguimiento sin ninguna nota ni cambio de estado en ${SIN_MOVER.dias} días`}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
                      agenda === 'seguimiento' ? 'bg-orange-600 text-white border-orange-600' : 'bg-orange-50 text-orange-700 border-orange-300 hover:bg-orange-100'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />Realizar seguimiento · {nSinMover}
                  </button>
                )}
                {(nLargo > 0 || agenda === 'tres_semanas') && (
                  <button
                    onClick={() => setAgenda(agenda === 'tres_semanas' ? '' : 'tres_semanas')}
                    title={`Empresas en seguimiento sin ninguna nota ni cambio de estado en ${LARGO_SIN_CONTACTO} días o más`}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
                      agenda === 'tres_semanas' ? 'bg-red-700 text-white border-red-700' : 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />3 semanas sin contacto · {nLargo}
                  </button>
                )}
                {(nHoy > 0 || agenda === 'hoy') && <button
                  onClick={() => setAgenda(agenda === 'hoy' ? '' : 'hoy')}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
                    agenda === 'hoy' ? 'bg-blue-700 text-white border-blue-700' : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" />Para hoy · {nHoy}
                </button>}
                {(nAtrasadas > 0 || agenda === 'atrasadas') && (
                  <button
                    onClick={() => setAgenda(agenda === 'atrasadas' ? '' : 'atrasadas')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
                      agenda === 'atrasadas' ? 'bg-rose-600 text-white border-rose-600' : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    Atrasadas · {nAtrasadas}
                  </button>
                )}
                {isAdmin && pendientesPorPersona.length > 0 && (
                  <button onClick={() => setVerPorPersona(!verPorPersona)}
                    title="Quién tiene más empresas pendientes de seguimiento"
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
                      verPorPersona ? 'bg-[#0e2d4d] text-white border-[#0e2d4d]' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}>
                    <Users className="w-3.5 h-3.5" />Por persona
                  </button>
                )}
                {(agenda || (verPorPersona && filtroPersona)) && (
                  <button onClick={() => { setAgenda(''); if (verPorPersona) setFiltroPersona('') }} className="px-3 py-1.5 rounded-full text-xs font-medium text-slate-500 hover:bg-slate-100">
                    Ver todas
                  </button>
                )}
              </div>
            )}

            {agendaVisible && isAdmin && verPorPersona && pendientesPorPersona.length > 0 && (
              <div className="mb-4 bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-sm font-bold text-slate-900">Seguimiento pendiente por persona</p>
                  <p className="text-xs text-[#5d6d86]">Pulsa un número para ver esas empresas</p>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-[#5d6d86]">
                      <th className="text-left font-medium px-4 sm:px-5 py-2">Persona</th>
                      <th className="font-medium px-1 py-2 text-orange-700" title={`En seguimiento sin nota ni cambio de estado en ${SIN_MOVER.dias} días`}>
                        <span className="hidden sm:inline">Realizar seguimiento</span><span className="sm:hidden">Seguim.</span>
                      </th>
                      <th className="font-medium px-1 py-2 text-blue-700" title="Próximo contacto hoy">
                        <span className="hidden sm:inline">Para hoy</span><span className="sm:hidden">Hoy</span>
                      </th>
                      <th className="font-medium px-1 sm:pr-5 py-2 text-rose-700" title="Próximo contacto ya pasado">
                        <span className="hidden sm:inline">Atrasadas</span><span className="sm:hidden">Atras.</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendientesPorPersona.map(({ u, seg, hoy: nH, atr, activas }) => {
                      const celda = (n, a, color, activo) => (
                        <td className="px-1 py-1.5 text-center">
                          {n > 0 ? (
                            <button onClick={() => verPendientes(u.id, a)}
                              className={`min-w-[2.25rem] px-2 py-0.5 rounded-full text-sm font-semibold tabular-nums border ${
                                filtroPersona === u.id && agenda === a ? activo : color}`}>
                              {n}
                            </button>
                          ) : <span className="text-slate-400 tabular-nums">0</span>}
                        </td>
                      )
                      return (
                        <tr key={u.id} className={`border-t border-slate-100 ${filtroPersona === u.id ? 'bg-blue-50/50' : ''}`}>
                          <td className="px-4 sm:px-5 py-1.5">
                            <span className="text-slate-800">{u.nombre}</span>
                            <span className="block text-[11px] text-[#5d6d86]">{activas} en seguimiento</span>
                          </td>
                          {celda(seg, 'seguimiento', 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100', 'bg-orange-600 text-white border-orange-600')}
                          {celda(nH, 'hoy', 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100', 'bg-blue-700 text-white border-blue-700')}
                          {celda(atr, 'atrasadas', 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100', 'bg-rose-600 text-white border-rose-600')}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className={`flex gap-1 sm:gap-1.5 overflow-x-auto sin-barra bg-[#0e2d4d] rounded-xl p-1.5 mb-4 shadow-[0_4px_16px_rgba(13,43,69,0.18)]`}>
              {gruposVisibles.map((g) => {
                const n = companiesVista.filter((c) => enGrupo(g, c, me.id, verTodo)).length
                return (
                  <button
                    key={g.id}
                    onClick={() => { setGrupo(g.id); setFiltroEstado(''); setOrden('') }}
                    className={`flex-1 shrink-0 whitespace-nowrap px-3 sm:px-4 py-2 rounded-full text-sm transition-colors ${
                      grupoEf === g.id ? 'bg-white text-[#0e2d4d] font-bold shadow-sm' : 'text-white/85 font-medium hover:bg-white/[0.08]'
                    }`}
                  >
                    {g.corto ? <><span className="sm:hidden">{g.corto}</span><span className="hidden sm:inline">{g.label}</span></> : g.label} <span className={grupoEf === g.id ? 'text-[#0e2d4d]/70' : 'text-white/70'}>· {n}</span>
                  </button>
                )
              })}
            </div>

            <div className="flex flex-col">
            {(() => {
              const g = grupoDe(grupoEf)
              // A los miembros no se les ponen filtros de estado en «Todas», para no saturar
              if (!verTodo && g.id === 'todas') return <div className="mb-2" />
              const delGrupo = companiesVista.filter((c) => enGrupo(g, c, me.id, verTodo))
              const chips = ESTADOS.filter((e) => ((g.historicas || !verTodo) ? delGrupo.some((c) => c.estado === e.id) : (!g.estados || g.estados.includes(e.id))))
              if (chips.length < 2) return <div className="mb-2" />
              const total = delGrupo.length
              return (
                <div className={`${filtrosAbiertos ? 'flex' : 'hidden'} sm:flex order-2 sm:order-none flex-wrap gap-2 mb-4 sm:mb-5`}>
                  <button
                    onClick={() => setFiltroEstado('')}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border ${!filtroEstado ? 'bg-[#0e2d4d] text-white border-[#0e2d4d]' : 'bg-white text-slate-600 border-slate-200'}`}
                  >
                    Todas · {total}
                  </button>
                  {chips.filter((e) => !e.oculto || delGrupo.some((c) => c.estado === e.id)).map((e) => {
                    const n = delGrupo.filter((c) => c.estado === e.id).length
                    return (
                      <button
                        key={e.id}
                        onClick={() => setFiltroEstado(filtroEstado === e.id ? '' : e.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                          filtroEstado === e.id ? `${e.color} ring-2 ring-[#0e2d4d] ring-offset-1` : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${e.dot}`} />
                        {e.label} · {n}
                      </button>
                    )
                  })}
                </div>
              )
            })()}

            <div className="order-1 sm:order-none flex flex-wrap lg:flex-nowrap gap-2 mb-4">
              <div className="relative flex-1 min-w-0 sm:basis-full lg:basis-auto">
                <Search className="w-4 h-4 text-[#5d6d86] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar empresa, CIF, contacto…" className="pl-9" />
              </div>
              <button onClick={() => setFiltrosAbiertos(!filtrosAbiertos)} aria-expanded={filtrosAbiertos}
                className={`sm:hidden shrink-0 inline-flex items-center gap-1.5 px-3 rounded-lg border text-sm font-medium ${filtrosAbiertos || nFiltros ? 'bg-[#0e2d4d] text-white border-[#0e2d4d]' : 'bg-white text-slate-700 border-slate-300'}`}>
                <SlidersHorizontal className="w-4 h-4" />Filtros{nFiltros ? ` · ${nFiltros}` : ''}
              </button>
              {!ajena && <Btn onClick={() => setModal('nueva')} title="Añadir empresa" className="sm:hidden !px-3"><Plus className="w-4 h-4" /></Btn>}
              <label className={`relative ${plegado} sm:flex-1 lg:flex-none`} title="Orden de la lista">
                <ArrowUpDown className="w-4 h-4 text-[#5d6d86] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select value={ordenEf} onChange={(e) => setOrden(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
                  <option value="antiguedad">Más tiempo sin contactar primero</option>
                  <option value="nombre">Por nombre (A-Z)</option>
                </select>
              </label>
              {isAdmin && (
                <>
                  {!enBote && <select
                    value={filtroPersona}
                    onChange={(e) => { setFiltroPersona(e.target.value); setSelec([]) }}
                    className={`${plegado} flex-1 lg:flex-none min-w-0 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white`}
                  >
                    <option value="">Todo el equipo</option>
                    <option value="__sin">Sin asignar ({companiesVista.filter((c) => !c.responsable).length})</option>
                    {usersVista.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                  </select>}
                  <button
                    onClick={() => exportarEmpresas(visibles, nombreDe)}
                    title="Exportar a Excel"
                    className={`${filtrosAbiertos ? 'inline-flex' : 'hidden'} sm:inline-flex px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-600 hover:bg-slate-50 items-center gap-1.5`}
                  >
                    <FileSpreadsheet className="w-4 h-4" /><span className="hidden lg:inline">Exportar</span>
                  </button>
                </>
              )}
              {!ajena && <Btn onClick={() => setModal('nueva')} className="max-sm:hidden"><Plus className="w-4 h-4" />Empresa</Btn>}
            </div>
            </div>

            {visibles.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] p-12 text-center text-[#5d6d86] text-sm">
                {companiesVista.length === 0
                  ? (ajena || enBote) ? 'No hay empresas en esta pestaña.'
                  : isAdmin
                    ? 'Todavía no hay empresas. Añade la primera con el botón «Empresa».'
                    : 'No tienes empresas asignadas todavía. Puedes añadir una con el botón «Empresa».'
                  : 'Ninguna empresa coincide con el filtro.'}
              </div>
            ) : (
              <>
              {modoAsignar && (
                <div className="sticky top-16 z-30 mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[#0e2d4d] text-white px-4 py-3 shadow-[0_4px_16px_rgba(13,43,69,0.25)]">
                  <span className="text-sm font-semibold">{selec.length} seleccionada{selec.length !== 1 ? 's' : ''}</span>
                  <button onClick={() => setSelec(visibles.slice(0, LOTE).map((c) => c.id))}
                    className="px-2.5 py-1 rounded-full text-xs bg-white/10 hover:bg-white/20">Marcar {LOTE} primeras</button>
                  {selec.length > 0 && (
                    <button onClick={() => setSelec([])} className="px-2.5 py-1 rounded-full text-xs bg-white/10 hover:bg-white/20">Quitar marcas</button>
                  )}
                  <span className="flex-1" />
                  <select value={asignarA} onChange={(e) => setAsignarA(e.target.value)}
                    className="px-3 py-1.5 rounded-full text-sm text-slate-900 bg-white">
                    <option value="">Asignar a…</option>
                    <OpcionesPersonas users={asignables} />
                  </select>
                  <button onClick={asignarSeleccion} disabled={!selec.length || !asignarA || asignando}
                    className="px-4 py-1.5 rounded-full text-sm font-bold bg-white text-[#0e2d4d] disabled:opacity-40">
                    {asignando ? 'Asignando…' : 'Asignar'}
                  </button>
                </div>
              )}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(13,43,69,0.04),0_4px_16px_rgba(13,43,69,0.06)] overflow-hidden divide-y divide-slate-100">
                {visibles.slice(0, tope).map((c) => (
                  <div key={c.id} className={`flex items-stretch ${selec.includes(c.id) ? 'bg-blue-50/70' : ''}`}>
                  {modoAsignar && (
                    <label className="flex items-center pl-4 pr-1 cursor-pointer">
                      <input type="checkbox" checked={selec.includes(c.id)} onChange={() => marcar(c.id)}
                        className="w-4 h-4 accent-[#0e2d4d]" />
                    </label>
                  )}
                  <button
                    onClick={() => setModal(c)}
                    className={`w-full min-w-0 flex items-center gap-2 sm:gap-4 px-4 sm:px-5 py-4 text-left transition-colors ${
                      c.historica ? 'bg-amber-50/70 hover:bg-amber-50 border-l-4 border-l-amber-500 pl-4' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-slate-900 truncate flex items-center gap-2">
                        <span className="truncate">{c.nombre}</span>
                        {c.historica && (
                          <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-semibold"
                            title={`Nos dio prácticas en ${textoPracticas(c.practicas)}`}>
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" /><span className="hidden sm:inline">Histórica</span>{c.practicas?.length ? ` · ${aniosPracticas(c.practicas)}` : ''}
                          </span>
                        )}
                      </p>
                      <p className="sm:hidden mt-1 text-xs text-slate-600 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className={`inline-flex items-center gap-1 ${c.responsable === me.id ? 'text-[#0e2d4d] font-semibold' : ''}`}><User className="w-3 h-3" />{c.responsable === me.id ? 'Tú' : nombreDe(c.responsable)}</span>
                        {ultimos && c.estado !== 'sin_contactar' && (
                          <span className={`inline-flex items-center gap-1 ${sinMover(c) ? 'text-orange-700 font-semibold' : ''}`}>
                            {sinMover(c) ? <AlertTriangle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}{hechos.includes(c.id) ? 'contactada hoy' : haceCuanto(ultimoDe(c))}
                          </span>
                        )}
                        {c.proximo_contacto && (
                          <span className={`inline-flex items-center gap-1 ${c.proximo_contacto < hoy ? 'text-rose-700 font-semibold' : c.proximo_contacto === hoy ? 'text-blue-700 font-semibold' : ''}`}>
                            <CalendarClock className="w-3 h-3" />{c.proximo_contacto < hoy ? 'era el ' : c.proximo_contacto === hoy ? 'hoy' : 'el '}{c.proximo_contacto === hoy ? '' : fechaCorta(c.proximo_contacto)}
                          </span>
                        )}
                      </p>
                      <p className="hidden sm:block text-xs text-slate-500 truncate">
                        {ultimos && c.estado !== 'sin_contactar' && (
                          <span title={ultimoDe(c) ? `Último contacto: ${fecha(ultimoDe(c))}` : 'Nadie ha registrado todavía una nota ni un cambio de estado'}
                            className={`font-medium ${ordenEf === 'antiguedad' ? 'text-[#0e2d4d]' : ''}`}>
                            <Clock className="w-3 h-3 inline -mt-0.5 mr-0.5" />{hechos.includes(c.id) ? 'contactada hoy' : haceCuanto(ultimoDe(c))}
                            {(c.cif || c.sector || c.contacto) ? ' · ' : ''}
                          </span>
                        )}
                        {[c.cif, c.sector, c.contacto].filter(Boolean).join(' · ') || (ultimos && c.estado !== 'sin_contactar' ? '' : '—')}
                      </p>
                    </div>
                    <span className={`hidden md:flex items-center gap-1.5 text-xs shrink-0 ${c.responsable === me.id ? 'text-[#0e2d4d] font-semibold' : 'text-slate-500'}`}>
                      <User className="w-3.5 h-3.5" />{c.responsable === me.id ? 'Tú' : nombreDe(c.responsable)}
                    </span>
                    {sinMover(c) && (
                      <span title={`Sin notas ni cambios de estado en ${SIN_MOVER.dias} días o más`}
                        className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold shrink-0 px-2 py-0.5 rounded-full border bg-orange-50 text-orange-700 border-orange-300">
                        <AlertTriangle className="w-3.5 h-3.5" /><span className="hidden sm:inline">Realizar seguimiento</span>
                      </span>
                    )}
                    {c.proximo_contacto && (
                      <span className={`hidden sm:inline-flex items-center gap-1 text-xs font-medium shrink-0 px-2 py-0.5 rounded-full border ${
                        c.proximo_contacto < hoy
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : c.proximo_contacto === hoy
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                      }`}>
                        <CalendarClock className="w-3 h-3" />{fechaCorta(c.proximo_contacto)}
                      </span>
                    )}
                    <Badge estadoId={c.estado} />
                    <ChevronRight className="hidden sm:block w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                  {!modoAsignar && !!ultimos && c.responsable === me.id && SIN_MOVER.estados.includes(c.estado) && (() => {
                    const hecho = hechos.includes(c.id) || esDeHoy(ultimoDe(c))
                    return (
                      <button onClick={() => seguimientoHecho(c)} disabled={hecho || !!apuntando}
                        title={hecho ? 'Hoy ya hay un seguimiento apuntado' : 'Apunta el seguimiento de hoy sin escribir nada'}
                        className={`shrink-0 w-[4.75rem] sm:w-[5.5rem] flex flex-col items-center justify-center gap-0.5 border-l border-slate-100 px-1 text-[11px] leading-tight font-semibold transition-colors ${
                          hecho ? 'text-[#5d6d86]' : 'text-emerald-700 bg-emerald-50/60 hover:bg-emerald-100'
                        }`}>
                        <Check className="w-4 h-4" />{apuntando === c.id ? 'Apuntando…' : hecho ? 'Hecho hoy' : 'Seguimiento hecho'}
                      </button>
                    )
                  })()}
                  </div>
                ))}
              </div>
              {visibles.length > tope && (
                <Btn variant="ghost" onClick={() => setTope(tope + 30)} className="w-full mt-3">Ver más · quedan {visibles.length - tope}</Btn>
              )}
              </>
            )}
          </>
        )}
      </main>

      <nav aria-label="Secciones" className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-[0_-2px_12px_rgba(13,43,69,0.10)] grid grid-cols-4 pb-[env(safe-area-inset-bottom)]">
        {enBarra.map(([id, label]) => {
          const Icono = ICONO_TAB[id]
          return (
            <button key={id} onClick={() => irA(id)} aria-current={tab === id ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 h-14 text-[11px] ${tab === id ? 'text-[#0e2d4d] font-bold' : 'text-slate-600 font-medium'}`}>
              <span className={`relative px-4 py-0.5 rounded-full ${tab === id ? 'bg-[#0e2d4d] text-white' : ''}`}><Icono className="w-5 h-5" />{id === 'comite' && globo(nAvisosCal)}</span>{label}
            </button>
          )
        })}
        <button onClick={() => setMasAbierto(!masAbierto)} aria-expanded={masAbierto}
          className={`relative flex flex-col items-center justify-center gap-0.5 h-14 text-[11px] ${tabEnMas ? 'text-[#0e2d4d] font-bold' : 'text-slate-600 font-medium'}`}>
          <span className={`relative px-4 py-0.5 rounded-full ${tabEnMas ? 'bg-[#0e2d4d] text-white' : ''}`}><Menu className="w-5 h-5" />{globo(misPendientes.length * (isAdmin ? 1 : 0))}</span>{tabEnMas ? tabEnMas[1] : 'Más'}
        </button>
      </nav>
      {masAbierto && (
        <div className="sm:hidden fixed inset-0 z-[39] bg-slate-900/40 flex items-end" onClick={() => setMasAbierto(false)}>
          <div className="w-full bg-white rounded-t-2xl p-3 pb-[calc(4.25rem+env(safe-area-inset-bottom))] grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
            {enMas.map(([id, label]) => {
              const Icono = ICONO_TAB[id]
              return (
                <button key={id} onClick={() => irA(id)}
                  className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-semibold ${tab === id ? 'bg-[#0e2d4d] text-white border-[#0e2d4d]' : 'border-slate-200 text-slate-700'}`}>
                  <Icono className="w-5 h-5" />{label}
                  {id === 'equipo' && misPendientes.length > 0 && <span className="ml-auto px-1.5 rounded-full text-[11px] font-bold bg-amber-400 text-[#0d2b45]">{misPendientes.length}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {modal && (
        <EmpresaModal
          empresa={modal === 'nueva' ? null : modal}
          users={users}
          asignables={asignables}
          centros={centros}
          isAdmin={modal === 'nueva' ? isAdmin : puedeEditar(modal)}
          me={me}
          todas={companies}
          onSaved={(m) => { setModal(null); cargar(); flash(m || 'Guardado ✓', m ? 6000 : 2500) }}
          onDeleted={() => { setModal(null); cargar(); flash('Empresa eliminada') }}
          onClose={() => setModal(null)}
        />
      )}

      {mejorasAbierto && <Mejoras me={me} inicial={mejorasAbierto} onClose={() => setMejorasAbierto(false)} />}

      {cambiarPass && <CambiarContrasena recuperacion={cambiarPass === 'recuperacion'} onClose={() => setCambiarPass('')} />}

      {aviso && (
        <div className="fixed bottom-24 sm:bottom-5 left-1/2 -translate-x-1/2 w-max max-w-[92vw] text-center bg-[#0d2b45] text-white text-sm px-4 py-2 rounded-2xl shadow-lg z-[60]">
          {aviso}
        </div>
      )}
    </div>
  )
}
