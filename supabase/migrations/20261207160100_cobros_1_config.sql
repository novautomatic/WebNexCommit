-- ============================================================================
--  Cobros a clientes (panel → Gestión → Cobros, solo dueños) · parte 1 de 6
--  (correr las 6 en orden: 1 config · 2 tabla cobros · 3 pagos · 4 funciones
--   de pago · 5 correos · 6 cron)
--
--  cobros_config    datos de transferencia que van en los correos al cliente,
--                   plazo por defecto (5 días) y recordatorio (2 días antes).
--  clientes.correo_cobros  a quién se le escriben los cobros (vacío = clientes.email).
--  cobros_clientes  mensualidades: monto NETO, extra variable, día y plazo.
--  cobros           cada cobro (mensual, cuota de un plan o suelto). Montos
--                   netos; IVA 19 % y total se calculan solos. `pagado` = suma
--                   de los abonos (parte 2) y el estado se deduce de eso.
--  Reemplaza a 20261127150100/150200 (v1): sirve se hayan corrido o no.
--  Idempotente.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cobros_config (
  id                  boolean PRIMARY KEY DEFAULT true CHECK (id),
  banco               text,
  tipo_cuenta         text,
  numero_cuenta       text,
  titular             text,
  rut                 text,
  correo_pagos        text,
  plazo_dias          smallint NOT NULL DEFAULT 5 CHECK (plazo_dias BETWEEN 0 AND 60),
  recordar_dias       smallint NOT NULL DEFAULT 2 CHECK (recordar_dias BETWEEN 0 AND 30),
  firma               text NOT NULL DEFAULT 'Equipo NexCommit',
  -- No se preparan correos de cobros con fecha anterior (los históricos).
  correos_desde       date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Santiago')::date),
  resumen_enviado_el  date,
  resumen_aviso_id    uuid REFERENCES public.avisos(id) ON DELETE SET NULL,
  updated_at          timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.cobros_config (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS correo_cobros text;

-- ─── Mensualidades ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cobros_clientes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id     uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  concepto       text NOT NULL CHECK (length(trim(concepto)) > 0),
  monto_fijo     integer NOT NULL DEFAULT 0 CHECK (monto_fijo >= 0),
  tiene_extra    boolean NOT NULL DEFAULT false,
  extra_detalle  text,
  dia_cobro      smallint NOT NULL CHECK (dia_cobro BETWEEN 1 AND 31),
  plazo_dias     smallint NOT NULL DEFAULT 5,
  inicio         date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Santiago')::date),
  activo         boolean NOT NULL DEFAULT true,
  notas          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cobros_clientes_extra CHECK (NOT tiene_extra OR length(trim(coalesce(extra_detalle, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS cobros_clientes_cliente_idx ON public.cobros_clientes (cliente_id);
ALTER TABLE public.cobros_clientes DROP CONSTRAINT IF EXISTS cobros_clientes_plazo_dias_check;
ALTER TABLE public.cobros_clientes DROP CONSTRAINT IF EXISTS cobros_clientes_plazo;
ALTER TABLE public.cobros_clientes ADD CONSTRAINT cobros_clientes_plazo CHECK (plazo_dias BETWEEN 0 AND 60);
ALTER TABLE public.cobros_clientes ALTER COLUMN plazo_dias SET DEFAULT 5;

-- v1: un aviso por mensualidad. Ahora hay un solo resumen diario (parte 3).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'cobros_clientes' AND column_name = 'aviso_id') THEN
    EXECUTE 'DELETE FROM public.avisos WHERE id IN (SELECT aviso_id FROM public.cobros_clientes WHERE aviso_id IS NOT NULL)';
    EXECUTE 'ALTER TABLE public.cobros_clientes DROP COLUMN aviso_id';
  END IF;
END $$;
