-- Bóveda · Buzón de claves: aviso diario cuando hay claves esperando hace más de 2 días.
-- Requiere las dos partes del buzón (20261221120100 y 20261221120200) y el sistema de Avisos.
--
-- Cada hora corre boveda_buzon_avisar(): de lunes a viernes, desde las 10:00 (Santiago), si el
-- buzón tiene alguna clave de hace más de 2 días y hoy aún no se avisó, deja UN correo a los
-- dueños por el sistema de Avisos (aviso «Bóveda · claves por archivar»; los destinatarios se
-- pueden editar en el panel → Avisos y se respetan). Solo lleva cantidades: nunca el contenido.
-- Se repite cada día hábil mientras sigan esperando. Prueba:  SELECT public.boveda_buzon_avisar(true);
-- Idempotente.

ALTER TABLE public.boveda_config ADD COLUMN IF NOT EXISTS buzon_aviso_id uuid REFERENCES public.avisos(id) ON DELETE SET NULL;
ALTER TABLE public.boveda_config ADD COLUMN IF NOT EXISTS buzon_aviso_el date;

CREATE OR REPLACE FUNCTION public.boveda_buzon_avisar(p_forzar boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ahora    timestamp := now() AT TIME ZONE 'America/Santiago';
  hoy      date := ahora::date;
  cfg      public.boveda_config%ROWTYPE;
  n        integer;
  viejas   integer;
  dias     integer;
  destinos text;
  texto    text;
  v_aviso  uuid;
BEGIN
  SELECT * INTO cfg FROM public.boveda_config LIMIT 1;
  IF NOT FOUND THEN RETURN 0; END IF;
  -- IS NOT DISTINCT FROM: con NULL (nunca se avisó) un «=» dejaría pasar o frenaría por error.
  IF NOT p_forzar AND (extract(isodow FROM ahora) > 5 OR ahora::time < time '10:00'
                       OR cfg.buzon_aviso_el IS NOT DISTINCT FROM hoy) THEN
    RETURN 0;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE created_at < now() - interval '2 days'),
         coalesce(max(floor(extract(epoch FROM now() - created_at) / 86400))::integer, 0)
    INTO n, viejas, dias FROM public.boveda_buzon;
  IF viejas = 0 AND NOT (p_forzar AND n > 0) THEN RETURN 0; END IF;

  SELECT string_agg(email, ', ' ORDER BY nombre) INTO destinos
    FROM public.equipo WHERE activo AND rol = 'dueno' AND email IS NOT NULL;
  IF destinos IS NULL THEN RETURN 0; END IF;

  texto := 'Hay ' || n || CASE WHEN n = 1 THEN ' clave esperando' ELSE ' claves esperando' END
    || ' en el buzón de la Bóveda' || CASE WHEN dias >= 1 THEN ' (la más antigua, hace ' || dias || CASE WHEN dias = 1 THEN ' día)' ELSE ' días)' END ELSE '' END
    || '. Alguien del equipo debe abrir la Bóveda y archivarlas para que no queden sueltas.'
    || E'\n\nBóveda: https://www.nexcommit.com/admin?tab=boveda'
    || E'\n\nSi ya las pasaron a otro lado, descártalas desde ahí.';

  v_aviso := cfg.buzon_aviso_id;
  IF v_aviso IS NOT NULL AND EXISTS (SELECT 1 FROM public.avisos WHERE id = v_aviso) THEN
    UPDATE public.avisos
       SET tipo = 'programado', frecuencia = 'una_vez', proximo_envio = now(), activo = true, disparado_at = NULL,
           asunto = '🔑 Bóveda: hay claves por archivar', cuerpo = texto, plantilla_id = NULL,
           correo_activo = true, correo_destinos = coalesce(nullif(trim(correo_destinos), ''), destinos)
     WHERE id = v_aviso;
  ELSE
    INSERT INTO public.avisos (nombre, tipo, proximo_envio, frecuencia, asunto, cuerpo,
                               whatsapp_activo, correo_activo, correo_destinos, activo)
    VALUES ('Bóveda · claves por archivar', 'programado', now(), 'una_vez', '🔑 Bóveda: hay claves por archivar', texto,
            false, true, destinos, true)
    RETURNING id INTO v_aviso;
  END IF;
  UPDATE public.boveda_config SET buzon_aviso_id = v_aviso, buzon_aviso_el = hoy WHERE equipo_id = cfg.equipo_id;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.boveda_buzon_avisar(boolean) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'boveda-buzon-avisar';
  PERFORM cron.schedule('boveda-buzon-avisar', '23 * * * *', 'SELECT public.boveda_buzon_avisar()');
END $$;
