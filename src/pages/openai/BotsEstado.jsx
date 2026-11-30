// Panel → OpenAI → «Bots»: por cada bot, qué modelo responde de verdad, cuál es su respaldo y si el
// «sin saldo» está en el principal, en el respaldo o en ambos. Datos: GET /nexcommit/openai/bots del
// back de Agente-Next (src/services/estadoBots.js). Solo dueños: el back responde 403 al resto.
//
// El modelo que figura en la configuración del bot (agentes.modelo) NO siempre es el que responde: Nexa
// figura con un modelo de OpenAI y conversa con DeepSeek. Por eso aquí se muestra el real.
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bot, CheckCircle2, CircleSlash, OctagonAlert } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { CREADOR_API } from '../../config/creador';
import { ErrorBox, card } from '../tareas/ui';

const API = CREADOR_API.replace(/\/creador$/, '');
const DIAS = 30;

function useBots() {
  return useQuery({
    queryKey: ['openai-bots', DIAS],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${API}/nexcommit/openai/bots?dias=${DIAS}`, {
        headers: { Authorization: `Bearer ${session?.access_token || ''}` },
      });
      const cuerpo = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(cuerpo.error || `El servidor respondió ${res.status}`);
      return cuerpo;
    },
    refetchInterval: 5 * 60_000,
  });
}

// El estado se dice con texto e ícono, no solo con color.
const NIVEL = {
  ok: { texto: 'Normal', icon: CheckCircle2, clase: 'text-[#4ade80] border-[#4ade80]/30 bg-[#4ade80]/5' },
  atencion: { texto: 'Atención', icon: AlertTriangle, clase: 'text-[#fbbf24] border-[#fbbf24]/40 bg-[#fbbf24]/5' },
  critico: { texto: 'Crítico', icon: OctagonAlert, clase: 'text-[#f87171] border-[#f87171]/40 bg-[#f87171]/5' },
  sin_datos: { texto: 'Sin datos', icon: CircleSlash, clase: 'text-[#9aafc3] border-white/10 bg-white/[0.02]' },
};

// Estado del último intento de un modelo.
const SALDO = {
  ok: { texto: 'Funciona', clase: 'text-[#4ade80]' },
  sin_saldo: { texto: 'Sin saldo', clase: 'text-[#f87171] font-medium' },
  falla: { texto: 'Falla (no es de saldo)', clase: 'text-[#fbbf24]' },
  sin_datos: { texto: 'Sin datos recientes', clase: 'text-[#9aafc3]' },
};

const fmtUsd = (n) => {
  const v = Number(n) || 0;
  const dec = v > 0 && v < 1 ? 4 : 2;
  return `US$ ${v.toLocaleString('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
};
const fmtNum = (n) => Math.round(Number(n) || 0).toLocaleString('es-CL');
const fmtFecha = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
function haceCuanto(iso) {
  if (!iso) return '—';
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
}

function Modelo({ rol, m }) {
  if (!m) {
    return (
      <div>
        <div className="text-[11px] text-[#5f7891]">{rol}</div>
        <div className="text-sm text-[#9aafc3]">Sin respaldo</div>
      </div>
    );
  }
  const s = SALDO[m.estado?.estado] || SALDO.sin_datos;
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-[#5f7891]">{rol}</div>
      <div className="text-sm text-white break-words">{m.modelo}</div>
      <div className="text-[11px] text-[#9aafc3]">{m.proveedor_nombre}</div>
      <div className={`text-xs mt-0.5 ${s.clase}`}>
        {s.texto}
        {m.estado?.ultimo_at && <span className="text-[#5f7891] font-normal"> · último intento {haceCuanto(m.estado.ultimo_at)}</span>}
      </div>
    </div>
  );
}

function Consumo({ c }) {
  if (!c?.disponible) {
    return <div className="text-xs text-[#5f7891]">Consumo no disponible{c?.motivo ? `: ${c.motivo}` : ''}</div>;
  }
  return (
    <div>
      <div className="text-sm text-white">{fmtUsd(c.costo_usd)} <span className="text-[#9aafc3]">· {fmtNum(c.llamadas)} llamadas</span></div>
      {c.sin_tarifa > 0 && (
        <div className="text-[11px] text-[#fbbf24]">
          Incompleto: {fmtNum(c.sin_tarifa)} llamadas sin tarifa cargada (no suman). El gasto de DeepSeek se paga a 50x, no a OpenAI.
        </div>
      )}
      {c.por_modelo?.length > 1 && (
        <ul className="mt-1 space-y-0.5">
          {c.por_modelo.map((p) => (
            <li key={p.modelo} className="text-[11px] text-[#9aafc3]">
              {p.modelo}: {fmtNum(p.llamadas)} llamadas · {p.sin_tarifa > 0 && p.costo_usd === 0 ? 'sin tarifa' : fmtUsd(p.costo_usd)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FilaBot({ b }) {
  const n = NIVEL[b.estado?.nivel] || NIVEL.sin_datos;
  const Icono = n.icon;
  const modeloCambiado = b.modelo_en_columna && b.modelo_en_columna !== b.principal.modelo;
  return (
    <div className="rounded-xl border border-white/10 p-3 md:p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-white font-medium">{b.nombre}</div>
          {b.empresa && <div className="text-[11px] text-[#5f7891]">{b.empresa}</div>}
        </div>
        <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${n.clase}`}>
          <Icono className="w-3.5 h-3.5" /> {n.texto}
        </span>
      </div>

      <p className="text-sm text-[#cfe0f0]">{b.estado?.mensaje}</p>

      <div className="grid sm:grid-cols-3 gap-3">
        <Modelo rol="Responde con" m={b.principal} />
        <Modelo rol="Respaldo" m={b.respaldo} />
        <div>
          <div className="text-[11px] text-[#5f7891]">Consumo, últimos {DIAS} días</div>
          <Consumo c={b.consumo} />
        </div>
      </div>

      <div className="text-[11px] text-[#5f7891] flex flex-wrap gap-x-4 gap-y-1">
        <span>Responde con este modelo desde {fmtFecha(b.responde_desde)}</span>
        <span>Último paso {haceCuanto(b.ultimo_paso)}</span>
        {modeloCambiado && (
          <span className="text-[#9aafc3]">
            En la configuración del bot figura «{b.modelo_en_columna}»; el modelo real es otro.
          </span>
        )}
      </div>
    </div>
  );
}

export default function BotsEstado() {
  const { data, isLoading, error } = useBots();
  const bots = data?.bots || [];
  return (
    <div className={`${card} p-4 md:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
        <h3 className="text-white font-medium flex items-center gap-2"><Bot className="w-4 h-4 text-[#67c8f3]" /> Bots: modelo y estado</h3>
        <span className="text-[11px] text-[#5f7891]">Los más urgentes primero</span>
      </div>
      <p className="text-xs text-[#9aafc3] mb-3 max-w-3xl">
        Qué modelo responde de verdad en cada bot, cuál es su respaldo y si el «sin saldo» está en el principal, en el respaldo o en ambos.
        El estado de cada modelo es el de su último intento: si nadie escribió desde la última recarga, puede seguir marcando «sin saldo» hasta el próximo mensaje.
      </p>
      <ErrorBox error={error} />
      {isLoading && <p className="text-sm text-[#9aafc3]">Cargando…</p>}
      {data && !bots.length && <p className="text-sm text-[#9aafc3]">No hay bots activos.</p>}
      <div className="space-y-3">
        {bots.map((b) => <FilaBot key={b.agente_id} b={b} />)}
      </div>
    </div>
  );
}
