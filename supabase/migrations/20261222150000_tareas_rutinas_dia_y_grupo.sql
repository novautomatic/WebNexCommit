-- Mensuales: día del mes y varias personas. Después de 20261222140000; correr ANTES de publicar.
--   dia          1 a 31 (31 = último día; en meses cortos, el último). NULL = sin día fijo.
--   responsables quiénes la hacen (un solo check compartido). Vacío = cualquiera.
-- El recordatorio sale además el día de cada tarea (hábil), no solo los 1, 15 y 25.

ALTER TABLE public.tareas_rutinas ADD COLUMN IF NOT EXISTS dia smallint CHECK (dia BETWEEN 1 AND 31);
ALTER TABLE public.tareas_rutinas ADD COLUMN IF NOT EXISTS responsables uuid[] NOT NULL DEFAULT '{}';
-- responsable_id queda sin uso: se copia a la lista y se vacía (repetir la migración no pisa nada).
UPDATE public.tareas_rutinas SET responsables = ARRAY[responsable_id], responsable_id = NULL
 WHERE responsable_id IS NOT NULL;

-- Día en que se avisa una tarea con fecha: el hábil siguiente; si se pasa de mes, el anterior.
CREATE OR REPLACE FUNCTION public.dia_aviso_rutina(p date)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE d date := public.siguiente_habil(p);
BEGIN
  IF date_trunc('month', d) <> date_trunc('month', p) THEN
    d := p;
    WHILE extract(isodow FROM d) > 5 OR public.es_feriado(d) LOOP d := d - 1; END LOOP;
  END IF;
  RETURN d;
END $$;

CREATE OR REPLACE FUNCTION public.recordar_rutinas(p_forzar boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ahora   timestamp := now() AT TIME ZONE 'America/Santiago';
  hoy     date := ahora::date;
  v_mes   date := date_trunc('month', ahora)::date;
  fin     date := (date_trunc('month', ahora) + interval '1 month - 1 day')::date;
  general boolean;
  secreto text;
  url     text := public.avisos_url('resumen-tareas');
  url_wsp text := public.avisos_url('resumen-tareas-wsp');
  fecha   text;
  m       record;
  v_canal text;
  lista   jsonb;
  req_id  bigint;
  n       integer := 0;
BEGIN
  IF NOT p_forzar AND extract(hour FROM ahora) <> 10 THEN RETURN 0; END IF;
  -- Día general (1, 15 o 25): va todo lo pendiente. Otro día: solo lo que toca hoy.
  general := p_forzar OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[1, 15, 25]) d WHERE hoy = public.siguiente_habil(v_mes + d - 1));
  SELECT decrypted_secret INTO secreto FROM vault.decrypted_secrets WHERE name = 'avisos_tareas_secret';
  IF url IS NULL OR secreto IS NULL THEN
    RAISE WARNING 'recordar_rutinas: faltan avisos_tareas_url / avisos_tareas_secret en Vault';
    RETURN 0;
  END IF;

  fecha := extract(day FROM hoy)::int || ' de '
        || (ARRAY['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
                  'septiembre', 'octubre', 'noviembre', 'diciembre'])[extract(month FROM hoy)::int];

  FOR m IN SELECT id, nombre, email, whatsapp, avisos_correo FROM public.equipo WHERE activo LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'titulo', 'Mensual: ' || r.titulo,
             'proyecto', CASE g.cuantos WHEN 0 THEN 'La hace cualquiera' WHEN 1 THEN 'Asignada a ti'
                              ELSE 'En grupo' END
                         || coalesce(' · para el ' || to_char(v.vence, 'DD-MM'), ''),
             'estado', 'pendiente',
             'prioridad', 'media',
             'fecha_limite', coalesce(v.vence, fin),
             'dias', coalesce(v.vence, fin) - hoy,
             'resumen', left(r.detalle, 160),
             'enlace', 'https://www.nexcommit.com/admin?tab=mensual'
           ) ORDER BY v.vence NULLS LAST, r.created_at), '[]'::jsonb)
      INTO lista
      FROM public.tareas_rutinas r
      -- Solo cuentan responsables activos: si no queda ninguno, es de cualquiera (como en el panel).
      CROSS JOIN LATERAL (
        SELECT count(*) AS cuantos, coalesce(bool_or(e.id = m.id), false) AS mia
          FROM public.equipo e WHERE e.activo AND e.id = ANY (r.responsables)) g
      CROSS JOIN LATERAL (
        SELECT CASE WHEN r.dia IS NOT NULL THEN v_mes + least(r.dia, extract(day FROM fin)::int) - 1 END AS vence) v
     WHERE r.desde <= v_mes AND (r.hasta IS NULL OR r.hasta >= v_mes)
       AND (g.cuantos = 0 OR g.mia)
       AND (general OR public.dia_aviso_rutina(v.vence) = hoy)
       AND NOT EXISTS (SELECT 1 FROM public.tareas_rutinas_hechas h WHERE h.rutina_id = r.id AND h.mes = v_mes);

    CONTINUE WHEN jsonb_array_length(lista) = 0;

    FOREACH v_canal IN ARRAY ARRAY['correo', 'whatsapp'] LOOP
      CONTINUE WHEN v_canal = 'correo' AND NOT coalesce(m.avisos_correo, false);
      CONTINUE WHEN v_canal = 'whatsapp' AND (m.whatsapp IS NULL OR url_wsp IS NULL);
      CONTINUE WHEN NOT p_forzar AND EXISTS (
        SELECT 1 FROM public.avisos_whatsapp a
         WHERE a.equipo_id = m.id AND a.tipo = 'mensual' AND a.canal = v_canal AND a.estado <> 'error'
           AND (a.created_at AT TIME ZONE 'America/Santiago')::date = hoy);

      SELECT net.http_post(
        url     := CASE v_canal WHEN 'correo' THEN url ELSE url_wsp END,
        body    := jsonb_build_object(
                     'to', CASE v_canal WHEN 'correo' THEN m.email ELSE m.whatsapp END,
                     'nombre', public.nombre_pila(m.nombre), 'fecha', fecha,
                     'mensual', true, 'tareas', lista),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secreto),
        timeout_milliseconds := 20000
      ) INTO req_id;
      INSERT INTO public.avisos_whatsapp (tarea_id, equipo_id, canal, email, telefono, tipo, estado, detalle, request_id)
      VALUES (NULL, m.id, v_canal,
              CASE v_canal WHEN 'correo' THEN m.email END, CASE v_canal WHEN 'whatsapp' THEN m.whatsapp END,
              'mensual', 'pendiente', jsonb_array_length(lista) || ' mensuales pendientes', req_id);
      n := n + 1;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.recordar_rutinas(boolean) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261222150000', 'tareas_rutinas_dia_y_grupo') ON CONFLICT DO NOTHING;
  END IF;
END $$;
