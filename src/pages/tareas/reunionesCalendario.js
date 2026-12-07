// Pure helpers for the meetings that come from the Google Calendar (migrations
// 20261207170100…170400_calendario_reuniones_*.sql). Kept out of the component file so
// they can be tested alone.

const TZ = 'America/Santiago';

export const tieneTexto = (r) => Boolean(r.notas?.trim() || r.acuerdos?.trim());

/**
 * Splits a client's meetings in three lists:
 *   · proximas  calendar meetings that have not ended yet (soonest first)
 *   · porAnotar calendar meetings already over with nothing written (latest first)
 *   · historial everything else (manual notes and calendar meetings with notes), as received
 * A calendar meeting that was cancelled and has nothing written is dropped (the database
 * deletes those too; this covers the minutes before the next read).
 */
export function separarReuniones(reuniones, ahora = Date.now()) {
  const proximas = [];
  const porAnotar = [];
  const historial = [];
  for (const r of reuniones) {
    if (r.origen !== 'calendario') {
      historial.push(r);
      continue;
    }
    const termina = new Date(r.fin ?? r.inicio).getTime();
    if (r.cancelada_at) {
      if (tieneTexto(r)) historial.push(r);
    } else if (termina > ahora) {
      proximas.push(r);
    } else if (tieneTexto(r)) {
      historial.push(r);
    } else {
      porAnotar.push(r);
    }
  }
  proximas.sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
  porAnotar.sort((a, b) => new Date(b.inicio) - new Date(a.inicio));
  return { proximas, porAnotar, historial };
}

/** «jue 10 dic, 15:00» in Santiago time. */
export function cuando(iso) {
  return new Date(iso).toLocaleString('es-CL', {
    timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/** «15:00 – 16:00» in Santiago time. */
export function horario(inicio, fin) {
  const h = (x) => new Date(x).toLocaleTimeString('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  return fin ? `${h(inicio)} – ${h(fin)}` : h(inicio);
}

/** Guests as «Pedro (pedro@x.cl)» for the calendar queue. */
export function textoInvitados(invitados) {
  return (Array.isArray(invitados) ? invitados : [])
    .map((i) => (i.nombre ? `${i.nombre} (${i.email})` : i.email)).join(', ');
}
