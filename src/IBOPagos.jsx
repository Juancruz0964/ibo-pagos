import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, Plus, X, Edit2, Trash2, Users, BookOpen, Settings, CreditCard,
  Check, MessageCircle, ChevronRight, Download, Upload, AlertCircle,
  Calendar, DollarSign, UserPlus, History, Tag, Home, Ban, Calculator, Clock, Wallet, Mail, Send
} from 'lucide-react';
import { generarComprobantePDF, comprobantePDFBase64, descargarComprobantePDF } from './comprobante.js';

// ============================================================
// STORAGE LAYER
// Si VITE_GAS_URL está definida usa Google Sheets vía Apps Script.
// Si no, usa localStorage (modo local/desarrollo).
// ============================================================
const GAS_URL = import.meta.env.VITE_GAS_URL || '';

// Compara dos valores en profundidad, sin importar el orden de las claves de
// los objetos (el servidor reconstruye los datos guardados en un orden de
// claves distinto al que tiene React en la pantalla, así que comparar como
// texto con JSON.stringify da "distinto" aunque el contenido sea idéntico).
const sonIguales = (a, b) => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sonIguales(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === 'object') {
    const keysA = Object.keys(a), keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!sonIguales(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
};

// Copia superficial de un objeto sin las claves indicadas (para armar el
// payload del guardado general y para comparar, sin tocar pagos/cajaConteos:
// esos dos viajan aparte, ver storage.agregarPagos/agregarConteoCaja).
const omitir = (obj, claves) => {
  const copia = { ...obj };
  claves.forEach(k => delete copia[k]);
  return copia;
};
const CLAVES_ADITIVAS = ['pagos', 'cajaConteos', 'inscripciones2027', 'comprobantesPendientes'];

const storage = {
  async get(key) {
    if (!GAS_URL) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch { return null; }
    }
    try {
      const res = await fetch(`${GAS_URL}?action=load`, { cache: 'no-store' });
      const json = await res.json();
      return json.ok ? json.data : null;
    } catch (e) {
      console.error('Error al cargar datos de Sheets:', e);
      return null;
    }
  },
  async set(key, value) {
    if (!GAS_URL) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
      return { ok: true };
    }
    // pagos y cajaConteos NUNCA viajan en el guardado general: se agregan
    // aparte (storage.agregarPagos / agregarConteoCaja) para que dos
    // pantallas puedan sumar cosas al mismo tiempo sin pisarse. Si este
    // guardado mandara una copia local (posiblemente vieja) de esos campos,
    // podría borrar algo que otra pantalla acababa de agregar.
    const payload = omitir(value, CLAVES_ADITIVAS);
    try {
      await fetch(GAS_URL, {
        method: 'POST',
        mode: 'no-cors',
        body: JSON.stringify({ action: 'save', data: payload }),
      });
    } catch (e) {
      console.error('Error al guardar datos en Sheets:', e);
      return { ok: false, error: e.message };
    }
    // mode: 'no-cors' no deja leer la respuesta real del POST (puede fallar
    // en el servidor y la promesa igual resuelve como si nada), así que
    // confirmamos el guardado volviendo a leer y comparando contra lo que
    // mandamos. Si no coincide, se trata como un guardado fallido y dispara
    // el reintento ya existente, en vez de mostrar "Guardado ✓" en falso.
    try {
      const res = await fetch(`${GAS_URL}?action=load`, { cache: 'no-store' });
      const json = await res.json();
      if (!json.ok) return { ok: false, error: 'No se pudo confirmar el guardado' };
      const servidor = omitir(json.data, CLAVES_ADITIVAS);
      return sonIguales(servidor, payload) ? { ok: true } : { ok: false, error: 'El guardado no se reflejó en el servidor' };
    } catch (e) {
      console.error('Error al confirmar guardado en Sheets:', e);
      return { ok: false, error: e.message };
    }
  },

  // Operación compartida por las acciones aditivas: manda la orden puntual
  // ("agregá esto") y después confirma leyendo de nuevo, pero en vez de
  // comparar TODO el contenido (que cambiaría si otra pantalla agregó algo
  // distinto mientras tanto, dando un falso error), solo chequea que lo que
  // quisimos agregar ya esté presente en el servidor.
  async _postYVerificar(body, yaEsta) {
    try {
      await fetch(GAS_URL, { method: 'POST', mode: 'no-cors', body: JSON.stringify(body) });
    } catch (e) {
      console.error('Error de red:', e);
      return { ok: false, error: e.message };
    }
    try {
      const res = await fetch(`${GAS_URL}?action=load`, { cache: 'no-store' });
      const json = await res.json();
      if (!json.ok) return { ok: false, error: 'No se pudo confirmar' };
      return yaEsta(json.data) ? { ok: true } : { ok: false, error: 'No se reflejó en el servidor' };
    } catch (e) {
      console.error('Error al confirmar:', e);
      return { ok: false, error: e.message };
    }
  },

  async agregarPagos(pagos) {
    if (!GAS_URL) return { ok: true }; // modo local: ya quedó en localStorage con el guardado general
    return storage._postYVerificar(
      { action: 'agregarPagos', pagos },
      (servidor) => {
        const idsServidor = new Set((servidor.pagos || []).map(p => p.id));
        return pagos.every(p => idsServidor.has(p.id));
      }
    );
  },

  async eliminarPago(pagoId) {
    if (!GAS_URL) return { ok: true };
    return storage._postYVerificar(
      { action: 'eliminarPago', pagoId },
      (servidor) => !(servidor.pagos || []).some(p => p.id === pagoId)
    );
  },

  async agregarConteoCaja(conteo) {
    if (!GAS_URL) return { ok: true };
    return storage._postYVerificar(
      { action: 'agregarConteoCaja', conteo },
      (servidor) => (servidor.cajaConteos || []).some(c => c.id === conteo.id)
    );
  },

  async agregarInscripcion2027(inscripcion) {
    if (!GAS_URL) return { ok: true };
    return storage._postYVerificar(
      { action: 'agregarInscripcion2027', inscripcion },
      (servidor) => (servidor.inscripciones2027 || []).some(i => i.id === inscripcion.id)
    );
  },

  async eliminarInscripcion2027(inscripcionId) {
    if (!GAS_URL) return { ok: true };
    return storage._postYVerificar(
      { action: 'eliminarInscripcion2027', inscripcionId },
      (servidor) => !(servidor.inscripciones2027 || []).some(i => i.id === inscripcionId)
    );
  },

  async agregarComprobantePendiente(comprobante) {
    if (!GAS_URL) return { ok: true };
    return storage._postYVerificar(
      { action: 'agregarComprobantePendiente', comprobante },
      (servidor) => (servidor.comprobantesPendientes || []).some(c => c.id === comprobante.id)
    );
  },

  async eliminarComprobantePendiente(comprobanteId) {
    if (!GAS_URL) return { ok: true };
    return storage._postYVerificar(
      { action: 'eliminarComprobantePendiente', comprobanteId },
      (servidor) => !(servidor.comprobantesPendientes || []).some(c => c.id === comprobanteId)
    );
  },

  // Esto no es una acción aditiva de datos (no suma nada a una lista que
  // haya que confirmar releyendo) -- es un comando de "mandá este mail
  // ahora". Con mode:'no-cors' no se puede leer si Gmail lo aceptó o no:
  // esto confirma que el pedido salió, no que el mail llegó de verdad.
  async enviarComprobantePorMail(payload) {
    if (!GAS_URL) return { ok: false, error: 'No configurado (modo local)' };
    try {
      await fetch(GAS_URL, {
        method: 'POST',
        mode: 'no-cors',
        body: JSON.stringify({ action: 'enviarComprobantePorMail', ...payload }),
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
};

// ============================================================
// CONSTANTS
// ============================================================
const PERIODOS = [
  { id: 'INSC', label: 'Insc', full: 'Inscripción', tipo: 'INSCRIPCION', mes: 0 },
  { id: 'MARZ', label: 'Marz', full: 'Marzo', tipo: 'MENSUAL', mes: 3 },
  { id: 'ABRI', label: 'Abri', full: 'Abril', tipo: 'MENSUAL', mes: 4 },
  { id: 'MAYO', label: 'Mayo', full: 'Mayo', tipo: 'MENSUAL', mes: 5 },
  { id: 'JUNI', label: 'Juni', full: 'Junio', tipo: 'MENSUAL', mes: 6 },
  { id: 'JULI', label: 'Juli', full: 'Julio', tipo: 'MENSUAL', mes: 7 },
  { id: 'AGOS', label: 'Agos', full: 'Agosto', tipo: 'MENSUAL', mes: 8 },
  { id: 'SEPT', label: 'Sept', full: 'Septiembre', tipo: 'MENSUAL', mes: 9 },
  { id: 'OCTU', label: 'Octu', full: 'Octubre', tipo: 'MENSUAL', mes: 10 },
  { id: 'NOVI', label: 'Novi', full: 'Noviembre', tipo: 'MENSUAL', mes: 11 },
  { id: 'DICI', label: 'Dici', full: 'Diciembre', tipo: 'MENSUAL', mes: 12 },
  { id: 'EXAM', label: 'Exam', full: 'Examen', tipo: 'EXAMEN', mes: 0 }
];

// ============================================================
// INITIAL SEED DATA
// ============================================================
const initialState = {
  cursos: [
    { id: 'c1', nombre: '1st Form', activo: true, horarios: ['Lunes y Miércoles · 18:00 a 19:30', 'Martes y Jueves · 17:00 a 18:30'] },
    { id: 'c2', nombre: '2nd Form', activo: true, horarios: ['Martes y Jueves · 17:00 a 18:30', 'Sábados · 10:00 a 12:30'] },
    { id: 'c3', nombre: '3rd Form', activo: true, horarios: ['Lunes y Miércoles · 19:30 a 21:00'] },
    { id: 'c4', nombre: 'Adultos Beginners', activo: true, horarios: ['Sábados · 10:00 a 12:00'] }
  ],
  preciosCuotas: [
    { id: 'pc1', cursoId: 'c1', tipo: 'MENSUAL', efectivo: 25000, transferencia: 27500, vigenciaDesde: '2026-03-01' },
    { id: 'pc2', cursoId: 'c2', tipo: 'MENSUAL', efectivo: 27000, transferencia: 29700, vigenciaDesde: '2026-03-01' },
    { id: 'pc3', cursoId: 'c3', tipo: 'MENSUAL', efectivo: 29000, transferencia: 31900, vigenciaDesde: '2026-03-01' },
    { id: 'pc4', cursoId: 'c4', tipo: 'MENSUAL', efectivo: 30000, transferencia: 33000, vigenciaDesde: '2026-03-01' }
  ],
  alumnos: [
    { id: 'a1', nombre: 'Luca Valentín', apellido: 'Perez', dni: '50123456', fechaNacimiento: '2012-04-15', celular: '1145678901', celularAlternativo: '1198765432', cursoId: 'c1', horarioCurso: 'Lunes y Miércoles · 18:00 a 19:30', grupoFamiliarId: null, activo: true, observaciones: '' },
    { id: 'a2', nombre: 'Sofía', apellido: 'Perez', dni: '52345678', fechaNacimiento: '2014-08-22', celular: '1145678901', celularAlternativo: '', cursoId: 'c2', horarioCurso: 'Martes y Jueves · 17:00 a 18:30', grupoFamiliarId: null, activo: true, observaciones: '' },
    { id: 'a3', nombre: 'Martín', apellido: 'García', dni: '48234567', fechaNacimiento: '2008-11-03', celular: '1156789012', celularAlternativo: '', cursoId: 'c4', horarioCurso: '', grupoFamiliarId: null, activo: true, observaciones: '' }
  ],
  gruposFamiliares: [],
  promociones: [],
  pagos: [],
  alumnosParticulares: [],
  cajaConteos: [],
  inscripciones2027: [],
  comprobantesPendientes: [],
  configuracion: {
    nombreInstituto: 'IBO',
    recargoSegundaQuincenaPorcentaje: 5,
    recargoMesVencidoPorcentaje: 10,
    descuentosHermanos: [
      { posicion: 3, porcentaje: 20 },
      { posicion: 4, porcentaje: 50 },
      { posicion: 5, porcentaje: 100 }
    ],
    matriculas: [
      { id: 'm1', efectivo: 22000, transferencia: 24200, vigenciaDesde: '2026-01-01' }
    ],
    plantillaWhatsApp: 'Hola {nombre}! Confirmamos el pago de {periodos} en {instituto} por {total} ({medio}). ¡Muchas gracias!',
    plantillaWhatsAppParcial: 'Hola {nombre}! Recibimos un pago parcial de {monto} ({medio}) para la cuota de {periodo} en {instituto}. Saldo pendiente: {saldo}. ¡Gracias!',
    plantillaWhatsAppSaldo: 'Hola {nombre}! Confirmamos el pago del saldo pendiente de {periodo} ({monto} en {medio}) en {instituto}. ¡Cuota saldada!',
    plantillaWhatsAppCotizacion: 'Hola, {nombre}! El importe de {periodos} es:\n*Por transferencia*\n{detalleTransferencia}\n*Total: {totalTransferencia}*\n\n*En efectivo*\n{detalleEfectivo}\n*Total: {total}*',
    plantillaWhatsAppParticular: 'Hola {nombre}! Se agendó la clase el día {fecha} a la {hora} con el profesor/a {profesor}.',
    plantillaWhatsAppParticularDeuda: 'Hola {nombre}! Nos quedaron pendientes de pago las clases del {fechas} en {instituto}. Cualquier consulta escribinos, ¡gracias!',
    precioClaseProfe: 0,
    precioClaseNativo30: 0,
    precioClaseNativo60: 0
  }
};

// ============================================================
// HELPERS
// ============================================================
const fmtMoney = (n) => '$' + Math.round(n).toLocaleString('es-AR');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// En los mensajes de WhatsApp el mes/período va en minúscula (más natural en
// una oración); en el resto de la app (títulos, listas) se deja tal cual.
const mesTexto = (periodo) => periodo.full.toLowerCase();
// Fecha en formato YYYY-MM-DD usando el día/mes/año LOCAL del dispositivo,
// nunca UTC — con toISOString() alcanzaba con que fueran las 21hs para
// adelante en Argentina (UTC-3) para que ya se creyera que era el día
// siguiente, disparando recargos antes de tiempo.
const fechaLocal = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
const today = () => fechaLocal(new Date());
// Hora local (HH:MM) al momento de cobrar, para saber cuándo exactamente se registró un pago
const horaActual = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// Cuánto de un pago fue efectivo. Los pagos nuevos ya traen montoEfectivo
// calculado exacto (incluso repartidos entre efectivo y transferencia/MP).
// Los pagos viejos (de antes de que existiera este campo) no lo tienen: para
// esos se deduce del método guardado en su momento (efectivo/transferencia),
// así los días anteriores a la Caja también se pueden ver.
const montoEfectivoDePago = (pago) =>
  pago.montoEfectivo != null ? pago.montoEfectivo : (pago.metodo === 'efectivo' ? (pago.montoCobrado || 0) : 0);

// ---- Caja: cobrado en efectivo de un día puntual ----
// Solo lee pagos ya existentes (alumnos regulares + particulares), nunca los
// modifica. montoEfectivo en pagos de alumnos y metodo en pagos de
// particulares son los que determinan si ese cobro entra acá.
const cobradoEfectivoDelDia = (data, fecha) => {
  const items = [];
  (data.pagos || []).forEach(pago => {
    if (pago.fechaPago !== fecha) return;
    const monto = montoEfectivoDePago(pago);
    if (!(monto > 0)) return;
    const alumno = data.alumnos.find(a => a.id === pago.alumnoId);
    const periodo = PERIODOS.find(p => p.id === pago.periodoId);
    items.push({
      id: pago.id,
      nombre: alumno ? `${alumno.apellido}, ${alumno.nombre}` : 'Alumno',
      concepto: `${periodo ? periodo.full : ''}${pago.anio ? ' ' + pago.anio : ''}`.trim(),
      hora: pago.horaPago || '',
      monto
    });
  });
  (data.alumnosParticulares || []).forEach(p => {
    (p.pagos || []).forEach(pg => {
      if (pg.fecha !== fecha || pg.metodo !== 'efectivo') return;
      items.push({
        id: pg.id,
        nombre: `Particular · ${p.nombre}`,
        concepto: 'Cuenta corriente',
        hora: '',
        monto: pg.monto
      });
    });
  });
  items.sort((a, b) => (a.hora || '').localeCompare(b.hora || ''));
  const total = items.reduce((s, it) => s + it.monto, 0);
  return { items, total };
};

// El conteo manual más reciente con fecha <= la elegida: el punto de partida
// vigente para calcular "deberías tener ahora" en esa fecha.
const ultimoConteoHasta = (data, fecha) => {
  const conteos = (data.cajaConteos || []).filter(c => c.fecha <= fecha);
  if (conteos.length === 0) return null;
  return conteos.reduce((a, b) => (`${a.fecha} ${a.hora || ''}` > `${b.fecha} ${b.hora || ''}` ? a : b));
};

// Suma de todo lo cobrado en efectivo desde (después de) un conteo dado
// hasta la fecha elegida, inclusive. Si no hay conteo previo, devuelve 0
// (no se puede calcular "debería tener" sin un punto de partida).
const cobradoEfectivoDesde = (data, conteo, fechaHasta) => {
  if (!conteo) return 0;
  let total = 0;
  (data.pagos || []).forEach(pago => {
    const monto = montoEfectivoDePago(pago);
    if (!(monto > 0)) return;
    if (pago.fechaPago < conteo.fecha || pago.fechaPago > fechaHasta) return;
    if (pago.fechaPago === conteo.fecha && (pago.horaPago || '') <= (conteo.hora || '')) return;
    total += monto;
  });
  (data.alumnosParticulares || []).forEach(p => {
    (p.pagos || []).forEach(pg => {
      if (pg.metodo !== 'efectivo') return;
      if (pg.fecha < conteo.fecha || pg.fecha > fechaHasta) return;
      if (pg.fecha === conteo.fecha) return; // sin hora registrada: se asume ya incluido en el conteo de ese día
      total += pg.monto;
    });
  });
  return total;
};

// Redondea un monto final de cuota a múltiplos de $500, mirando los
// últimos 3 dígitos: 0-250 baja a x000, 251-749 va a x500, 750-999
// sube a x000 del millar siguiente.
const redondearMonto = (monto) => {
  const miles = Math.floor(monto / 1000) * 1000;
  const resto = monto - miles;
  if (resto <= 250) return miles;
  if (resto < 750) return miles + 500;
  return miles + 1000;
};

const initials = (alumno) => {
  const a = (alumno.apellido || '').trim()[0] || '';
  const n = (alumno.nombre || '').trim()[0] || '';
  return (a + n).toUpperCase();
};

// Genera un color de avatar basado en el nombre (consistente por persona)
const AVATAR_COLORS = [
  { bg: 'bg-emerald-100', text: 'text-emerald-700' },
  { bg: 'bg-amber-100', text: 'text-amber-700' },
  { bg: 'bg-sky-100', text: 'text-sky-700' },
  { bg: 'bg-rose-100', text: 'text-rose-700' },
  { bg: 'bg-violet-100', text: 'text-violet-700' },
  { bg: 'bg-teal-100', text: 'text-teal-700' },
  { bg: 'bg-orange-100', text: 'text-orange-700' },
  { bg: 'bg-indigo-100', text: 'text-indigo-700' }
];
const avatarColor = (alumno) => {
  const seed = (alumno.id || alumno.nombre + alumno.apellido || '').split('').reduce((s, c) => s + c.charCodeAt(0), 0);
  return AVATAR_COLORS[seed % AVATAR_COLORS.length];
};

// Componente Avatar con color generado por alumno
const Avatar = ({ alumno, size = 'md', className = '' }) => {
  const color = avatarColor(alumno);
  const sizes = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm',
    lg: 'w-12 h-12 text-base'
  };
  return (
    <div className={`rounded-full flex items-center justify-center font-semibold shrink-0 ${color.bg} ${color.text} ${sizes[size]} ${className}`}>
      {initials(alumno)}
    </div>
  );
};

const fullName = (alumno) => `${alumno.apellido}, ${alumno.nombre}`;

// Limpia y formatea celular para WhatsApp (Argentina)
const formatPhoneForWA = (phone) => {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  // Si ya empieza con 54, dejarlo
  if (digits.startsWith('54')) return digits;
  // Si empieza con 0, sacarlo
  if (digits.startsWith('0')) digits = digits.slice(1);
  // Sacar el 15 si está después del código de área (heurística simple)
  // Asumimos que en argentina el formato es: codArea + 15 + numero (legacy) o codArea + numero
  // Para WhatsApp se necesita 549 + codArea + numero (sin 15)
  // Si tiene 11 dígitos y los primeros 2-4 son código de área, asumimos sin 15
  return '549' + digits;
};

// Busca el precio vigente de un curso para una fecha dada
const buscarPrecioVigente = (precios, cursoId, tipo, fecha) => {
  const aplicables = precios
    .filter(p => p.cursoId === cursoId && p.tipo === tipo && p.vigenciaDesde <= fecha)
    .sort((a, b) => b.vigenciaDesde.localeCompare(a.vigenciaDesde));
  return aplicables[0] || null;
};

// Obtiene el periodo "de referencia" para el cálculo de recargos
// Retorna {anio, mes} - mes 1-12. Para INSC y EXAM usa enero/diciembre del año.
const periodoReferencia = (periodoId, anio) => {
  const p = PERIODOS.find(x => x.id === periodoId);
  if (!p) return null;
  if (p.tipo === 'MENSUAL') return { anio, mes: p.mes };
  if (p.tipo === 'INSCRIPCION') return { anio, mes: 2 }; // febrero como ref
  if (p.tipo === 'EXAMEN') return { anio, mes: 12 }; // diciembre como ref
  return null;
};

// Calcula la cuota para un alumno en un periodo determinado
const calcularCuota = (alumno, periodoId, anio, ctx) => {
  const { cursos, preciosCuotas, alumnos, configuracion, promociones } = ctx;
  const periodo = PERIODOS.find(p => p.id === periodoId);
  if (!periodo) return null;

  // Para el año de Inscripción 2027: si el alumno ya tiene una inscripción
  // registrada, el precio de las cuotas mensuales se calcula con el curso
  // al que se inscribió (cursoDestinoId), no con el curso de 2026 -- ese no
  // cambia hasta que el alumno pase de curso de verdad. La matrícula (tipo
  // INSCRIPCION) no depende del curso, así que no le afecta esto.
  const inscripcion2027 = anio === ANIO_INSCRIPCION_NUEVA
    ? (ctx.inscripciones2027 || []).find(i => i.alumnoId === alumno.id)
    : null;
  const cursoIdEfectivo = inscripcion2027 ? inscripcion2027.cursoDestinoId : alumno.cursoId;

  const ref = periodoReferencia(periodoId, anio);
  // Fecha del 1° del periodo (para buscar precio vigente)
  const fechaInicioPeriodo = `${anio}-${String(ref.mes).padStart(2, '0')}-01`;
  // Último día del periodo
  const ultimoDia = new Date(anio, ref.mes, 0).getDate();
  const fechaFinPeriodo = `${anio}-${String(ref.mes).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;
  const dia15 = `${anio}-${String(ref.mes).padStart(2, '0')}-15`;
  const hoy = today();

  let precio;
  if (periodo.tipo === 'INSCRIPCION') {
    // Matrícula: valor global desde configuración (con histórico de vigencias).
    // Se busca vigente a HOY (el día real en que se cobra), no según el "1° de
    // febrero" de referencia del período — la inscripción se puede cobrar en
    // cualquier momento del año y el precio vigente es el de hoy, no el que
    // regía en febrero del año que se está inscribiendo.
    const matriculas = (configuracion.matriculas || [])
      .filter(m => m.vigenciaDesde <= hoy)
      .sort((a, b) => b.vigenciaDesde.localeCompare(a.vigenciaDesde));
    precio = matriculas[0];
    if (!precio) return { error: 'Sin matrícula configurada (Configuración → Matrícula)' };
  } else {
    // Mensual y Examen usan el precio MENSUAL vigente
    // (el Examen toma el precio de Diciembre del año del período)
    precio = buscarPrecioVigente(preciosCuotas, cursoIdEfectivo, 'MENSUAL', fechaInicioPeriodo);
    if (!precio) return { error: 'Sin precio configurado para este curso/periodo' };
  }
  let efectivoBase = precio.efectivo;
  let transferenciaBase = precio.transferencia;

  // Determinar etapa del pago (la matrícula no tiene recargo por pagarla
  // "tarde": no es una cuota con vencimiento mensual)
  let etapa = null, recargoPct = 0;
  if (periodo.tipo !== 'INSCRIPCION') {
    if (hoy <= dia15) {
      etapa = 'Primera quincena';
    } else if (hoy <= fechaFinPeriodo) {
      etapa = 'Segunda quincena';
      recargoPct = configuracion.recargoSegundaQuincenaPorcentaje;
    } else {
      etapa = 'Mes vencido';
      recargoPct = configuracion.recargoMesVencidoPorcentaje;
    }
  }

  // Exención de recargo individual (alumno avisó que paga tarde)
  if (recargoPct > 0 && (alumno.sinRecargo || []).includes(`${periodoId}-${anio}`)) {
    recargoPct = 0;
  }

  let transferenciaFinal = Math.round(transferenciaBase * (1 + recargoPct / 100));
  // Mes vencido: el precio es siempre la base de transferencia + recargo, cualquiera sea el medio de pago
  let efectivoFinal = etapa === 'Mes vencido'
    ? transferenciaFinal
    : Math.round(efectivoBase * (1 + recargoPct / 100));

  // Descuento por hermano — hermanos ordenados automáticamente por precio de cuota
  // de mayor a menor. Es un único descuento por grupo familiar, que va siempre a
  // la cuota más barata (último de la lista); el porcentaje depende de cuántos
  // hermanos activos hay en total y no se acumula con ningún otro.
  let descuentoHermano = 0;
  if (alumno.grupoFamiliarId) {
    const hermanos = alumnos
      .filter(a => a.grupoFamiliarId === alumno.grupoFamiliarId && a.activo)
      .map(a => {
        const pc = buscarPrecioVigente(preciosCuotas, a.cursoId, 'MENSUAL', fechaInicioPeriodo);
        return { ...a, _precio: pc ? pc.efectivo : 0 };
      })
      .sort((a, b) => b._precio - a._precio || a.id.localeCompare(b.id)); // descendente: más caro = posición 1

    const posicion = hermanos.findIndex(h => h.id === alumno.id) + 1;
    if (posicion === hermanos.length && hermanos.length > 1) {
      const descuentos = [...(configuracion.descuentosHermanos || [])].sort((a, b) => a.posicion - b.posicion);
      descuentos.forEach(d => {
        if (posicion >= d.posicion) descuentoHermano = d.porcentaje;
      });
    }

    if (descuentoHermano > 0) {
      efectivoFinal = Math.round(efectivoFinal * (1 - descuentoHermano / 100));
      transferenciaFinal = Math.round(transferenciaFinal * (1 - descuentoHermano / 100));
    }
  }

  // Promoción individual
  const periodoKey = `${periodoId}-${anio}`;
  const promo = promociones.find(pr =>
    pr.alumnoId === alumno.id && pr.meses.includes(periodoKey)
  );
  if (promo) {
    if (efectivoFinal) efectivoFinal = Math.max(0, efectivoFinal - promo.montoDescuento);
    transferenciaFinal = Math.max(0, transferenciaFinal - promo.montoDescuento);
  }

  // Redondeo final a múltiplos de $500, para no tener que cobrar montos
  // "raros" que salen de aplicar porcentajes.
  if (efectivoFinal) efectivoFinal = redondearMonto(efectivoFinal);
  transferenciaFinal = redondearMonto(transferenciaFinal);

  return {
    efectivo: efectivoFinal,
    transferencia: transferenciaFinal,
    soloTransferencia: false,
    etapa,
    recargoPct,
    descuentoHermano,
    promo: promo ? promo.montoDescuento : 0,
    base: { efectivo: precio.efectivo, transferencia: precio.transferencia }
  };
};

// Campos obligatorios que puede faltarle a un alumno (celular, curso, fecha de nacimiento)
const datosFaltantes = (alumno) => {
  const faltan = [];
  if (!alumno.celular) faltan.push('celular');
  if (!alumno.cursoId) faltan.push('curso');
  if (!alumno.fechaNacimiento) faltan.push('fecha de nacimiento');
  return faltan;
};

// Verifica si una cuota fue anulada: manualmente, o automáticamente porque el
// período es anterior a la fecha de alta del alumno (no correspondía todavía).
const esCuotaAnulada = (alumno, periodoId, anio) => {
  if ((alumno.cuotasAnuladas || []).includes(`${periodoId}-${anio}`)) return true;
  if (alumno.fechaAlta) {
    const periodo = PERIODOS.find(p => p.id === periodoId);
    if (periodo && periodo.mes > 0) {
      const alta = new Date(alumno.fechaAlta + 'T00:00:00');
      const altaAnio = alta.getFullYear();
      const altaMes = alta.getMonth() + 1;
      if (anio < altaAnio || (anio === altaAnio && periodo.mes < altaMes)) return true;
    }
  }
  return false;
};

// Verifica si un periodo está pagado (mantenida por compatibilidad)
const estaPagado = (pagos, alumnoId, periodoId, anio) => {
  return obtenerEstadoCuota(pagos, alumnoId, periodoId, anio).estado === 'pagado';
};

// Estado completo de una cuota: pendiente, parcial o pagado
const obtenerEstadoCuota = (pagos, alumnoId, periodoId, anio) => {
  const list = pagos
    .filter(p => p.alumnoId === alumnoId && p.periodoId === periodoId && p.anio === anio)
    .sort((a, b) => (a.fechaPago || '').localeCompare(b.fechaPago || ''));
  if (list.length === 0) {
    return { estado: 'pendiente', pagos: [], cobrado: 0, precioFijado: 0, saldo: 0 };
  }
  // Compatibilidad con pagos viejos: si no tiene precioFijado, asumimos que el primer pago lo cubría todo
  const primerPago = list[0];
  const precioFijado = primerPago.precioFijado != null ? primerPago.precioFijado : (primerPago.montoCobrado || primerPago.montoTotal || 0);
  const cobrado = list.reduce((s, p) => s + (p.montoCobrado != null ? p.montoCobrado : (p.montoTotal || 0)), 0);
  const saldo = Math.max(0, precioFijado - cobrado);
  return {
    estado: cobrado >= precioFijado ? 'pagado' : 'parcial',
    pagos: list,
    cobrado,
    precioFijado,
    saldo
  };
};

// Año sobre el que se muestra la "deuda" en el listado de Alumnos y en el
// resumen de Ver cuotas (la funcionalidad "Deuda 2026").
const ANIO_DEUDA_ACTUAL = 2026;
// Año sobre el que se arma la pestaña "Inscripción 2027" (búsqueda, alta de
// alumno nuevo, matrícula y listado de inscriptos).
const ANIO_INSCRIPCION_NUEVA = 2027;

// Orden real de progresión de niveles del instituto, usado una sola vez
// para sugerir el "curso siguiente" de cada curso que todavía no lo tenga
// cargado (se puede corregir a mano en Cursos en cualquier momento; una
// vez cargado, no se vuelve a tocar).
const ORDEN_CURSOS_SUGERIDO = [
  'Kinder', 'Prekids', 'Kids',
  '1st Form', '2nd Form',
  '1st Teens', '2nd Teens', '3rd Teens',
  '4th Adults', '5th Adults', '6th Adults',
  'FCE',
  'Adults 1', 'Adults 1B/2', 'Adults 2', 'Adults 3', 'Adults 4'
];

// Deuda de cuotas MENSUALES de un alumno en un año: suma el saldo de las
// cuotas parciales y el precio vigente de las pendientes. Reutiliza
// obtenerEstadoCuota/calcularCuota (las mismas funciones que ya muestran
// cada cuota en "Ver cuotas"), así nunca puede quedar desincronizada de lo
// que realmente figura cobrado.
const calcularDeudaMensual = (alumno, anio, curso, data) => {
  const periodosAplicables = PERIODOS.filter(p =>
    p.tipo === 'MENSUAL' &&
    !(curso?.mesesExcluidos || []).includes(p.id) &&
    !esCuotaAnulada(alumno, p.id, anio)
  );
  let total = 0;
  const detalle = periodosAplicables.map(p => {
    const estadoCuota = obtenerEstadoCuota(data.pagos, alumno.id, p.id, anio);
    if (estadoCuota.estado === 'pagado') return { periodo: p, estado: 'pagado', monto: 0 };
    if (estadoCuota.estado === 'parcial') {
      total += estadoCuota.saldo;
      return { periodo: p, estado: 'parcial', monto: estadoCuota.saldo };
    }
    const calc = calcularCuota(alumno, p.id, anio, data);
    const monto = calc && !calc.error ? calc.efectivo : 0;
    total += monto;
    return { periodo: p, estado: 'pendiente', monto };
  });
  return { total, detalle, mesesPendientes: detalle.filter(d => d.estado !== 'pagado').length };
};

// Arma un comprobante-pendiente por cada alumno que tenga mail cargado, a
// partir de los pagos que se acaban de confirmar en una misma operación de
// cobro (agrupa todas las cuotas pagadas juntas en un solo comprobante, para
// mandar un solo mail en vez de uno por cada mes). No genera el PDF todavía
// -- eso se hace recién al enviarlo o descartarlo desde Caja, con los datos
// más actualizados en ese momento.
const comprobantesPendientesDePagos = (newPagos, alumnosActualizados) => {
  const porAlumno = {};
  newPagos.forEach(p => { (porAlumno[p.alumnoId] = porAlumno[p.alumnoId] || []).push(p.id); });
  return Object.keys(porAlumno)
    .map(alumnoId => {
      const alumno = alumnosActualizados.find(a => a.id === alumnoId);
      if (!alumno || !alumno.email) return null;
      return { id: uid(), alumnoId, pagoIds: porAlumno[alumnoId], creadoEn: today(), horaCreado: horaActual() };
    })
    .filter(Boolean);
};

// ============================================================
// MAIN APP
// ============================================================
export default function App() {
  const [data, setData] = useState(initialState);
  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);
  const [loaded, setLoaded] = useState(false);
  // Si el pedido inicial de datos falla o vuelve vacío, NO hay que asumir
  // "instituto nuevo" y guardar el estado de ejemplo por encima de lo real:
  // eso pisaría los datos verdaderos. Se bloquea el guardado hasta que se
  // logre cargar algo real.
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState('pagos');
  const [importMessage, setImportMessage] = useState(null);
  const [saveStatus, setSaveStatus] = useState('idle'); // 'idle' | 'pending' | 'saving' | 'saved' | 'error'
  const saveTimer = useRef(null);
  const retryTimer = useRef(null);
  // Evita que dos guardados viajen en paralelo: el POST a Apps Script puede
  // tardar varios segundos, y si se dispara uno nuevo antes de que el
  // anterior termine, el que llega más tarde al servidor puede pisar al que
  // llegó antes con datos más viejos. Mientras guardandoRef sea true, un
  // cambio nuevo en "data" no dispara otro guardado en paralelo: se guarda
  // solo (via dataRef, que siempre tiene lo último) cuando el actual termine.
  const guardandoRef = useRef(false);
  // Cuántas operaciones aditivas (agregar pago, borrar pago, agregar conteo
  // de caja) están en vuelo ahora mismo. A diferencia del guardado general,
  // estas SÍ pueden viajar varias a la vez sin problema (el servidor las
  // procesa de a una con un candado y nunca se pisan) — este contador es
  // solo para que el cartelito de "Guardado ✓" no aparezca prematuramente
  // mientras alguna todavía sigue reintentando.
  const aditivasEnVueloRef = useRef(0);
  const saveStatusRef = useRef(saveStatus);
  useEffect(() => { saveStatusRef.current = saveStatus; }, [saveStatus]);

  // Migración: los cursos guardados sin mesesExcluidos pasan a tener la lista vacía
  const aplicarMigraciones = (saved) => {
    const cursosConMeses = (saved.cursos || []).map(c =>
      c.mesesExcluidos ? c : { ...c, mesesExcluidos: [] }
    );
    // Migración: sugerir el curso siguiente según el orden conocido del
    // instituto, solo para los cursos que todavía no tienen nada cargado
    // en cursoSiguienteId (ni siquiera "ninguno" = null). Si ya lo tiene,
    // no se toca -- así una corrección manual nunca se pisa.
    const porNombre = {};
    cursosConMeses.forEach(c => { porNombre[c.nombre] = c; });
    const cursosActualizados = cursosConMeses.map(c => {
      if (c.cursoSiguienteId !== undefined) return c;
      const idx = ORDEN_CURSOS_SUGERIDO.indexOf(c.nombre);
      const siguienteNombre = idx >= 0 ? ORDEN_CURSOS_SUGERIDO[idx + 1] : undefined;
      const siguiente = siguienteNombre ? porNombre[siguienteNombre] : null;
      return { ...c, cursoSiguienteId: siguiente ? siguiente.id : null };
    });

    // Corrección: los alumnos nuevos cargados desde "Inscripción 2027" antes
    // de este arreglo quedaron sin fecha de alta, así que figuraban
    // debiendo todas las cuotas de 2026 aunque nunca fueron alumnos de ese
    // año. Se detectan por su inscripción 2027 con cursoOrigenId null (así
    // se marcan los alumnos nuevos, nunca los que ya existían) y, solo si
    // todavía no tienen fecha de alta cargada, se les pone 1/1/2027.
    const idsAlumnosNuevos2027 = new Set(
      (saved.inscripciones2027 || []).filter(i => i.cursoOrigenId === null).map(i => i.alumnoId)
    );
    const alumnosActualizados = (saved.alumnos || []).map(a =>
      (idsAlumnosNuevos2027.has(a.id) && !a.fechaAlta) ? { ...a, fechaAlta: `${ANIO_INSCRIPCION_NUEVA}-01-01` } : a
    );

    return { ...initialState, ...saved, cursos: cursosActualizados, alumnos: alumnosActualizados };
  };

  useEffect(() => {
    storage.get('ibo_data').then(saved => {
      if (saved) {
        setData(aplicarMigraciones(saved));
        setLoadFailed(false);
      } else if (GAS_URL) {
        // En modo local (sin GAS_URL) un resultado vacío es normal (primera
        // vez, nada guardado todavía en localStorage). En modo nube, en
        // cambio, no hay forma de distinguir "recién empieza" de "falló la
        // carga" — así que por seguridad se trata como fallo, para no
        // arriesgarse a guardar el estado de ejemplo por encima de datos
        // reales que no se pudieron traer.
        setLoadFailed(true);
      }
      setLoaded(true);
    });
  }, []);

  // Traer datos frescos cada un rato (por si se cobró algo desde otra PC/
  // sesión): solo cuando no hay nada propio sin guardar todavía, para no
  // pisar un cambio que se está por guardar acá.
  useEffect(() => {
    if (!loaded) return;
    const intervalo = setInterval(() => {
      if (saveStatusRef.current !== 'idle') return;
      // Foto de los datos actuales AL MOMENTO DE PEDIR: si para cuando esta
      // respuesta llegue "data" ya cambió (aunque ese cambio ya se haya
      // guardado y saveStatus haya vuelto a "idle" mientras tanto), esta
      // respuesta quedó vieja y hay que descartarla — no alcanza con mirar
      // si HAY un guardado en curso justo en el instante en que responde.
      const dataAlPedir = dataRef.current;
      storage.get('ibo_data').then(saved => {
        if (!saved) return;
        if (dataRef.current !== dataAlPedir) return;
        const fresca = aplicarMigraciones(saved);
        setLoadFailed(false); // si la carga inicial había fallado, esto la recupera
        setData(actual => JSON.stringify(actual) === JSON.stringify(fresca) ? actual : fresca);
      });
    }, 15000);
    return () => clearInterval(intervalo);
  }, [loaded]);

  useEffect(() => {
    // Si la carga inicial (o la más reciente) no trajo datos reales, no hay
    // que guardar nada: guardar acá pisaría los datos verdaderos con el
    // estado de ejemplo. Se espera a que una carga futura traiga algo real.
    if (!loaded || loadFailed) return;
    setSaveStatus('pending');
    clearTimeout(saveTimer.current);

    // Si ya hay un guardado en curso (o reintentando), no dispares otro en
    // paralelo: dataRef ya tiene este cambio nuevo, así que en cuanto el que
    // está en vuelo termine, va a notar que hay algo más fresco y lo manda
    // él mismo — ver el final de intentarGuardar.
    if (guardandoRef.current) return;

    // Si falla el guardado (típicamente por falta de conexión a internet en
    // ese momento), reintenta solo cada vez más espaciado hasta lograrlo, en
    // vez de quedarse en "Error al guardar" esperando que alguien lo note.
    const intentarGuardar = (intento) => {
      guardandoRef.current = true;
      const dataAGuardar = dataRef.current;
      setSaveStatus(intento === 0 ? 'saving' : 'reintentando');
      storage.set('ibo_data', dataAGuardar).then(result => {
        if (result.ok) {
          if (dataRef.current !== dataAGuardar) {
            // Mientras este guardado viajaba, hubo cambios nuevos (otro
            // cobro, otra edición): mandarlos ya mismo, sin esperar el
            // debounce, para no acumular atraso.
            intentarGuardar(0);
            return;
          }
          guardandoRef.current = false;
          marcarGuardadoSiNoQuedaNada();
        } else {
          setSaveStatus('error');
          const espera = Math.min(30000, 3000 * Math.pow(2, intento));
          retryTimer.current = setTimeout(() => intentarGuardar(intento + 1), espera);
        }
      });
    };

    saveTimer.current = setTimeout(() => intentarGuardar(0), GAS_URL ? 1500 : 0);
    return () => clearTimeout(saveTimer.current);
  }, [data, loaded, loadFailed]);

  // Solo marca "Guardado ✓" (y después "idle") cuando de verdad no queda
  // nada en vuelo -- ni el guardado general ni ninguna operación aditiva.
  // Si marcara "guardado" mientras alguna todavía reintenta, el cartel
  // mentiría por un rato, igual que pasaba antes de blindar esto.
  const marcarGuardadoSiNoQuedaNada = () => {
    if (guardandoRef.current || aditivasEnVueloRef.current > 0) return;
    setSaveStatus('saved');
    setTimeout(() => setSaveStatus(s => (s === 'saved' ? 'idle' : s)), 2500);
  };

  // Agregar un pago, borrar un pago, o agregar un conteo de Caja no esperan
  // al guardado general ni se bloquean entre sí: cada una viaja apenas pasa
  // algo, con su propio reintento, y el servidor (con el candado) se encarga
  // de que nunca se pisen entre pantallas distintas ni con el guardado
  // general. Devuelve una promesa que resuelve cuando termina de verdad
  // (útil si algún llamador quiere esperarla), pero no hace falta usarla.
  const operacionAditiva = (ejecutar) => {
    aditivasEnVueloRef.current++;
    setSaveStatus(s => (s === 'idle' ? 'saving' : s));
    return new Promise((resolve) => {
      const intentar = (intento) => {
        if (intento > 0) setSaveStatus('reintentando');
        ejecutar().then(result => {
          if (result.ok) {
            aditivasEnVueloRef.current--;
            marcarGuardadoSiNoQuedaNada();
            resolve(result);
          } else {
            setSaveStatus('error');
            const espera = Math.min(30000, 3000 * Math.pow(2, intento));
            setTimeout(() => intentar(intento + 1), espera);
          }
        });
      };
      intentar(0);
    });
  };

  const guardarPagosNuevos = (pagos) => operacionAditiva(() => storage.agregarPagos(pagos));
  const borrarPagoDelServidor = (pagoId) => operacionAditiva(() => storage.eliminarPago(pagoId));
  const guardarConteoNuevo = (conteo) => operacionAditiva(() => storage.agregarConteoCaja(conteo));
  const guardarInscripcionNueva = (inscripcion) => operacionAditiva(() => storage.agregarInscripcion2027(inscripcion));
  const borrarInscripcionDelServidor = (inscripcionId) => operacionAditiva(() => storage.eliminarInscripcion2027(inscripcionId));
  const guardarComprobantePendienteNuevo = (comprobante) => operacionAditiva(() => storage.agregarComprobantePendiente(comprobante));
  const borrarComprobantePendienteDelServidor = (comprobanteId) => operacionAditiva(() => storage.eliminarComprobantePendiente(comprobanteId));

  // Al desmontar de verdad (no en cada cambio de "data"), cancelar cualquier
  // timer de guardado/reintento pendiente.
  useEffect(() => {
    return () => { clearTimeout(saveTimer.current); clearTimeout(retryTimer.current); };
  }, []);

  // Avisar antes de cerrar/recargar la pestaña si hay algo sin guardar
  // todavía (evita perder un cobro por cerrar demasiado rápido)
  useEffect(() => {
    const sinGuardar = saveStatus !== 'idle' && saveStatus !== 'saved';
    if (!sinGuardar) return;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [saveStatus]);

  const update = (patch) => setData(d => ({ ...d, ...patch }));

  if (!loaded) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 font-body" style={{
        background: 'radial-gradient(ellipse at top, #fdf0f2 0%, #f7fbf7 40%, #f7fbf7 100%)'
      }}>
        <div className="text-center">
          <div className="font-display text-5xl font-semibold italic text-emerald-700 mb-1">IBO</div>
          <div className="text-xs text-cream-400 tracking-[0.2em] uppercase">Sistema de pagos</div>
        </div>
        <div className="flex gap-2">
          {[0, 1, 2].map(i => (
            <div key={i} className="w-2 h-2 rounded-full bg-emerald-400"
              style={{ animation: `ibo-dot 1.4s ease-in-out ${i * 0.22}s infinite` }} />
          ))}
        </div>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 font-body px-4" style={{
        background: 'radial-gradient(ellipse at top, #fdf0f2 0%, #f7fbf7 40%, #f7fbf7 100%)'
      }}>
        <div className="max-w-md w-full bg-white rounded-2xl border border-cream-200 shadow-sm p-6 text-center space-y-3">
          <div className="font-display text-2xl font-semibold italic text-navy-600">IBO</div>
          <p className="text-sm text-cream-700">
            No se pudieron cargar tus datos guardados en este momento. Para no arriesgar
            pisarlos, la app no va a guardar nada hasta lograr cargarlos bien.
          </p>
          <p className="text-xs text-cream-500">
            Tus datos reales siguen intactos en Google Sheets — esto es solo un problema
            de conexión al abrir la app.
          </p>
          <button
            onClick={() => { setLoaded(false); storage.get('ibo_data').then(saved => {
              if (saved) { setData(aplicarMigraciones(saved)); setLoadFailed(false); }
              setLoaded(true);
            }); }}
            className="w-full bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-2.5 rounded-lg font-medium text-sm"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&display=swap');
        .font-display { font-family: 'Fraunces', Georgia, serif; font-optical-sizing: auto; }
        .font-body { font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; }
      `}</style>
      <div className="min-h-screen text-cream-900 font-body" style={{
        background: 'radial-gradient(ellipse at top, #fdf0f2 0%, #f7fbf7 35%, #f7fbf7 100%)'
      }}>
        <div className="max-w-5xl mx-auto px-4 py-8">
          <Header tab={tab} setTab={setTab} nombreInstituto={data.configuracion.nombreInstituto} saveStatus={saveStatus} comprobantesPendientesCount={(data.comprobantesPendientes || []).length} />
          {importMessage && (
            <div className="mt-4 flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-emerald-800 text-sm">
              <Check size={16} className="shrink-0 text-emerald-600" />
              <span>{importMessage}</span>
              <button onClick={() => setImportMessage(null)} className="ml-auto text-emerald-500 hover:text-emerald-700"><X size={14} /></button>
            </div>
          )}
          <div className="mt-6">
            {tab === 'pagos' && <PagosTab data={data} update={update} guardarPagosNuevos={guardarPagosNuevos} borrarPagoDelServidor={borrarPagoDelServidor} guardarComprobantePendienteNuevo={guardarComprobantePendienteNuevo} />}
            {tab === 'alumnos' && <AlumnosTab data={data} update={update} guardarPagosNuevos={guardarPagosNuevos} borrarPagoDelServidor={borrarPagoDelServidor} guardarComprobantePendienteNuevo={guardarComprobantePendienteNuevo} />}
            {tab === 'particulares' && <ParticularesTab data={data} update={update} />}
            {tab === 'caja' && <CajaTab data={data} update={update} guardarConteoNuevo={guardarConteoNuevo} borrarComprobantePendienteDelServidor={borrarComprobantePendienteDelServidor} />}
            {tab === 'inscripcion2027' && <Inscripcion2027Tab data={data} update={update} guardarInscripcionNueva={guardarInscripcionNueva} borrarInscripcionDelServidor={borrarInscripcionDelServidor} guardarPagosNuevos={guardarPagosNuevos} borrarPagoDelServidor={borrarPagoDelServidor} guardarComprobantePendienteNuevo={guardarComprobantePendienteNuevo} />}
            {tab === 'cursos' && <CursosTab data={data} update={update} />}
            {tab === 'config' && <ConfigTab data={data} update={update} />}
          </div>
        </div>
      </div>
    </>
  );
}

