-- Rutina mensual del equipo (Tareas → Mensual): lo que hay que hacer todos los meses,
-- asignado a una persona o a «cualquiera», con un check por mes.
-- Lo ve y lo edita cualquier persona activa del equipo (es_equipo()).

CREATE TABLE IF NOT EXISTS public.tareas_rutinas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo         text NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 1 AND 160),
  detalle        text CHECK (detalle IS NULL OR char_length(detalle) <= 1000),
  -- NULL = la hace cualquiera.
  responsable_id uuid REFERENCES public.equipo(id) ON DELETE SET NULL,
  -- Primer y último mes en que aparece (siempre día 1). hasta NULL = sigue vigente.
  desde          date NOT NULL CHECK (extract(day FROM desde) = 1),
  hasta          date CHECK (hasta IS NULL OR (extract(day FROM hasta) = 1 AND hasta >= desde)),
  creado_por     uuid REFERENCES public.equipo(id) ON DELETE SET NULL DEFAULT public.mi_equipo_id(),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tareas_rutinas_hechas (
  rutina_id  uuid NOT NULL REFERENCES public.tareas_rutinas(id) ON DELETE CASCADE,
  mes        date NOT NULL CHECK (extract(day FROM mes) = 1),
  hecha_por  uuid REFERENCES public.equipo(id) ON DELETE SET NULL DEFAULT public.mi_equipo_id(),
  hecha_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (rutina_id, mes)
);

ALTER TABLE public.tareas_rutinas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tareas_rutinas_hechas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rutinas_equipo ON public.tareas_rutinas;
CREATE POLICY rutinas_equipo ON public.tareas_rutinas FOR ALL TO authenticated
  USING (public.es_equipo()) WITH CHECK (public.es_equipo());

DROP POLICY IF EXISTS rutinas_hechas_equipo ON public.tareas_rutinas_hechas;
CREATE POLICY rutinas_hechas_equipo ON public.tareas_rutinas_hechas FOR ALL TO authenticated
  USING (public.es_equipo()) WITH CHECK (public.es_equipo());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tareas_rutinas, public.tareas_rutinas_hechas TO authenticated;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261222120000', 'tareas_rutinas') ON CONFLICT DO NOTHING;
  END IF;
END $$;
