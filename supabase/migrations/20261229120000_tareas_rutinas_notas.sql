-- Notas generales de Tareas → Recurrentes: un solo texto compartido por el equipo
-- (p. ej. el flujo común de las campañas). Ejecutar después de 20261222120000.

CREATE TABLE IF NOT EXISTS public.tareas_rutinas_notas (
  id         boolean PRIMARY KEY DEFAULT true CHECK (id), -- una sola fila
  texto      text NOT NULL DEFAULT '' CHECK (char_length(texto) <= 5000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tareas_rutinas_notas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rutinas_notas_equipo ON public.tareas_rutinas_notas;
CREATE POLICY rutinas_notas_equipo ON public.tareas_rutinas_notas FOR ALL TO authenticated
  USING (public.es_equipo()) WITH CHECK (public.es_equipo());

GRANT SELECT, INSERT, UPDATE ON public.tareas_rutinas_notas TO authenticated;
