-- El recordatorio de las mensuales también salta los feriados de Chile (después de 20261222130000).
-- Si el día 1, 15 o 25 cae en sábado, domingo o feriado, sale el siguiente día hábil.
-- Los feriados se calculan por regla (no hay lista que cargar cada año). No incluye el
-- del solsticio de junio (20 o 21, nunca toca un día de aviso) ni los de elecciones.

CREATE OR REPLACE FUNCTION public.es_feriado(p date)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  y     int := extract(year FROM p);
  dow   int := extract(isodow FROM p);
  a int; b int; c int; h int; l int; m int;
  pascua date;
  base  date;
BEGIN
  IF to_char(p, 'MM-DD') IN ('01-01', '05-01', '05-21', '07-16', '08-15',
                             '09-18', '09-19', '11-01', '12-08', '12-25') THEN RETURN true; END IF;
  -- Puentes por ley: 2 de enero lunes, 17 de septiembre lunes o viernes, 20 viernes.
  IF (to_char(p, 'MM-DD') = '01-02' AND dow = 1)
     OR (to_char(p, 'MM-DD') = '09-17' AND dow IN (1, 5))
     OR (to_char(p, 'MM-DD') = '09-20' AND dow = 5) THEN RETURN true; END IF;
  -- Viernes y Sábado Santo.
  a := y % 19; b := y / 100; c := y % 100;
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  pascua := make_date(y, (h + l - 7 * m + 114) / 31, (h + l - 7 * m + 114) % 31 + 1);
  IF p IN (pascua - 2, pascua - 1) THEN RETURN true; END IF;
  -- San Pedro y San Pablo (29-06) y Encuentro de Dos Mundos (12-10): se corren a lunes.
  FOREACH base IN ARRAY ARRAY[make_date(y, 6, 29), make_date(y, 10, 12)] LOOP
    IF p = base + (CASE extract(isodow FROM base)::int
                     WHEN 2 THEN -1 WHEN 3 THEN -2 WHEN 4 THEN -3 WHEN 5 THEN 3 ELSE 0 END) THEN
      RETURN true;
    END IF;
  END LOOP;
  -- Iglesias Evangélicas (31-10): martes pasa al viernes 27-10, miércoles al viernes 02-11.
  base := make_date(y, 10, 31);
  RETURN p = base + CASE extract(isodow FROM base)::int WHEN 2 THEN -4 WHEN 3 THEN 2 ELSE 0 END;
END $$;

CREATE OR REPLACE FUNCTION public.siguiente_habil(p date)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
BEGIN
  WHILE extract(isodow FROM p) > 5 OR public.es_feriado(p) LOOP p := p + 1; END LOOP;
  RETURN p;
END $$;

-- Cambia solo la regla del día de aviso dentro de recordar_rutinas().
DO $$
DECLARE
  def   text := pg_get_functiondef('public.recordar_rutinas(boolean)'::regprocedure);
  nuevo text;
BEGIN
  IF position('siguiente_habil' IN def) > 0 THEN
    RAISE NOTICE 'recordar_rutinas ya salta los feriados';
    RETURN;
  END IF;
  nuevo := regexp_replace(def, 'hoy = v_mes.*?ELSE 0 END', 'hoy = public.siguiente_habil(v_mes + d - 1)');
  IF nuevo = def THEN
    RAISE EXCEPTION 'No pude cambiar recordar_rutinas: revisar a mano';
  END IF;
  EXECUTE nuevo;
END $$;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261222140000', 'tareas_rutinas_feriados') ON CONFLICT DO NOTHING;
  END IF;
END $$;