// ============================================================
// HEADER
// ============================================================
function SaveIndicator({ status }) {
  if (status === 'idle') return null;
  const map = {
    pending:       { text: 'Sin guardar…',                       cls: 'text-cream-400' },
    saving:        { text: 'Guardando…',                         cls: 'text-amber-500' },
    saved:         { text: 'Guardado ✓',                         cls: 'text-emerald-600' },
    error:         { text: 'Sin conexión, reintentando…',        cls: 'text-red-500' },
    reintentando:  { text: 'Guardando…',                         cls: 'text-amber-500' },
  };
  const { text, cls } = map[status] || {};
  return <span className={`text-xs font-medium ${cls}`}>{text}</span>;
}

function Header({ tab, setTab, nombreInstituto, saveStatus, comprobantesPendientesCount }) {
  const tabs = [
    { id: 'pagos', label: 'Pagos', icon: CreditCard },
    { id: 'alumnos', label: 'Alumnos', icon: Users },
    { id: 'particulares', label: 'Particulares', icon: Clock },
    { id: 'caja', label: 'Caja', icon: Wallet, badge: comprobantesPendientesCount || 0 },
    { id: 'inscripcion2027', label: 'Inscripción 2027', icon: UserPlus },
    { id: 'cursos', label: 'Cursos', icon: BookOpen },
    { id: 'config', label: 'Configuración', icon: Settings }
  ];
  return (
    <div className="bg-white/80 backdrop-blur rounded-2xl border border-cream-200/80 px-6 pt-6 pb-2 shadow-sm">
      <div className="flex items-baseline justify-between mb-1">
        <h1 className="font-display text-3xl tracking-tight">
          <span className="font-semibold italic text-navy-600">{nombreInstituto}</span>
          <span className="text-cream-300 mx-2 font-light">·</span>
          <span className="text-cream-700 font-normal">{tabs.find(t => t.id === tab)?.label}</span>
        </h1>
        <div className="flex items-center gap-3">
          <SaveIndicator status={saveStatus} />
          <div className="text-xs text-cream-400 hidden sm:block">
            {new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
        </div>
      </div>
      <div className="flex gap-1 mt-5 border-b border-cream-200 -mx-6 px-6">
        {tabs.map(t => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-all ${
                active
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-mist-700 hover:text-navy-600 hover:border-mist-300'
              }`}
            >
              <Icon size={16} strokeWidth={active ? 2.25 : 1.75} />
              {t.label}
              {!!t.badge && (
                <span className="text-[10px] font-semibold text-white bg-amber-500 rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center leading-none">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// PAGOS TAB
// ============================================================
function PagosTab({ data, update, guardarPagosNuevos, borrarPagoDelServidor, guardarComprobantePendienteNuevo }) {
  const [query, setQuery] = useState('');
  const [selectedAlumnoId, setSelectedAlumnoId] = useState(null);
  const [selectedPeriodos, setSelectedPeriodos] = useState([]); // {alumnoId, periodoId, anio}
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [multiMode, setMultiMode] = useState(false);
  const [multiAlumnos, setMultiAlumnos] = useState([]); // [{alumnoId, periodos: [periodoId]}]
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showCalcularModal, setShowCalcularModal] = useState(false);
  const [pagoView, setPagoView] = useState(null); // {alumno, periodo, anio, pago}
  const [subView, setSubView] = useState('cobrar'); // 'cobrar' | 'deudores'
  const [editingAlumno, setEditingAlumno] = useState(null);

  const alumno = data.alumnos.find(a => a.id === selectedAlumnoId);
  const curso = alumno ? data.cursos.find(c => c.id === alumno.cursoId) : null;

  const resultados = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return data.alumnos
      .filter(a => a.activo && (
        a.nombre.toLowerCase().includes(q) ||
        a.apellido.toLowerCase().includes(q) ||
        (a.nombre + ' ' + a.apellido).toLowerCase().includes(q)
      ))
      .slice(0, 8);
  }, [query, data.alumnos]);

  const togglePeriodo = (alumnoId, periodoId) => {
    const key = `${alumnoId}-${periodoId}-${anio}`;
    const existe = selectedPeriodos.find(p => `${p.alumnoId}-${p.periodoId}-${p.anio}` === key);
    if (existe) {
      setSelectedPeriodos(selectedPeriodos.filter(p => `${p.alumnoId}-${p.periodoId}-${p.anio}` !== key));
    } else {
      setSelectedPeriodos([...selectedPeriodos, { alumnoId, periodoId, anio }]);
    }
  };

  const isPeriodoSelected = (alumnoId, periodoId) =>
    selectedPeriodos.some(p => p.alumnoId === alumnoId && p.periodoId === periodoId && p.anio === anio);

  const totalSeleccionado = selectedPeriodos.length;

  const addAlumnoToMulti = (alumnoId) => {
    if (!multiAlumnos.find(m => m.id === alumnoId)) {
      setMultiAlumnos([...multiAlumnos, { id: alumnoId }]);
    }
    setQuery('');
  };

  const removeFromMulti = (alumnoId) => {
    setMultiAlumnos(multiAlumnos.filter(m => m.id !== alumnoId));
    setSelectedPeriodos(selectedPeriodos.filter(p => p.alumnoId !== alumnoId));
  };

  const onConfirmPayment = (paymentDetails) => {
    // Solo registrar los pagos. El modal se encarga del flujo de WhatsApp.
    const newPagos = selectedPeriodos.map(sp => {
      const detalle = paymentDetails.perAlumno[sp.alumnoId]?.[sp.periodoId];
      return {
        id: uid(),
        alumnoId: sp.alumnoId,
        periodoId: sp.periodoId,
        anio: sp.anio,
        fechaPago: paymentDetails.fechaPago || today(),
        horaPago: paymentDetails.horaPago || horaActual(),
        montoCobrado: detalle?.monto || 0,
        // null = cobro de saldo/parcial: no guardar un precio nuevo acá, el
        // precio real de la cuota lo tiene el primer pago (ver obtenerEstadoCuota)
        precioFijado: detalle && detalle.precioFijado != null ? detalle.precioFijado : undefined,
        montoTotal: detalle?.monto || 0, // legacy compat
        metodo: detalle?.metodo || 'efectivo',
        montoEfectivo: detalle?.montoEfectivo || 0,
        observaciones: ''
      };
    });
    // Saldo a favor: se descuenta el crédito que se haya aplicado a alguna
    // cuota y se suma lo que el alumno haya pagado de más para dejarlo
    // guardado para el próximo mes.
    const deltaSaldoPorAlumno = {};
    selectedPeriodos.forEach(sp => {
      const detalle = paymentDetails.perAlumno[sp.alumnoId]?.[sp.periodoId];
      const delta = (detalle?.extraAFavor || 0) - (detalle?.creditoAplicado || 0);
      if (delta !== 0) deltaSaldoPorAlumno[sp.alumnoId] = (deltaSaldoPorAlumno[sp.alumnoId] || 0) + delta;
    });
    const alumnosActualizados = Object.keys(deltaSaldoPorAlumno).length === 0
      ? data.alumnos
      : data.alumnos.map(a => deltaSaldoPorAlumno[a.id] ? { ...a, saldoAFavor: Math.max(0, (a.saldoAFavor || 0) + deltaSaldoPorAlumno[a.id]) } : a);
    // Si algún alumno cobrado tiene mail cargado, se encola un comprobante
    // para mandar después desde Caja (no se manda nada en el momento: así,
    // si te das cuenta que cobraste algo mal, lo sacás de esa lista antes
    // de que salga ningún mail).
    const nuevosComprobantes = comprobantesPendientesDePagos(newPagos, alumnosActualizados);
    update({
      pagos: [...data.pagos, ...newPagos],
      alumnos: alumnosActualizados,
      comprobantesPendientes: [...(data.comprobantesPendientes || []), ...nuevosComprobantes]
    });
    // Los pagos en sí viajan aparte (ver storage.agregarPagos): así, si dos
    // pantallas cobran casi al mismo tiempo, ninguna le borra el pago a la
    // otra -- el servidor las va sumando una por una.
    guardarPagosNuevos(newPagos);
    nuevosComprobantes.forEach(c => guardarComprobantePendienteNuevo(c));
  };

  const saveAlumnoFromPagos = (alumno) => {
    update({ alumnos: data.alumnos.map(a => a.id === alumno.id ? alumno : a) });
    setEditingAlumno(null);
  };

  const closePaymentModal = () => {
    setShowPaymentModal(false);
    setSelectedPeriodos([]);
  };

  const verPago = (alumnoId, periodoId, anio) => {
    const estadoCuota = obtenerEstadoCuota(data.pagos, alumnoId, periodoId, anio);
    const alumno = data.alumnos.find(a => a.id === alumnoId);
    const periodo = PERIODOS.find(p => p.id === periodoId);
    if (estadoCuota.pagos.length > 0 && alumno && periodo) {
      setPagoView({ alumno, periodo, anio, estadoCuota });
    }
  };

  const eliminarPago = (pagoId) => {
    update({ pagos: data.pagos.filter(p => p.id !== pagoId) });
    borrarPagoDelServidor(pagoId);
    setPagoView(null);
  };

  const cobrarSaldo = (alumno, periodo, anio, saldo) => {
    // Cerrar el modal de detalle y abrir el de cobro sumando esta línea a lo
    // que ya estuviera seleccionado, para poder cobrar el saldo pendiente
    // junto con otra cuota en la misma operación.
    setPagoView(null);
    const key = `${alumno.id}-${periodo.id}-${anio}`;
    const nuevaLinea = { alumnoId: alumno.id, periodoId: periodo.id, anio, esSaldo: true, montoSaldo: saldo };
    const yaExiste = selectedPeriodos.some(p => `${p.alumnoId}-${p.periodoId}-${p.anio}` === key);
    const nuevasLineas = yaExiste
      ? selectedPeriodos.map(p => (`${p.alumnoId}-${p.periodoId}-${p.anio}` === key ? nuevaLinea : p))
      : [...selectedPeriodos, nuevaLinea];
    if (multiMode) {
      // En modo multi, agregar el alumno si no está
      if (!multiAlumnos.find(m => m.id === alumno.id)) {
        setMultiAlumnos([...multiAlumnos, { id: alumno.id }]);
      }
    } else {
      setSelectedAlumnoId(alumno.id);
    }
    setSelectedPeriodos(nuevasLineas);
    // No abrimos el cobro automáticamente: queda sumada a la selección
    // para que pueda elegir "Cobrar" o "Calcular importe" con todo junto.
  };

  // ===== Multi-mode rendering =====
  if (multiMode) {
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-cream-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold text-cream-900">Cobro a varios alumnos</h2>
              <p className="text-sm text-cream-500 mt-0.5">Agregá los alumnos y seleccioná los meses a cobrar</p>
            </div>
            <button
              onClick={() => { setMultiMode(false); setMultiAlumnos([]); setSelectedPeriodos([]); }}
              className="text-sm text-cream-500 hover:text-cream-800 px-3 py-1.5 rounded-lg hover:bg-cream-100"
            >
              ← Modo individual
            </button>
          </div>

          <SearchBox
            query={query}
            setQuery={setQuery}
            placeholder="Buscar alumno para agregar..."
            resultados={resultados.filter(r => !multiAlumnos.find(m => m.id === r.id))}
            onSelect={(a) => addAlumnoToMulti(a.id)}
          />
        </div>

        {multiAlumnos.length > 0 && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-cream-500">Año:</span>
            <select
              value={anio}
              onChange={e => setAnio(Number(e.target.value))}
              className="px-3 py-1.5 rounded-lg border border-cream-200 bg-white"
            >
              {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        )}

        {multiAlumnos.map(m => {
          const al = data.alumnos.find(a => a.id === m.id);
          if (!al) return null;
          const cur = data.cursos.find(c => c.id === al.cursoId);
          return (
            <AlumnoPagoCard
              key={al.id}
              alumno={al}
              curso={cur}
              data={data}
              update={update}
              anio={anio}
              isSelected={(pid) => isPeriodoSelected(al.id, pid)}
              togglePeriodo={(pid) => togglePeriodo(al.id, pid)}
              onVerPago={(pid) => verPago(al.id, pid, anio)}
              onRemove={() => removeFromMulti(al.id)}
              onEdit={() => setEditingAlumno(al)}
              showRemove
            />
          );
        })}

        {totalSeleccionado > 0 && (
          <FloatingPayBar
            count={totalSeleccionado}
            onClick={() => setShowPaymentModal(true)}
            onCalcular={() => setShowCalcularModal(true)}
          />
        )}

        {showCalcularModal && (
          <CalcularImporteModal data={data} update={update} selectedPeriodos={selectedPeriodos} onClose={() => setShowCalcularModal(false)} />
        )}

        {showPaymentModal && (
          <PaymentModal
            data={data}
            update={update}
            selectedPeriodos={selectedPeriodos}
            onClose={closePaymentModal}
            onConfirm={onConfirmPayment}
          />
        )}

        {pagoView && (
          <PagoDetalleModal
            {...pagoView}
            onClose={() => setPagoView(null)}
            onDelete={(pagoId) => eliminarPago(pagoId)}
            onCobrarSaldo={(saldo) => cobrarSaldo(pagoView.alumno, pagoView.periodo, pagoView.anio, saldo)}
          />
        )}

        {editingAlumno && (
          <AlumnoForm
            alumno={editingAlumno}
            data={data}
            update={update}
            onSave={saveAlumnoFromPagos}
            onClose={() => setEditingAlumno(null)}
          />
        )}
      </div>
    );
  }

  // ===== Individual mode =====
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6">
        {/* Sub-view toggle */}
        <div className="flex gap-1 border-b border-cream-200 -mx-6 px-6 mb-4">
          <button
            onClick={() => setSubView('cobrar')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-all ${
              subView === 'cobrar' ? 'border-brand-600 text-brand-600' : 'border-transparent text-cream-500 hover:text-cream-800'
            }`}
          >
            Cobrar
          </button>
          <button
            onClick={() => setSubView('deudores')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-all ${
              subView === 'deudores' ? 'border-brand-600 text-brand-600' : 'border-transparent text-cream-500 hover:text-cream-800'
            }`}
          >
            Ver deudores
          </button>
        </div>

        {subView === 'cobrar' && (
          <div className="flex items-center justify-between">
            <SearchBox
              query={query}
              setQuery={setQuery}
              placeholder="Buscar alumno por nombre o apellido..."
              resultados={resultados}
              onSelect={(a) => { setSelectedAlumnoId(a.id); setQuery(''); setSelectedPeriodos([]); }}
              className="flex-1"
            />
            <button
              onClick={() => { setMultiMode(true); setSelectedAlumnoId(null); setSelectedPeriodos([]); }}
              className="ml-3 text-sm text-emerald-700 hover:bg-emerald-50 px-3 py-2 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <UserPlus size={16} /> Cobrar a varios
            </button>
          </div>
        )}
      </div>

      {subView === 'deudores' && <DeudoresView data={data} update={update} />}

      {subView === 'cobrar' && alumno && curso && (
        <>
          <div className="flex items-center gap-3 px-1">
            <span className="text-xs uppercase tracking-wider text-cream-500">Año:</span>
            <select
              value={anio}
              onChange={e => { setAnio(Number(e.target.value)); setSelectedPeriodos([]); }}
              className="px-3 py-1.5 rounded-lg border border-cream-200 bg-white text-sm"
            >
              {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <AlumnoPagoCard
            alumno={alumno}
            curso={curso}
            data={data}
            update={update}
            anio={anio}
            isSelected={(pid) => isPeriodoSelected(alumno.id, pid)}
            togglePeriodo={(pid) => togglePeriodo(alumno.id, pid)}
            onVerPago={(pid) => verPago(alumno.id, pid, anio)}
            onChange={() => { setSelectedAlumnoId(null); setSelectedPeriodos([]); }}
            onEdit={() => setEditingAlumno(alumno)}
          />
        </>
      )}

      {subView === 'cobrar' && !alumno && !query && (
        <div className="bg-white rounded-2xl border border-cream-200 p-12 text-center text-cream-400">
          <Search size={32} className="mx-auto mb-3 opacity-40" />
          <p className="text-sm">Buscá un alumno para comenzar</p>
        </div>
      )}

      {totalSeleccionado > 0 && (
        <FloatingPayBar
          count={totalSeleccionado}
          onClick={() => setShowPaymentModal(true)}
          onCalcular={() => setShowCalcularModal(true)}
        />
      )}

      {showCalcularModal && (
        <CalcularImporteModal data={data} update={update} selectedPeriodos={selectedPeriodos} onClose={() => setShowCalcularModal(false)} />
      )}

      {showPaymentModal && (
        <PaymentModal
          data={data}
          update={update}
          selectedPeriodos={selectedPeriodos}
          onClose={closePaymentModal}
          onConfirm={onConfirmPayment}
        />
      )}

      {pagoView && (
        <PagoDetalleModal
          {...pagoView}
          onClose={() => setPagoView(null)}
          onDelete={(pagoId) => eliminarPago(pagoId)}
          onCobrarSaldo={(saldo) => cobrarSaldo(pagoView.alumno, pagoView.periodo, pagoView.anio, saldo)}
        />
      )}

      {editingAlumno && (
        <AlumnoForm
          alumno={editingAlumno}
          data={data}
          update={update}
          onSave={saveAlumnoFromPagos}
          onClose={() => setEditingAlumno(null)}
        />
      )}
    </div>
  );
}

// ============================================================
// PAGO DETALLE MODAL (ver y eliminar pago existente)
// ============================================================
function PagoDetalleModal({ alumno, periodo, anio, estadoCuota, onClose, onDelete, onCobrarSaldo }) {
  const [confirmandoIdx, setConfirmandoIdx] = useState(null);

  const fmtFecha = (f) => f
    ? new Date(f + 'T00:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

  const esParcial = estadoCuota.estado === 'parcial';

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-md w-full my-8 max-h-[90vh] overflow-y-auto">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between sticky top-0 bg-white">
          <h2 className="font-semibold">Detalle de la cuota</h2>
          <button onClick={onClose} className="text-cream-400 hover:text-cream-700"><X size={20} /></button>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3 pb-4 border-b border-cream-100">
            <Avatar alumno={alumno} size="lg" />
            <div className="flex-1">
              <div className="font-semibold">{fullName(alumno)}</div>
              <div className="text-sm text-cream-500">{periodo.full}</div>
            </div>
            <div className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              esParcial ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
            }`}>
              {esParcial ? 'PARCIAL' : 'PAGADO'}
            </div>
          </div>

          {/* Resumen de saldo */}
          <div className={`rounded-xl p-4 space-y-1.5 ${esParcial ? 'bg-amber-50 border border-amber-200' : 'bg-emerald-50/60 border border-emerald-200'}`}>
            <div className="flex justify-between text-sm">
              <span className="text-cream-600">Total de la cuota</span>
              <span className="font-semibold">{fmtMoney(estadoCuota.precioFijado)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-cream-600">Cobrado</span>
              <span className="font-semibold">{fmtMoney(estadoCuota.cobrado)}</span>
            </div>
            {esParcial && (
              <div className="flex justify-between text-base pt-1.5 border-t border-amber-200">
                <span className="font-medium text-amber-900">Saldo pendiente</span>
                <span className="font-bold text-amber-900">{fmtMoney(estadoCuota.saldo)}</span>
              </div>
            )}
          </div>

          {/* Lista de pagos */}
          <div>
            <div className="text-xs uppercase tracking-wider text-cream-500 font-medium mb-2">
              Pagos registrados ({estadoCuota.pagos.length})
            </div>
            <div className="space-y-2">
              {estadoCuota.pagos.map((pago, idx) => {
                const monto = pago.montoCobrado != null ? pago.montoCobrado : (pago.montoTotal || 0);
                const confirmando = confirmandoIdx === pago.id;
                return (
                  <div key={pago.id} className="border border-cream-200 rounded-lg p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium">{fmtMoney(monto)}</div>
                        <div className="text-xs text-cream-500">
                          {fmtFecha(pago.fechaPago)}{pago.horaPago ? ` ${pago.horaPago}hs` : ''} · {pago.metodo === 'transferencia' ? 'Transferencia/MP' : 'Efectivo'}
                          {idx === 0 && estadoCuota.pagos.length > 1 ? ' · 1° pago' : ''}
                        </div>
                      </div>
                      {!confirmando && (
                        <button
                          onClick={() => setConfirmandoIdx(pago.id)}
                          className="p-1.5 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                          title="Eliminar este pago"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    {confirmando && (
                      <div className="mt-2 pt-2 border-t border-cream-100 bg-red-50 -m-3 mt-2 p-3 rounded-b-lg">
                        <div className="text-xs text-red-800 mb-2">¿Eliminar este pago?</div>
                        <div className="flex gap-2">
                          <button onClick={() => setConfirmandoIdx(null)} className="flex-1 px-3 py-1.5 rounded text-xs border border-red-200 bg-white">Cancelar</button>
                          <button onClick={() => onDelete(pago.id)} className="flex-1 px-3 py-1.5 rounded text-xs bg-red-600 text-white">Sí, eliminar</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Acciones */}
          <div className="flex gap-2 pt-4 border-t border-cream-200">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">
              Cerrar
            </button>
            {esParcial && onCobrarSaldo && (
              <button
                onClick={() => onCobrarSaldo(estadoCuota.saldo)}
                className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm flex items-center justify-center gap-2"
              >
                <DollarSign size={14} />
                Cobrar saldo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// SEARCH BOX
// ============================================================
function SearchBox({ query, setQuery, placeholder, resultados, onSelect, className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-cream-400" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={placeholder}
          className="w-full pl-11 pr-4 py-3 rounded-xl border border-cream-200 bg-white text-cream-900 placeholder:text-cream-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
        />
      </div>
      {resultados.length > 0 && (
        <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-cream-200 rounded-xl shadow-lg overflow-hidden">
          {resultados.map(a => (
            <button
              key={a.id}
              onClick={() => onSelect(a)}
              className="w-full text-left px-4 py-2.5 hover:bg-cream-50 flex items-center gap-3 border-b border-cream-100 last:border-0"
            >
              <Avatar alumno={a} size="sm" />
              <div>
                <div className="text-sm font-medium text-cream-900">{fullName(a)}</div>
                <div className="text-xs text-cream-500">DNI {a.dni}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// ALUMNO PAGO CARD (con grilla de meses)
// ============================================================
function AlumnoPagoCard({ alumno, curso, data, update, anio, isSelected, togglePeriodo, onVerPago, onChange, onRemove, showRemove, onEdit }) {
  const periodosAplicables = PERIODOS.filter(p => !(curso?.mesesExcluidos || []).includes(p.id) && !esCuotaAnulada(alumno, p.id, anio));
  const pagados = periodosAplicables.filter(p => obtenerEstadoCuota(data.pagos, alumno.id, p.id, anio).estado === 'pagado').length;
  const parciales = periodosAplicables.filter(p => obtenerEstadoCuota(data.pagos, alumno.id, p.id, anio).estado === 'parcial').length;
  const total = periodosAplicables.length;
  const todosPagados = total > 0 && pagados === total;

  const toggleAnulada = (periodoId) => {
    if (!update) return;
    const key = `${periodoId}-${anio}`;
    const actuales = alumno.cuotasAnuladas || [];
    const nuevas = actuales.includes(key) ? actuales.filter(k => k !== key) : [...actuales, key];
    update({ alumnos: data.alumnos.map(a => a.id === alumno.id ? { ...a, cuotasAnuladas: nuevas } : a) });
  };

  return (
    <div className="bg-white rounded-2xl border border-cream-200 shadow-sm hover:shadow-md transition-shadow duration-200 p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <Avatar alumno={alumno} size="lg" />
          <div>
            <div className="font-semibold text-cream-900">{fullName(alumno)}</div>
            <div className="text-sm text-cream-500">{curso?.nombre || 'Sin curso'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
            todosPagados ? 'bg-emerald-100 text-emerald-700' : pagados > 0 ? 'bg-cream-100 text-cream-600' : 'bg-cream-100 text-cream-400'
          }`}>
            {pagados}/{total} pagados
          </span>
          {onEdit && (
            <button onClick={onEdit} className="text-sm text-cream-500 hover:text-cream-800 px-3 py-1.5 rounded-lg border border-cream-200 hover:bg-cream-50 flex items-center gap-1.5">
              <Edit2 size={14} /> Editar
            </button>
          )}
          {onChange && (
            <button onClick={onChange} className="text-sm text-cream-500 hover:text-cream-800 px-3 py-1.5 rounded-lg border border-cream-200 hover:bg-cream-50">
              Cambiar
            </button>
          )}
          {showRemove && (
            <button onClick={onRemove} className="text-cream-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50">
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-6 gap-1.5 mb-4">
        {PERIODOS.map(p => {
          const excluido = (curso?.mesesExcluidos || []).includes(p.id);
          if (excluido) {
            return (
              <div
                key={p.id}
                title={`${p.full} — no aplica para este curso`}
                className="flex flex-col items-center justify-center py-3 rounded-xl border border-cream-100 text-[11px] font-medium text-cream-300 bg-cream-50/60 cursor-default select-none"
              >
                {p.label}
              </div>
            );
          }
          const anulada = esCuotaAnulada(alumno, p.id, anio);
          if (anulada) {
            return (
              <button
                key={p.id}
                onClick={() => update && confirm(`¿Reactivar ${p.full} para ${alumno.nombre}? Volverá a figurar como pendiente.`) && toggleAnulada(p.id)}
                title={`${p.full} — no corresponde (click para reactivar)`}
                className="flex flex-col items-center justify-center py-3 rounded-xl border border-dashed border-cream-200 text-[11px] font-semibold tracking-wide text-cream-400 bg-cream-50/60 hover:bg-cream-100"
              >
                <span>{p.label}</span>
                <span className="text-[9px] font-normal">N/A</span>
              </button>
            );
          }
          const estadoCuota = obtenerEstadoCuota(data.pagos, alumno.id, p.id, anio);
          const estado = estadoCuota.estado;
          const seleccionado = isSelected(p.id);
          const esPagadoOParcial = estado === 'pagado' || estado === 'parcial';
          return (
            <motion.button
              key={p.id}
              whileTap={{ scale: 0.94 }}
              onClick={() => esPagadoOParcial ? (onVerPago && onVerPago(p.id)) : togglePeriodo(p.id)}
              title={
                estado === 'pagado' ? `${p.full} — pagado (click para ver)` :
                estado === 'parcial' ? `${p.full} — parcial · saldo ${fmtMoney(estadoCuota.saldo)} (click para ver)` :
                p.full
              }
              className={`relative flex flex-col items-center justify-center py-3 rounded-xl border text-[11px] font-semibold tracking-wide transition-all duration-150 ${
                estado === 'pagado'
                  ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm shadow-emerald-100 hover:bg-emerald-400 hover:-translate-y-0.5 hover:shadow-emerald-200'
                  : estado === 'parcial'
                    ? 'bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100 hover:-translate-y-0.5 overflow-hidden'
                    : seleccionado
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-400 ring-2 ring-emerald-200 ring-offset-1'
                      : 'bg-cream-50/50 text-cream-500 border-cream-200 hover:bg-emerald-50/70 hover:border-emerald-300 hover:text-emerald-700 hover:shadow-sm'
              }`}
            >
              {estado === 'pagado'
                ? <>
                    <motion.span
                      initial={{ scale: 0, rotate: -45 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 20 }}
                      className="mb-0.5"
                    >
                      <Check size={11} className="opacity-90" />
                    </motion.span>
                    <span>{p.label}</span>
                  </>
                : <span>{p.label}</span>
              }
              {estado === 'parcial' && (
                <span className="absolute bottom-0 left-0 right-0 h-1 bg-amber-400/70 rounded-b-xl" />
              )}
              {estado === 'pendiente' && update && (
                <span
                  role="button"
                  title="Marcar que esta cuota no corresponde (ej: alumno que empezó más tarde)"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm(`¿Marcar ${p.full} como "no corresponde" para ${alumno.nombre}?`)) {
                      toggleAnulada(p.id);
                    }
                  }}
                  className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-white border border-cream-300 text-cream-400 flex items-center justify-center opacity-60 hover:opacity-100 hover:text-red-500 hover:border-red-300"
                >
                  <Ban size={10} />
                </span>
              )}
            </motion.button>
          );
        })}
      </div>
      {update && (
        <p className="text-[11px] text-cream-400 -mt-2 mb-3">El ⊘ en la esquina de una cuota pendiente la marca como "no corresponde".</p>
      )}

      {total > 0 && (
        <div>
          <div className="flex justify-between text-xs text-cream-400 mb-1.5">
            <span>
              {pagados > 0 && `${pagados} pagado${pagados !== 1 ? 's' : ''}`}
              {parciales > 0 && `${pagados > 0 ? ' · ' : ''}${parciales} parcial${parciales !== 1 ? 'es' : ''}`}
              {pagados === 0 && parciales === 0 && 'Sin pagos aún'}
            </span>
            <span>{total - pagados - parciales} pendiente{total - pagados - parciales !== 1 ? 's' : ''}</span>
          </div>
          <div className="h-1.5 bg-cream-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-400 rounded-full transition-all duration-500"
              style={{ width: `${(pagados / total) * 100}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// FLOATING PAY BAR
// ============================================================
function FloatingPayBar({ count, onClick, onCalcular }) {
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
      {onCalcular && (
        <button
          onClick={onCalcular}
          className="bg-white border border-cream-300 text-cream-700 hover:bg-cream-50 px-4 py-3 rounded-full shadow-lg flex items-center gap-2 font-medium text-sm"
        >
          <Calculator size={16} />
          Calcular importe
        </button>
      )}
      <motion.button
        onClick={onClick}
        whileHover={{ scale: 1.03, y: -2 }}
        whileTap={{ scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 400, damping: 22 }}
        className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-lg shadow-brand-600/30 text-white px-6 py-3 rounded-full flex items-center gap-3 font-medium"
      >
        <DollarSign size={18} />
        Cobrar {count} {count === 1 ? 'cuota' : 'cuotas'}
        <ChevronRight size={16} />
      </motion.button>
    </div>
  );
}

// ============================================================
// CALCULAR IMPORTE (cotización rápida por WhatsApp, sin registrar cobro)
// ============================================================
function CalcularImporteModal({ data, update, selectedPeriodos, onClose }) {
  const cfg = data.configuracion;

  const lineas = selectedPeriodos
    .map(sp => {
      const alumno = data.alumnos.find(a => a.id === sp.alumnoId);
      const periodo = PERIODOS.find(p => p.id === sp.periodoId);
      // El saldo pendiente de una cuota parcial no se recalcula: es un monto
      // fijo (lo que falta cobrar), no una cuota nueva.
      const calc = sp.esSaldo
        ? { efectivo: sp.montoSaldo || 0, transferencia: sp.montoSaldo || 0, error: null }
        : (alumno ? calcularCuota(alumno, sp.periodoId, sp.anio, data) : null);
      return { ...sp, alumno, periodo, calc };
    })
    .filter(l => l.alumno && l.periodo && l.calc && !l.calc.error);

  const grupos = {};
  lineas.forEach(l => {
    const tel = formatPhoneForWA(l.alumno.celular);
    const key = tel || `sin-celular-${l.alumno.id}`;
    if (!grupos[key]) grupos[key] = { phone: tel, alumnos: [], lineas: [], totalEfectivo: 0, totalTransferencia: 0 };
    if (!grupos[key].alumnos.find(a => a.id === l.alumno.id)) grupos[key].alumnos.push(l.alumno);
    grupos[key].lineas.push(l);
    grupos[key].totalEfectivo += l.calc.efectivo || 0;
    grupos[key].totalTransferencia += l.calc.transferencia || 0;
  });
  const gruposArr = Object.values(grupos);

  const generarMensaje = (g) => {
    const periodosTxt = [...new Set(g.lineas.map(l => mesTexto(l.periodo)))].join(', ');
    // Si dos hermanos comparten el mismo celular y el mismo contacto (padre/
    // madre/tutor), no repetir su nombre dos veces en el saludo.
    const nombreContacto = [...new Set(g.alumnos.map(a => a.contactoNombre || a.nombre))].join(' y ');

    // Caso simple: un solo alumno y una sola cuota (lo más común). No hace
    // falta repetir su nombre en el detalle ni aclarar el total aparte,
    // porque el detalle ya es el total.
    if (g.lineas.length === 1 && !g.lineas[0].esSaldo) {
      const simpleTemplate = cfg.plantillaWhatsAppCotizacionSimple ||
        'Hola, {nombre}! El importe de {periodos} es:\n*Por transferencia*: {totalTransferencia}\n*En efectivo*: {total}';
      return simpleTemplate
        .replace('{nombre}', nombreContacto)
        .replace('{periodos}', periodosTxt)
        .replace('{instituto}', cfg.nombreInstituto)
        .replace('{totalTransferencia}', fmtMoney(g.totalTransferencia))
        .replace('{total}', fmtMoney(g.totalEfectivo));
    }

    // Agrupado por alumno: el nombre una sola vez, y debajo cada período con
    // su monto (el mes va con mayúscula acá, para que se lea como un título).
    const detalleAgrupado = (metodo) => {
      const orden = [];
      const porAlumno = {};
      g.lineas.forEach(l => {
        const nombre = l.alumno.nombre;
        if (!porAlumno[nombre]) { porAlumno[nombre] = []; orden.push(nombre); }
        const label = l.esSaldo ? `Saldo ${l.periodo.full}` : l.periodo.full;
        porAlumno[nombre].push(`- ${label}: ${fmtMoney(l.calc[metodo])}`);
      });
      return orden.map(nombre => `${nombre}\n${porAlumno[nombre].join('\n')}`).join('\n');
    };
    const detalleTransferencia = detalleAgrupado('transferencia');
    const detalleEfectivo = detalleAgrupado('efectivo');
    const defaultTemplate = 'Hola, {nombre}! El importe de {periodos} es:\n*Por transferencia*\n{detalleTransferencia}\n*Total: {totalTransferencia}*\n\n*En efectivo*\n{detalleEfectivo}\n*Total: {total}*';
    // Si la plantilla guardada es la vieja (usa la variable {detalle}, que ya
    // no existe), se usa la nueva por defecto en su lugar.
    const template = (cfg.plantillaWhatsAppCotizacion && !cfg.plantillaWhatsAppCotizacion.includes('{detalle}'))
      ? cfg.plantillaWhatsAppCotizacion
      : defaultTemplate;
    return template
      .replace('{nombre}', nombreContacto)
      .replace('{periodos}', periodosTxt)
      .replace('{instituto}', cfg.nombreInstituto)
      .replace('{detalleTransferencia}', detalleTransferencia)
      .replace('{detalleEfectivo}', detalleEfectivo)
      .replace('{totalTransferencia}', fmtMoney(g.totalTransferencia))
      .replace('{total}', fmtMoney(g.totalEfectivo));
  };

  const guardarContacto = (alumnoId, nombreContacto) => {
    update({ alumnos: data.alumnos.map(a => a.id === alumnoId ? { ...a, contactoNombre: nombreContacto } : a) });
  };

  const [copiadoIdx, setCopiadoIdx] = useState(null);
  const copiar = (idx, mensaje) => {
    navigator.clipboard?.writeText(mensaje);
    setCopiadoIdx(idx);
    setTimeout(() => setCopiadoIdx(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full my-8 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">Calcular importe</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          {gruposArr.length === 0 ? (
            <p className="text-sm text-cream-400 text-center py-6">No hay cuotas seleccionadas.</p>
          ) : gruposArr.map((g, idx) => {
            const mensaje = generarMensaje(g);
            return (
              <div key={idx} className="border border-cream-200 rounded-xl p-4 space-y-3">
                <div className="font-medium text-sm">{g.alumnos.map(a => fullName(a)).join(' y ')}</div>
                <div className="space-y-1 text-sm">
                  {g.lineas.map((l, i) => (
                    <div key={i} className="flex justify-between text-cream-600">
                      <span>
                        {g.alumnos.length > 1 ? `${l.alumno.nombre} — ` : ''}{l.periodo.full}{l.esSaldo ? ' (saldo)' : ''}
                      </span>
                      <span className="font-medium text-cream-900">{fmtMoney(l.calc.efectivo)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between text-sm pt-2 border-t border-cream-100 font-semibold">
                  <span>Total (efectivo)</span>
                  <span>{fmtMoney(g.totalEfectivo)}</span>
                </div>
                <div className="flex justify-between text-xs text-cream-500">
                  <span>Total (transferencia/MP)</span>
                  <span>{fmtMoney(g.totalTransferencia)}</span>
                </div>
                <textarea readOnly value={mensaje} rows={4} className="w-full px-3 py-2 rounded-lg border border-cream-200 text-xs text-cream-600 bg-cream-50" />
                <div className="flex gap-2">
                  <button onClick={() => copiar(idx, mensaje)} className="flex-1 px-3 py-2 rounded-lg border border-cream-200 text-sm hover:bg-cream-50">
                    {copiadoIdx === idx ? 'Copiado ✓' : 'Copiar mensaje'}
                  </button>
                  {g.phone && (
                    <button
                      onClick={() => window.open(`https://wa.me/${g.phone}?text=${encodeURIComponent(mensaje)}`, '_blank')}
                      className="flex-1 px-3 py-2 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white text-sm flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle size={14} /> Enviar WhatsApp
                    </button>
                  )}
                </div>
                {!g.phone && (
                  <p className="text-xs text-amber-600">Sin celular cargado — copiá el mensaje para enviarlo manualmente.</p>
                )}
                {g.alumnos.filter(a => !a.contactoNombre).map(a => (
                  <ContactoNombreInline
                    key={a.id}
                    label={`Falta el nombre de contacto de ${a.nombre}:`}
                    onSave={(nombre) => guardarContacto(a.id, nombre)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// PAYMENT MODAL (con métodos de pago + WhatsApp en 2 pasos)
// ============================================================
function PaymentModal({ data, update, selectedPeriodos, onClose, onConfirm }) {
  const [step, setStep] = useState('payment'); // 'payment' | 'whatsapp'
  const [waGroups, setWaGroups] = useState([]);
  const [waSinCelular, setWaSinCelular] = useState([]);

  // Por defecto el pago se registra con la fecha/hora actual, pero se puede
  // cambiar (ej: transferencias que llegaron antes y se cargan más tarde)
  const [editandoFechaPago, setEditandoFechaPago] = useState(false);
  const [fechaPagoManual, setFechaPagoManual] = useState(today());
  const [horaPagoManual, setHoraPagoManual] = useState(horaActual());

  // Calcular cuotas para cada selección
  const lineas = useMemo(() => selectedPeriodos.map(sp => {
    const alumno = data.alumnos.find(a => a.id === sp.alumnoId);
    const calc = calcularCuota(alumno, sp.periodoId, sp.anio, data);
    const periodo = PERIODOS.find(p => p.id === sp.periodoId);
    // Si es cobro de saldo, traer el estado actual de la cuota
    const estadoCuota = sp.esSaldo ? obtenerEstadoCuota(data.pagos, sp.alumnoId, sp.periodoId, sp.anio) : null;
    return { ...sp, alumno, calc, periodo, estadoCuota };
  }), [selectedPeriodos, data]);

  // Estado por línea: método (efectivo/transferencia) y modalidad (total/parcial) + monto parcial
  const [metodoPorLinea, setMetodoPorLinea] = useState({});
  const [modalidadPorLinea, setModalidadPorLinea] = useState({}); // 'total' | 'parcial'
  const [montoParcialPorLinea, setMontoParcialPorLinea] = useState({});
  const [montoExtraPorLinea, setMontoExtraPorLinea] = useState({}); // pago de más, queda a favor del próximo mes
  const [saldoModoPorLinea, setSaldoModoPorLinea] = useState({}); // para líneas esSaldo: 'completo' | 'parcial' (permite pagar el saldo en varias partes)

  const keyOf = (sp) => `${sp.alumnoId}-${sp.periodoId}-${sp.anio}`;

  const getMetodo = (l) => {
    const k = keyOf(l);
    return metodoPorLinea[k] || (l.calc?.soloTransferencia ? 'transferencia' : 'efectivo');
  };
  const setMetodo = (l, val) => setMetodoPorLinea({ ...metodoPorLinea, [keyOf(l)]: val });

  const getSaldoModo = (l) => saldoModoPorLinea[keyOf(l)] || 'completo';
  const setSaldoModo = (l, val) => setSaldoModoPorLinea({ ...saldoModoPorLinea, [keyOf(l)]: val });

  const getModalidad = (l) => {
    if (l.esSaldo) return getSaldoModo(l) === 'parcial' ? 'parcial' : 'saldo';
    return modalidadPorLinea[keyOf(l)] || 'total';
  };
  const setModalidad = (l, val) => setModalidadPorLinea({ ...modalidadPorLinea, [keyOf(l)]: val });

  // Precio total de la línea según método
  const getPrecioTotal = (l) => {
    if (l.esSaldo) return l.montoSaldo || 0;
    if (!l.calc || l.calc.error) return 0;
    return getMetodo(l) === 'efectivo' ? (l.calc.efectivo || 0) : (l.calc.transferencia || 0);
  };

  // Saldo a favor de cada alumno (de meses anteriores) que se va descontando
  // automáticamente de las cuotas "pago total", en el orden en que aparecen
  // las líneas. Si un alumno tiene varias líneas en este mismo cobro, el
  // crédito se va consumiendo entre ellas.
  const creditoAplicadoPorLinea = useMemo(() => {
    const pool = {};
    const result = {};
    lineas.forEach(l => {
      if (l.calc?.error || l.esSaldo || getModalidad(l) !== 'total') return;
      const alumnoId = l.alumnoId;
      if (!(alumnoId in pool)) pool[alumnoId] = Number(l.alumno?.saldoAFavor) || 0;
      const precioTotal = getPrecioTotal(l);
      const aplicado = Math.min(pool[alumnoId], precioTotal);
      pool[alumnoId] -= aplicado;
      result[keyOf(l)] = aplicado;
    });
    return result;
  }, [lineas, modalidadPorLinea, metodoPorLinea]);

  const getCreditoAplicado = (l) => creditoAplicadoPorLinea[keyOf(l)] || 0;
  const getMontoExtra = (l) => Number(montoExtraPorLinea[keyOf(l)]) || 0;
  const setMontoExtra = (l, val) => setMontoExtraPorLinea({ ...montoExtraPorLinea, [keyOf(l)]: val });

  // Monto a cobrar según modalidad (lo que efectivamente se recibe hoy: en
  // "total" se descuenta el saldo a favor disponible y se suma lo que el
  // alumno haya pagado de más, para dejarlo a favor del próximo mes)
  const getMontoCobrar = (l) => {
    if (l.esSaldo) {
      if (getSaldoModo(l) === 'parcial') return Number(montoParcialPorLinea[keyOf(l)]) || 0;
      return l.montoSaldo || 0;
    }
    const mod = getModalidad(l);
    if (mod === 'total') return Math.max(0, getPrecioTotal(l) - getCreditoAplicado(l) + getMontoExtra(l));
    // parcial
    const k = keyOf(l);
    return Number(montoParcialPorLinea[k]) || 0;
  };

  const setMontoParcial = (l, val) => {
    setMontoParcialPorLinea({ ...montoParcialPorLinea, [keyOf(l)]: val });
  };

  // Total agregado y detalle por alumno
  const totales = useMemo(() => {
    let total = 0;
    const detallePorAlumno = {};
    lineas.forEach(l => {
      if (l.calc?.error) return;
      const monto = getMontoCobrar(l);
      const precioTotal = getPrecioTotal(l);
      const modalidad = getModalidad(l);
      const metodo = l.esSaldo ? 'transferencia' : getMetodo(l);
      const creditoAplicado = modalidad === 'total' ? getCreditoAplicado(l) : 0;
      const extraAFavor = modalidad === 'total' ? getMontoExtra(l) : 0;
      total += monto || 0;
      if (!detallePorAlumno[l.alumnoId]) detallePorAlumno[l.alumnoId] = { alumno: l.alumno, items: [], total: 0 };
      detallePorAlumno[l.alumnoId].items.push({
        periodo: l.periodo,
        anio: l.anio,
        monto,
        precioTotal,
        metodo,
        modalidad, // 'total' | 'parcial' | 'saldo'
        esSaldo: !!l.esSaldo,
        // Valor que se acredita a la cuota en sí (para marcarla pagada): en
        // "total" es siempre el precio de lista, aunque una parte se haya
        // cubierto con saldo a favor en vez de plata nueva
        valorAplicado: modalidad === 'total' ? precioTotal : monto,
        creditoAplicado,
        extraAFavor,
        // Para mostrar saldo restante después del pago en mensajes:
        saldoRestante: Math.max(0, precioTotal - monto)
      });
      detallePorAlumno[l.alumnoId].total += monto;
    });
    return { total, detallePorAlumno };
  }, [lineas, metodoPorLinea, modalidadPorLinea, montoParcialPorLinea, montoExtraPorLinea, creditoAplicadoPorLinea]);

  // Distribución mixta
  const [distribuciones, setDistribuciones] = useState({ efectivo: 0, mp: 0, transferencia: 0 });
  const [usaMixto, setUsaMixto] = useState(false);

  // Cuando NO usa mixto, calcular distribuciones automáticamente
  useEffect(() => {
    if (!usaMixto) {
      let ef = 0, tr = 0;
      lineas.forEach(l => {
        if (l.calc?.error) return;
        const monto = getMontoCobrar(l);
        const m = l.esSaldo ? 'transferencia' : getMetodo(l);
        if (m === 'efectivo') ef += monto;
        else tr += monto;
      });
      setDistribuciones({ efectivo: ef, mp: 0, transferencia: tr });
    }
  }, [lineas, metodoPorLinea, modalidadPorLinea, montoParcialPorLinea, usaMixto]);

  // Cuando SÍ usa mixto y hay una única línea parcial: vincular el monto parcial a la suma del combinado
  useEffect(() => {
    if (!usaMixto) return;
    const lineasParciales = lineas.filter(l => !l.calc?.error && !l.esSaldo && getModalidad(l) === 'parcial');
    if (lineasParciales.length === 1) {
      const sum = (Number(distribuciones.efectivo) || 0) + (Number(distribuciones.mp) || 0) + (Number(distribuciones.transferencia) || 0);
      const k = keyOf(lineasParciales[0]);
      const current = Number(montoParcialPorLinea[k]) || 0;
      if (current !== sum) {
        setMontoParcialPorLinea(prev => ({ ...prev, [k]: sum }));
      }
    }
  }, [distribuciones, usaMixto, modalidadPorLinea, lineas]);

  const sumDistr = (Number(distribuciones.efectivo) || 0) + (Number(distribuciones.mp) || 0) + (Number(distribuciones.transferencia) || 0);
  const restante = totales.total - sumDistr;
  const distrOk = Math.abs(restante) < 1;

  // Validar que las parciales tengan monto > 0 y < total
  const hayParcialesInvalidas = lineas.some(l => {
    if (l.calc?.error) return false;
    if (l.esSaldo) {
      if (getSaldoModo(l) !== 'parcial') return false;
      const m = getMontoCobrar(l);
      return m <= 0 || m > (l.montoSaldo || 0);
    }
    if (getModalidad(l) !== 'parcial') return false;
    const m = getMontoCobrar(l);
    return m <= 0 || m > getPrecioTotal(l);
  });

  // ========= Mensajes WhatsApp =========
  const replaceVars = (template, vars) => {
    let out = template;
    Object.entries(vars).forEach(([k, v]) => {
      out = out.split(`{${k}}`).join(v);
    });
    return out;
  };

  // Arma el string del medio de pago para el mensaje
  const formatMediosStr = (items, usaMixtoLocal, distrLocal) => {
    if (usaMixtoLocal) {
      const partes = [];
      if (distrLocal.efectivo > 0) partes.push(`${fmtMoney(distrLocal.efectivo)} en efectivo`);
      if (distrLocal.mp > 0) partes.push(`${fmtMoney(distrLocal.mp)} por Mercado Pago`);
      if (distrLocal.transferencia > 0) partes.push(`${fmtMoney(distrLocal.transferencia)} por transferencia`);
      return partes.join(' + ');
    }
    const metodos = [...new Set(items.map(it => it.metodo))];
    if (metodos.length === 1) {
      return metodos[0] === 'efectivo' ? 'efectivo' : 'transferencia / Mercado Pago';
    }
    // Items con distintos métodos (poco común)
    const efSum = items.filter(it => it.metodo === 'efectivo').reduce((s, it) => s + it.monto, 0);
    const trSum = items.filter(it => it.metodo !== 'efectivo').reduce((s, it) => s + it.monto, 0);
    const partes = [];
    if (efSum > 0) partes.push(`${fmtMoney(efSum)} en efectivo`);
    if (trSum > 0) partes.push(`${fmtMoney(trSum)} en transferencia / MP`);
    return partes.join(' + ');
  };

  const generarMensajeIndividual = (alumno, items, usaMixtoLocal, distrLocal) => {
    const cfg = data.configuracion;
    const inst = cfg.nombreInstituto;
    const medio = formatMediosStr(items, usaMixtoLocal, distrLocal);
    const nombreContacto = alumno.contactoNombre || alumno.nombre;

    // Mensaje propio para la matrícula de Inscripción 2027 (no usa las
    // plantillas configurables de las cuotas mensuales): aclara el alumno
    // y si quedó completa o no, sin mencionar el medio de pago.
    if (items.length === 1 && items[0].periodo.id === 'INSC' && items[0].anio === ANIO_INSCRIPCION_NUEVA) {
      const it = items[0];
      if (it.modalidad === 'parcial') {
        return `Hola ${nombreContacto}! Te confirmamos la inscripción ${ANIO_INSCRIPCION_NUEVA} a nombre de ${fullName(alumno)} en ${inst}. Se abonó ${fmtMoney(it.monto)}, quedando un saldo pendiente de ${fmtMoney(it.saldoRestante)} para completarla (este saldo puede modificarse en caso de actualizarse el valor de la matrícula en febrero). ¡Muchas gracias!`;
      }
      if (it.modalidad === 'saldo') {
        return `Hola ${nombreContacto}! Te confirmamos la inscripción ${ANIO_INSCRIPCION_NUEVA} a nombre de ${fullName(alumno)} en ${inst}. Se terminó de abonar el saldo pendiente con el pago de ${fmtMoney(it.monto)}, quedando la inscripción completa. ¡Muchas gracias!`;
      }
      return `Hola ${nombreContacto}! Te confirmamos la inscripción ${ANIO_INSCRIPCION_NUEVA} a nombre de ${fullName(alumno)} en ${inst}, abonada en su totalidad: ${fmtMoney(it.monto)}. ¡Muchas gracias!`;
    }

    // Mensaje propio para el derecho de examen (no usa las plantillas
    // configurables de las cuotas mensuales): es un derecho, no una cuota,
    // así que "la cuota de examen" no corresponde.
    if (items.length === 1 && items[0].periodo.id === 'EXAM') {
      const it = items[0];
      if (it.modalidad === 'parcial') {
        return `Hola ${nombreContacto}! Recibimos un pago parcial de ${fmtMoney(it.monto)} para el derecho de examen de ${fullName(alumno)} en ${inst}. Saldo pendiente: ${fmtMoney(it.saldoRestante)}. ¡Gracias!`;
      }
      if (it.modalidad === 'saldo') {
        return `Hola ${nombreContacto}! Confirmamos el pago del saldo pendiente del derecho de examen de ${fullName(alumno)} en ${inst} (${fmtMoney(it.monto)}). ¡Derecho de examen saldado! Gracias.`;
      }
      return `Hola ${nombreContacto}! Confirmamos el pago del derecho de examen de ${fullName(alumno)} en ${inst} por ${fmtMoney(it.monto)}. ¡Muchas gracias!`;
    }

    const totalesItems = items.filter(it => it.modalidad === 'total');
    const parciales = items.filter(it => it.modalidad === 'parcial');
    const saldos = items.filter(it => it.modalidad === 'saldo');

    // Si se cobra más de una cuota junta (mezclando total/parcial/saldo), un
    // solo mensaje prolijo con un renglón por cuota, en vez de pegar varias
    // plantillas una atrás de otra (quedaba repetido y con saludos distintos).
    if (items.length > 1) {
      const renglones = [];
      totalesItems.forEach(it => {
        let linea = `*${it.periodo.full}*: ${fmtMoney(it.monto)}`;
        if (it.creditoAplicado > 0) linea += ` — se descontaron ${fmtMoney(it.creditoAplicado)} de saldo a favor`;
        if (it.extraAFavor > 0) linea += ` — quedan ${fmtMoney(it.extraAFavor)} a favor`;
        renglones.push(linea);
      });
      parciales.forEach(it => {
        renglones.push(`*${it.periodo.full}*: ${fmtMoney(it.monto)} — saldo pendiente ${fmtMoney(it.saldoRestante)}`);
      });
      saldos.forEach(it => {
        renglones.push(`*${it.periodo.full}*: ${fmtMoney(it.monto)} — saldo saldado ✓`);
      });
      const totalCobrado = items.reduce((s, it) => s + it.monto, 0);
      return `Hola, ${nombreContacto}! Te confirmamos los siguientes pagos en ${inst}:\n${renglones.join('\n')}\nTotal: ${fmtMoney(totalCobrado)}\n¡Muchas gracias!`;
    }

    const partes = [];

    if (totalesItems.length > 0) {
      const periodos = totalesItems.map(it => mesTexto(it.periodo)).join(', ');
      const totalMonto = totalesItems.reduce((s, it) => s + it.monto, 0);
      let mensaje = replaceVars(cfg.plantillaWhatsApp, {
        nombre: nombreContacto,
        periodos,
        instituto: inst,
        total: fmtMoney(totalMonto),
        medio
      });
      const creditoUsado = totalesItems.reduce((s, it) => s + (it.creditoAplicado || 0), 0);
      const extraDejado = totalesItems.reduce((s, it) => s + (it.extraAFavor || 0), 0);
      const precioCuota = totalesItems.reduce((s, it) => s + (it.precioTotal || 0), 0);
      if (creditoUsado > 0) mensaje += ` (cuota ${fmtMoney(precioCuota)}, se descontaron ${fmtMoney(creditoUsado)} de saldo a favor)`;
      if (extraDejado > 0) mensaje += ` (cuota ${fmtMoney(precioCuota)} + ${fmtMoney(extraDejado)} que quedan a favor para el próximo mes)`;
      partes.push(mensaje);
    }

    parciales.forEach(it => {
      partes.push(replaceVars(cfg.plantillaWhatsAppParcial || 'Hola {nombre}! Recibimos un pago parcial de {monto} ({medio}) para la cuota de {periodo} en {instituto}. Saldo pendiente: {saldo}. ¡Gracias!', {
        nombre: nombreContacto,
        monto: fmtMoney(it.monto),
        periodo: mesTexto(it.periodo),
        instituto: inst,
        saldo: fmtMoney(it.saldoRestante),
        medio
      }));
    });

    saldos.forEach(it => {
      partes.push(replaceVars(cfg.plantillaWhatsAppSaldo || 'Hola {nombre}! Confirmamos el pago del saldo pendiente de {periodo} ({monto} en {medio}) en {instituto}. ¡Cuota saldada!', {
        nombre: nombreContacto,
        monto: fmtMoney(it.monto),
        periodo: mesTexto(it.periodo),
        instituto: inst,
        medio
      }));
    });

    return partes.join('\n\n');
  };

  const generarMensajeAgrupado = (alumnos, items, total, usaMixtoLocal, distrLocal) => {
    const detalle = alumnos.map(a => {
      const itemsAlumno = items.filter(it => it.alumnoNombre === a.nombre);
      return itemsAlumno.map(it => {
        if (it.modalidad === 'parcial') return `• ${a.nombre}: pago parcial de ${mesTexto(it.periodo)} (${fmtMoney(it.monto)}, saldo pendiente: ${fmtMoney(it.saldoRestante)})`;
        if (it.modalidad === 'saldo') return `• ${a.nombre}: saldo de ${mesTexto(it.periodo)} (${fmtMoney(it.monto)}) — cuota saldada ✓`;
        if (it.creditoAplicado > 0) return `• ${a.nombre}: ${mesTexto(it.periodo)} (cuota ${fmtMoney(it.precioTotal)}, se descontaron ${fmtMoney(it.creditoAplicado)} de saldo a favor — abonó ${fmtMoney(it.monto)})`;
        if (it.extraAFavor > 0) return `• ${a.nombre}: ${mesTexto(it.periodo)} (cuota ${fmtMoney(it.precioTotal)}, abonó ${fmtMoney(it.monto)} — quedan ${fmtMoney(it.extraAFavor)} a favor)`;
        return `• ${a.nombre}: ${mesTexto(it.periodo)} (${fmtMoney(it.monto)})`;
      }).join('\n');
    }).join('\n');
    const medio = formatMediosStr(items, usaMixtoLocal, distrLocal);
    return `Hola! Confirmamos los siguientes pagos en ${data.configuracion.nombreInstituto}:\n\n${detalle}\n\nTotal: ${fmtMoney(total)} · Abonado con: ${medio}\n¡Muchas gracias!`;
  };

  const handleConfirm = () => {
    onConfirm({
      fechaPago: editandoFechaPago ? fechaPagoManual : null,
      horaPago: editandoFechaPago ? horaPagoManual : null,
      perAlumno: Object.fromEntries(
        Object.entries(totales.detallePorAlumno).map(([id, d]) => [
          id,
          Object.fromEntries(d.items.map(it => [it.periodo.id, {
            monto: it.valorAplicado,
            metodo: it.metodo,
            precioFijado: it.esSaldo ? null : it.precioTotal, // null = no sobrescribir, mantener el existente
            creditoAplicado: it.creditoAplicado || 0,
            extraAFavor: it.extraAFavor || 0,
            // Plata físicamente recibida en efectivo por esta línea (para la Caja).
            // Si se usó "pago mixto" (efectivo + transferencia/MP repartido en el
            // mismo cobro), se reparte proporcionalmente según el monto de cada
            // línea; si no, es exacto según el método de esa línea.
            montoEfectivo: usaMixto && totales.total > 0
              ? Math.round(it.monto * (Number(distribuciones.efectivo) || 0) / totales.total)
              : (it.metodo === 'efectivo' ? it.monto : 0)
          }]))
        ])
      )
    });

    // Calcular grupos de WhatsApp. Los alumnos sin celular van aparte, para
    // poder cargarlo ahí mismo en vez de perder la posibilidad de avisarles.
    const grupos = {};
    const faltaCelular = [];
    Object.values(totales.detallePorAlumno).forEach(({ alumno, items, total }) => {
      const tel = formatPhoneForWA(alumno.celular);
      if (!tel) { faltaCelular.push({ alumno, items, total }); return; }
      if (!grupos[tel]) grupos[tel] = { phone: tel, rawPhone: alumno.celular, alumnos: [], items: [], total: 0 };
      grupos[tel].alumnos.push(alumno);
      grupos[tel].items.push(...items.map(it => ({ ...it, alumnoNombre: alumno.nombre })));
      grupos[tel].total += total;
    });

    const gruposArr = Object.values(grupos).map(g => ({
      ...g,
      sent: false,
      mensaje: g.alumnos.length > 1
        ? generarMensajeAgrupado(g.alumnos, g.items, g.total, usaMixto, distribuciones)
        : generarMensajeIndividual(g.alumnos[0], g.items, usaMixto, distribuciones)
    }));

    setWaGroups(gruposArr);
    setWaSinCelular(faltaCelular);
    setStep('whatsapp');
  };

  // Guarda el nombre de contacto de un alumno y regenera el mensaje de su grupo
  const guardarContactoYRegenerar = (idx, alumnoId, nombreContacto) => {
    update({ alumnos: data.alumnos.map(a => a.id === alumnoId ? { ...a, contactoNombre: nombreContacto } : a) });
    setWaGroups(prev => prev.map((g, i) => {
      if (i !== idx) return g;
      const alumnosPatched = g.alumnos.map(a => a.id === alumnoId ? { ...a, contactoNombre: nombreContacto } : a);
      const mensaje = alumnosPatched.length > 1
        ? generarMensajeAgrupado(alumnosPatched, g.items, g.total, usaMixto, distribuciones)
        : generarMensajeIndividual(alumnosPatched[0], g.items, usaMixto, distribuciones);
      return { ...g, alumnos: alumnosPatched, mensaje };
    }));
  };

  // Completa el celular (y opcionalmente el nombre de contacto) de un alumno
  // que no tenía celular cargado, y arma su grupo de WhatsApp al instante.
  const completarCelularYAgregar = (alumnoId, celular, contactoNombre) => {
    const entry = waSinCelular.find(s => s.alumno.id === alumnoId);
    if (!entry) return;
    const alumnoPatched = { ...entry.alumno, celular, contactoNombre: contactoNombre || entry.alumno.contactoNombre };
    update({ alumnos: data.alumnos.map(a => a.id === alumnoId ? alumnoPatched : a) });
    const tel = formatPhoneForWA(celular);
    const mensaje = generarMensajeIndividual(alumnoPatched, entry.items, usaMixto, distribuciones);
    setWaGroups(prev => [...prev, {
      phone: tel, rawPhone: celular, alumnos: [alumnoPatched], items: entry.items, total: entry.total, sent: false, mensaje
    }]);
    setWaSinCelular(prev => prev.filter(s => s.alumno.id !== alumnoId));
  };

  const sendWA = (idx) => {
    const g = waGroups[idx];
    const url = `https://wa.me/${g.phone}?text=${encodeURIComponent(g.mensaje)}`;
    window.open(url, '_blank');
    setWaGroups(waGroups.map((wg, i) => i === idx ? { ...wg, sent: true } : wg));
  };

  // ===== Render: paso WhatsApp =====
  if (step === 'whatsapp') {
    const allSent = waGroups.every(g => g.sent);
    return (
      <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-2xl max-w-2xl w-full my-8 max-h-[90vh] overflow-y-auto">
          <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-lg">✓ Pago registrado</h2>
              <p className="text-xs text-cream-500 mt-0.5">Enviá la confirmación por WhatsApp</p>
            </div>
            <button onClick={onClose} className="text-cream-400 hover:text-cream-700 p-1">
              <X size={20} />
            </button>
          </div>

          <div className="p-6 space-y-3">
            {waGroups.length === 0 && waSinCelular.length === 0 ? (
              <div className="text-center text-cream-500 py-8">
                <AlertCircle size={28} className="mx-auto mb-2 text-cream-400" />
                Ninguno de los alumnos tiene celular cargado. No se puede enviar WhatsApp.
              </div>
            ) : (
              <>
                {waGroups.length > 0 && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-800">
                    Hacé click en cada botón para enviar el WhatsApp. Se abre una pestaña nueva por mensaje (los hermanos con mismo celular reciben un solo mensaje agrupado).
                  </div>
                )}
                {waSinCelular.map(s => (
                  <CompletarCelularCard
                    key={s.alumno.id}
                    alumno={s.alumno}
                    total={s.total}
                    onGuardar={(celular, contacto) => completarCelularYAgregar(s.alumno.id, celular, contacto)}
                  />
                ))}
                {waGroups.map((g, idx) => (
                  <div key={idx} className={`border rounded-xl p-4 ${g.sent ? 'border-emerald-300 bg-emerald-50/40' : 'border-cream-200'}`}>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm">
                          {g.alumnos.map(a => a.nombre).join(' + ')}
                        </div>
                        <div className="text-xs text-cream-500">{g.rawPhone} · Total: {fmtMoney(g.total)}</div>
                      </div>
                      <button
                        onClick={() => sendWA(idx)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 whitespace-nowrap ${
                          g.sent ? 'bg-emerald-100 text-emerald-700' : 'bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white'
                        }`}
                      >
                        <MessageCircle size={14} />
                        {g.sent ? 'Enviar otra vez' : 'Enviar WhatsApp'}
                      </button>
                    </div>
                    <details className="mt-2">
                      <summary className="text-xs text-cream-500 cursor-pointer hover:text-cream-800">Ver mensaje</summary>
                      <pre className="mt-2 text-xs bg-cream-50 rounded p-2 whitespace-pre-wrap font-sans text-cream-700">{g.mensaje}</pre>
                    </details>
                    {g.alumnos.filter(a => !a.contactoNombre).map(a => (
                      <ContactoNombreInline
                        key={a.id}
                        label={`Falta el nombre de contacto de ${a.nombre}:`}
                        onSave={(nombre) => guardarContactoYRegenerar(idx, a.id, nombre)}
                      />
                    ))}
                  </div>
                ))}
              </>
            )}

            <div className="pt-2">
              <button
                onClick={onClose}
                className={`w-full px-4 py-3 rounded-xl font-medium ${
                  allSent || waGroups.length === 0
                    ? 'bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white'
                    : 'border border-cream-200 text-cream-700 hover:bg-cream-50'
                }`}
              >
                {allSent || waGroups.length === 0 ? 'Listo' : 'Cerrar sin enviar todos'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===== Render: paso Payment =====
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-2xl w-full my-8 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold text-lg">Confirmar cobro</h2>
          <button onClick={onClose} className="text-cream-400 hover:text-cream-700 p-1">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Fecha y hora del pago (por defecto, ahora mismo) */}
          <div>
            {editandoFechaPago ? (
              <div className="bg-cream-50 border border-cream-200 rounded-lg p-3 flex items-end gap-2 flex-wrap">
                <div>
                  <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Fecha en que se abonó</label>
                  <input
                    type="date"
                    value={fechaPagoManual}
                    onChange={e => setFechaPagoManual(e.target.value)}
                    className="mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Hora</label>
                  <input
                    type="time"
                    value={horaPagoManual}
                    onChange={e => setHoraPagoManual(e.target.value)}
                    className="mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
                  />
                </div>
                <button
                  onClick={() => setEditandoFechaPago(false)}
                  className="text-xs text-cream-500 hover:text-red-600 px-2 py-2"
                >
                  Usar el momento actual
                </button>
              </div>
            ) : (
              <button
                onClick={() => setEditandoFechaPago(true)}
                className="text-xs text-cream-500 hover:text-emerald-700 underline"
              >
                ¿Se abonó en otro momento? Cambiar fecha y hora
              </button>
            )}
          </div>

          {/* Líneas de pago */}
          <div className="space-y-3">
            {lineas.map(l => {
              const k = keyOf(l);
              if (l.calc?.error) {
                return (
                  <div key={k} className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-800 flex gap-2">
                    <AlertCircle size={16} className="shrink-0 mt-0.5" />
                    <div>
                      <div className="font-medium">{fullName(l.alumno)} – {l.periodo.full}</div>
                      <div className="text-xs">{l.calc.error}</div>
                    </div>
                  </div>
                );
              }

              // ===== Caso especial: COBRO DE SALDO =====
              if (l.esSaldo) {
                const saldoModo = getSaldoModo(l);
                const montoParcialSaldo = Number(montoParcialPorLinea[k]) || 0;
                const saldoDespuesDeParcial = Math.max(0, (l.montoSaldo || 0) - montoParcialSaldo);
                return (
                  <div key={k} className="border border-emerald-300 bg-emerald-50/40 rounded-xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <div className="font-medium text-sm flex items-center gap-2">
                          {fullName(l.alumno)}
                          <span className="text-[10px] font-bold px-1.5 py-0.5 bg-brand-600 text-white rounded">SALDO</span>
                        </div>
                        <div className="text-xs text-cream-500">{l.periodo.full} · Saldo pendiente</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-cream-500">A cobrar</div>
                        <div className="font-semibold text-emerald-700">{fmtMoney(saldoModo === 'parcial' ? montoParcialSaldo : l.montoSaldo)}</div>
                      </div>
                    </div>
                    {l.estadoCuota && (
                      <div className="mt-2 pt-2 border-t border-emerald-200/60 text-xs text-cream-600 flex justify-between">
                        <span>Total cuota: {fmtMoney(l.estadoCuota.precioFijado)}</span>
                        <span>Ya cobrado: {fmtMoney(l.estadoCuota.cobrado)}</span>
                      </div>
                    )}

                    <div className="mt-3 pt-3 border-t border-emerald-200/60">
                      <div className="flex gap-2">
                        <button
                          onClick={() => setSaldoModo(l, 'completo')}
                          className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                            saldoModo !== 'parcial' ? 'bg-brand-600 text-white border-brand-600' : 'border-cream-200 text-cream-600 hover:bg-cream-50'
                          }`}
                        >
                          Pagar todo el saldo
                        </button>
                        <button
                          onClick={() => setSaldoModo(l, 'parcial')}
                          className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                            saldoModo === 'parcial' ? 'bg-amber-500 text-white border-amber-500' : 'border-cream-200 text-cream-600 hover:bg-cream-50'
                          }`}
                        >
                          Pagar una parte
                        </button>
                      </div>

                      {saldoModo === 'parcial' && (
                        <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                          <div>
                            <label className="text-xs text-amber-800 font-medium">Monto que paga ahora</label>
                            <input
                              type="number"
                              value={montoParcialPorLinea[k] || ''}
                              placeholder={`Máx ${fmtMoney(l.montoSaldo)}`}
                              onChange={e => setMontoParcial(l, e.target.value)}
                              className="w-full mt-1 px-3 py-2 rounded-lg border bg-white border-amber-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-200"
                            />
                          </div>
                          {montoParcialSaldo > 0 && (
                            <div className="text-xs text-amber-900 flex justify-between pt-1 border-t border-amber-200">
                              <span>Saldo restante quedará en:</span>
                              <strong>{fmtMoney(saldoDespuesDeParcial)}</strong>
                            </div>
                          )}
                          {montoParcialSaldo > (l.montoSaldo || 0) && (
                            <div className="text-xs text-red-700">El monto no puede superar el saldo ({fmtMoney(l.montoSaldo)})</div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              // ===== Caso normal =====
              const metodo = getMetodo(l);
              const modalidad = getModalidad(l);
              const precioTotal = getPrecioTotal(l);
              const montoParcial = Number(montoParcialPorLinea[k]) || 0;
              const saldoSiParcial = Math.max(0, precioTotal - montoParcial);

              return (
                <div key={k} className="border border-cream-200 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <div className="font-medium text-sm">{fullName(l.alumno)}</div>
                      <div className="text-xs text-cream-500">{l.periodo.full}{l.calc.etapa ? ` · ${l.calc.etapa}` : ''}</div>
                    </div>
                    <div className="text-xs text-cream-400">
                      {l.calc.recargoPct > 0 && <span>+{l.calc.recargoPct}% recargo · </span>}
                      {l.calc.descuentoHermano > 0 && <span>-{l.calc.descuentoHermano}% hermano · </span>}
                      {l.calc.promo > 0 && <span>-{fmtMoney(l.calc.promo)} promo · </span>}
                    </div>
                  </div>

                  {/* Selector método */}
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <button
                      onClick={() => setMetodo(l, 'efectivo')}
                      disabled={l.calc.soloTransferencia}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        l.calc.soloTransferencia ? 'opacity-40 cursor-not-allowed border-cream-200' :
                        metodo === 'efectivo' ? 'border-emerald-500 bg-emerald-50' : 'border-cream-200 hover:border-cream-300'
                      }`}
                    >
                      <div className="text-xs text-cream-500">Efectivo</div>
                      <div className="font-semibold">{l.calc.soloTransferencia ? '—' : fmtMoney(l.calc.efectivo)}</div>
                    </button>
                    <button
                      onClick={() => setMetodo(l, 'transferencia')}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        metodo === 'transferencia' ? 'border-emerald-500 bg-emerald-50' : 'border-cream-200 hover:border-cream-300'
                      }`}
                    >
                      <div className="text-xs text-cream-500">Transferencia / MP</div>
                      <div className="font-semibold">{fmtMoney(l.calc.transferencia)}</div>
                    </button>
                  </div>

                  {/* Toggle Sin recargo */}
                  {(l.calc.recargoPct > 0 || (l.alumno.sinRecargo || []).includes(`${l.periodoId}-${l.anio}`)) && (
                    <div className="mt-3 pt-3 border-t border-cream-100">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={(l.alumno.sinRecargo || []).includes(`${l.periodoId}-${l.anio}`)}
                          onChange={e => {
                            const key = `${l.periodoId}-${l.anio}`;
                            const current = l.alumno.sinRecargo || [];
                            const newArr = e.target.checked ? [...current, key] : current.filter(k => k !== key);
                            update({ alumnos: data.alumnos.map(a => a.id === l.alumnoId ? { ...a, sinRecargo: newArr } : a) });
                          }}
                          className="rounded accent-emerald-700"
                        />
                        <span className="text-sm text-cream-700">Sin recargo para esta cuota</span>
                        <span className="text-xs text-cream-400">(avisó que paga tarde)</span>
                      </label>
                    </div>
                  )}

                  {/* Toggle Total / Parcial */}
                  <div className="mt-3 pt-3 border-t border-cream-100">
                    <div className="flex gap-2">
                      <button
                        onClick={() => setModalidad(l, 'total')}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                          modalidad === 'total' ? 'bg-brand-600 text-white border-brand-600' : 'border-cream-200 text-cream-600 hover:bg-cream-50'
                        }`}
                      >
                        Pago total
                      </button>
                      <button
                        onClick={() => setModalidad(l, 'parcial')}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                          modalidad === 'parcial' ? 'bg-amber-500 text-white border-amber-500' : 'border-cream-200 text-cream-600 hover:bg-cream-50'
                        }`}
                      >
                        Pago parcial
                      </button>
                    </div>

                    {modalidad === 'parcial' && (() => {
                      // Detectar si el monto parcial está siendo controlado por el combinado
                      const lineasParciales = lineas.filter(x => !x.calc?.error && !x.esSaldo && getModalidad(x) === 'parcial');
                      const vinculadoACombinado = usaMixto && lineasParciales.length === 1;
                      return (
                        <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                          <div>
                            <label className="text-xs text-amber-800 font-medium flex items-center gap-1.5">
                              Monto que paga ahora
                              {vinculadoACombinado && (
                                <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-normal">
                                  ↓ vinculado al pago combinado
                                </span>
                              )}
                            </label>
                            <input
                              type="number"
                              value={montoParcialPorLinea[k] || ''}
                              placeholder={vinculadoACombinado ? 'Se calcula con el pago combinado' : `Máx ${fmtMoney(precioTotal)}`}
                              onChange={e => setMontoParcial(l, e.target.value)}
                              readOnly={vinculadoACombinado}
                              className={`w-full mt-1 px-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-amber-200 ${
                                vinculadoACombinado ? 'bg-cream-100 border-cream-200 cursor-not-allowed text-cream-700' : 'bg-white border-amber-300'
                              }`}
                            />
                          </div>
                          {montoParcial > 0 && (
                            <div className="text-xs text-amber-900 flex justify-between pt-1 border-t border-amber-200">
                              <span>Saldo restante quedará en:</span>
                              <strong>{fmtMoney(saldoSiParcial)}</strong>
                            </div>
                          )}
                          {montoParcial > precioTotal && (
                            <div className="text-xs text-red-700">El monto no puede superar el total ({fmtMoney(precioTotal)})</div>
                          )}
                        </div>
                      );
                    })()}

                    {modalidad === 'total' && (() => {
                      const creditoAplicado = getCreditoAplicado(l);
                      const extra = getMontoExtra(l);
                      const mostrandoExtra = extra > 0 || (montoExtraPorLinea[k] !== undefined);
                      return (
                        <div className="mt-3 space-y-2">
                          {creditoAplicado > 0 && (
                            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-800 flex justify-between">
                              <span>Tiene {fmtMoney(l.alumno.saldoAFavor || 0)} a favor · se descuentan {fmtMoney(creditoAplicado)}</span>
                              <strong>Cobra hoy: {fmtMoney(Math.max(0, precioTotal - creditoAplicado + extra))}</strong>
                            </div>
                          )}
                          {mostrandoExtra ? (
                            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                              <label className="text-xs text-amber-800 font-medium">Pagó de más (queda a favor del próximo mes)</label>
                              <input
                                type="number"
                                value={montoExtraPorLinea[k] || ''}
                                placeholder="$"
                                onChange={e => setMontoExtra(l, e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-200"
                              />
                            </div>
                          ) : (
                            <button
                              onClick={() => setMontoExtra(l, '')}
                              className="text-xs text-cream-500 hover:text-emerald-700 underline"
                            >
                              ¿Pagó de más? Dejar un adicional a favor del próximo mes
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Total */}
          <div className="border-t border-cream-200 pt-4">
            <div className="flex items-center justify-between text-lg">
              <span className="font-medium">Total a cobrar</span>
              <span className="font-bold text-emerald-700">{fmtMoney(totales.total)}</span>
            </div>
          </div>

          {/* Distribución mixta */}
          {(() => {
            const lineasParciales = lineas.filter(l => !l.calc?.error && !l.esSaldo && getModalidad(l) === 'parcial');
            const vinculadoAParcial = usaMixto && lineasParciales.length === 1;
            return (
              <div className={`rounded-xl p-4 transition-colors ${usaMixto ? 'bg-emerald-50/40 border border-emerald-200' : 'bg-cream-50'}`}>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={usaMixto} onChange={e => setUsaMixto(e.target.checked)} className="rounded" />
                  <span className="text-sm font-medium">Pago combinado (efectivo + MP + transferencia)</span>
                </label>
                {usaMixto && (
                  <>
                    {vinculadoAParcial && (
                      <div className="mt-2 text-xs text-emerald-800 bg-emerald-100/60 border border-emerald-200 rounded px-2.5 py-1.5">
                        💡 La suma de estos campos será el <strong>monto parcial</strong> que se cobra ahora.
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2 mt-3">
                      {[
                        { k: 'efectivo', label: 'Efectivo' },
                        { k: 'mp', label: 'Mercado Pago' },
                        { k: 'transferencia', label: 'Transferencia' }
                      ].map(({ k, label }) => (
                        <div key={k}>
                          <label className="text-xs text-cream-500">{label}</label>
                          <input
                            type="number"
                            value={distribuciones[k] || ''}
                            placeholder="0"
                            onChange={e => setDistribuciones({ ...distribuciones, [k]: Number(e.target.value) || 0 })}
                            className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 pt-3 border-t border-cream-200 flex items-center justify-between text-sm">
                      <span className="text-cream-600">Cobrado: <strong className="text-cream-900">{fmtMoney(sumDistr)}</strong> de {fmtMoney(totales.total)}</span>
                      {distrOk ? (
                        <span className="text-emerald-700 font-semibold flex items-center gap-1">
                          <Check size={16} /> Completo
                        </span>
                      ) : restante > 0 ? (
                        <span className="text-amber-700 font-semibold">Falta: {fmtMoney(restante)}</span>
                      ) : (
                        <span className="text-red-600 font-semibold">Excede: {fmtMoney(-restante)}</span>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          {/* Botones */}
          <div className="flex gap-2">
            <button onClick={onClose} className="flex-1 px-4 py-3 rounded-xl border border-cream-200 text-cream-700 hover:bg-cream-50 font-medium">
              Cancelar
            </button>
            <button
              onClick={handleConfirm}
              disabled={(usaMixto && !distrOk) || totales.total === 0 || hayParcialesInvalidas}
              className="flex-1 px-4 py-3 rounded-xl bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Check size={18} />
              Cobrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// ALUMNOS TAB
// ============================================================
function AlumnosTab({ data, update, guardarPagosNuevos, borrarPagoDelServidor, guardarComprobantePendienteNuevo }) {
  const [subTab, setSubTab] = useState('lista'); // 'lista' | 'grupos' | 'inactivos'
  const [editing, setEditing] = useState(null);
  const [completando, setCompletando] = useState(null);
  const [viendoCuotasId, setViendoCuotasId] = useState(null);
  const viendoCuotas = data.alumnos.find(a => a.id === viendoCuotasId) || null;
  const [dandoAltaId, setDandoAltaId] = useState(null);
  const dandoAlta = data.alumnos.find(a => a.id === dandoAltaId) || null;
  const [query, setQuery] = useState('');
  const [filtroCurso, setFiltroCurso] = useState('todos');
  const [mostrarInactivos, setMostrarInactivos] = useState(false);
  const [soloIncompletos, setSoloIncompletos] = useState(false);
  const [soloConDeuda2026, setSoloConDeuda2026] = useState(false);

  const incompletos = useMemo(() => data.alumnos.filter(a => a.activo && datosFaltantes(a).length > 0), [data.alumnos]);

  // Deuda de cuotas 2026 por alumno, calculada una sola vez para toda la
  // lista (se recalcula sola cada vez que cambian los pagos, cobrar una
  // cuota la descuenta automáticamente del total).
  const deudaPorAlumno = useMemo(() => {
    const m = {};
    data.alumnos.forEach(a => {
      if (!a.activo || !a.cursoId) return;
      const curso = data.cursos.find(c => c.id === a.cursoId);
      m[a.id] = calcularDeudaMensual(a, ANIO_DEUDA_ACTUAL, curso, data);
    });
    return m;
  }, [data.alumnos, data.cursos, data.pagos, data.configuracion, data.promociones]);
  const conDeuda2026 = useMemo(
    () => data.alumnos.filter(a => deudaPorAlumno[a.id]?.total > 0),
    [data.alumnos, deudaPorAlumno]
  );
  const inactivos = useMemo(() =>
    data.alumnos.filter(a => !a.activo).sort((a, b) => (a.apellido + a.nombre).localeCompare(b.apellido + b.nombre)),
    [data.alumnos]
  );

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return data.alumnos.filter(a => {
      if (!mostrarInactivos && !a.activo) return false;
      if (soloIncompletos && incompletos.length > 0 && datosFaltantes(a).length === 0) return false;
      if (soloConDeuda2026 && conDeuda2026.length > 0 && !(deudaPorAlumno[a.id]?.total > 0)) return false;
      if (filtroCurso === 'sin-curso' && a.cursoId) return false;
      if (filtroCurso !== 'todos' && filtroCurso !== 'sin-curso' && a.cursoId !== filtroCurso) return false;
      if (q && !(a.nombre + ' ' + a.apellido + ' ' + a.dni).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.alumnos, query, filtroCurso, mostrarInactivos, soloIncompletos, soloConDeuda2026, conDeuda2026, deudaPorAlumno]);

  const conteoPorCurso = useMemo(() => {
    const c = {};
    data.alumnos.filter(a => a.activo).forEach(a => {
      const k = a.cursoId || 'sin-curso';
      c[k] = (c[k] || 0) + 1;
    });
    return c;
  }, [data.alumnos]);

  const saveAlumno = (alumno) => {
    if (alumno.id) {
      update({ alumnos: data.alumnos.map(a => a.id === alumno.id ? alumno : a) });
    } else {
      // Fecha y hora en que se cargó el alumno en el sistema (distinto de
      // "fecha de alta", que es un dato de negocio editable manualmente)
      update({ alumnos: [...data.alumnos, { ...alumno, id: uid(), creadoEn: today(), creadoHora: horaActual() }] });
    }
    setEditing(null);
  };

  const deleteAlumno = (id) => {
    if (confirm('¿Eliminar alumno? Sus pagos quedarán en el historial pero no podrás emitir nuevos cobros.')) {
      update({ alumnos: data.alumnos.map(a => a.id === id ? { ...a, activo: false } : a) });
    }
  };

  const darDeAlta = (id, fechaAlta) => {
    update({ alumnos: data.alumnos.map(a => a.id === id ? { ...a, activo: true, fechaAlta } : a) });
    setDandoAltaId(null);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        {/* Sub-tabs */}
        <div className="flex gap-1 border-b border-cream-200 -mx-6 px-6 -mt-6 pt-4 mb-0">
          {[
            { id: 'lista', label: 'Alumnos' },
            { id: 'grupos', label: `Grupos familiares${data.gruposFamiliares.length > 0 ? ' · ' + data.gruposFamiliares.length : ''}` },
            { id: 'inactivos', label: `Inactivos${inactivos.length > 0 ? ' · ' + inactivos.length : ''}` }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-all ${
                subTab === t.id ? 'border-brand-600 text-brand-600' : 'border-transparent text-cream-500 hover:text-cream-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'lista' && (
          <>
            <div className="flex items-center gap-3 pt-2">
              <div className="relative flex-1">
                <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-cream-400" />
                <input
                  type="text"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Buscar alumno..."
                  className="w-full pl-11 pr-4 py-3 rounded-xl border border-cream-200 bg-white"
                />
              </div>
              <motion.button
                onClick={() => setEditing('new')}
                whileHover={{ scale: 1.03, y: -2 }}
                whileTap={{ scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-3 rounded-xl font-medium flex items-center gap-2 whitespace-nowrap"
              >
                <Plus size={18} /> Nuevo alumno
              </motion.button>
            </div>
            <div className="flex flex-wrap gap-3 items-center">
              <div className="flex items-center gap-2">
                <label className="text-xs uppercase tracking-wider text-cream-500 font-medium">Curso:</label>
                <select
                  value={filtroCurso}
                  onChange={e => setFiltroCurso(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                >
                  <option value="todos">Todos · {data.alumnos.filter(a => a.activo).length}</option>
                  {data.cursos.filter(c => c.activo).map(curso => (
                    <option key={curso.id} value={curso.id}>
                      {curso.nombre} · {conteoPorCurso[curso.id] || 0}
                    </option>
                  ))}
                  {conteoPorCurso['sin-curso'] > 0 && (
                    <option value="sin-curso">Sin curso · {conteoPorCurso['sin-curso']}</option>
                  )}
                </select>
              </div>
              {incompletos.length > 0 && (
                <FilterChip active={soloIncompletos} onClick={() => setSoloIncompletos(!soloIncompletos)}>
                  <span className="flex items-center gap-1.5"><AlertCircle size={12} /> Faltan datos · {incompletos.length}</span>
                </FilterChip>
              )}
              {conDeuda2026.length > 0 && (
                <FilterChip active={soloConDeuda2026} onClick={() => setSoloConDeuda2026(!soloConDeuda2026)}>
                  <span className="flex items-center gap-1.5">Debe {ANIO_DEUDA_ACTUAL} · {conDeuda2026.length}</span>
                </FilterChip>
              )}
              <label className="ml-auto text-xs text-cream-500 flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={mostrarInactivos} onChange={e => setMostrarInactivos(e.target.checked)} className="rounded" />
                Mostrar inactivos
              </label>
            </div>
          </>
        )}
      </div>

      {subTab === 'lista' && (
        <>
          <div className="bg-white rounded-2xl border border-cream-200 overflow-hidden">
            {filtered.length === 0 ? (
              <div className="p-12 text-center text-cream-400 text-sm">No hay alumnos</div>
            ) : (
              <div className="divide-y divide-cream-100">
                {filtered.map(a => {
                  const curso = data.cursos.find(c => c.id === a.cursoId);
                  const grupo = data.gruposFamiliares.find(g => g.id === a.grupoFamiliarId);
                  const faltantes = datosFaltantes(a);
                  return (
                    <div key={a.id} className={`flex items-center gap-3 px-5 py-3 hover:bg-cream-50 ${!a.activo ? 'opacity-50' : ''}`}>
                      <Avatar alumno={a} />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm flex items-center gap-2">
                          {fullName(a)}
                          {!a.activo && <span className="text-xs px-1.5 py-0.5 bg-cream-200 text-cream-600 rounded">Inactivo</span>}
                          {grupo && <span className="text-xs px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded flex items-center gap-1"><Home size={10} />{grupo.nombre}</span>}
                          {a.saldoAFavor > 0 && <span className="text-xs px-1.5 py-0.5 bg-sky-50 text-sky-700 rounded font-medium">A favor {fmtMoney(a.saldoAFavor)}</span>}
                          {deudaPorAlumno[a.id]?.total > 0 && (
                            <span className="text-xs px-1.5 py-0.5 bg-red-50 text-red-700 rounded font-medium flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-500" /> Debe {fmtMoney(deudaPorAlumno[a.id].total)} de {ANIO_DEUDA_ACTUAL}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-cream-500 truncate">
                          {curso?.nombre || 'Sin curso'} · {a.horarioCurso || (a.dia ? `${a.dia} ${a.horario || ''}` : 'Sin horario')} · DNI {a.dni}
                          {a.contactoNombre && <> · {a.contactoNombre}</>}
                        </div>
                        {faltantes.length > 0 && (
                          <button
                            onClick={() => setCompletando(a)}
                            className="mt-1 text-xs px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full hover:bg-amber-100 flex items-center gap-1 w-fit"
                          >
                            <AlertCircle size={11} /> Falta {faltantes.join(', ')} · completar
                          </button>
                        )}
                      </div>
                      {a.activo && a.cursoId && (
                        <button
                          onClick={() => setViendoCuotasId(a.id)}
                          className="text-sm text-emerald-700 hover:bg-emerald-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <CreditCard size={14} /> Ver cuotas
                        </button>
                      )}
                      <button onClick={() => setEditing(a)} className="p-2 text-cream-400 hover:text-cream-700 hover:bg-cream-100 rounded-lg">
                        <Edit2 size={16} />
                      </button>
                      {a.activo ? (
                        <button onClick={() => deleteAlumno(a.id)} className="p-2 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                          <Trash2 size={16} />
                        </button>
                      ) : (
                        <button onClick={() => setDandoAltaId(a.id)} className="text-xs px-2 py-1 text-emerald-700 hover:bg-emerald-50 rounded">
                          Dar de alta
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {editing && (
            <AlumnoForm
              alumno={editing === 'new' ? null : editing}
              data={data}
              update={update}
              onSave={saveAlumno}
              onClose={() => setEditing(null)}
            />
          )}

          {completando && (
            <QuickCompleteModal
              alumno={completando}
              data={data}
              onSave={(cambios) => { saveAlumno({ ...completando, ...cambios }); setCompletando(null); }}
              onClose={() => setCompletando(null)}
            />
          )}

          {viendoCuotas && (
            <AlumnoCuotasModal
              alumno={viendoCuotas}
              data={data}
              update={update}
              guardarPagosNuevos={guardarPagosNuevos}
              borrarPagoDelServidor={borrarPagoDelServidor}
              guardarComprobantePendienteNuevo={guardarComprobantePendienteNuevo}
              onClose={() => setViendoCuotasId(null)}
              onEdit={() => { setEditing(viendoCuotas); setViendoCuotasId(null); }}
            />
          )}
        </>
      )}

      {subTab === 'grupos' && (
        <GruposFamiliaresView data={data} update={update} />
      )}

      {subTab === 'inactivos' && (
        <div className="bg-white rounded-2xl border border-cream-200 overflow-hidden">
          {inactivos.length === 0 ? (
            <div className="p-12 text-center text-cream-400 text-sm">No hay alumnos dados de baja</div>
          ) : (
            <div className="divide-y divide-cream-100">
              {inactivos.map(a => {
                const curso = data.cursos.find(c => c.id === a.cursoId);
                return (
                  <div key={a.id} className="flex items-center gap-3 px-5 py-3 hover:bg-cream-50 opacity-75">
                    <Avatar alumno={a} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm">{fullName(a)}</div>
                      <div className="text-xs text-cream-500 truncate">
                        {curso?.nombre || 'Sin curso'} · DNI {a.dni}
                        {a.fechaAlta && <> · Última alta: {a.fechaAlta}</>}
                      </div>
                    </div>
                    <button
                      onClick={() => setDandoAltaId(a.id)}
                      className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <UserPlus size={14} /> Dar de alta
                    </button>
                    <button onClick={() => setEditing(a)} className="p-2 text-cream-400 hover:text-cream-700 hover:bg-cream-100 rounded-lg">
                      <Edit2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {dandoAlta && (
        <DarDeAltaModal
          alumno={dandoAlta}
          onConfirm={(fecha) => darDeAlta(dandoAlta.id, fecha)}
          onClose={() => setDandoAltaId(null)}
        />
      )}
    </div>
  );
}

// ============================================================
// GRUPOS FAMILIARES VIEW
// ============================================================
function GruposFamiliaresView({ data, update }) {
  const [expandido, setExpandido] = useState(null);
  const [creando, setCreando] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [renombrando, setRenombrando] = useState(null);
  const [nombreEdit, setNombreEdit] = useState('');
  const [busquedas, setBusquedas] = useState({}); // { grupoId: query }

  const crearGrupo = () => {
    if (!nuevoNombre.trim()) return;
    const newGrupo = { id: uid(), nombre: nuevoNombre.trim() };
    update({ gruposFamiliares: [...data.gruposFamiliares, newGrupo] });
    setNuevoNombre('');
    setCreando(false);
    setExpandido(newGrupo.id);
  };

  const eliminarGrupo = (grupoId) => {
    if (!confirm('¿Eliminar el grupo? Los alumnos quedarán sin grupo asignado.')) return;
    update({
      gruposFamiliares: data.gruposFamiliares.filter(g => g.id !== grupoId),
      alumnos: data.alumnos.map(a => a.grupoFamiliarId === grupoId ? { ...a, grupoFamiliarId: null } : a)
    });
    if (expandido === grupoId) setExpandido(null);
  };

  const guardarRenombre = (grupoId) => {
    if (!nombreEdit.trim()) return;
    update({ gruposFamiliares: data.gruposFamiliares.map(g => g.id === grupoId ? { ...g, nombre: nombreEdit.trim() } : g) });
    setRenombrando(null);
  };

  const agregarAlumno = (grupoId, alumnoId) => {
    update({ alumnos: data.alumnos.map(a => a.id === alumnoId ? { ...a, grupoFamiliarId: grupoId } : a) });
    setBusquedas(prev => ({ ...prev, [grupoId]: '' }));
  };

  const quitarAlumno = (alumnoId) => {
    update({ alumnos: data.alumnos.map(a => a.id === alumnoId ? { ...a, grupoFamiliarId: null } : a) });
  };

  const gruposOrdenados = [...data.gruposFamiliares].sort((a, b) => a.nombre.localeCompare(b.nombre));

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-cream-200 p-5 flex items-center justify-between">
        <div>
          <p className="text-sm text-cream-500">
            Agrupá hermanos para aplicar el descuento automático configurado en Configuración.
          </p>
        </div>
        <button
          onClick={() => { setCreando(true); setExpandido(null); }}
          className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 whitespace-nowrap ml-4"
        >
          <Plus size={16} /> Nuevo grupo
        </button>
      </div>

      {/* Formulario de nuevo grupo */}
      {creando && (
        <div className="bg-white rounded-2xl border border-emerald-300 p-5">
          <div className="text-sm font-medium text-cream-700 mb-3">Nombre del nuevo grupo</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={nuevoNombre}
              onChange={e => setNuevoNombre(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && crearGrupo()}
              placeholder="Ej: García, López, Familia Martínez..."
              autoFocus
              className="flex-1 px-3 py-2 rounded-lg border border-cream-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
            <button
              onClick={crearGrupo}
              disabled={!nuevoNombre.trim()}
              className="px-4 py-2 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              Crear
            </button>
            <button
              onClick={() => { setCreando(false); setNuevoNombre(''); }}
              className="px-3 py-2 text-cream-500 hover:text-cream-800 text-sm"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Lista vacía */}
      {gruposOrdenados.length === 0 && !creando && (
        <div className="bg-white rounded-2xl border border-cream-200 p-12 text-center text-cream-400">
          <Users size={36} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-medium mb-1">No hay grupos creados todavía</p>
          <p className="text-xs">Hacé click en "Nuevo grupo" para crear uno y agregar hermanos</p>
        </div>
      )}

      {/* Grupos */}
      {gruposOrdenados.map(grupo => {
        const miembros = data.alumnos
          .filter(a => a.grupoFamiliarId === grupo.id && a.activo)
          .sort((a, b) => {
            // Ordenar por precio de cuota descendente (el que más paga primero = el que NO descuenta)
            const hoy = today();
            const pA = buscarPrecioVigente(data.preciosCuotas, a.cursoId, 'MENSUAL', hoy)?.efectivo || 0;
            const pB = buscarPrecioVigente(data.preciosCuotas, b.cursoId, 'MENSUAL', hoy)?.efectivo || 0;
            return pB - pA;
          });
        const isOpen = expandido === grupo.id;
        const q = busquedas[grupo.id] || '';

        const resultadosBusqueda = q.trim()
          ? data.alumnos
              .filter(a =>
                a.activo &&
                a.grupoFamiliarId !== grupo.id &&
                (a.nombre + ' ' + a.apellido).toLowerCase().includes(q.toLowerCase())
              )
              .slice(0, 6)
          : [];

        return (
          <div key={grupo.id} className="bg-white rounded-2xl border border-cream-200 overflow-visible">
            {/* Cabecera del grupo */}
            <div
              className="flex items-center gap-3 px-5 py-4 cursor-pointer hover:bg-cream-50 rounded-2xl"
              onClick={() => setExpandido(isOpen ? null : grupo.id)}
            >
              <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                <Home size={18} className="text-emerald-700" />
              </div>
              <div className="flex-1 min-w-0">
                {renombrando === grupo.id ? (
                  <div className="flex gap-2" onClick={e => e.stopPropagation()}>
                    <input
                      type="text"
                      value={nombreEdit}
                      onChange={e => setNombreEdit(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') guardarRenombre(grupo.id); if (e.key === 'Escape') setRenombrando(null); }}
                      autoFocus
                      className="flex-1 px-2 py-1 rounded-lg border border-emerald-400 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                    <button onClick={() => guardarRenombre(grupo.id)} className="px-3 py-1 bg-brand-600 text-white rounded-lg text-xs">Guardar</button>
                    <button onClick={() => setRenombrando(null)} className="px-2 py-1 text-cream-500 text-xs">✕</button>
                  </div>
                ) : (
                  <div className="font-semibold text-cream-900">{grupo.nombre}</div>
                )}
                <div className="text-xs text-cream-500 mt-0.5">
                  {miembros.length === 0 ? 'Sin miembros' : `${miembros.length} miembro${miembros.length !== 1 ? 's' : ''}`}
                  {miembros.length > 0 && ` · ${miembros.map(a => a.nombre).join(', ')}`}
                </div>
              </div>
              <ChevronRight
                size={18}
                className={`text-cream-400 transition-transform shrink-0 ${isOpen ? 'rotate-90' : ''}`}
              />
            </div>

            {/* Panel expandido */}
            {isOpen && (
              <div className="border-t border-cream-100 px-5 py-5 space-y-5">

                {/* Miembros actuales */}
                <div>
                  <div className="text-xs uppercase tracking-wider text-cream-500 font-medium mb-2">
                    Miembros del grupo
                    {miembros.length > 1 && (
                      <span className="ml-2 text-cream-400 normal-case font-normal">(de mayor a menor cuota — el mayor descuento va al más barato)</span>
                    )}
                  </div>
                  {miembros.length === 0 ? (
                    <p className="text-sm text-cream-400 italic">Sin miembros — buscá alumnos abajo para agregar</p>
                  ) : (
                    <div className="space-y-1.5">
                      {miembros.map((a, idx) => {
                        const curso = data.cursos.find(c => c.id === a.cursoId);
                        const hoy = today();
                        const precio = buscarPrecioVigente(data.preciosCuotas, a.cursoId, 'MENSUAL', hoy);
                        const cfg = data.configuracion;
                        // miembros está ordenado descendente (más caro = idx 0 = posición 1)
                        const posicion = idx + 1;
                        let descPct = 0;
                        if (posicion === miembros.length && miembros.length > 1) {
                          const descuentos = [...(cfg.descuentosHermanos || [])].sort((x, y) => x.posicion - y.posicion);
                          descuentos.forEach(d => { if (posicion >= d.posicion) descPct = d.porcentaje; });
                        }
                        return (
                          <div key={a.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-cream-50 border border-cream-100">
                            <div className="w-6 h-6 rounded-full bg-cream-200 flex items-center justify-center text-xs font-bold text-cream-600 shrink-0">
                              {idx + 1}
                            </div>
                            <Avatar alumno={a} size="sm" />
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium truncate">{fullName(a)}</div>
                              <div className="text-xs text-cream-500">{curso?.nombre || 'Sin curso'}</div>
                            </div>
                            <div className="text-right shrink-0">
                              {precio && (
                                <div className="text-xs text-cream-500">{fmtMoney(precio.efectivo)}</div>
                              )}
                              {descPct > 0 ? (
                                <div className="text-xs font-semibold text-emerald-700">−{descPct}%</div>
                              ) : (
                                <div className="text-xs text-cream-400">sin descuento</div>
                              )}
                            </div>
                            <button
                              onClick={() => quitarAlumno(a.id)}
                              className="p-1.5 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0"
                              title="Quitar del grupo"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Buscador para agregar */}
                <div>
                  <div className="text-xs uppercase tracking-wider text-cream-500 font-medium mb-2">Agregar alumno al grupo</div>
                  <div className="relative">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-cream-400" />
                    <input
                      type="text"
                      value={q}
                      onChange={e => setBusquedas(prev => ({ ...prev, [grupo.id]: e.target.value }))}
                      placeholder="Buscar por nombre o apellido..."
                      className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-cream-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                    />
                    {resultadosBusqueda.length > 0 && (
                      <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-cream-200 rounded-xl shadow-lg overflow-hidden">
                        {resultadosBusqueda.map(a => {
                          const curso = data.cursos.find(c => c.id === a.cursoId);
                          const grupoActual = data.gruposFamiliares.find(g => g.id === a.grupoFamiliarId);
                          return (
                            <button
                              key={a.id}
                              onClick={() => agregarAlumno(grupo.id, a.id)}
                              className="w-full text-left px-4 py-2.5 hover:bg-emerald-50 flex items-center gap-3 border-b border-cream-100 last:border-0"
                            >
                              <Avatar alumno={a} size="sm" />
                              <div className="flex-1 min-w-0">
                                <div className="text-sm font-medium">{fullName(a)}</div>
                                <div className="text-xs text-cream-500">
                                  {curso?.nombre || 'Sin curso'}
                                  {grupoActual && <span className="ml-1 text-amber-600"> · actualmente en "{grupoActual.nombre}"</span>}
                                </div>
                              </div>
                              <span className="text-xs text-emerald-700 font-medium">+ Agregar</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Acciones del grupo */}
                <div className="flex gap-2 pt-1 border-t border-cream-100">
                  <button
                    onClick={() => { setRenombrando(grupo.id); setNombreEdit(grupo.nombre); }}
                    className="text-sm text-cream-500 hover:text-cream-800 px-3 py-1.5 rounded-lg border border-cream-200 hover:bg-cream-50 flex items-center gap-1.5"
                  >
                    <Edit2 size={13} /> Renombrar
                  </button>
                  <button
                    onClick={() => eliminarGrupo(grupo.id)}
                    className="text-sm text-red-500 hover:text-red-700 px-3 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 flex items-center gap-1.5"
                  >
                    <Trash2 size={13} /> Eliminar grupo
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================
// ALUMNO FORM
// ============================================================
function AlumnoForm({ alumno, data, update, onSave, onClose }) {
  const [form, setForm] = useState(alumno || {
    nombre: '', apellido: '', dni: '', fechaNacimiento: '', celular: '', celularAlternativo: '', contactoNombre: '', email: '',
    cursoId: data.cursos[0]?.id || '', horarioCurso: '', grupoFamiliarId: null, activo: true, observaciones: ''
  });

  const [showNuevoGrupo, setShowNuevoGrupo] = useState(false);
  const [nuevoGrupoNombre, setNuevoGrupoNombre] = useState('');
  const [recuperado, setRecuperado] = useState(false);

  const set = (k, v) => setForm({ ...form, [k]: v });

  // Si estamos cargando un alumno nuevo y el DNI coincide con uno ya existente
  // (activo o dado de baja), ofrecemos recuperar sus datos en vez de duplicar.
  const dniCoincidente = useMemo(() => {
    if (alumno) return null; // solo aplica al crear, no al editar
    const dni = (form.dni || '').trim();
    if (dni.length < 6) return null;
    return data.alumnos.find(a => (a.dni || '').trim() === dni) || null;
  }, [alumno, form.dni, data.alumnos]);

  const usarDatosExistentes = () => {
    if (!dniCoincidente) return;
    setForm({ ...dniCoincidente, activo: true });
    setRecuperado(true);
  };

  const crearGrupo = () => {
    if (!nuevoGrupoNombre.trim()) return;
    const newGrupo = { id: uid(), nombre: nuevoGrupoNombre };
    update({ gruposFamiliares: [...data.gruposFamiliares, newGrupo] });
    set('grupoFamiliarId', newGrupo.id);
    setShowNuevoGrupo(false);
    setNuevoGrupoNombre('');
  };

  return (
    <motion.div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <motion.div
        className="bg-white rounded-2xl max-w-xl w-full my-8 max-h-[90vh] overflow-y-auto"
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold text-lg">{alumno ? 'Editar alumno' : 'Nuevo alumno'}</h2>
          <button onClick={onClose} className="text-cream-400 hover:text-cream-700"><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          {alumno?.creadoEn && (
            <p className="text-xs text-cream-400">
              Cargado en el sistema el {new Date(alumno.creadoEn + 'T00:00:00').toLocaleDateString('es-AR')}{alumno.creadoHora ? ` a las ${alumno.creadoHora}hs` : ''}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre" value={form.nombre} onChange={v => set('nombre', v)} />
            <Field label="Apellido" value={form.apellido} onChange={v => set('apellido', v)} />
            <Field label="DNI" value={form.dni} onChange={v => set('dni', v)} />
            <Field label="Fecha de nacimiento" type="date" value={form.fechaNacimiento} onChange={v => set('fechaNacimiento', v)} />
            <Field label="Celular principal" value={form.celular} onChange={v => set('celular', v)} hint="Sin 0 ni 15. Ej: 1145678901" />
            <Field label="Nombre padre/madre/tutor" value={form.contactoNombre} onChange={v => set('contactoNombre', v)} hint="A quién corresponde el celular principal" />
            <Field label="Celular alternativo" value={form.celularAlternativo} onChange={v => set('celularAlternativo', v)} />
            <Field label="Email (opcional)" type="email" value={form.email} onChange={v => set('email', v)} hint="Para mandar el comprobante de pago" />
            <Field label="Fecha de alta" type="date" value={form.fechaAlta} onChange={v => set('fechaAlta', v)} hint="Las cuotas anteriores no figuran como adeudadas" />
          </div>

          {dniCoincidente && !recuperado && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3">
              <Avatar alumno={dniCoincidente} size="sm" />
              <div className="flex-1 min-w-0 text-sm">
                <div className="font-medium text-amber-900">
                  Ya existe un alumno con este DNI: {fullName(dniCoincidente)}
                  {!dniCoincidente.activo && <span className="ml-1.5 text-xs px-1.5 py-0.5 bg-amber-200 text-amber-800 rounded">Dado de baja</span>}
                </div>
                <p className="text-xs text-amber-700 mt-0.5">
                  {dniCoincidente.activo
                    ? 'Podés recuperar sus datos para no volver a cargarlos.'
                    : 'Se va a reactivar con todos sus datos anteriores (curso, celular, grupo familiar, etc.) y conserva el historial de pagos.'}
                </p>
              </div>
              <button
                onClick={usarDatosExistentes}
                className="shrink-0 text-sm bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg font-medium whitespace-nowrap"
              >
                Usar estos datos
              </button>
            </div>
          )}
          {recuperado && (
            <p className="text-xs text-emerald-700 -mt-2">✓ Datos recuperados de {fullName(form)}. Revisalos y guardá para confirmar.</p>
          )}

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Curso</label>
            <select
              value={form.cursoId}
              onChange={e => set('cursoId', e.target.value)}
              className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white"
            >
              {data.cursos.filter(c => c.activo).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Horario</label>
            {(() => {
              const cursoSeleccionado = data.cursos.find(c => c.id === form.cursoId);
              const horariosDisponibles = cursoSeleccionado?.horarios || [];
              const horarioActualNoEstaEnLista = form.horarioCurso && !horariosDisponibles.includes(form.horarioCurso);
              return (
                <>
                  <select
                    value={form.horarioCurso || ''}
                    onChange={e => set('horarioCurso', e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white"
                  >
                    <option value="">— Sin asignar / Por confirmar —</option>
                    {horariosDisponibles.map(h => <option key={h} value={h}>{h}</option>)}
                    {horarioActualNoEstaEnLista && (
                      <option value={form.horarioCurso}>{form.horarioCurso} (anterior)</option>
                    )}
                  </select>
                  {horariosDisponibles.length === 0 ? (
                    <p className="text-xs text-amber-600 mt-1">Este curso aún no tiene horarios cargados. Podés cargarlos en la pestaña Cursos → Editar curso.</p>
                  ) : (
                    <p className="text-xs text-cream-400 mt-1">Si todavía no se confirmó el horario, dejalo en "Sin asignar" y completalo después.</p>
                  )}
                </>
              );
            })()}
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Grupo familiar (hermanos)</label>
            <div className="flex gap-2 mt-1">
              <select
                value={form.grupoFamiliarId || ''}
                onChange={e => set('grupoFamiliarId', e.target.value || null)}
                className="flex-1 px-3 py-2 rounded-lg border border-cream-200 bg-white"
              >
                <option value="">— Sin grupo —</option>
                {data.gruposFamiliares.map(g => <option key={g.id} value={g.id}>{g.nombre}</option>)}
              </select>
              <button onClick={() => setShowNuevoGrupo(true)} className="px-3 py-2 rounded-lg border border-cream-200 text-sm hover:bg-cream-50">
                <Plus size={16} />
              </button>
            </div>
            {showNuevoGrupo && (
              <div className="flex gap-2 mt-2">
                <input
                  type="text"
                  value={nuevoGrupoNombre}
                  onChange={e => setNuevoGrupoNombre(e.target.value)}
                  placeholder="Nombre del grupo (ej: Familia García)"
                  className="flex-1 px-3 py-2 rounded-lg border border-cream-200"
                />
                <button onClick={crearGrupo} className="px-3 py-2 bg-brand-600 text-white rounded-lg text-sm">Crear</button>
                <button onClick={() => setShowNuevoGrupo(false)} className="px-3 py-2 text-cream-500 text-sm">Cancelar</button>
              </div>
            )}
            <p className="text-xs text-cream-400 mt-1">
              Asociá hermanos al mismo grupo. Si configuraste descuento, se aplicará automáticamente. Si tienen el mismo celular, recibirán un solo WhatsApp al cobrar varios.
            </p>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Observaciones</label>
            <textarea
              value={form.observaciones}
              onChange={e => set('observaciones', e.target.value)}
              rows={2}
              className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
            />
          </div>

          <div className="flex gap-2 pt-4 border-t border-cream-200">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <motion.button
              whileTap={{ scale: 0.96 }}
              onClick={() => onSave(form)}
              disabled={!form.nombre || !form.apellido}
              className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm disabled:opacity-50"
            >
              Guardar
            </motion.button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

// Panel de cuotas de un alumno, accesible desde la solapa Alumnos: permite
// ver el estado de cada cuota (con fecha y método de pago al ver el detalle)
// y cobrar directamente, reutilizando los mismos componentes de Pagos.
function AlumnoCuotasModal({ alumno, data, update, onClose, onEdit, guardarPagosNuevos, borrarPagoDelServidor, guardarComprobantePendienteNuevo, anioInicial }) {
  const cursoActual = data.cursos.find(c => c.id === alumno.cursoId);
  const [anio, setAnio] = useState(anioInicial || new Date().getFullYear());
  // En el año de Inscripción 2027, si el alumno ya está inscripto, la
  // grilla de cuotas (y el precio, en calcularCuota) usan el curso al que
  // se inscribió -- no el de 2026, que no cambia hasta que arranque el
  // año de verdad.
  const inscripcion2027 = data.inscripciones2027.find(i => i.alumnoId === alumno.id);
  const curso = (anio === ANIO_INSCRIPCION_NUEVA && inscripcion2027)
    ? (data.cursos.find(c => c.id === inscripcion2027.cursoDestinoId) || cursoActual)
    : cursoActual;
  const [selectedPeriodos, setSelectedPeriodos] = useState([]);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showCalcularModal, setShowCalcularModal] = useState(false);
  const [pagoView, setPagoView] = useState(null);

  const togglePeriodo = (periodoId) => {
    const existe = selectedPeriodos.find(p => p.periodoId === periodoId && p.anio === anio);
    if (existe) {
      setSelectedPeriodos(selectedPeriodos.filter(p => !(p.periodoId === periodoId && p.anio === anio)));
    } else {
      setSelectedPeriodos([...selectedPeriodos, { alumnoId: alumno.id, periodoId, anio }]);
    }
  };
  const isPeriodoSelected = (periodoId) => selectedPeriodos.some(p => p.periodoId === periodoId && p.anio === anio);

  const verPago = (periodoId) => {
    const estadoCuota = obtenerEstadoCuota(data.pagos, alumno.id, periodoId, anio);
    const periodo = PERIODOS.find(p => p.id === periodoId);
    if (estadoCuota.pagos.length > 0) {
      setPagoView({ alumno, periodo, anio, estadoCuota });
    }
  };

  const eliminarPago = (pagoId) => {
    update({ pagos: data.pagos.filter(p => p.id !== pagoId) });
    borrarPagoDelServidor(pagoId);
    setPagoView(null);
  };

  const cobrarSaldo = (periodo, anioSaldo, saldo) => {
    // Sumar esta línea a lo que ya estuviera seleccionado, para poder
    // cobrar el saldo pendiente junto con otra cuota en la misma operación.
    setPagoView(null);
    const key = `${alumno.id}-${periodo.id}-${anioSaldo}`;
    const nuevaLinea = { alumnoId: alumno.id, periodoId: periodo.id, anio: anioSaldo, esSaldo: true, montoSaldo: saldo };
    const yaExiste = selectedPeriodos.some(p => `${p.alumnoId}-${p.periodoId}-${p.anio}` === key);
    setSelectedPeriodos(
      yaExiste
        ? selectedPeriodos.map(p => (`${p.alumnoId}-${p.periodoId}-${p.anio}` === key ? nuevaLinea : p))
        : [...selectedPeriodos, nuevaLinea]
    );
    // No abrimos el cobro automáticamente: queda sumada a la selección
    // para que pueda elegir "Cobrar" o "Calcular importe" con todo junto.
  };

  const onConfirmPayment = (paymentDetails) => {
    const newPagos = selectedPeriodos.map(sp => {
      const detalle = paymentDetails.perAlumno[sp.alumnoId]?.[sp.periodoId];
      return {
        id: uid(),
        alumnoId: sp.alumnoId,
        periodoId: sp.periodoId,
        anio: sp.anio,
        fechaPago: paymentDetails.fechaPago || today(),
        horaPago: paymentDetails.horaPago || horaActual(),
        montoCobrado: detalle?.monto || 0,
        // null = cobro de saldo/parcial: no guardar un precio nuevo acá, el
        // precio real de la cuota lo tiene el primer pago (ver obtenerEstadoCuota)
        precioFijado: detalle && detalle.precioFijado != null ? detalle.precioFijado : undefined,
        montoTotal: detalle?.monto || 0,
        metodo: detalle?.metodo || 'efectivo',
        montoEfectivo: detalle?.montoEfectivo || 0,
        observaciones: ''
      };
    });
    const deltaSaldoPorAlumno = {};
    selectedPeriodos.forEach(sp => {
      const detalle = paymentDetails.perAlumno[sp.alumnoId]?.[sp.periodoId];
      const delta = (detalle?.extraAFavor || 0) - (detalle?.creditoAplicado || 0);
      if (delta !== 0) deltaSaldoPorAlumno[sp.alumnoId] = (deltaSaldoPorAlumno[sp.alumnoId] || 0) + delta;
    });
    const alumnosActualizados = Object.keys(deltaSaldoPorAlumno).length === 0
      ? data.alumnos
      : data.alumnos.map(a => deltaSaldoPorAlumno[a.id] ? { ...a, saldoAFavor: Math.max(0, (a.saldoAFavor || 0) + deltaSaldoPorAlumno[a.id]) } : a);
    const nuevosComprobantes = comprobantesPendientesDePagos(newPagos, alumnosActualizados);
    update({
      pagos: [...data.pagos, ...newPagos],
      alumnos: alumnosActualizados,
      comprobantesPendientes: [...(data.comprobantesPendientes || []), ...nuevosComprobantes]
    });
    guardarPagosNuevos(newPagos);
    nuevosComprobantes.forEach(c => guardarComprobantePendienteNuevo(c));
  };

  const closePaymentModal = () => {
    setShowPaymentModal(false);
    setSelectedPeriodos([]);
  };

  // Resumen de deuda 2026, solo cuando se está mirando ese año puntual
  // (reutiliza la misma lógica que el badge de la lista de Alumnos — se
  // actualiza sola en cuanto se cobra alguna cuota).
  const deuda2026 = anio === ANIO_DEUDA_ACTUAL ? calcularDeudaMensual(alumno, ANIO_DEUDA_ACTUAL, curso, data) : null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-2xl max-w-2xl w-full my-8">
          <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between rounded-t-2xl">
            <h2 className="font-semibold">Cuotas de {fullName(alumno)}</h2>
            <button onClick={onClose} className="text-cream-400 hover:text-cream-700"><X size={20} /></button>
          </div>
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className="text-xs uppercase tracking-wider text-cream-500">Año:</span>
              <select
                value={anio}
                onChange={e => { setAnio(Number(e.target.value)); setSelectedPeriodos([]); }}
                className="px-3 py-1.5 rounded-lg border border-cream-200 bg-white text-sm"
              >
                {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            {deuda2026 && deuda2026.total > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Debe de {ANIO_DEUDA_ACTUAL}</div>
                  <div className="font-display text-xl font-semibold text-red-700 mt-0.5">{fmtMoney(deuda2026.total)}</div>
                </div>
                <span className="text-xs text-red-700">
                  {deuda2026.mesesPendientes} mes{deuda2026.mesesPendientes !== 1 ? 'es' : ''} pendiente{deuda2026.mesesPendientes !== 1 ? 's' : ''}
                </span>
              </div>
            )}
            <AlumnoPagoCard
              alumno={alumno}
              curso={curso}
              data={data}
              update={update}
              anio={anio}
              isSelected={isPeriodoSelected}
              togglePeriodo={togglePeriodo}
              onVerPago={verPago}
              onEdit={onEdit}
            />
            {selectedPeriodos.length > 0 && (
              <div className="flex gap-2">
                <button
                  onClick={() => setShowCalcularModal(true)}
                  className="px-4 py-3 rounded-xl border border-cream-300 text-cream-700 hover:bg-cream-50 font-medium text-sm flex items-center justify-center gap-2"
                >
                  <Calculator size={16} />
                  Calcular importe
                </button>
                <button
                  onClick={() => setShowPaymentModal(true)}
                  className="flex-1 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-6 py-3 rounded-xl font-medium flex items-center justify-center gap-2"
                >
                  <DollarSign size={18} />
                  Cobrar {selectedPeriodos.length} {selectedPeriodos.length === 1 ? 'cuota' : 'cuotas'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {showCalcularModal && (
        <CalcularImporteModal data={data} update={update} selectedPeriodos={selectedPeriodos} onClose={() => setShowCalcularModal(false)} />
      )}

      {showPaymentModal && (
        <PaymentModal
          data={data}
          update={update}
          selectedPeriodos={selectedPeriodos}
          onClose={closePaymentModal}
          onConfirm={onConfirmPayment}
        />
      )}

      {pagoView && (
        <PagoDetalleModal
          {...pagoView}
          onClose={() => setPagoView(null)}
          onDelete={eliminarPago}
          onCobrarSaldo={(saldo) => cobrarSaldo(pagoView.periodo, pagoView.anio, saldo)}
        />
      )}
    </>
  );
}

// Prompt chico e inline para cargar un dato faltante (ej: nombre de contacto)
// en el momento en que se necesita, sin frenar lo que se está haciendo.
function ContactoNombreInline({ label, onSave }) {
  const [valor, setValor] = useState('');
  const [guardado, setGuardado] = useState(false);

  const guardar = () => {
    if (!valor.trim()) return;
    onSave(valor.trim());
    setGuardado(true);
  };

  if (guardado) return <p className="text-xs text-emerald-700 mt-2">✓ Guardado</p>;

  return (
    <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
      <span className="text-xs text-amber-700 whitespace-nowrap">{label}</span>
      <input
        type="text"
        value={valor}
        onChange={e => setValor(e.target.value)}
        placeholder="Nombre del padre/madre/tutor"
        className="flex-1 min-w-0 px-2 py-1 rounded border border-amber-300 text-sm"
        onKeyDown={e => { if (e.key === 'Enter') guardar(); }}
      />
      <button onClick={guardar} className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-medium whitespace-nowrap">
        Guardar
      </button>
    </div>
  );
}

// Tarjeta para completar celular (y nombre de contacto) de un alumno que no
// lo tenía cargado, justo en el paso de enviar WhatsApp post-cobro.
function CompletarCelularCard({ alumno, total, onGuardar }) {
  const [celular, setCelular] = useState('');
  const [contacto, setContacto] = useState(alumno.contactoNombre || '');

  return (
    <div className="border border-amber-200 bg-amber-50/50 rounded-xl p-4 space-y-2">
      <div className="flex items-center justify-between">
        <div className="font-medium text-sm">{alumno.nombre}</div>
        <div className="text-xs text-cream-500">Total: {fmtMoney(total)}</div>
      </div>
      <p className="text-xs text-amber-700">No tiene celular cargado. Completalo para armar el mensaje:</p>
      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={celular}
          onChange={e => setCelular(e.target.value)}
          placeholder="Celular. Sin 0 ni 15"
          className="px-2 py-1.5 rounded border border-amber-300 text-sm"
        />
        <input
          type="text"
          value={contacto}
          onChange={e => setContacto(e.target.value)}
          placeholder="Nombre del padre/madre/tutor"
          className="px-2 py-1.5 rounded border border-amber-300 text-sm"
        />
      </div>
      <button
        onClick={() => celular.trim() && onGuardar(celular.trim(), contacto.trim())}
        disabled={!celular.trim()}
        className="px-3 py-1.5 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white rounded-lg text-xs font-medium disabled:opacity-50"
      >
        Guardar y armar mensaje
      </button>
    </div>
  );
}

// Modal para reactivar un alumno dado de baja, pidiendo la fecha de alta.
// Los meses anteriores a esa fecha no van a figurar como adeudados.
function DarDeAltaModal({ alumno, onConfirm, onClose }) {
  const [fecha, setFecha] = useState(today());

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-sm w-full">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">Dar de alta a {fullName(alumno)}</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <Field label="Fecha de alta" type="date" value={fecha} onChange={setFecha} />
          <p className="text-xs text-cream-500">
            Las cuotas de los meses anteriores a esta fecha no van a figurar como adeudadas para este alumno.
          </p>
          <div className="flex gap-2 pt-2">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button
              onClick={() => onConfirm(fecha)}
              disabled={!fecha}
              className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm disabled:opacity-50"
            >
              Confirmar alta
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function QuickCompleteModal({ alumno, data, onSave, onClose }) {
  const faltantes = datosFaltantes(alumno);
  const [celular, setCelular] = useState(alumno.celular || '');
  const [cursoId, setCursoId] = useState(alumno.cursoId || '');
  const [fechaNacimiento, setFechaNacimiento] = useState(alumno.fechaNacimiento || '');

  const guardar = () => onSave({ celular, cursoId, fechaNacimiento });

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-sm w-full">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">Completar datos — {fullName(alumno)}</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          {faltantes.includes('celular') && (
            <Field label="Celular principal" value={celular} onChange={setCelular} hint="Sin 0 ni 15. Ej: 1145678901" />
          )}
          {faltantes.includes('curso') && (
            <div>
              <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Curso</label>
              <select
                value={cursoId}
                onChange={e => setCursoId(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white"
              >
                <option value="">— Sin asignar —</option>
                {data.cursos.filter(c => c.activo).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </div>
          )}
          {faltantes.includes('fecha de nacimiento') && (
            <Field label="Fecha de nacimiento" type="date" value={fechaNacimiento} onChange={setFechaNacimiento} />
          )}
          <div className="flex gap-2 pt-2">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button onClick={guardar} className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm">Guardar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', hint }) {
  return (
    <div>
      <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">{label}</label>
      <input
        type={type}
        value={value || ''}
        onChange={e => onChange(e.target.value)}
        className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
      />
      {hint && <p className="text-xs text-cream-400 mt-1">{hint}</p>}
    </div>
  );
}

function FilterChip({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
        active
          ? 'bg-brand-600 text-white'
          : 'bg-cream-100 text-cream-700 hover:bg-cream-200'
      }`}
    >
      {children}
    </button>
  );
}

// ============================================================
// PARTICULARES TAB (alumnos particulares: clases con profe o nativo)
// ============================================================
const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// Convierte "HH:MM" a minutos desde medianoche, para comparar horarios
const horaAMinutos = (hhmm) => {
  const [h, m] = (hhmm || '0:0').split(':').map(Number);
  return h * 60 + m;
};

// Horarios disponibles cada 15 minutos, de 08:00 a 21:45
const HORARIOS_15MIN = Array.from({ length: (22 - 8) * 4 }, (_, i) => {
  const totalMin = 8 * 60 + i * 15;
  const h = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const m = String(totalMin % 60).padStart(2, '0');
  return `${h}:${m}`;
});

// Próxima fecha (incluyendo hoy) en que cae un día de la semana dado, formateada DD/MM
const proximaFechaParaDia = (diaNombre) => {
  const idx = DIAS_SEMANA.indexOf(diaNombre); // 0=Lunes ... 5=Sábado
  if (idx === -1) return '';
  const hoy = new Date();
  const hoyDow = (hoy.getDay() + 6) % 7; // 0=Lunes ... 6=Domingo
  let delta = idx - hoyDow;
  if (delta < 0) delta += 7;
  const fecha = new Date(hoy);
  fecha.setDate(hoy.getDate() + delta);
  return `${String(fecha.getDate()).padStart(2, '0')}/${String(fecha.getMonth() + 1).padStart(2, '0')}`;
};

// Fecha (ISO, para guardar) de la clase de ESTA semana según el día configurado:
// la ocurrencia de ese día más cercana a hoy, sea pasada o de hoy mismo.
const fechaSesionActual = (diaNombre) => {
  const idx = DIAS_SEMANA.indexOf(diaNombre);
  if (idx === -1) return null;
  const hoy = new Date();
  const hoyDow = (hoy.getDay() + 6) % 7;
  let delta = hoyDow - idx;
  if (delta < 0) delta += 7;
  const fecha = new Date(hoy);
  fecha.setDate(hoy.getDate() - delta);
  return fechaLocal(fecha);
};

const fmtFechaCorta = (isoFecha) => {
  if (!isoFecha) return '';
  const [, mes, dia] = isoFecha.split('-');
  return `${dia}/${mes}`;
};

// Precio de una clase particular según modalidad/duración configurados en Configuración
const precioClaseParticular = (p, cfg) => {
  if (p.modalidad === 'nativo') {
    return Number(p.duracionMin) === 30 ? Number(cfg.precioClaseNativo30 || 0) : Number(cfg.precioClaseNativo60 || 0);
  }
  return Number(cfg.precioClaseProfe || 0);
};

// Cuenta corriente de un alumno particular: cada clase dada (asistió o faltó sin
// avisar) es un cargo; cada pago recibido es un crédito que se aplica a los
// cargos más viejos primero (FIFO). Lo que queda sin cubrir son las clases
// pendientes de pago; si sobra crédito después de cubrir todo, es saldo a favor.
const estadoCuentaParticular = (p, cfg) => {
  const cargos = [];
  (p.historial || []).forEach(h => {
    if (h.estado === 'cancelado_aviso') return;
    if (h.monto !== undefined) {
      cargos.push({ fecha: h.fecha, monto: Number(h.monto) || 0 });
    } else if (!h.pagada) {
      // Registro previo a la cuenta corriente (sin monto guardado): se toma el precio actual
      cargos.push({ fecha: h.fecha, monto: precioClaseParticular(p, cfg) });
    }
  });
  cargos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  const totalPagos = (p.pagos || []).reduce((s, pg) => s + (Number(pg.monto) || 0), 0);
  let pool = totalPagos;
  const pendientes = [];
  cargos.forEach(c => {
    if (pool >= c.monto) { pool -= c.monto; }
    else { pendientes.push({ fecha: c.fecha, monto: c.monto - Math.max(pool, 0) }); pool = 0; }
  });
  const totalPendiente = pendientes.reduce((s, x) => s + x.monto, 0);
  const aFavor = pendientes.length === 0 ? pool : 0;
  return { saldo: totalPendiente - aFavor, pendientes, totalPendiente, aFavor };
};

function ParticularesTab({ data, update }) {
  const [subView, setSubView] = useState('lista'); // 'lista' | 'agenda'
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState('');
  const [viendoPerfilId, setViendoPerfilId] = useState(null); // id del particular con el perfil abierto
  const particulares = data.alumnosParticulares || [];
  const viendoPerfil = particulares.find(p => p.id === viendoPerfilId) || null;

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return particulares.filter(p =>
      !q || (p.nombre + ' ' + p.profesor).toLowerCase().includes(q)
    );
  }, [particulares, query]);

  const guardar = (p) => {
    if (p.id) {
      update({ alumnosParticulares: particulares.map(x => x.id === p.id ? p : x) });
    } else {
      update({ alumnosParticulares: [...particulares, { ...p, id: uid() }] });
    }
    setEditing(null);
  };

  const eliminar = (id) => {
    if (confirm('¿Eliminar este alumno particular?')) {
      update({ alumnosParticulares: particulares.filter(p => p.id !== id) });
    }
  };

  // Registra qué pasó con la clase de una fecha puntual: asistió, canceló con
  // aviso (no se cobra) o faltó sin avisar (se cobra igual). Si ya había un
  // registro para esa fecha, lo reemplaza. El monto se toma del precio vigente
  // configurado según modalidad/duración y queda fijo en ese registro.
  const registrarSesion = (id, fecha, estado) => {
    update({
      alumnosParticulares: particulares.map(p => {
        if (p.id !== id) return p;
        const historial = (p.historial || []).filter(h => h.fecha !== fecha);
        const monto = estado === 'cancelado_aviso' ? 0 : precioClaseParticular(p, data.configuracion);
        return { ...p, historial: [...historial, { fecha, estado, monto }] };
      })
    });
  };

  // Cuenta corriente: registra un pago (no atado a una clase puntual, se aplica
  // automáticamente a las clases más viejas sin cubrir)
  const registrarPago = (id, fecha, monto, metodo) => {
    update({
      alumnosParticulares: particulares.map(p =>
        p.id === id ? { ...p, pagos: [...(p.pagos || []), { id: uid(), fecha, monto: Number(monto), metodo: metodo || 'efectivo' }] } : p
      )
    });
  };

  const quitarPago = (id, pagoId) => {
    update({
      alumnosParticulares: particulares.map(p =>
        p.id === id ? { ...p, pagos: (p.pagos || []).filter(pg => pg.id !== pagoId) } : p
      )
    });
  };

  // Quita un registro puntual del historial (por si se cargó por error)
  const quitarHistorial = (id, fecha) => {
    update({
      alumnosParticulares: particulares.map(p =>
        p.id === id ? { ...p, historial: (p.historial || []).filter(h => h.fecha !== fecha) } : p
      )
    });
  };

  const ESTADOS_SESION = {
    asistio: { label: 'Asistió', badgeClass: 'bg-emerald-50 text-emerald-700' },
    cancelado_aviso: { label: 'Canceló con aviso', badgeClass: 'bg-cream-100 text-cream-600' },
    no_show: { label: 'Faltó sin avisar', badgeClass: 'bg-amber-50 text-amber-700' }
  };

  const enviarWA = (p) => {
    const fecha = proximaFechaParaDia(p.dia);
    const cfg = data.configuracion;
    const template = cfg.plantillaWhatsAppParticular ||
      'Hola {nombre}! Se agendó la clase el día {fecha} a la {hora} con el profesor/a {profesor}.';
    const mensaje = template
      .replace('{nombre}', p.nombre)
      .replace('{fecha}', fecha)
      .replace('{hora}', p.horaInicio || '')
      .replace('{profesor}', p.profesor || '')
      .replace('{instituto}', cfg.nombreInstituto);
    const phone = formatPhoneForWA(p.celular);
    if (!phone) {
      navigator.clipboard?.writeText(mensaje);
      alert(`${p.nombre} no tiene celular cargado. Copié el mensaje al portapapeles para enviarlo manualmente:\n\n${mensaje}`);
      return;
    }
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(mensaje)}`, '_blank');
  };

  const reclamarDeuda = (p) => {
    const { pendientes } = estadoCuentaParticular(p, data.configuracion);
    const fechas = pendientes.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)).map(x => fmtFechaCorta(x.fecha)).join(', ');
    if (!fechas) return;
    const cfg = data.configuracion;
    const template = cfg.plantillaWhatsAppParticularDeuda ||
      'Hola {nombre}! Nos quedaron pendientes de pago las clases del {fechas} en {instituto}. Cualquier consulta escribinos, ¡gracias!';
    const mensaje = template
      .replace('{nombre}', p.nombre)
      .replace('{fechas}', fechas)
      .replace('{instituto}', cfg.nombreInstituto);
    const phone = formatPhoneForWA(p.celular);
    if (!phone) {
      navigator.clipboard?.writeText(mensaje);
      alert(`${p.nombre} no tiene celular cargado. Copié el mensaje al portapapeles para enviarlo manualmente:\n\n${mensaje}`);
      return;
    }
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(mensaje)}`, '_blank');
  };

  // Detecta superposición de horario: mismo profesor, mismo día, rangos que se cruzan
  const seSuperpone = (p) => {
    if (!p.dia || !p.horaInicio) return false;
    const inicio = horaAMinutos(p.horaInicio);
    const fin = inicio + (Number(p.duracionMin) || 60);
    return particulares.some(o => {
      if (o.id === p.id || o.profesor !== p.profesor || o.dia !== p.dia) return false;
      const oInicio = horaAMinutos(o.horaInicio);
      const oFin = oInicio + (Number(o.duracionMin) || 60);
      return inicio < oFin && oInicio < fin;
    });
  };

  const profesores = useMemo(() =>
    [...new Set(particulares.map(p => p.profesor).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [particulares]
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-semibold">Alumnos particulares</h2>
            <p className="text-sm text-cream-500 mt-0.5">Clases individuales con profe o con nativo (orales)</p>
          </div>
          <div className="flex gap-1 border border-cream-200 rounded-lg p-1">
            <button
              onClick={() => setSubView('lista')}
              className={`px-3 py-1.5 text-sm font-medium rounded-md ${subView === 'lista' ? 'bg-brand-600 text-white' : 'text-cream-600 hover:bg-cream-100'}`}
            >
              Lista
            </button>
            <button
              onClick={() => setSubView('agenda')}
              className={`px-3 py-1.5 text-sm font-medium rounded-md ${subView === 'agenda' ? 'bg-brand-600 text-white' : 'text-cream-600 hover:bg-cream-100'}`}
            >
              Agenda por profe
            </button>
          </div>
        </div>

        {subView === 'lista' && (
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-cream-400" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Buscar por alumno o profesor..."
                className="w-full pl-11 pr-4 py-3 rounded-xl border border-cream-200 bg-white"
              />
            </div>
            <button
              onClick={() => setEditing('new')}
              className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-3 rounded-xl font-medium flex items-center gap-2 whitespace-nowrap"
            >
              <Plus size={18} /> Nuevo particular
            </button>
          </div>
        )}
      </div>

      {subView === 'lista' && (
        <div className="bg-white rounded-2xl border border-cream-200 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-12 text-center text-cream-400 text-sm">
              {particulares.length === 0 ? 'No hay alumnos particulares cargados todavía' : 'Sin resultados'}
            </div>
          ) : (
            <div className="divide-y divide-cream-100">
              {filtered.map(p => {
                const superpuesto = seSuperpone(p);
                const { saldo, pendientes } = estadoCuentaParticular(p, data.configuracion);
                return (
                  <div key={p.id} className={`flex items-center gap-3 px-5 py-3 hover:bg-cream-50 ${!p.activo ? 'opacity-50' : ''}`}>
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${p.modalidad === 'nativo' ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      <Clock size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm flex items-center gap-2 flex-wrap">
                        {p.nombre}
                        <span className={`text-xs px-1.5 py-0.5 rounded ${p.modalidad === 'nativo' ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'}`}>
                          {p.modalidad === 'nativo' ? 'Nativo (oral)' : 'Profesor'}
                        </span>
                        {superpuesto && (
                          <span className="text-xs px-1.5 py-0.5 bg-red-50 text-red-700 rounded flex items-center gap-1">
                            <AlertCircle size={11} /> Superpuesto
                          </span>
                        )}
                        {saldo > 0 && (
                          <span className="text-xs px-1.5 py-0.5 bg-red-50 text-red-700 rounded font-semibold">
                            Debe {fmtMoney(saldo)} ({pendientes.length} clase{pendientes.length !== 1 ? 's' : ''})
                          </span>
                        )}
                        {!p.activo && <span className="text-xs px-1.5 py-0.5 bg-cream-200 text-cream-600 rounded">Inactivo</span>}
                      </div>
                      <div className="text-xs text-cream-500 truncate">
                        {p.profesor || 'Sin asignar'} · {p.dia || 'Sin día'} {p.horaInicio || ''} · {p.duracionMin || 60} min
                        {p.celular && <> · {p.celular}</>}
                      </div>
                    </div>
                    <button
                      onClick={() => setViendoPerfilId(p.id)}
                      className="text-sm text-emerald-700 hover:bg-emerald-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <History size={14} /> Ver perfil
                    </button>
                    <button
                      onClick={() => enviarWA(p)}
                      className="p-2 text-cream-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg"
                      title="Avisar clase agendada por WhatsApp"
                    >
                      <MessageCircle size={16} />
                    </button>
                    <button onClick={() => setEditing(p)} className="p-2 text-cream-400 hover:text-cream-700 hover:bg-cream-100 rounded-lg">
                      <Edit2 size={16} />
                    </button>
                    <button onClick={() => eliminar(p.id)} className="p-2 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subView === 'agenda' && (
        profesores.length === 0 ? (
          <div className="bg-white rounded-2xl border border-cream-200 p-12 text-center text-cream-400 text-sm">
            Cargá algún alumno particular con profesor asignado para ver la agenda
          </div>
        ) : (
          <div className="space-y-4">
            {profesores.map(profesor => {
              const deEsteProfesor = particulares.filter(p => p.profesor === profesor && p.activo);
              return (
                <div key={profesor} className="bg-white rounded-2xl border border-cream-200 overflow-hidden">
                  <div className="px-6 py-4 border-b border-cream-100 bg-cream-50/60 flex items-center gap-2">
                    <Clock size={16} className="text-cream-400" />
                    <span className="font-semibold text-cream-900">{profesor}</span>
                    <span className="text-xs text-cream-500 bg-cream-200 px-2 py-0.5 rounded-full">{deEsteProfesor.length} clases/semana</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-5">
                    {DIAS_SEMANA.map(dia => {
                      const slots = deEsteProfesor
                        .filter(p => p.dia === dia)
                        .sort((a, b) => horaAMinutos(a.horaInicio) - horaAMinutos(b.horaInicio));
                      if (slots.length === 0) return null;
                      return (
                        <div key={dia} className="border border-cream-200 rounded-xl p-3">
                          <div className="text-xs uppercase tracking-wider text-cream-500 font-medium mb-2">{dia}</div>
                          <div className="space-y-1.5">
                            {slots.map(s => (
                              <div key={s.id} className={`text-sm px-2.5 py-1.5 rounded-lg ${seSuperpone(s) ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-cream-50 text-cream-700'}`}>
                                <span className="font-medium">{s.horaInicio}</span> · {s.nombre}
                                <span className="text-xs text-cream-400"> ({s.duracionMin || 60}min{s.modalidad === 'nativo' ? ' · nativo' : ''})</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {editing && (
        <ParticularForm
          particular={editing === 'new' ? null : editing}
          profesoresExistentes={profesores}
          onSave={guardar}
          onClose={() => setEditing(null)}
        />
      )}

      {viendoPerfil && (
        <ParticularPerfilModal
          particular={viendoPerfil}
          configuracion={data.configuracion}
          estadosSesion={ESTADOS_SESION}
          onRegistrar={(fecha, estado) => registrarSesion(viendoPerfil.id, fecha, estado)}
          onQuitar={(fecha) => quitarHistorial(viendoPerfil.id, fecha)}
          onRegistrarPago={(fecha, monto, metodo) => registrarPago(viendoPerfil.id, fecha, monto, metodo)}
          onQuitarPago={(pagoId) => quitarPago(viendoPerfil.id, pagoId)}
          onReclamar={() => reclamarDeuda(viendoPerfil)}
          onClose={() => setViendoPerfilId(null)}
        />
      )}
    </div>
  );
}

// Perfil de un alumno particular: registrar clases (con fecha elegida a mano,
// no solo "esta semana", por si el horario no se mantiene siempre igual) y
// ver el historial completo de asistencia y pagos en un solo lugar.
function ParticularPerfilModal({ particular: p, configuracion, estadosSesion, onRegistrar, onQuitar, onRegistrarPago, onQuitarPago, onReclamar, onClose }) {
  const [fechaElegida, setFechaElegida] = useState(p.dia ? fechaSesionActual(p.dia) : today());
  const [pagando, setPagando] = useState(false);
  const [montoPago, setMontoPago] = useState('');
  const [fechaPago, setFechaPago] = useState(today());
  const [metodoPago, setMetodoPago] = useState('efectivo');
  const historial = p.historial || [];
  const pagos = p.pagos || [];
  const entrada = historial.find(h => h.fecha === fechaElegida);
  const { saldo, pendientes, aFavor } = estadoCuentaParticular(p, configuracion);
  const pendientesSet = new Set(pendientes.map(x => x.fecha));

  const guardarPago = () => {
    const monto = Number(montoPago);
    if (!monto || monto <= 0) return;
    onRegistrarPago(fechaPago, monto, metodoPago);
    setMontoPago('');
    setPagando(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full my-8 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-lg">{p.nombre}</h2>
            <p className="text-xs text-cream-500 mt-0.5">
              {p.profesor || 'Sin profesor'} · {p.dia || 'Sin día'} {p.horaInicio || ''} · {p.duracionMin || 60} min
            </p>
          </div>
          <button onClick={onClose} className="text-cream-400 hover:text-cream-700"><X size={20} /></button>
        </div>

        <div className="p-6 space-y-5">
          <div className={`rounded-xl p-4 border ${saldo > 0 ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}`}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <label className="text-xs font-medium uppercase tracking-wider text-cream-500">Cuenta corriente</label>
                <p className={`text-xl font-semibold mt-0.5 ${saldo > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {saldo > 0 ? `Debe ${fmtMoney(saldo)}` : aFavor > 0 ? `A favor ${fmtMoney(aFavor)}` : 'Al día'}
                </p>
              </div>
              <button
                onClick={() => setPagando(v => !v)}
                className="text-sm px-3 py-1.5 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white rounded-lg font-medium"
              >
                Registrar un pago
              </button>
            </div>

            {pagando && (
              <div className="flex items-end gap-2 mt-3 flex-wrap">
                <div>
                  <label className="text-xs text-cream-500">Monto</label>
                  <input
                    type="number"
                    value={montoPago}
                    onChange={e => setMontoPago(e.target.value)}
                    placeholder="$"
                    className="w-28 mt-0.5 px-2 py-1.5 rounded-lg border border-cream-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-cream-500">Fecha</label>
                  <input
                    type="date"
                    value={fechaPago}
                    onChange={e => setFechaPago(e.target.value)}
                    className="mt-0.5 px-2 py-1.5 rounded-lg border border-cream-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-cream-500">Medio</label>
                  <select
                    value={metodoPago}
                    onChange={e => setMetodoPago(e.target.value)}
                    className="mt-0.5 px-2 py-1.5 rounded-lg border border-cream-200 bg-white text-sm"
                  >
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia</option>
                  </select>
                </div>
                <button onClick={guardarPago} className="text-sm px-3 py-1.5 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white rounded-lg font-medium">
                  Guardar
                </button>
              </div>
            )}

            {pendientes.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap mt-3">
                {pendientes.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)).map(x => (
                  <span key={x.fecha} className="text-xs px-2 py-0.5 bg-white text-red-700 rounded-full border border-red-200">
                    {fmtFechaCorta(x.fecha)} · {fmtMoney(x.monto)}
                  </span>
                ))}
                <button
                  onClick={onReclamar}
                  className="text-xs px-2 py-0.5 bg-cream-700 hover:bg-cream-800 text-white rounded-full flex items-center gap-1"
                >
                  <MessageCircle size={11} /> Reclamar por WhatsApp
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Registrar una clase</label>
            <p className="text-xs text-cream-400 mt-0.5 mb-2">
              Por defecto sugiere la fecha de esta semana, pero podés elegir cualquier otra (por si ese horario cambió puntualmente).
            </p>
            <input
              type="date"
              value={fechaElegida}
              onChange={e => setFechaElegida(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm mb-2"
            />
            {entrada ? (
              <div className="flex items-center gap-2 flex-wrap bg-cream-50 border border-cream-200 rounded-lg p-3">
                <span className={`text-xs px-2 py-1 rounded ${estadosSesion[entrada.estado].badgeClass}`}>
                  {estadosSesion[entrada.estado].label}
                </span>
                {entrada.estado !== 'cancelado_aviso' && (
                  <span className={pendientesSet.has(entrada.fecha) ? 'text-xs text-red-600 font-medium' : 'text-xs text-emerald-600 font-medium'}>
                    {fmtMoney(entrada.monto ?? precioClaseParticular(p, configuracion))} {pendientesSet.has(entrada.fecha) ? '· pendiente' : '· cubierta'}
                  </span>
                )}
                <button
                  onClick={() => onQuitar(fechaElegida)}
                  className="text-xs px-2 py-1 text-cream-500 hover:text-red-600 hover:bg-red-50 rounded-lg ml-auto"
                >
                  Borrar registro
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => onRegistrar(fechaElegida, 'asistio')}
                  className="text-xs px-3 py-1.5 bg-emerald-100 text-emerald-700 hover:bg-emerald-200 rounded-lg font-medium"
                >
                  Asistió
                </button>
                <button
                  onClick={() => onRegistrar(fechaElegida, 'cancelado_aviso')}
                  className="text-xs px-3 py-1.5 bg-cream-200 text-cream-700 hover:bg-cream-300 rounded-lg font-medium"
                >
                  Canceló con aviso
                </button>
                <button
                  onClick={() => onRegistrar(fechaElegida, 'no_show')}
                  className="text-xs px-3 py-1.5 bg-amber-100 text-amber-700 hover:bg-amber-200 rounded-lg font-medium"
                >
                  Faltó sin avisar
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Pagos registrados ({pagos.length})</label>
            {pagos.length === 0 ? (
              <p className="text-xs text-cream-400 mt-2">Sin pagos registrados todavía.</p>
            ) : (
              <div className="mt-2 flex flex-col gap-1.5">
                {[...pagos].sort((a, b) => b.fecha.localeCompare(a.fecha)).map(pg => (
                  <div key={pg.id} className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-cream-700 w-10">{fmtFechaCorta(pg.fecha)}</span>
                    <span className="text-emerald-700 font-medium">{fmtMoney(pg.monto)}</span>
                    <span className="text-cream-400">
                      {pg.metodo === 'efectivo' ? 'efectivo' : pg.metodo === 'transferencia' ? 'transferencia' : 'sin especificar'}
                    </span>
                    <button
                      onClick={() => onQuitarPago(pg.id)}
                      title="Quitar este pago (si se cargó por error)"
                      className="text-cream-300 hover:text-red-500 ml-auto"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Historial de clases ({historial.length})</label>
            {historial.length === 0 ? (
              <p className="text-xs text-cream-400 mt-2">Sin clases registradas todavía.</p>
            ) : (
              <div className="mt-2 flex flex-col gap-1.5">
                {[...historial].sort((a, b) => b.fecha.localeCompare(a.fecha)).map(h => {
                  const info = estadosSesion[h.estado];
                  return (
                    <div key={h.fecha} className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-cream-700 w-10">{fmtFechaCorta(h.fecha)}</span>
                      <span className={`px-1.5 py-0.5 rounded ${info.badgeClass}`}>{info.label}</span>
                      {h.estado !== 'cancelado_aviso' && (
                        <span className={pendientesSet.has(h.fecha) ? 'text-red-600' : 'text-emerald-600'}>
                          {fmtMoney(h.monto ?? precioClaseParticular(p, configuracion))} {pendientesSet.has(h.fecha) ? '· pendiente' : '· cubierta'}
                        </span>
                      )}
                      <button
                        onClick={() => onQuitar(h.fecha)}
                        title="Quitar este registro (si se cargó por error)"
                        className="text-cream-300 hover:text-red-500 ml-auto"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button onClick={onClose} className="w-full px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

function ParticularForm({ particular, profesoresExistentes, onSave, onClose }) {
  const [form, setForm] = useState(particular || {
    nombre: '', celular: '', profesor: '', modalidad: 'profe', dia: 'Lunes', horaInicio: '', duracionMin: 60, activo: true, observaciones: '', historial: []
  });
  const set = (k, v) => setForm({ ...form, [k]: v });

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-md w-full my-8 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold text-lg">{particular ? 'Editar particular' : 'Nuevo alumno particular'}</h2>
          <button onClick={onClose} className="text-cream-400 hover:text-cream-700"><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <Field label="Nombre" value={form.nombre} onChange={v => set('nombre', v)} />
          <Field label="Celular (opcional)" value={form.celular} onChange={v => set('celular', v)} hint="Sin 0 ni 15" />

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Modalidad</label>
            <div className="flex gap-2 mt-1">
              {[{ id: 'profe', label: 'Con profesor' }, { id: 'nativo', label: 'Nativo (oral)' }].map(m => (
                <button
                  key={m.id}
                  onClick={() => set('modalidad', m.id)}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium border ${
                    form.modalidad === m.id ? 'bg-brand-600 text-white border-brand-600' : 'border-cream-200 text-cream-600 hover:bg-cream-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Profesor</label>
            <input
              type="text"
              list="profesores-existentes"
              value={form.profesor}
              onChange={e => set('profesor', e.target.value)}
              className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
            <datalist id="profesores-existentes">
              {(profesoresExistentes || []).map(p => <option key={p} value={p} />)}
            </datalist>
            <p className="text-xs text-cream-400 mt-1">Nombre del profe o del nativo a cargo. Empezá a escribir para elegir uno ya cargado.</p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Día</label>
              <select
                value={form.dia}
                onChange={e => set('dia', e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
              >
                {DIAS_SEMANA.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Hora</label>
              <select
                value={form.horaInicio}
                onChange={e => set('horaInicio', e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
              >
                <option value="">— Elegir —</option>
                {HORARIOS_15MIN.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Duración</label>
              <select
                value={form.duracionMin}
                onChange={e => set('duracionMin', Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
              >
                <option value={30}>30 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Observaciones</label>
            <textarea
              value={form.observaciones}
              onChange={e => set('observaciones', e.target.value)}
              rows={2}
              className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
            />
          </div>

          <div className="flex gap-2 pt-4 border-t border-cream-200">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button
              onClick={() => onSave(form)}
              disabled={!form.nombre || !form.profesor || !form.horaInicio}
              className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm disabled:opacity-50"
            >
              Guardar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// CAJA TAB
// ============================================================
function CajaTab({ data, update, guardarConteoNuevo, borrarComprobantePendienteDelServidor }) {
  const [fechaSel, setFechaSel] = useState(today());
  const [cargandoConteo, setCargandoConteo] = useState(false);
  const [montoConteo, setMontoConteo] = useState('');

  const { items, total } = useMemo(() => cobradoEfectivoDelDia(data, fechaSel), [data, fechaSel]);
  const conteoVigente = useMemo(() => ultimoConteoHasta(data, fechaSel), [data, fechaSel]);
  const cobradoDesdeConteo = useMemo(
    () => cobradoEfectivoDesde(data, conteoVigente, fechaSel),
    [data, conteoVigente, fechaSel]
  );
  const totalEsperado = conteoVigente ? conteoVigente.monto + cobradoDesdeConteo : null;

  const esHoy = fechaSel === today();
  const cambiarDia = (delta) => {
    const [y, m, d] = fechaSel.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    setFechaSel(fechaLocal(dt));
  };

  const guardarConteo = () => {
    const monto = Number(montoConteo);
    if (!monto || monto <= 0) return;
    const nuevoConteo = { id: uid(), fecha: today(), hora: horaActual(), monto };
    update({ cajaConteos: [...(data.cajaConteos || []), nuevoConteo] });
    guardarConteoNuevo(nuevoConteo);
    setMontoConteo('');
    setCargandoConteo(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="font-display text-2xl font-semibold text-navy-600">Caja</h2>
        <div className="flex items-center gap-1 bg-white border border-cream-200 rounded-lg px-2 py-1.5">
          <button onClick={() => cambiarDia(-1)} className="w-7 h-7 rounded-md text-cream-600 hover:bg-cream-100">‹</button>
          <span className="text-sm font-semibold text-navy-600 px-2">
            {esHoy ? 'Hoy · ' : ''}{fmtFechaCorta(fechaSel)}
          </span>
          <button
            onClick={() => cambiarDia(1)}
            disabled={esHoy}
            className={`w-7 h-7 rounded-md ${esHoy ? 'text-cream-200 cursor-not-allowed' : 'text-cream-600 hover:bg-cream-100'}`}
          >
            ›
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="bg-white border border-cream-200 rounded-2xl p-5 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-cream-600">Último conteo</div>
          {conteoVigente ? (
            <>
              <div className="font-display text-3xl font-semibold text-navy-600">{fmtMoney(conteoVigente.monto)}</div>
              <div className="text-sm text-cream-600">
                Cargado el {fmtFechaCorta(conteoVigente.fecha)}{conteoVigente.hora ? `, ${conteoVigente.hora}` : ''}
              </div>
            </>
          ) : (
            <div className="text-sm text-cream-600">Todavía no cargaste ningún conteo.</div>
          )}
          {!cargandoConteo ? (
            <button
              onClick={() => setCargandoConteo(true)}
              className="mt-1 text-sm font-semibold px-3 py-2 border border-cream-300 rounded-lg text-navy-600 hover:bg-cream-50"
            >
              {conteoVigente ? 'Actualizar conteo' : 'Cargar mi primer conteo'}
            </button>
          ) : (
            <div className="flex items-end gap-2 flex-wrap pt-1">
              <div>
                <label className="text-xs text-cream-500">Efectivo contado ahora</label>
                <input
                  type="number"
                  value={montoConteo}
                  onChange={e => setMontoConteo(e.target.value)}
                  placeholder="$"
                  className="block mt-0.5 px-2 py-1.5 rounded-lg border border-cream-300 bg-white text-sm w-32"
                  autoFocus
                />
              </div>
              <button onClick={guardarConteo} className="text-sm px-3 py-1.5 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white rounded-lg font-medium">
                Guardar
              </button>
              <button onClick={() => { setCargandoConteo(false); setMontoConteo(''); }} className="text-sm px-3 py-1.5 text-cream-500 hover:text-cream-700">
                Cancelar
              </button>
            </div>
          )}
        </div>

        <div className="bg-cream-50 border border-cream-300 rounded-2xl p-5 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-cream-700">Deberías tener ahora</div>
          {totalEsperado != null ? (
            <>
              <div className="font-display text-3xl font-semibold text-emerald-700">{fmtMoney(totalEsperado)}</div>
              <div className="text-sm text-cream-700">
                Conteo {fmtMoney(conteoVigente.monto)} + cobrado desde entonces {fmtMoney(cobradoDesdeConteo)}
              </div>
            </>
          ) : (
            <div className="text-sm text-cream-600">Cargá un conteo para ver este número.</div>
          )}
        </div>
      </div>

      <ComprobantesPendientesPanel data={data} update={update} borrarComprobantePendienteDelServidor={borrarComprobantePendienteDelServidor} />

      <div className="bg-white border border-cream-200 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-cream-200">
          <span className="text-sm font-semibold text-navy-600">Cobrado en efectivo {esHoy ? 'hoy' : 'ese día'}</span>
          <span className="font-display text-xl font-bold text-emerald-700">{fmtMoney(total)}</span>
        </div>
        {items.length === 0 ? (
          <div className="px-5 py-6 text-sm text-cream-500">Sin cobros en efectivo registrados para este día.</div>
        ) : (
          items.map(it => (
            <div key={it.id} className="flex items-center gap-4 px-5 py-3.5 border-b border-cream-100 last:border-b-0">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-navy-600 truncate">{it.nombre}</div>
                <div className="text-xs text-cream-500">{it.concepto}</div>
              </div>
              <span className="text-xs text-cream-400 w-12">{it.hora}</span>
              <span className="text-sm font-semibold text-navy-600 w-24 text-right">{fmtMoney(it.monto)}</span>
            </div>
          ))
        )}
      </div>

      <div className="text-xs text-cream-500 italic px-1">
        Esta pantalla solo suma lo que ya cobraste — no cambia ningún dato de alumnos, cuotas ni pagos.
      </div>
    </div>
  );
}

// Arma, para un comprobante-pendiente en la cola, los datos que necesita el
// PDF (alumno, curso, una línea por cada cuota incluida con su período y si
// quedó parcial). Se arma recién acá -- con los datos más actualizados del
// momento -- en vez de guardar el PDF ya armado desde que se cobró.
const datosComprobante = (comprobante, data) => {
  const alumno = data.alumnos.find(a => a.id === comprobante.alumnoId);
  if (!alumno) return null;
  const curso = data.cursos.find(c => c.id === alumno.cursoId);
  const pagos = data.pagos.filter(p => comprobante.pagoIds.includes(p.id));
  if (pagos.length === 0) return null;
  const lineas = pagos.map(p => {
    const periodo = PERIODOS.find(per => per.id === p.periodoId);
    const estado = obtenerEstadoCuota(data.pagos, alumno.id, p.periodoId, p.anio);
    const label = periodo?.id === 'INSC' ? `Matrícula ${p.anio}`
      : periodo?.id === 'EXAM' ? `Examen ${p.anio}`
      : `${periodo?.full || periodo?.label || p.periodoId} ${p.anio}`;
    return { label, metodo: p.metodo, monto: p.montoCobrado || 0, parcial: estado.estado === 'parcial', saldo: estado.saldo };
  });
  const fecha = pagos.map(p => p.fechaPago).sort().slice(-1)[0];
  const total = lineas.reduce((s, l) => s + l.monto, 0);
  return { alumno, curso, lineas, fecha, total };
};

// Cola de comprobantes de pago esperando para mandarse por mail, visible en
// Caja. Cada cobro a un alumno con mail cargado llega acá solo (ver
// comprobantesPendientesDePagos) -- nada se manda en el momento, así que si
// alguien se da cuenta que cobró algo mal todavía puede sacarlo de acá antes
// de que salga ningún mail.
function ComprobantesPendientesPanel({ data, update, borrarComprobantePendienteDelServidor }) {
  const [estadoPorId, setEstadoPorId] = useState({}); // id -> 'enviando' | 'error'
  const pendientes = data.comprobantesPendientes || [];

  if (pendientes.length === 0) return null;

  const quitarDeCola = (id) => {
    update({ comprobantesPendientes: (data.comprobantesPendientes || []).filter(c => c.id !== id) });
    borrarComprobantePendienteDelServidor(id);
    setEstadoPorId(s => { const copia = { ...s }; delete copia[id]; return copia; });
  };

  const descargar = (comprobante, info) => {
    const doc = generarComprobantePDF({
      alumno: info.alumno, curso: info.curso,
      lineas: info.lineas, fecha: info.fecha, nroComprobante: comprobante.id.slice(-6).toUpperCase()
    });
    descargarComprobantePDF(doc, `Comprobante_${info.alumno.apellido}_${info.fecha}.pdf`);
  };

  const enviar = async (comprobante, info) => {
    setEstadoPorId(s => ({ ...s, [comprobante.id]: 'enviando' }));
    const doc = generarComprobantePDF({
      alumno: info.alumno, curso: info.curso,
      lineas: info.lineas, fecha: info.fecha, nroComprobante: comprobante.id.slice(-6).toUpperCase()
    });
    const pdfBase64 = comprobantePDFBase64(doc);
    const resultado = await storage.enviarComprobantePorMail({
      email: info.alumno.email,
      nombreArchivo: `Comprobante_${info.alumno.apellido}_${info.fecha}.pdf`,
      alumnoNombre: fullName(info.alumno),
      montoTotal: info.total,
      pdfBase64
    });
    if (resultado.ok) {
      quitarDeCola(comprobante.id);
    } else {
      setEstadoPorId(s => ({ ...s, [comprobante.id]: 'error' }));
    }
  };

  return (
    <div className="bg-white border border-cream-200 rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-cream-200">
        <span className="text-sm font-semibold text-navy-600">Comprobantes pendientes de enviar</span>
        <span className="text-xs font-semibold text-white bg-amber-500 rounded-full px-2 py-0.5">{pendientes.length}</span>
      </div>
      {pendientes.map(comprobante => {
        const info = datosComprobante(comprobante, data);
        if (!info) return null;
        const estado = estadoPorId[comprobante.id];
        return (
          <div key={comprobante.id} className="flex items-center gap-4 px-5 py-3.5 border-b border-cream-100 last:border-b-0 flex-wrap">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-navy-600 truncate">{fullName(info.alumno)}</div>
              <div className="text-xs text-cream-500 truncate">
                {info.lineas.map(l => l.label).join(' · ')} — {info.alumno.email}
              </div>
              {estado === 'error' && (
                <div className="text-xs text-brand-600 mt-0.5">No se pudo mandar el mail. Probá de nuevo.</div>
              )}
            </div>
            <span className="text-sm font-semibold text-navy-600">{fmtMoney(info.total)}</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => descargar(comprobante, info)}
                title="Descargar PDF para revisar"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-cream-500 hover:bg-cream-100"
              >
                <Download size={15} />
              </button>
              <button
                onClick={() => enviar(comprobante, info)}
                disabled={estado === 'enviando'}
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-sm text-white rounded-lg disabled:opacity-60"
              >
                <Send size={13} /> {estado === 'enviando' ? 'Enviando…' : 'Enviar'}
              </button>
              <button
                onClick={() => quitarDeCola(comprobante.id)}
                title="Sacar de la lista sin enviar"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-cream-400 hover:bg-cream-100 hover:text-brand-600"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        );
      })}
      <div className="px-5 py-2.5 text-xs text-cream-500 italic bg-cream-50">
        Se encolan solos al cobrar a un alumno con mail cargado. Si cobraste algo mal, sacalo de acá antes de enviarlo.
      </div>
    </div>
  );
}

// ============================================================
// INSCRIPCIÓN 2027 TAB
// ============================================================
function Inscripcion2027Tab({ data, update, guardarInscripcionNueva, borrarInscripcionDelServidor, guardarPagosNuevos, borrarPagoDelServidor, guardarComprobantePendienteNuevo }) {
  const [subTab, setSubTab] = useState('nueva'); // 'nueva' | 'listado'
  const [query, setQuery] = useState('');
  const [alumnoSeleccionadoId, setAlumnoSeleccionadoId] = useState(null);
  const [cargandoNuevo, setCargandoNuevo] = useState(false);
  const [nuevoForm, setNuevoForm] = useState({ nombre: '', apellido: '', dni: '', celular: '' });
  const [cursoDestinoId, setCursoDestinoId] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [mensajeEditadoManualmente, setMensajeEditadoManualmente] = useState(false);
  const [guardada, setGuardada] = useState(null);
  const [viendoCuotasAlumno, setViendoCuotasAlumno] = useState(null);
  const [pagandoMatricula, setPagandoMatricula] = useState(null); // { alumno, selectedPeriodos }
  const [agrupadoPor, setAgrupadoPor] = useState('alumno'); // 'alumno' | 'curso' — para el listado

  const yaInscriptosIds = useMemo(() => new Set(data.inscripciones2027.map(i => i.alumnoId)), [data.inscripciones2027]);
  const cursosActivos = data.cursos.filter(c => c.activo);

  const resultados = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return data.alumnos.filter(a =>
      (a.dni || '').includes(q) || (a.apellido + ' ' + a.nombre).toLowerCase().includes(q)
    ).slice(0, 8);
  }, [data.alumnos, query]);

  const alumnoSeleccionado = alumnoSeleccionadoId ? data.alumnos.find(a => a.id === alumnoSeleccionadoId) : null;
  const cursoOrigen = alumnoSeleccionado ? data.cursos.find(c => c.id === alumnoSeleccionado.cursoId) : null;
  const inscripcionExistente = alumnoSeleccionado ? data.inscripciones2027.find(i => i.alumnoId === alumnoSeleccionado.id) : null;

  // Mensaje de WhatsApp preestablecido: se recalcula solo mientras no se
  // haya tocado a mano, para no pisar una edición manual del texto.
  useEffect(() => {
    if (mensajeEditadoManualmente) return;
    const nombre = cargandoNuevo ? nuevoForm.nombre : (alumnoSeleccionado?.nombre || '');
    const cursoNombre = cursosActivos.find(c => c.id === cursoDestinoId)?.nombre || '';
    if (!nombre || !cursoNombre) { setMensaje(''); return; }
    setMensaje(`Hola! Confirmamos la inscripción ${ANIO_INSCRIPCION_NUEVA} de ${nombre} en ${data.configuracion.nombreInstituto} (${cursoNombre}). ¡Nos vemos pronto!`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alumnoSeleccionado, cargandoNuevo, nuevoForm.nombre, cursoDestinoId, mensajeEditadoManualmente]);

  const elegirAlumno = (a) => {
    setAlumnoSeleccionadoId(a.id);
    setCargandoNuevo(false);
    // Default: el curso siguiente sugerido (configurado en Cursos); si no
    // tiene uno cargado, se deja el mismo curso actual como punto de
    // partida. Siempre se puede cambiar en el selector de abajo.
    const cursoActual = data.cursos.find(c => c.id === a.cursoId);
    setCursoDestinoId(cursoActual?.cursoSiguienteId || a.cursoId || '');
    setMensajeEditadoManualmente(false);
    setGuardada(null);
  };

  const elegirNuevo = () => {
    setAlumnoSeleccionadoId(null);
    setCargandoNuevo(true);
    setNuevoForm({ nombre: '', apellido: query, dni: '', celular: '' });
    setCursoDestinoId('');
    setMensajeEditadoManualmente(false);
    setGuardada(null);
  };

  const cancelar = () => {
    setAlumnoSeleccionadoId(null);
    setCargandoNuevo(false);
    setQuery('');
    setNuevoForm({ nombre: '', apellido: '', dni: '', celular: '' });
    setCursoDestinoId('');
    setMensaje('');
    setMensajeEditadoManualmente(false);
    setGuardada(null);
  };

  // Mismo chequeo que ya tiene el alta de alumnos en Alumnos: si el DNI
  // que se está tipeando coincide con uno que ya existe (activo o dado de
  // baja), avisar y ofrecer usar ese en vez de crear un duplicado.
  const dniCoincidente = useMemo(() => {
    if (!cargandoNuevo) return null;
    const dni = (nuevoForm.dni || '').trim();
    if (dni.length < 6) return null;
    return data.alumnos.find(a => (a.dni || '').trim() === dni) || null;
  }, [cargandoNuevo, nuevoForm.dni, data.alumnos]);

  const puedeGuardar = !!cursoDestinoId && (
    cargandoNuevo
      ? nuevoForm.nombre.trim() && nuevoForm.apellido.trim() && nuevoForm.dni.trim() && !dniCoincidente
      : !!alumnoSeleccionado
  );

  const guardarInscripcion = () => {
    if (!puedeGuardar) return;
    let alumno = alumnoSeleccionado;
    if (cargandoNuevo) {
      alumno = {
        nombre: nuevoForm.nombre.trim(), apellido: nuevoForm.apellido.trim(), dni: nuevoForm.dni.trim(), celular: nuevoForm.celular.trim(),
        celularAlternativo: '', contactoNombre: '', fechaNacimiento: '',
        id: uid(), cursoId: cursoDestinoId, horarioCurso: '', grupoFamiliarId: null, activo: true, observaciones: '',
        // No es alumno de 2026 -- recién arranca en 2027. Sin esto, figuraría
        // debiendo todas las cuotas de 2026 (como cualquier alumno activo sin
        // fecha de alta, que por default se asume que corresponden desde el
        // inicio del año).
        fechaAlta: `${ANIO_INSCRIPCION_NUEVA}-01-01`,
        creadoEn: today(), creadoHora: horaActual()
      };
      update({ alumnos: [...data.alumnos, alumno] });
    }
    const nuevaInscripcion = {
      id: uid(),
      alumnoId: alumno.id,
      cursoOrigenId: cargandoNuevo ? null : (alumno.cursoId || null),
      cursoDestinoId,
      fecha: today()
    };
    update({ inscripciones2027: [...data.inscripciones2027, nuevaInscripcion] });
    guardarInscripcionNueva(nuevaInscripcion);
    setGuardada({ inscripcion: nuevaInscripcion, alumno });
  };

  const enviarWhatsApp = (alumno) => {
    const phone = formatPhoneForWA(alumno.celular);
    if (!phone) {
      navigator.clipboard?.writeText(mensaje);
      alert(`${alumno.nombre} no tiene celular cargado. Copié el mensaje al portapapeles para enviarlo manualmente:\n\n${mensaje}`);
      return;
    }
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(mensaje)}`, '_blank');
  };

  // Abre el cobro de matrícula ya enfocado en lo que falta: si ya hay un
  // pago parcial, cobra puntualmente el saldo restante (no el precio de
  // lista completo de nuevo); si no pagó nada, cobra el precio vigente.
  const cobrarMatricula = (alumno) => {
    const estado = obtenerEstadoCuota(data.pagos, alumno.id, 'INSC', ANIO_INSCRIPCION_NUEVA);
    setPagandoMatricula({
      alumno,
      selectedPeriodos: estado.estado === 'parcial'
        ? [{ alumnoId: alumno.id, periodoId: 'INSC', anio: ANIO_INSCRIPCION_NUEVA, esSaldo: true, montoSaldo: estado.saldo }]
        : [{ alumnoId: alumno.id, periodoId: 'INSC', anio: ANIO_INSCRIPCION_NUEVA }]
    });
  };

  const onConfirmPagoMatricula = (paymentDetails) => {
    const alumno = pagandoMatricula.alumno;
    const detalle = paymentDetails.perAlumno[alumno.id]?.['INSC'];
    const nuevoPago = {
      id: uid(),
      alumnoId: alumno.id,
      periodoId: 'INSC',
      anio: ANIO_INSCRIPCION_NUEVA,
      fechaPago: paymentDetails.fechaPago || today(),
      horaPago: paymentDetails.horaPago || horaActual(),
      montoCobrado: detalle?.monto || 0,
      // null = cobro de saldo/parcial: no guardar un precio nuevo acá, el
      // precio real de la cuota lo tiene el primer pago (ver obtenerEstadoCuota)
      precioFijado: detalle && detalle.precioFijado != null ? detalle.precioFijado : undefined,
      montoTotal: detalle?.monto || 0,
      metodo: detalle?.metodo || 'efectivo',
      montoEfectivo: detalle?.montoEfectivo || 0,
      observaciones: ''
    };
    const delta = (detalle?.extraAFavor || 0) - (detalle?.creditoAplicado || 0);
    const alumnosActualizados = delta !== 0
      ? data.alumnos.map(a => a.id === alumno.id ? { ...a, saldoAFavor: Math.max(0, (a.saldoAFavor || 0) + delta) } : a)
      : data.alumnos;
    const nuevosComprobantes = comprobantesPendientesDePagos([nuevoPago], alumnosActualizados);
    update({
      pagos: [...data.pagos, nuevoPago],
      alumnos: alumnosActualizados,
      comprobantesPendientes: [...(data.comprobantesPendientes || []), ...nuevosComprobantes]
    });
    guardarPagosNuevos([nuevoPago]);
    nuevosComprobantes.forEach(c => guardarComprobantePendienteNuevo(c));
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        <div className="flex gap-1 border-b border-cream-200 -mx-6 px-6 -mt-6 pt-4 mb-0">
          {[
            { id: 'nueva', label: 'Nueva inscripción' },
            { id: 'listado', label: `Inscriptos ${ANIO_INSCRIPCION_NUEVA}${data.inscripciones2027.length > 0 ? ' · ' + data.inscripciones2027.length : ''}` }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-all ${
                subTab === t.id ? 'border-brand-600 text-brand-600' : 'border-transparent text-cream-500 hover:text-cream-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'nueva' && (
          <div className="pt-2 space-y-4 max-w-xl">
            <p className="text-xs text-cream-500">
              Esto no afecta nada de {ANIO_DEUDA_ACTUAL}: cuotas, precios y el curso actual del alumno siguen exactamente igual hasta que arranque {ANIO_INSCRIPCION_NUEVA}.
            </p>

            {!alumnoSeleccionado && !cargandoNuevo && (
              <div className="space-y-2">
                <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Buscar por DNI o apellido</label>
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-cream-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="DNI o apellido..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-cream-200 bg-white text-sm"
                  />
                </div>
                {query.trim().length >= 2 && (
                  <div className="space-y-1.5">
                    {resultados.length === 0 && (
                      <p className="text-xs text-cream-400 px-1">No encontramos a nadie con ese dato.</p>
                    )}
                    {resultados.map(a => {
                      const curso = data.cursos.find(c => c.id === a.cursoId);
                      const yaInscripto = yaInscriptosIds.has(a.id);
                      return (
                        <button
                          key={a.id}
                          onClick={() => elegirAlumno(a)}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-cream-200 hover:border-brand-400 hover:bg-cream-50 text-left"
                        >
                          <Avatar alumno={a} size="sm" />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold text-cream-900">{fullName(a)}</div>
                            <div className="text-xs text-cream-500">DNI {a.dni || '—'} · {curso?.nombre || 'Sin curso'}{!a.activo ? ' · Inactivo' : ''}</div>
                          </div>
                          {yaInscripto && <span className="text-xs px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded shrink-0">Ya inscripto {ANIO_INSCRIPCION_NUEVA}</span>}
                        </button>
                      );
                    })}
                    <button onClick={elegirNuevo} className="text-xs font-medium text-cream-500 hover:text-cream-800 border border-dashed border-cream-300 rounded-lg px-3 py-2 w-full text-left">
                      Ninguno de estos — cargar como alumno nuevo
                    </button>
                  </div>
                )}
              </div>
            )}

            {(alumnoSeleccionado || cargandoNuevo) && (
              <div className="space-y-4">
                <div className="flex items-center justify-between bg-cream-50 rounded-xl px-4 py-3">
                  <span className="text-sm font-medium text-cream-900">
                    {cargandoNuevo ? 'Alumno nuevo' : fullName(alumnoSeleccionado)}
                  </span>
                  <button onClick={cancelar} className="text-xs text-cream-500 hover:text-cream-800">Cambiar</button>
                </div>

                {inscripcionExistente && (
                  <div className="space-y-3">
                    <div className="bg-cream-50 border border-cream-200 rounded-xl p-4 text-sm text-cream-700">
                      Ya tiene una inscripción {ANIO_INSCRIPCION_NUEVA} registrada ({cursosActivos.find(c => c.id === inscripcionExistente.cursoDestinoId)?.nombre || '—'}, el {fmtFechaCorta(inscripcionExistente.fecha)}). Para cambiar el curso elegido, borrala desde "Inscriptos {ANIO_INSCRIPCION_NUEVA}" y volvé a cargarla.
                    </div>
                    <ResumenMatricula alumno={alumnoSeleccionado} data={data} onCobrar={() => cobrarMatricula(alumnoSeleccionado)} />
                  </div>
                )}

                {cargandoNuevo && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Apellido" value={nuevoForm.apellido} onChange={v => setNuevoForm({ ...nuevoForm, apellido: v })} />
                      <Field label="Nombre" value={nuevoForm.nombre} onChange={v => setNuevoForm({ ...nuevoForm, nombre: v })} />
                      <Field label="DNI" value={nuevoForm.dni} onChange={v => setNuevoForm({ ...nuevoForm, dni: v })} />
                      <Field label="Celular" value={nuevoForm.celular} onChange={v => setNuevoForm({ ...nuevoForm, celular: v })} hint="Sin 0 ni 15" />
                    </div>
                    {dniCoincidente && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3">
                        <Avatar alumno={dniCoincidente} size="sm" />
                        <div className="flex-1 min-w-0 text-sm">
                          <div className="font-medium text-amber-900">
                            Ya existe un alumno con este DNI: {fullName(dniCoincidente)}
                            {!dniCoincidente.activo && <span className="ml-1.5 text-xs px-1.5 py-0.5 bg-amber-200 text-amber-800 rounded">Dado de baja</span>}
                          </div>
                          <p className="text-xs text-amber-700 mt-0.5">No se puede guardar como alumno nuevo con un DNI repetido. Usá sus datos en vez de duplicarlo.</p>
                        </div>
                        <button
                          onClick={() => elegirAlumno(dniCoincidente)}
                          className="shrink-0 text-sm bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg font-medium whitespace-nowrap"
                        >
                          Usar estos datos
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!cargandoNuevo && alumnoSeleccionado && (
                  <div className="text-xs text-cream-500">
                    Curso {ANIO_DEUDA_ACTUAL} actual: <span className="font-medium text-cream-800">{cursoOrigen?.nombre || 'Sin curso'}</span>
                    {cursoOrigen?.cursoSiguienteId && (
                      <> · sugerido para {ANIO_INSCRIPCION_NUEVA}: <span className="font-medium text-cream-800">{cursosActivos.find(c => c.id === cursoOrigen.cursoSiguienteId)?.nombre || '—'}</span></>
                    )}
                  </div>
                )}

                {guardada ? (
                  <div className="space-y-3">
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
                      <div className="flex items-center gap-2 text-emerald-800 text-sm">
                        <Check size={16} /> Inscripción guardada.
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        <button onClick={() => enviarWhatsApp(guardada.alumno)} className="bg-[#25D366] hover:brightness-95 text-white text-sm font-medium px-3 py-2 rounded-lg flex items-center gap-2">
                          <MessageCircle size={14} /> Enviar WhatsApp
                        </button>
                        <button onClick={cancelar} className="text-sm font-medium text-cream-500 hover:text-cream-800 px-3 py-2 rounded-lg">
                          Nueva inscripción
                        </button>
                      </div>
                    </div>
                    <ResumenMatricula alumno={guardada.alumno} data={data} onCobrar={() => cobrarMatricula(guardada.alumno)} />
                  </div>
                ) : !inscripcionExistente && (
                  <>
                    <div>
                      <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Curso para {ANIO_INSCRIPCION_NUEVA}</label>
                      <select
                        value={cursoDestinoId}
                        onChange={e => setCursoDestinoId(e.target.value)}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
                      >
                        <option value="">— Elegir curso —</option>
                        {cursosActivos.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Mensaje de WhatsApp</label>
                      <textarea
                        rows={3}
                        value={mensaje}
                        onChange={e => { setMensaje(e.target.value); setMensajeEditadoManualmente(true); }}
                        className="w-full mt-1 px-3 py-2.5 rounded-lg border border-cream-200 bg-white text-sm resize-none"
                      />
                    </div>

                    <button
                      onClick={guardarInscripcion}
                      disabled={!puedeGuardar}
                      className="w-full bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-3 rounded-xl font-medium disabled:opacity-50"
                    >
                      Guardar inscripción
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {subTab === 'listado' && (
        <Inscriptos2027Listado
          data={data}
          update={update}
          borrarInscripcionDelServidor={borrarInscripcionDelServidor}
          agrupadoPor={agrupadoPor}
          setAgrupadoPor={setAgrupadoPor}
          onVerCuotas={setViendoCuotasAlumno}
        />
      )}

      {viendoCuotasAlumno && (
        <AlumnoCuotasModal
          alumno={viendoCuotasAlumno}
          data={data}
          update={update}
          guardarPagosNuevos={guardarPagosNuevos}
          borrarPagoDelServidor={borrarPagoDelServidor}
          guardarComprobantePendienteNuevo={guardarComprobantePendienteNuevo}
          anioInicial={ANIO_INSCRIPCION_NUEVA}
          onClose={() => setViendoCuotasAlumno(null)}
        />
      )}

      {pagandoMatricula && (
        <PaymentModal
          data={data}
          update={update}
          selectedPeriodos={pagandoMatricula.selectedPeriodos}
          onClose={() => setPagandoMatricula(null)}
          onConfirm={onConfirmPagoMatricula}
        />
      )}
    </div>
  );
}

// Resumen compacto de la matrícula del año nuevo para un alumno: lo
// abonado, lo que falta, y un botón para cobrar directo (reutiliza el
// mismo PaymentModal de siempre, no un cobro aparte). Si todavía no pagó
// nada, el "restante" es el valor vigente ahora mismo -- que puede
// cambiar si se actualiza la matrícula en Configuración antes de
// cobrarla; una vez que hay un primer pago, el restante queda fijo a
// ese valor (mismo criterio que ya usan las cuotas mensuales).
function ResumenMatricula({ alumno, data, onCobrar }) {
  const estado = obtenerEstadoCuota(data.pagos, alumno.id, 'INSC', ANIO_INSCRIPCION_NUEVA);
  if (estado.estado === 'pagado') {
    return (
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-800 flex items-center gap-2">
        <Check size={16} /> Matrícula {ANIO_INSCRIPCION_NUEVA} pagada ({fmtMoney(estado.cobrado)}).
      </div>
    );
  }
  const calc = calcularCuota(alumno, 'INSC', ANIO_INSCRIPCION_NUEVA, data);
  const precioActual = calc && !calc.error ? calc.efectivo : 0;
  const abonado = estado.cobrado || 0;
  const restante = abonado > 0 ? estado.saldo : precioActual;
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
      <div className="text-sm font-semibold text-amber-900">Matrícula {ANIO_INSCRIPCION_NUEVA} de {fullName(alumno)}</div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-amber-700">Abonado</span>
        <span className="font-semibold text-amber-900">{fmtMoney(abonado)}</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-amber-700">Restante</span>
        <span className="font-semibold text-amber-900">{fmtMoney(restante)}</span>
      </div>
      <p className="text-xs text-amber-600 italic">
        {abonado > 0
          ? 'El restante queda fijo al valor de la matrícula del primer pago, no cambia aunque se actualice el precio después.'
          : `Valor actual: ${fmtMoney(precioActual)}. Sujeto a cambios si se actualiza la matrícula en Configuración antes de cobrarla.`}
      </p>
      <button
        onClick={onCobrar}
        className="w-full bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-2.5 rounded-lg font-medium text-sm flex items-center justify-center gap-2"
      >
        <DollarSign size={16} /> {abonado > 0 ? 'Cobrar resto de la matrícula' : 'Cobrar matrícula'}
      </button>
    </div>
  );
}

// Listado de inscripciones ya registradas, agrupable por alumno o por el
// curso elegido para el año nuevo (para ir viendo cómo se va armando cada
// grupo). El estado de la matrícula se deriva de los pagos reales (INSC del
// año nuevo) en vez de guardarse aparte, para que nunca pueda desincronizarse.
function Inscriptos2027Listado({ data, update, borrarInscripcionDelServidor, agrupadoPor, setAgrupadoPor, onVerCuotas }) {
  const filas = useMemo(() => {
    return data.inscripciones2027
      .map(i => {
        const alumno = data.alumnos.find(a => a.id === i.alumnoId);
        if (!alumno) return null;
        const cursoOrigen = i.cursoOrigenId ? data.cursos.find(c => c.id === i.cursoOrigenId) : null;
        const cursoDestino = data.cursos.find(c => c.id === i.cursoDestinoId);
        const matriculaPagada = obtenerEstadoCuota(data.pagos, alumno.id, 'INSC', ANIO_INSCRIPCION_NUEVA).estado === 'pagado';
        return { inscripcion: i, alumno, cursoOrigen, cursoDestino, matriculaPagada };
      })
      .filter(Boolean);
  }, [data.inscripciones2027, data.alumnos, data.cursos, data.pagos]);

  const eliminar = (i) => {
    if (!confirm(`¿Eliminar la inscripción ${ANIO_INSCRIPCION_NUEVA} de este alumno?`)) return;
    update({ inscripciones2027: data.inscripciones2027.filter(x => x.id !== i.id) });
    borrarInscripcionDelServidor(i.id);
  };

  const grupos = useMemo(() => {
    if (agrupadoPor === 'alumno') {
      return [{ titulo: null, filas: [...filas].sort((a, b) => fullName(a.alumno).localeCompare(fullName(b.alumno))) }];
    }
    const porCurso = {};
    filas.forEach(f => {
      const key = f.cursoDestino?.nombre || 'Sin curso';
      if (!porCurso[key]) porCurso[key] = [];
      porCurso[key].push(f);
    });
    return Object.keys(porCurso).sort().map(k => ({ titulo: k, filas: porCurso[k] }));
  }, [filas, agrupadoPor]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-xs text-cream-500">Organizar por:</span>
        <div className="flex bg-white border border-cream-200 rounded-lg p-0.5 gap-0.5">
          {[{ id: 'alumno', label: 'Alumno' }, { id: 'curso', label: `Curso ${ANIO_INSCRIPCION_NUEVA}` }].map(o => (
            <button
              key={o.id}
              onClick={() => setAgrupadoPor(o.id)}
              className={`text-xs font-medium px-3 py-1.5 rounded-md ${agrupadoPor === o.id ? 'bg-navy-600 text-white' : 'text-cream-600 hover:bg-cream-100'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {filas.length === 0 ? (
        <div className="bg-white rounded-2xl border border-cream-200 p-12 text-center text-cream-400 text-sm">
          Todavía no hay inscripciones {ANIO_INSCRIPCION_NUEVA} registradas.
        </div>
      ) : (
        grupos.map((g, gi) => (
          <div key={gi} className="space-y-2">
            {g.titulo && (
              <div className="flex items-baseline gap-2 px-1">
                <span className="font-display text-sm font-semibold text-cream-900">{g.titulo}</span>
                <span className="text-xs text-cream-400">{g.filas.length} alumno{g.filas.length !== 1 ? 's' : ''}</span>
              </div>
            )}
            <div className="bg-white rounded-2xl border border-cream-200 overflow-hidden divide-y divide-cream-100">
              {g.filas.map(f => (
                <div key={f.inscripcion.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar alumno={f.alumno} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-cream-900">{fullName(f.alumno)}</div>
                    <div className="text-xs text-cream-500 truncate">
                      {f.cursoOrigen ? `${f.cursoOrigen.nombre} → ${f.cursoDestino?.nombre || '—'}` : (f.cursoDestino?.nombre || '—')}
                    </div>
                  </div>
                  <span className={`text-xs font-medium px-2.5 py-1 rounded-full whitespace-nowrap ${f.matriculaPagada ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                    {f.matriculaPagada ? 'Matrícula pagada' : 'Matrícula pendiente'}
                  </span>
                  <button onClick={() => onVerCuotas(f.alumno)} className="text-sm text-emerald-700 hover:bg-emerald-50 px-3 py-1.5 rounded-lg whitespace-nowrap">
                    Ver cuotas
                  </button>
                  <button onClick={() => eliminar(f.inscripcion)} className="p-2 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

// ============================================================
// CURSOS TAB
// ============================================================
function CursosTab({ data, update }) {
  const [editingPriceFor, setEditingPriceFor] = useState(null);
  const [editingCurso, setEditingCurso] = useState(null);
  const [showBulkPrice, setShowBulkPrice] = useState(false);
  const [showListado, setShowListado] = useState(false);

  const guardarPrecios = (cursoId, precios, vigenciaDesde) => {
    // Crear nuevos registros (no modificar los anteriores)
    const nuevos = ['MENSUAL'].map(tipo => ({
      id: uid(),
      cursoId,
      tipo,
      efectivo: Number(precios[tipo].efectivo) || 0,
      transferencia: Number(precios[tipo].transferencia) || 0,
      vigenciaDesde
    }));
    update({ preciosCuotas: [...data.preciosCuotas, ...nuevos] });
    setEditingPriceFor(null);
  };

  const guardarPreciosMasivo = (nuevos) => {
    update({ preciosCuotas: [...data.preciosCuotas, ...nuevos] });
    setShowBulkPrice(false);
  };

  const guardarCurso = (curso) => {
    if (curso.id) {
      update({ cursos: data.cursos.map(c => c.id === curso.id ? curso : c) });
    } else {
      update({ cursos: [...data.cursos, { ...curso, id: uid(), activo: true }] });
    }
    setEditingCurso(null);
  };

  const toggleActivoCurso = (id) => {
    update({ cursos: data.cursos.map(c => c.id === id ? { ...c, activo: !c.activo } : c) });
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6 flex items-center justify-between">
        <div>
          <h2 className="font-semibold">Cursos y precios</h2>
          <p className="text-sm text-cream-500 mt-0.5">Los precios se guardan con vigencia: actualizar precios no modifica cuotas anteriores</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowListado(true)} className="border border-cream-300 text-cream-700 hover:bg-cream-50 px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2">
            <Users size={16} /> Listado por curso
          </button>
          <button onClick={() => setShowBulkPrice(true)} className="border border-brand-600 text-brand-600 hover:bg-brand-50 px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2">
            <DollarSign size={16} /> Actualizar precios (todos los niveles)
          </button>
          <button onClick={() => setEditingCurso({})} className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2">
            <Plus size={16} /> Curso
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {data.cursos.map(curso => {
          const hoy = today();
          const precioMensual = buscarPrecioVigente(data.preciosCuotas, curso.id, 'MENSUAL', hoy);
          return (
            <div key={curso.id} className={`bg-white rounded-2xl border border-cream-200 p-5 ${!curso.activo ? 'opacity-60' : ''}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold">{curso.nombre}</h3>
                  {!curso.activo && <span className="text-xs px-2 py-0.5 bg-cream-200 text-cream-600 rounded">Inactivo</span>}
                </div>
                <div className="flex gap-1">
                  <button onClick={() => setEditingCurso(curso)} className="p-2 text-cream-400 hover:text-cream-700 hover:bg-cream-100 rounded-lg">
                    <Edit2 size={14} />
                  </button>
                  <button onClick={() => toggleActivoCurso(curso.id)} className="p-2 text-cream-400 hover:text-cream-700 hover:bg-cream-100 rounded-lg" title={curso.activo ? 'Desactivar' : 'Activar'}>
                    {curso.activo ? <Trash2 size={14} /> : <Plus size={14} />}
                  </button>
                </div>
              </div>

              <div>
                <PrecioBox label="Cuota mensual" precio={precioMensual} />
                <div className="text-xs text-cream-400 mt-2 italic">El examen usa automáticamente el precio mensual vigente en diciembre.</div>
              </div>

              <div className="flex items-center gap-2 mt-3">
                <button
                  onClick={() => setEditingPriceFor(curso)}
                  className="text-sm text-emerald-700 hover:bg-emerald-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
                >
                  <DollarSign size={14} /> Cambiar / agregar precio
                </button>
                <CursoAlumnosToggle curso={curso} data={data} />
              </div>

              <PrecioHistory data={data} cursoId={curso.id} onDelete={(precioId) => {
                update({ preciosCuotas: data.preciosCuotas.filter(p => p.id !== precioId) });
              }} />
            </div>
          );
        })}
      </div>

      {editingPriceFor && (
        <PriceEditorModal curso={editingPriceFor} data={data} onSave={guardarPrecios} onClose={() => setEditingPriceFor(null)} />
      )}
      {editingCurso && (
        <CursoFormModal curso={editingCurso.id ? editingCurso : null} data={data} onSave={guardarCurso} onClose={() => setEditingCurso(null)} />
      )}
      {showBulkPrice && (
        <BulkPriceUpdateModal data={data} onSave={guardarPreciosMasivo} onClose={() => setShowBulkPrice(false)} />
      )}
      {showListado && (
        <ListadoPorCursoModal data={data} onClose={() => setShowListado(false)} />
      )}
    </div>
  );
}

// Listado de todos los alumnos (activos e inactivos) agrupado por curso,
// para pasarle a alguien el nombre/DNI de cada curso (ej: para boletines).
// Se puede copiar como texto o descargar como CSV (se abre bien en Excel).
function ListadoPorCursoModal({ data, onClose }) {
  const [copiado, setCopiado] = useState(false);
  const [incluirInactivos, setIncluirInactivos] = useState(true);

  const grupos = useMemo(() => {
    const porCurso = {};
    data.alumnos.forEach(a => {
      if (!incluirInactivos && !a.activo) return;
      const curso = data.cursos.find(c => c.id === a.cursoId);
      const nombreCurso = curso?.nombre || 'Sin curso';
      if (!porCurso[nombreCurso]) porCurso[nombreCurso] = [];
      porCurso[nombreCurso].push(a);
    });
    return Object.keys(porCurso).sort().map(nombreCurso => ({
      curso: nombreCurso,
      alumnos: porCurso[nombreCurso].slice().sort((a, b) => fullName(a).localeCompare(fullName(b)))
    }));
  }, [data.alumnos, data.cursos, incluirInactivos]);

  const textoPlano = () => grupos.map(g =>
    `${g.curso}\n${g.alumnos.map(a => `- ${fullName(a)} — DNI ${a.dni || 'sin DNI'}${!a.activo ? ' (inactivo)' : ''}`).join('\n')}`
  ).join('\n\n');

  const copiar = () => {
    navigator.clipboard?.writeText(textoPlano());
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  const descargar = () => {
    // Separador ";" (no ",") porque el Excel en español/Argentina usa la
    // coma como separador decimal, y con "," como separador de columnas
    // termina metiendo todo en una sola celda en vez de abrir prolijo.
    const filas = [['Curso', 'Nombre', 'Apellido', 'DNI']];
    grupos.forEach(g => {
      g.alumnos.forEach(a => {
        filas.push([g.curso, a.nombre || '', a.apellido || '', a.dni || '']);
      });
    });
    const csv = filas.map(fila => fila.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `listado-alumnos-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-xl w-full my-8 max-h-[85vh] flex flex-col">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between shrink-0">
          <div>
            <h2 className="font-semibold">Listado de alumnos por curso</h2>
            <label className="text-xs text-cream-500 mt-0.5 flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={incluirInactivos} onChange={e => setIncluirInactivos(e.target.checked)} className="rounded" />
              Incluir inactivos
            </label>
          </div>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 overflow-y-auto space-y-5">
          {grupos.map(g => (
            <div key={g.curso}>
              <div className="font-display text-sm font-semibold text-cream-900 mb-1.5">{g.curso} · {g.alumnos.length}</div>
              <div className="space-y-1">
                {g.alumnos.map(a => (
                  <div key={a.id} className={`text-sm flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-cream-50 ${!a.activo ? 'opacity-60' : ''}`}>
                    <span>{fullName(a)}</span>
                    <span className="text-xs text-cream-500">DNI {a.dni || 'sin DNI'}{!a.activo ? ' · Inactivo' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-cream-200 p-4 flex gap-2 shrink-0">
          <button onClick={copiar} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">
            {copiado ? '✓ Copiado' : 'Copiar texto'}
          </button>
          <button onClick={descargar} className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm flex items-center justify-center gap-2">
            <Download size={16} /> Descargar (Excel)
          </button>
        </div>
      </div>
    </div>
  );
}

function PrecioBox({ label, precio }) {
  if (!precio) return (
    <div className="border border-dashed border-cream-200 rounded-lg p-3 text-center text-cream-400 text-xs">
      {label}<br />Sin precio
    </div>
  );
  return (
    <div className="border border-cream-200 rounded-lg p-3">
      <div className="text-xs text-cream-500 uppercase tracking-wider">{label}</div>
      <div className="mt-1 space-y-0.5">
        <div className="text-sm">Ef: <span className="font-semibold">{fmtMoney(precio.efectivo)}</span></div>
        <div className="text-sm">Tr: <span className="font-semibold">{fmtMoney(precio.transferencia)}</span></div>
      </div>
    </div>
  );
}

function PrecioHistory({ data, cursoId, onDelete }) {
  const [open, setOpen] = useState(false);
  const historial = data.preciosCuotas
    .filter(p => p.cursoId === cursoId)
    .sort((a, b) => b.vigenciaDesde.localeCompare(a.vigenciaDesde));

  if (historial.length === 0) return null;

  // Agrupar por tipo y calcular hasta
  const porTipo = {};
  historial.forEach(p => {
    if (!porTipo[p.tipo]) porTipo[p.tipo] = [];
    porTipo[p.tipo].push(p);
  });

  // Para cada tipo, calcular hasta = vigenciaDesde del siguiente -1 día
  Object.keys(porTipo).forEach(tipo => {
    const arr = porTipo[tipo]; // ya están ordenados desc por vigenciaDesde
    arr.forEach((p, idx) => {
      if (idx === 0) {
        p._hasta = null; // el más reciente es "vigente"
      } else {
        // El "hasta" es el día antes de la próxima vigencia (el de la posición idx-1)
        const proximo = new Date(arr[idx - 1].vigenciaDesde + 'T00:00:00');
        proximo.setDate(proximo.getDate() - 1);
        p._hasta = fechaLocal(proximo);
      }
    });
  });

  const fmtFecha = (f) => f ? new Date(f + 'T00:00:00').toLocaleDateString('es-AR') : '';
  const tipoLabel = { MENSUAL: 'Mensual', EXAMEN: 'Examen' };

  return (
    <div className="mt-3">
      <button onClick={() => setOpen(!open)} className="text-xs text-cream-500 hover:text-cream-800 flex items-center gap-1">
        <History size={12} /> {open ? 'Ocultar' : 'Ver'} historial de precios ({historial.length})
      </button>
      {open && (
        <div className="mt-2 border-t border-cream-100 pt-3 space-y-3">
          {Object.entries(porTipo).map(([tipo, arr]) => (
            <div key={tipo}>
              <div className="text-xs font-medium uppercase tracking-wider text-cream-500 mb-1.5">{tipoLabel[tipo]}</div>
              <div className="space-y-1">
                {arr.map((p, idx) => (
                  <div key={p.id} className={`text-xs flex items-center justify-between gap-2 px-2.5 py-1.5 rounded group ${idx === 0 ? 'bg-emerald-50/60' : 'bg-cream-50'}`}>
                    <span className="text-cream-700 flex-1 min-w-0">
                      {idx === 0 ? (
                        <><span className="text-emerald-700 font-medium">Vigente</span> desde {fmtFecha(p.vigenciaDesde)}</>
                      ) : (
                        <>Del {fmtFecha(p.vigenciaDesde)} al {fmtFecha(p._hasta)}</>
                      )}
                    </span>
                    <span className="text-cream-600 whitespace-nowrap">
                      Ef {fmtMoney(p.efectivo)} · Tr {fmtMoney(p.transferencia)}
                    </span>
                    {onDelete && (
                      <button
                        onClick={() => {
                          if (confirm(`¿Eliminar este precio? Si hay cuotas pagadas usando este precio, mantendrán el monto. Solo afecta cálculos futuros.`)) {
                            onDelete(p.id);
                          }
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded transition-opacity"
                        title="Eliminar precio"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CursoAlumnosToggle({ curso, data }) {
  const [open, setOpen] = useState(false);
  const alumnos = data.alumnos.filter(a => a.cursoId === curso.id && a.activo);
  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className="text-sm text-cream-700 hover:bg-cream-100 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
      >
        <Users size={14} /> {open ? 'Ocultar' : 'Ver'} alumnos · {alumnos.length}
      </button>
      {open && (
        <div className="basis-full mt-2 border-t border-cream-100 pt-3">
          {alumnos.length === 0 ? (
            <p className="text-sm text-cream-400 italic">No hay alumnos en este curso</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {alumnos
                .sort((a, b) => (a.apellido + a.nombre).localeCompare(b.apellido + b.nombre))
                .map(a => (
                  <div key={a.id} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-cream-50">
                    <Avatar alumno={a} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{fullName(a)}</div>
                      <div className="text-xs text-cream-500 truncate">{a.horarioCurso || (a.dia ? `${a.dia} ${a.horario || ''}` : 'Sin horario')}</div>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function PriceEditorModal({ curso, data, onSave, onClose }) {
  const hoy = today();
  const actual = {
    MENSUAL: buscarPrecioVigente(data.preciosCuotas, curso.id, 'MENSUAL', hoy)
  };
  const [precios, setPrecios] = useState({
    MENSUAL: { efectivo: actual.MENSUAL?.efectivo || 0, transferencia: actual.MENSUAL?.transferencia || 0 }
  });
  const [vigencia, setVigencia] = useState(today());

  const set = (tipo, campo, val) => setPrecios({ ...precios, [tipo]: { ...precios[tipo], [campo]: val } });

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full my-8">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">Cambiar / agregar precio — {curso.nombre}</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 space-y-1.5">
            <div className="flex gap-2">
              <Calendar size={14} className="shrink-0 mt-0.5" />
              <div>
                <strong>Vigencia desde:</strong> es la fecha en la que entra en vigor este precio. Podés poner:
                <ul className="mt-1 ml-3 list-disc space-y-0.5">
                  <li><strong>Fecha pasada</strong> → para cargar precios históricos (ej: precio que estuvo vigente en marzo)</li>
                  <li><strong>Hoy</strong> → cambio inmediato</li>
                  <li><strong>Fecha futura</strong> → programar un aumento</li>
                </ul>
                El "hasta" se calcula solo según el siguiente precio que cargues.
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Vigencia desde</label>
            <input type="date" value={vigencia} onChange={e => setVigencia(e.target.value)} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white" />
          </div>

          {[
            { k: 'MENSUAL', label: 'Cuota mensual' }
          ].map(({ k, label }) => (
            <div key={k} className="border border-cream-200 rounded-xl p-4">
              <div className="text-sm font-medium mb-2">{label}</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-cream-500">Efectivo</label>
                  <input type="number" value={precios[k].efectivo} onChange={e => set(k, 'efectivo', e.target.value)} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
                </div>
                <div>
                  <label className="text-xs text-cream-500">Transferencia / MP</label>
                  <input type="number" value={precios[k].transferencia} onChange={e => set(k, 'transferencia', e.target.value)} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
                </div>
              </div>
            </div>
          ))}

          <div className="flex gap-2 pt-2">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button onClick={() => onSave(curso.id, precios, vigencia)} className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm">Guardar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Actualización masiva de precios: una sola fecha de vigencia para todos los
// niveles, se cargan a mano el importe en efectivo y el de transferencia de
// cada nivel. Solo crea un registro nuevo para los cursos cuyo importe cambió.
function BulkPriceUpdateModal({ data, onSave, onClose }) {
  const hoy = today();
  const cursosActivos = data.cursos.filter(c => c.activo);
  const [vigencia, setVigencia] = useState(hoy);
  const [importes, setImportes] = useState(() => {
    const init = {};
    cursosActivos.forEach(c => {
      const precio = buscarPrecioVigente(data.preciosCuotas, c.id, 'MENSUAL', hoy);
      init[c.id] = {
        efectivo: precio ? String(precio.efectivo) : '',
        transferencia: precio ? String(precio.transferencia) : ''
      };
    });
    return init;
  });

  const setImporte = (cursoId, campo, val) =>
    setImportes({ ...importes, [cursoId]: { ...importes[cursoId], [campo]: val } });

  const cambios = cursosActivos.filter(c => {
    const precio = buscarPrecioVigente(data.preciosCuotas, c.id, 'MENSUAL', hoy);
    const { efectivo, transferencia } = importes[c.id] || {};
    const nuevoEf = Number(efectivo);
    const nuevoTr = Number(transferencia);
    if (!efectivo || !transferencia || Number.isNaN(nuevoEf) || Number.isNaN(nuevoTr) || nuevoEf <= 0 || nuevoTr <= 0) return false;
    return !precio || nuevoEf !== precio.efectivo || nuevoTr !== precio.transferencia;
  });

  const guardar = () => {
    const nuevos = cambios.map(c => ({
      id: uid(),
      cursoId: c.id,
      tipo: 'MENSUAL',
      efectivo: Number(importes[c.id].efectivo),
      transferencia: Number(importes[c.id].transferencia),
      vigenciaDesde: vigencia
    }));
    onSave(nuevos);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full my-8 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">Actualizar precios — todos los niveles</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Vigencia desde (aplica a todos los niveles)</label>
            <input
              type="date"
              value={vigencia}
              onChange={e => setVigencia(e.target.value)}
              autoFocus
              className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white"
            />
          </div>

          <div className="space-y-1">
            <p className="text-xs text-cream-500">
              Ingresá el nuevo importe en efectivo y en transferencia de cada nivel. Dejá vacío o sin cambios el nivel que no quieras actualizar.
            </p>
          </div>

          <div className="divide-y divide-cream-100 border border-cream-200 rounded-xl overflow-hidden">
            {cursosActivos.map((c, idx) => {
              const precioActual = buscarPrecioVigente(data.preciosCuotas, c.id, 'MENSUAL', hoy);
              return (
                <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{c.nombre}</div>
                    <div className="text-xs text-cream-400">
                      {precioActual ? `Actual: ${fmtMoney(precioActual.efectivo)} efectivo · ${fmtMoney(precioActual.transferencia)} transferencia` : 'Sin precio'}
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] text-cream-400 uppercase tracking-wide">Efectivo</label>
                    <input
                      type="number"
                      tabIndex={idx * 2 + 1}
                      value={importes[c.id]?.efectivo ?? ''}
                      onChange={e => setImporte(c.id, 'efectivo', e.target.value)}
                      className="w-28 px-3 py-2 rounded-lg border border-cream-200 text-sm text-right focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-cream-400 uppercase tracking-wide">Transferencia</label>
                    <input
                      type="number"
                      tabIndex={idx * 2 + 2}
                      value={importes[c.id]?.transferencia ?? ''}
                      onChange={e => setImporte(c.id, 'transferencia', e.target.value)}
                      className="w-28 px-3 py-2 rounded-lg border border-cream-200 text-sm text-right focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex gap-2 pt-2">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button
              onClick={guardar}
              disabled={cambios.length === 0 || !vigencia}
              className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm disabled:opacity-50"
            >
              Guardar {cambios.length > 0 ? `(${cambios.length} nivel${cambios.length !== 1 ? 'es' : ''})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CursoFormModal({ curso, data, onSave, onClose }) {
  const [nombre, setNombre] = useState(curso?.nombre || '');
  const [horarios, setHorarios] = useState(curso?.horarios || []);
  const [nuevoHorario, setNuevoHorario] = useState('');
  const [mesesExcluidos, setMesesExcluidos] = useState(curso?.mesesExcluidos || []);
  const [cursoSiguienteId, setCursoSiguienteId] = useState(curso?.cursoSiguienteId || '');
  const [examenOpcional, setExamenOpcional] = useState(curso?.examenOpcional || false);

  const toggleMes = (periodoId) => {
    setMesesExcluidos(prev =>
      prev.includes(periodoId) ? prev.filter(m => m !== periodoId) : [...prev, periodoId]
    );
  };

  const agregarHorario = () => {
    if (nuevoHorario.trim() && !horarios.includes(nuevoHorario.trim())) {
      setHorarios([...horarios, nuevoHorario.trim()]);
      setNuevoHorario('');
    }
  };

  const quitarHorario = (h) => {
    setHorarios(horarios.filter(x => x !== h));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-md w-full my-8">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">{curso ? 'Editar curso' : 'Nuevo curso'}</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <Field label="Nombre del curso" value={nombre} onChange={setNombre} hint="Ej: 1st Form, FCE, Adultos Avanzado" />

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Horarios disponibles</label>
            <p className="text-xs text-cream-400 mt-0.5 mb-2">Cargá los días/horarios en los que se dicta este curso. Después al cargar un alumno, podrás elegir uno.</p>

            <div className="space-y-1.5 mb-2">
              {horarios.length === 0 ? (
                <div className="text-xs text-cream-400 italic py-2">Sin horarios cargados</div>
              ) : (
                horarios.map(h => (
                  <div key={h} className="flex items-center gap-2 bg-cream-50 rounded-lg px-3 py-2">
                    <Calendar size={14} className="text-cream-400 shrink-0" />
                    <span className="text-sm flex-1">{h}</span>
                    <button onClick={() => quitarHorario(h)} className="p-1 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded">
                      <X size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={nuevoHorario}
                onChange={e => setNuevoHorario(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), agregarHorario())}
                placeholder="Ej: Lunes y Miércoles · 18:00 a 19:30"
                className="flex-1 px-3 py-2 rounded-lg border border-cream-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
              <button onClick={agregarHorario} disabled={!nuevoHorario.trim()} className="px-3 py-2 bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white rounded-lg text-sm disabled:opacity-50">
                <Plus size={16} />
              </button>
            </div>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Meses que no pagan (excluidos)</label>
            <p className="text-xs text-cream-400 mt-0.5 mb-2">Tildá los meses que este curso no abona. No aparecerán en la grilla de pagos ni en la vista de deudores.</p>
            <div className="grid grid-cols-6 gap-1.5">
              {PERIODOS.map(p => {
                const excl = mesesExcluidos.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMes(p.id)}
                    className={`py-2 px-1 rounded-lg border text-xs font-medium transition-colors ${
                      excl
                        ? 'bg-cream-200 text-cream-500 border-cream-300'
                        : 'bg-white text-cream-700 border-cream-200 hover:border-emerald-300'
                    }`}
                  >
                    {excl ? '✕' : '✓'} {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Examen</label>
            <p className="text-xs text-cream-400 mt-0.5 mb-2">Activá esto si en este curso el examen es opcional (casi nadie rinde). Vas a poder cobrarlo igual al que quiera rendir, pero los que no lo paguen no van a figurar en "Ver deudores".</p>
            <button
              type="button"
              onClick={() => setExamenOpcional(v => !v)}
              className={`w-full py-2 px-3 rounded-lg border text-sm font-medium transition-colors text-left ${
                examenOpcional
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                  : 'bg-white text-cream-700 border-cream-200 hover:border-emerald-300'
              }`}
            >
              {examenOpcional ? '✓ Examen opcional (no cuenta como deuda)' : 'Examen obligatorio (cuenta como deuda normal)'}
            </button>
          </div>

          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Curso siguiente</label>
            <p className="text-xs text-cream-400 mt-0.5 mb-2">Al inscribir un alumno de este curso para el año que viene, se va a sugerir este como destino (se puede cambiar igual en el momento).</p>
            <select
              value={cursoSiguienteId}
              onChange={e => setCursoSiguienteId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm"
            >
              <option value="">— Ninguno (curso final) —</option>
              {(data?.cursos || []).filter(c => c.id !== curso?.id).map(c => (
                <option key={c.id} value={c.id}>{c.nombre}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-2 pt-4 border-t border-cream-200">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button
              onClick={() => onSave({ ...(curso || {}), nombre, horarios, mesesExcluidos, cursoSiguienteId: cursoSiguienteId || null, examenOpcional })}
              disabled={!nombre.trim()}
              className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm disabled:opacity-50"
            >
              Guardar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// CONFIG TAB
// ============================================================
function ConfigTab({ data, update }) {
  const [config, setConfig] = useState(data.configuracion);
  const [saved, setSaved] = useState(false);
  const [showAddMatricula, setShowAddMatricula] = useState(false);

  const set = (k, v) => setConfig({ ...config, [k]: v });

  const matriculasOrdenadas = [...(config.matriculas || [])].sort((a, b) => b.vigenciaDesde.localeCompare(a.vigenciaDesde));

  const addMatricula = (m) => {
    const matriculas = [...(config.matriculas || []), { ...m, id: uid() }];
    setConfig({ ...config, matriculas });
    update({ configuracion: { ...data.configuracion, matriculas } });
    setShowAddMatricula(false);
  };

  const deleteMatricula = (id) => {
    if (!confirm('¿Eliminar este registro de matrícula? Asegurate de que no esté siendo usado por pagos anteriores.')) return;
    const matriculas = config.matriculas.filter(m => m.id !== id);
    setConfig({ ...config, matriculas });
    update({ configuracion: { ...data.configuracion, matriculas } });
  };

  const save = () => {
    update({ configuracion: config });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const exportar = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ibo-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importar = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const imported = JSON.parse(ev.target.result);
        if (confirm('Esto reemplazará todos los datos actuales. ¿Continuar?')) {
          update(imported);
        }
      } catch (err) {
        alert('Archivo inválido');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-5">
        <h2 className="font-semibold">General</h2>
        <Field label="Nombre del instituto" value={config.nombreInstituto} onChange={v => set('nombreInstituto', v)} />

        <div>
          <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Plantilla de mensaje WhatsApp</label>
          <textarea
            value={config.plantillaWhatsApp}
            onChange={e => set('plantillaWhatsApp', e.target.value)}
            rows={3}
            className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm"
          />
          <p className="text-xs text-cream-400 mt-1">
            Variables: <code className="bg-cream-100 px-1 rounded">{'{nombre}'}</code> <code className="bg-cream-100 px-1 rounded">{'{periodos}'}</code> <code className="bg-cream-100 px-1 rounded">{'{instituto}'}</code> <code className="bg-cream-100 px-1 rounded">{'{total}'}</code> <code className="bg-cream-100 px-1 rounded">{'{medio}'}</code>
          </p>
        </div>

        <div>
          <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Plantilla "Calcular importe" (cotización, sin cobrar)</label>
          <textarea
            value={config.plantillaWhatsAppCotizacion || ''}
            onChange={e => set('plantillaWhatsAppCotizacion', e.target.value)}
            rows={3}
            className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm"
          />
          <p className="text-xs text-cream-400 mt-1">
            Variables: <code className="bg-cream-100 px-1 rounded">{'{nombre}'}</code> <code className="bg-cream-100 px-1 rounded">{'{periodos}'}</code> <code className="bg-cream-100 px-1 rounded">{'{instituto}'}</code> <code className="bg-cream-100 px-1 rounded">{'{detalleEfectivo}'}</code> <code className="bg-cream-100 px-1 rounded">{'{detalleTransferencia}'}</code> <code className="bg-cream-100 px-1 rounded">{'{total}'}</code> <code className="bg-cream-100 px-1 rounded">{'{totalTransferencia}'}</code>
          </p>
        </div>

        <div>
          <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Plantilla "Alumnos particulares" (avisar clase agendada)</label>
          <textarea
            value={config.plantillaWhatsAppParticular || ''}
            onChange={e => set('plantillaWhatsAppParticular', e.target.value)}
            rows={2}
            className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm"
          />
          <p className="text-xs text-cream-400 mt-1">
            Variables: <code className="bg-cream-100 px-1 rounded">{'{nombre}'}</code> <code className="bg-cream-100 px-1 rounded">{'{fecha}'}</code> <code className="bg-cream-100 px-1 rounded">{'{hora}'}</code> <code className="bg-cream-100 px-1 rounded">{'{profesor}'}</code> <code className="bg-cream-100 px-1 rounded">{'{instituto}'}</code>
          </p>
        </div>

        <div>
          <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Plantilla "Alumnos particulares" (reclamar clases adeudadas)</label>
          <textarea
            value={config.plantillaWhatsAppParticularDeuda || ''}
            onChange={e => set('plantillaWhatsAppParticularDeuda', e.target.value)}
            rows={2}
            className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm"
          />
          <p className="text-xs text-cream-400 mt-1">
            Variables: <code className="bg-cream-100 px-1 rounded">{'{nombre}'}</code> <code className="bg-cream-100 px-1 rounded">{'{fechas}'}</code> <code className="bg-cream-100 px-1 rounded">{'{instituto}'}</code>
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        <div>
          <h2 className="font-semibold">Precio de clases particulares</h2>
          <p className="text-sm text-cream-500 mt-0.5">Valor de cada clase individual, usado para calcular la cuenta corriente de cada alumno particular.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Con profesor (60 min)</label>
            <input type="number" value={config.precioClaseProfe} onChange={e => set('precioClaseProfe', Number(e.target.value))} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
          </div>
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Nativo (30 min)</label>
            <input type="number" value={config.precioClaseNativo30} onChange={e => set('precioClaseNativo30', Number(e.target.value))} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
          </div>
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Nativo (60 min)</label>
            <input type="number" value={config.precioClaseNativo60} onChange={e => set('precioClaseNativo60', Number(e.target.value))} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">Matrícula (inscripción)</h2>
            <p className="text-sm text-cream-500 mt-0.5">Valor único para todos los cursos. Se aplica al período "Insc". Cada nueva vigencia conserva las anteriores.</p>
          </div>
          <button
            onClick={() => setShowAddMatricula(true)}
            className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-3 py-1.5 rounded-lg text-sm flex items-center gap-1.5"
          >
            <Plus size={14} /> Nueva
          </button>
        </div>

        {matriculasOrdenadas.length === 0 ? (
          <div className="border border-dashed border-cream-200 rounded-lg p-6 text-center text-cream-400 text-sm">
            Sin matrícula configurada. Hacé click en "Nueva" para definir el valor.
          </div>
        ) : (
          <div className="space-y-2">
            {matriculasOrdenadas.map((m, idx) => {
              const vigente = idx === 0 && m.vigenciaDesde <= today();
              return (
                <div key={m.id} className={`border rounded-lg p-3 flex items-center gap-3 ${vigente ? 'border-emerald-300 bg-emerald-50/40' : 'border-cream-200'}`}>
                  <div className="flex-1">
                    <div className="text-xs font-medium uppercase tracking-wider text-cream-500">
                      {vigente ? <span className="text-emerald-700">Vigente</span> : (m.vigenciaDesde > today() ? <span className="text-amber-700">Programada</span> : 'Anterior')}
                    </div>
                    <div className="text-sm">Desde {m.vigenciaDesde}</div>
                  </div>
                  <div className="text-sm text-right">
                    <div>Ef: <strong>{fmtMoney(m.efectivo)}</strong></div>
                    <div>Tr: <strong>{fmtMoney(m.transferencia)}</strong></div>
                  </div>
                  <button onClick={() => deleteMatricula(m.id)} className="p-1.5 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-5">
        <h2 className="font-semibold">Recargos</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Recargo del 16 al fin de mes (%)</label>
            <input type="number" value={config.recargoSegundaQuincenaPorcentaje} onChange={e => set('recargoSegundaQuincenaPorcentaje', Number(e.target.value))} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
            <p className="text-xs text-cream-400 mt-1">Se aplica a efectivo y transferencia</p>
          </div>
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Recargo mes vencido (%)</label>
            <input type="number" value={config.recargoMesVencidoPorcentaje} onChange={e => set('recargoMesVencidoPorcentaje', Number(e.target.value))} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
            <p className="text-xs text-cream-400 mt-1">Sobre precio de transferencia, aplica a cualquier medio de pago</p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">Descuentos por hermanos</h2>
            <p className="text-sm text-cream-500 mt-0.5">El descuento es único por grupo familiar y se aplica siempre a la cuota más barata (nunca se acumula con otra). El porcentaje depende de cuántos hermanos activos hay en total: definí acá el porcentaje según esa cantidad.</p>
          </div>
          <button
            onClick={() => {
              const ultima = (config.descuentosHermanos || []).reduce((max, d) => Math.max(max, d.posicion), 0);
              const nuevo = [...(config.descuentosHermanos || []), { posicion: ultima + 1, porcentaje: 0 }];
              setConfig({ ...config, descuentosHermanos: nuevo });
            }}
            className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white px-3 py-1.5 rounded-lg text-sm flex items-center gap-1.5"
          >
            <Plus size={14} /> Agregar
          </button>
        </div>

        {(config.descuentosHermanos || []).length === 0 ? (
          <div className="border border-dashed border-cream-200 rounded-lg p-6 text-center text-cream-400 text-sm">
            Sin descuentos por hermano. Hacé click en "Agregar" para crear uno.
          </div>
        ) : (
          <div className="space-y-2">
            {[...(config.descuentosHermanos || [])].sort((a, b) => a.posicion - b.posicion).map((d, idx, arr) => {
              const realIdx = (config.descuentosHermanos || []).findIndex(x => x === d);
              return (
                <div key={realIdx} className="flex items-center gap-3 p-3 border border-cream-200 rounded-lg">
                  <div className="flex-1 grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-cream-500">Cantidad de hermanos</label>
                      <input
                        type="number"
                        min="1"
                        value={d.posicion}
                        onChange={e => {
                          const newArr = [...config.descuentosHermanos];
                          newArr[realIdx] = { ...d, posicion: Number(e.target.value) || 1 };
                          setConfig({ ...config, descuentosHermanos: newArr });
                        }}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-cream-500">% de descuento</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={d.porcentaje}
                        onChange={e => {
                          const newArr = [...config.descuentosHermanos];
                          newArr[realIdx] = { ...d, porcentaje: Number(e.target.value) || 0 };
                          setConfig({ ...config, descuentosHermanos: newArr });
                        }}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm"
                      />
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const newArr = config.descuentosHermanos.filter((_, i) => i !== realIdx);
                      setConfig({ ...config, descuentosHermanos: newArr });
                    }}
                    className="p-2 text-cream-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="bg-cream-50 rounded-lg p-3 text-xs text-cream-600">
          <strong>Cómo funciona:</strong> los hermanos se ordenan automáticamente de cuota más cara a más barata. La posición 1 es quien paga más (sin descuento), y el más barato ocupa la última posición y recibe el mayor descuento. Recordá hacer click en <strong>Guardar configuración</strong> al final.
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-3">
        <h2 className="font-semibold">Backup de datos</h2>
        <p className="text-sm text-cream-500">Exportá tus datos como respaldo o para mover a otra computadora.</p>
        <div className="flex gap-2">
          <button onClick={exportar} className="px-4 py-2 rounded-lg border border-cream-200 hover:bg-cream-50 text-sm flex items-center gap-2">
            <Download size={14} /> Exportar JSON
          </button>
          <label className="px-4 py-2 rounded-lg border border-cream-200 hover:bg-cream-50 text-sm flex items-center gap-2 cursor-pointer">
            <Upload size={14} /> Importar JSON
            <input type="file" accept=".json" onChange={importar} className="hidden" />
          </label>
        </div>
      </div>

      <div className="sticky bottom-4 flex justify-end">
        <button onClick={save} className="bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-lg shadow-brand-600/30 text-white px-6 py-2.5 rounded-lg font-medium text-sm">
          {saved ? '✓ Guardado' : 'Guardar configuración'}
        </button>
      </div>

      {showAddMatricula && (
        <MatriculaFormModal
          onSave={addMatricula}
          onClose={() => setShowAddMatricula(false)}
        />
      )}
    </div>
  );
}

// ============================================================
// DEUDORES VIEW
// ============================================================
// Marcas de "ya avisé" de la vista de deudores: quedan guardadas en este
// dispositivo (no viajan a la planilla de Google), para que sobrevivan a
// cerrar y volver a abrir la página mientras se va llamando/avisando
// familia por familia. La clave ya incluye período y año, así que al
// cambiar de mes simplemente no hay marcas todavía (no hace falta "limpiar").
const AVISOS_DEUDORES_KEY = 'ibo_avisos_deudores';
const cargarAvisosDeudores = () => {
  try {
    const raw = localStorage.getItem(AVISOS_DEUDORES_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
};
const guardarAvisosDeudores = (set) => {
  try { localStorage.setItem(AVISOS_DEUDORES_KEY, JSON.stringify([...set])); } catch {}
};

function DeudoresView({ data, update }) {
  const mensualPeriodos = PERIODOS.filter(p => p.tipo === 'MENSUAL');
  const mesActual = new Date().getMonth() + 1;
  const defaultPeriodo = mensualPeriodos.find(p => p.mes === mesActual)?.id || mensualPeriodos[0]?.id;

  const [periodo, setPeriodo] = useState(defaultPeriodo);
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [cursoFiltro, setCursoFiltro] = useState('todos');
  const [plantilla, setPlantilla] = useState(
    'Hola {nombre}, te queríamos recordar que se adeuda {mes} en {instituto}. Cualquier consulta no dudes en escribirnos!'
  );
  const [enviados, setEnviados] = useState(() => cargarAvisosDeudores());

  const marcarAvisado = (key, val) => {
    setEnviados(prev => {
      const next = new Set(prev);
      if (val) next.add(key); else next.delete(key);
      guardarAvisosDeudores(next);
      return next;
    });
  };

  const periodoObj = PERIODOS.find(p => p.id === periodo);

  const cursosDisponibles = useMemo(() =>
    data.cursos
      .filter(c => c.activo && !(c.mesesExcluidos || []).includes(periodo))
      .filter(c => !(periodo === 'EXAM' && c.examenOpcional))
      .sort((a, b) => a.nombre.localeCompare(b.nombre)),
    [data.cursos, periodo]
  );

  const deudoresPorCurso = useMemo(() => {
    return cursosDisponibles
      .filter(c => cursoFiltro === 'todos' || c.id === cursoFiltro)
      .map(curso => {
        const alumnos = data.alumnos
          .filter(a => a.activo && a.cursoId === curso.id)
          .filter(a => !esCuotaAnulada(a, periodo, anio))
          .filter(a => obtenerEstadoCuota(data.pagos, a.id, periodo, anio).estado === 'pendiente')
          .sort((a, b) => (a.apellido + a.nombre).localeCompare(b.apellido + b.nombre));
        return { curso, alumnos };
      })
      .filter(({ alumnos }) => alumnos.length > 0);
  }, [data, periodo, anio, cursoFiltro, cursosDisponibles]);

  const totalDeudores = deudoresPorCurso.reduce((s, { alumnos }) => s + alumnos.length, 0);
  const totalAvisados = deudoresPorCurso.reduce((s, { alumnos }) =>
    s + alumnos.filter(a => enviados.has(`${a.id}-${periodo}-${anio}`)).length, 0);

  const generarMensaje = (alumno) =>
    plantilla
      .replace('{nombre}', alumno.contactoNombre || alumno.nombre)
      .replace('{mes}', periodoObj ? mesTexto(periodoObj) : '')
      .replace('{instituto}', data.configuracion.nombreInstituto);

  const guardarContacto = (alumnoId, nombreContacto) => {
    update({ alumnos: data.alumnos.map(a => a.id === alumnoId ? { ...a, contactoNombre: nombreContacto } : a) });
  };

  const enviar = (alumno) => {
    const phone = formatPhoneForWA(alumno.celular);
    if (!phone) { alert(`${alumno.nombre} no tiene celular cargado.`); return; }
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(generarMensaje(alumno))}`, '_blank');
    marcarAvisado(`${alumno.id}-${periodo}-${anio}`, true);
  };

  const descargarDeudores = () => {
    const filas = [['Curso', 'Apellido', 'Nombre', 'Celular', 'Avisado']];
    deudoresPorCurso.forEach(({ curso, alumnos }) => {
      alumnos.forEach(a => {
        const avisado = enviados.has(`${a.id}-${periodo}-${anio}`);
        filas.push([curso.nombre, a.apellido || '', a.nombre || '', a.celular || '', avisado ? 'Sí' : 'No']);
      });
    });
    const csv = filas.map(fila => fila.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deudores-${periodoObj?.id || periodo}-${anio}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-cream-200 p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-semibold">Deudores por período</h2>
            <p className="text-sm text-cream-500 mt-0.5">Alumnos sin pago registrado para el mes seleccionado</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={periodo}
              onChange={e => { setPeriodo(e.target.value); setCursoFiltro('todos'); }}
              className="px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            >
              {PERIODOS.map(p => <option key={p.id} value={p.id}>{p.full}</option>)}
            </select>
            <select
              value={anio}
              onChange={e => setAnio(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            >
              {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <select
              value={cursoFiltro}
              onChange={e => setCursoFiltro(e.target.value)}
              className="px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            >
              <option value="todos">Todos los cursos</option>
              {cursosDisponibles.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            {totalDeudores > 0 && (
              <button
                onClick={descargarDeudores}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-cream-200 bg-white text-sm font-medium text-cream-700 hover:bg-cream-50 whitespace-nowrap"
              >
                <Download size={14} /> Descargar (Excel)
              </button>
            )}
          </div>
        </div>

        {totalDeudores > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 text-amber-800 text-sm font-medium flex items-center justify-between flex-wrap gap-2">
            <span>{totalDeudores} alumno{totalDeudores !== 1 ? 's' : ''} sin pago en {periodoObj?.full}</span>
            <span className="text-amber-700">{totalAvisados} de {totalDeudores} avisados</span>
          </div>
        )}

        <div>
          <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Mensaje de recordatorio</label>
          <textarea
            value={plantilla}
            onChange={e => setPlantilla(e.target.value)}
            rows={2}
            className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
          />
          <p className="text-xs text-cream-400 mt-1">
            Variables: <code className="bg-cream-100 px-1 rounded">{'{nombre}'}</code>{' '}
            <code className="bg-cream-100 px-1 rounded">{'{mes}'}</code>{' '}
            <code className="bg-cream-100 px-1 rounded">{'{instituto}'}</code>
          </p>
        </div>
      </div>

      {totalDeudores === 0 ? (
        <div className="bg-white rounded-2xl border border-cream-200 p-12 text-center text-cream-400">
          <Check size={32} className="mx-auto mb-3 text-emerald-500 opacity-60" />
          <p className="text-sm">No hay deudores para {periodoObj?.full}</p>
        </div>
      ) : (
        deudoresPorCurso.map(({ curso, alumnos }) => (
          <div key={curso.id} className="bg-white rounded-2xl border border-cream-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-cream-100 bg-cream-50/60 flex items-center gap-3">
              <BookOpen size={16} className="text-cream-400" />
              <span className="font-semibold text-cream-900">{curso.nombre}</span>
              <span className="text-xs text-cream-500 bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">
                {alumnos.length} sin pagar
              </span>
            </div>
            <div className="divide-y divide-cream-100">
              {alumnos.map(a => {
                const enviado = enviados.has(`${a.id}-${periodo}-${anio}`);
                return (
                  <div key={a.id} className={`px-5 py-3 ${enviado ? 'bg-emerald-50/40' : 'hover:bg-cream-50'}`}>
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={enviado}
                        onChange={e => marcarAvisado(`${a.id}-${periodo}-${anio}`, e.target.checked)}
                        title="Marcar como avisado manualmente (ej: avisó por teléfono o en persona)"
                        className="w-4 h-4 rounded border-cream-300 text-brand-600 focus:ring-brand-500/30 shrink-0"
                      />
                      <Avatar alumno={a} size="sm" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-cream-900">{fullName(a)}</div>
                        <div className="text-xs text-cream-500">{a.celular || 'Sin celular'}</div>
                      </div>
                      {a.celular ? (
                        <button
                          onClick={() => enviar(a)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap ${
                            enviado
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white'
                          }`}
                        >
                          <MessageCircle size={14} />
                          {enviado ? 'Enviado' : 'Recordar'}
                        </button>
                      ) : (
                        <span className="text-xs text-cream-400 px-3 py-1.5 border border-dashed border-cream-200 rounded-lg">Sin celular</span>
                      )}
                    </div>
                    {!a.contactoNombre && (
                      <ContactoNombreInline
                        label="Falta el nombre de contacto:"
                        onSave={(nombre) => guardarContacto(a.id, nombre)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function MatriculaFormModal({ onSave, onClose }) {
  const [efectivo, setEfectivo] = useState('');
  const [transferencia, setTransferencia] = useState('');
  const [vigenciaDesde, setVigenciaDesde] = useState(today());
  const valido = efectivo && transferencia && vigenciaDesde;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full">
        <div className="border-b border-cream-200 px-6 py-4 flex items-center justify-between">
          <h2 className="font-semibold">Nueva matrícula</h2>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-6 space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 flex gap-2">
            <Calendar size={14} className="shrink-0 mt-0.5" />
            <div>
              Podés poner una fecha pasada para cargar matrículas históricas, hoy para un cambio inmediato, o futura para programar un aumento. Las matrículas anteriores se conservan automáticamente.
            </div>
          </div>
          <div>
            <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Vigencia desde</label>
            <input type="date" value={vigenciaDesde} onChange={e => setVigenciaDesde(e.target.value)} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 bg-white" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Efectivo</label>
              <input type="number" value={efectivo} onChange={e => setEfectivo(e.target.value)} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
            </div>
            <div>
              <label className="text-xs text-cream-500 font-medium uppercase tracking-wider">Transferencia / MP</label>
              <input type="number" value={transferencia} onChange={e => setTransferencia(e.target.value)} className="w-full mt-1 px-3 py-2 rounded-lg border border-cream-200 text-sm" />
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-lg border border-cream-200 hover:bg-cream-50 font-medium text-sm">Cancelar</button>
            <button
              onClick={() => onSave({ efectivo: Number(efectivo), transferencia: Number(transferencia), vigenciaDesde })}
              disabled={!valido}
              className="flex-1 px-4 py-2.5 rounded-lg bg-gradient-to-b from-brand-500 to-brand-600 hover:from-brand-600 hover:to-brand-700 shadow-md shadow-brand-600/25 text-white font-medium text-sm disabled:opacity-50"
            >
              Guardar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
