-- ============================================================================
-- Reuniones desde Google Calendar · parte 1 de 4: tablas y columnas.
--
-- Las reuniones agendadas en el calendario de nexcommit@gmail.com con al menos un
-- invitado externo aparecen solas en «Reuniones» del cliente (el back las lee con
-- una cuenta de solo lectura: POST /avisos/leer-calendario). La reunión nace sin
-- notas: cuando ya pasó, el equipo anota lo hablado.
--
--   cliente_reuniones   + origen ('manual' | 'calendario'), evento_id (único),
--                       inicio/fin, meet_url, invitados, cancelada_at.
--                       `notas` ahora puede estar vacía mientras no se anote nada.
--   calendario_pendientes  eventos cuyos invitados no calzan con ningún cliente:
--                       el equipo elige el cliente (o los ignora).
--   calendario_correos  correo → cliente (o «ignorar siempre»), para no volver a
--                       preguntar.
--   calendario_lecturas bitácora de cada lectura (como correo_lecturas).
--
-- Requiere 20261207130000 y las del dashboard del cliente. Idempotente.
-- ============================================================================

ALTER TABLE public.cliente_reuniones ALTER COLUMN notas DROP NOT NULL;
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.cliente_reuniones'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%notas%' LOOP
    EXECUTE format('ALTER TABLE public.cliente_reuniones DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.cliente_reuniones ADD CONSTRAINT cliente_reuniones_notas_check
  CHECK (notas IS NULL OR length(trim(notas)) BETWEEN 1 AND 20000);

ALTER TABLE public.cliente_reuniones
  ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS evento_id text,
  ADD COLUMN IF NOT EXISTS inicio timestamptz,
  ADD COLUMN IF NOT EXISTS fin timestamptz,
  ADD COLUMN IF NOT EXISTS meet_url text,
  ADD COLUMN IF NOT EXISTS invitados jsonb,
  ADD COLUMN IF NOT EXISTS titulo_calendario text,
  ADD COLUMN IF NOT EXISTS cancelada_at timestamptz;
ALTER TABLE public.cliente_reuniones DROP CONSTRAINT IF EXISTS cliente_reuniones_origen_check;
ALTER TABLE public.cliente_reuniones ADD CONSTRAINT cliente_reuniones_origen_check
  CHECK (origen IN ('manual', 'calendario'));
CREATE UNIQUE INDEX IF NOT EXISTS cliente_reuniones_evento_idx
  ON public.cliente_reuniones (evento_id) WHERE evento_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.calendario_pendientes (
  evento_id   text PRIMARY KEY,
  titulo      text,
  inicio      timestamptz NOT NULL,
  fin         timestamptz,
  meet_url    text,
  invitados   jsonb NOT NULL DEFAULT '[]',
  estado      text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'ignorado')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.calendario_pendientes IS
  'Eventos del Google Calendar con invitados externos que no calzan con ningún cliente. «ignorado» = no volver a mostrarlo.';

CREATE TABLE IF NOT EXISTS public.calendario_correos (
  email       text PRIMARY KEY CHECK (email = lower(email)),
  cliente_id  uuid REFERENCES public.clientes(id) ON DELETE CASCADE,
  ignorar     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ignorar OR cliente_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.calendario_lecturas (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id   bigint,
  estado       text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'ok', 'error')),
  detalle      text,
  eventos      integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  procesada_at timestamptz
);

ALTER TABLE public.calendario_pendientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendario_correos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendario_lecturas   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.calendario_pendientes, public.calendario_correos, public.calendario_lecturas FROM anon, authenticated;
GRANT SELECT ON public.calendario_pendientes, public.calendario_lecturas TO authenticated;
DROP POLICY IF EXISTS calendario_pendientes_equipo ON public.calendario_pendientes;
CREATE POLICY calendario_pendientes_equipo ON public.calendario_pendientes FOR SELECT TO authenticated USING (public.es_equipo());
DROP POLICY IF EXISTS calendario_lecturas_equipo ON public.calendario_lecturas;
CREATE POLICY calendario_lecturas_equipo ON public.calendario_lecturas FOR SELECT TO authenticated USING (public.es_equipo());

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207170100', 'calendario_reuniones_1_tablas') ON CONFLICT DO NOTHING;
  END IF;
END $$;
