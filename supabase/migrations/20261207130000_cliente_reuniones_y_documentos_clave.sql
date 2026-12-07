-- ============================================================================
-- Dashboard por cliente: reuniones + documentos clave (contrato y otros).
--
--   cliente_reuniones          lo hablado en cada reunión con el cliente (fecha,
--                              asistentes, notas, acuerdos). SOLO INTERNO: el
--                              cliente nunca lo ve (sin RPC del portal).
--   cliente_documentos.categoria
--                              marca un documento como clave: 'contrato',
--                              'cotizacion' u 'otro'. NULL = documento común.
--                              Sigue siendo el mismo archivo del explorador de
--                              Documentos (mismo bucket, mismas reglas de
--                              visibilidad: interno salvo «Lo ve el cliente»).
--
-- El equipo lee las tablas (RLS es_equipo) y escribe solo por estas funciones.
-- Requiere 20261022170100…170400 y 20261023120100…120300. Idempotente.
-- ============================================================================

-- ─── Reuniones ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cliente_reuniones (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id     uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  fecha          date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Santiago')::date,
  titulo         text CHECK (titulo IS NULL OR length(titulo) <= 200),
  asistentes     text CHECK (asistentes IS NULL OR length(asistentes) <= 500),
  notas          text NOT NULL CHECK (length(trim(notas)) BETWEEN 1 AND 20000),
  acuerdos       text CHECK (acuerdos IS NULL OR length(acuerdos) <= 10000),
  creada_por     text,
  actualizada_por text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cliente_reuniones_cliente_idx ON public.cliente_reuniones (cliente_id, fecha DESC, created_at DESC);
COMMENT ON TABLE public.cliente_reuniones IS
  'Notas internas de las reuniones con cada cliente. El cliente no las ve. Se borran con el cliente.';

ALTER TABLE public.cliente_reuniones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cliente_reuniones FROM anon, authenticated;
GRANT SELECT ON public.cliente_reuniones TO authenticated;
DROP POLICY IF EXISTS cliente_reuniones_equipo ON public.cliente_reuniones;
CREATE POLICY cliente_reuniones_equipo ON public.cliente_reuniones FOR SELECT TO authenticated
  USING (public.es_equipo());

-- p_id NULL = reunión nueva; con id = edita esa reunión.
CREATE OR REPLACE FUNCTION public.cliente_reunion_guardar(p_id uuid, p_cliente uuid, p_fecha date,
  p_titulo text, p_asistentes text, p_notas text, p_acuerdos text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r uuid;
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente) THEN RAISE EXCEPTION 'Ese cliente no existe.'; END IF;
  IF coalesce(length(trim(p_notas)), 0) = 0 THEN RAISE EXCEPTION 'Escribe qué se habló en la reunión.'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.cliente_reuniones (cliente_id, fecha, titulo, asistentes, notas, acuerdos, creada_por, actualizada_por)
    VALUES (p_cliente, coalesce(p_fecha, (now() AT TIME ZONE 'America/Santiago')::date),
            nullif(trim(p_titulo), ''), nullif(trim(p_asistentes), ''), trim(p_notas), nullif(trim(p_acuerdos), ''),
            public.tcliente_actor(), public.tcliente_actor())
    RETURNING id INTO r;
  ELSE
    UPDATE public.cliente_reuniones
       SET fecha = coalesce(p_fecha, fecha), titulo = nullif(trim(p_titulo), ''),
           asistentes = nullif(trim(p_asistentes), ''), notas = trim(p_notas),
           acuerdos = nullif(trim(p_acuerdos), ''), actualizada_por = public.tcliente_actor(), updated_at = now()
     WHERE id = p_id AND cliente_id = p_cliente
     RETURNING id INTO r;
    IF r IS NULL THEN RAISE EXCEPTION 'Esa reunión no existe.'; END IF;
  END IF;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.cliente_reunion_borrar(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  DELETE FROM public.cliente_reuniones WHERE id = p_id;
END $$;

-- ─── Documentos clave ──────────────────────────────────────────────────────
ALTER TABLE public.cliente_documentos ADD COLUMN IF NOT EXISTS categoria text;
ALTER TABLE public.cliente_documentos DROP CONSTRAINT IF EXISTS cliente_documentos_categoria_check;
ALTER TABLE public.cliente_documentos ADD CONSTRAINT cliente_documentos_categoria_check
  CHECK (categoria IS NULL OR categoria IN ('contrato', 'cotizacion', 'otro'));

-- p_categoria NULL = quitarlo de los documentos clave (el archivo sigue en Documentos).
CREATE OR REPLACE FUNCTION public.cliente_doc_categoria(p_doc uuid, p_categoria text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  IF p_categoria IS NOT NULL AND p_categoria NOT IN ('contrato', 'cotizacion', 'otro') THEN
    RAISE EXCEPTION 'Categoría inválida.';
  END IF;
  UPDATE public.cliente_documentos SET categoria = p_categoria WHERE id = p_doc;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ese documento no existe.'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.cliente_reunion_guardar(uuid, uuid, date, text, text, text, text),
  public.cliente_reunion_borrar(uuid), public.cliente_doc_categoria(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cliente_reunion_guardar(uuid, uuid, date, text, text, text, text),
  public.cliente_reunion_borrar(uuid), public.cliente_doc_categoria(uuid, text) TO authenticated;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207130000', 'cliente_reuniones_y_documentos_clave') ON CONFLICT DO NOTHING;
  END IF;
END $$;
