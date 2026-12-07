-- Cobros a clientes · parte 6 de 6: cobros_generar() (cada hora desde las 09:00)
-- y su cron. Ver la cabecera de la parte 5. Prueba:
--   SELECT public.cobros_generar(forzar => true);
-- Idempotente.

CREATE OR REPLACE FUNCTION public.cobros_generar(forzar boolean DEFAULT false)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ahora timestamp := now() AT TIME ZONE 'America/Santiago';
  hoy   date := ahora::date;
  cf    public.cobros_config;
  c     record;
  mes   date;
  fecha date;
  n     int := 0;
  n_aprobar int; n_extra int; n_vencidos int; v_vencido int;
  destinos text; texto text; v_aviso uuid;
BEGIN
  IF NOT forzar AND ahora::time < time '09:00' THEN RETURN 0; END IF;
  SELECT * INTO cf FROM public.cobros_config WHERE id;

  -- 1. Mensualidades (este mes y el anterior, por si el cron estuvo caído).
  FOR c IN SELECT cc.* FROM public.cobros_clientes cc JOIN public.clientes cl ON cl.id = cc.cliente_id
            WHERE cc.activo AND cl.activo LOOP
    FOREACH mes IN ARRAY ARRAY[(date_trunc('month', hoy) - interval '1 month')::date, date_trunc('month', hoy)::date] LOOP
      fecha := public.cobro_fecha(mes, c.dia_cobro);
      CONTINUE WHEN fecha > hoy OR fecha < c.inicio;
      INSERT INTO public.cobros (cobro_cliente_id, cliente_id, periodo, fecha_cobro, vence_el, concepto,
                                 monto_fijo, tiene_extra, extra_detalle)
      VALUES (c.id, c.cliente_id, to_char(mes, 'YYYY-MM'), fecha, fecha + c.plazo_dias, c.concepto,
              c.monto_fijo, c.tiene_extra, c.extra_detalle)
      ON CONFLICT (cobro_cliente_id, periodo) WHERE cobro_cliente_id IS NOT NULL DO NOTHING;
      IF FOUND THEN n := n + 1; END IF;
    END LOOP;
  END LOOP;

  -- 2. Avisos al cliente (borradores).
  FOR c IN SELECT co.id FROM public.cobros co
            WHERE co.estado = 'por_cobrar' AND co.fecha_cobro <= hoy AND co.fecha_cobro >= cf.correos_desde
              AND co.total > co.pagado AND (NOT co.tiene_extra OR co.monto_extra > 0)
              AND NOT EXISTS (SELECT 1 FROM public.cobros_correos x WHERE x.cobro_id = co.id AND x.tipo = 'aviso') LOOP
    PERFORM public.cobro_correo_preparar(c.id, 'aviso');
  END LOOP;

  -- 3. Recordatorios antes de vencer.
  FOR c IN SELECT co.id FROM public.cobros co
            WHERE co.estado = 'por_cobrar' AND co.total > co.pagado AND co.fecha_cobro >= cf.correos_desde
              AND hoy BETWEEN co.vence_el - cf.recordar_dias AND co.vence_el
              AND EXISTS (SELECT 1 FROM public.cobros_correos x WHERE x.cobro_id = co.id AND x.tipo = 'aviso' AND x.estado = 'enviado')
              AND NOT EXISTS (SELECT 1 FROM public.cobros_correos x WHERE x.cobro_id = co.id AND x.tipo = 'recordatorio') LOOP
    PERFORM public.cobro_correo_preparar(c.id, 'recordatorio');
  END LOOP;

  -- 4. Resumen diario a los dueños, solo si hay algo.
  IF cf.resumen_enviado_el IS DISTINCT FROM hoy THEN
    SELECT count(*) INTO n_aprobar FROM public.cobros_correos WHERE estado IN ('por_aprobar', 'error');
    SELECT count(*) INTO n_extra FROM public.cobros
     WHERE estado = 'por_cobrar' AND tiene_extra AND monto_extra = 0 AND fecha_cobro <= hoy;
    SELECT count(*), coalesce(sum(total - pagado), 0) INTO n_vencidos, v_vencido FROM public.cobros
     WHERE estado = 'por_cobrar' AND total > pagado AND vence_el < hoy;
    UPDATE public.cobros_config SET resumen_enviado_el = hoy WHERE id;
    SELECT string_agg(email, ', ' ORDER BY nombre) INTO destinos
      FROM public.equipo WHERE activo AND rol = 'dueno' AND email IS NOT NULL;

    IF n_aprobar + n_extra + n_vencidos > 0 AND destinos IS NOT NULL THEN
      texto := 'Cobros de hoy, ' || to_char(hoy, 'DD-MM-YYYY') || ':'
        || CASE WHEN n_aprobar > 0 THEN E'\n· ' || n_aprobar || ' correo(s) a clientes esperan tu aprobación.' ELSE '' END
        || CASE WHEN n_extra > 0 THEN E'\n· ' || n_extra || ' cobro(s) esperan que anotes el extra del mes.' ELSE '' END
        || CASE WHEN n_vencidos > 0 THEN E'\n· ' || n_vencidos || ' cobro(s) vencidos por ' || public.cobro_pesos(v_vencido) || '.' ELSE '' END
        || E'\n\nRevísalo en el panel → Cobros: https://www.nexcommit.com/admin?tab=cobros';
      v_aviso := cf.resumen_aviso_id;
      IF v_aviso IS NOT NULL AND EXISTS (SELECT 1 FROM public.avisos WHERE id = v_aviso) THEN
        UPDATE public.avisos
           SET tipo = 'programado', frecuencia = 'una_vez', proximo_envio = now(), activo = true, disparado_at = NULL,
               asunto = '💰 Cobros: hay cosas por revisar', cuerpo = texto, plantilla_id = NULL,
               correo_activo = true, correo_destinos = coalesce(nullif(trim(correo_destinos), ''), destinos)
         WHERE id = v_aviso;
      ELSE
        INSERT INTO public.avisos (nombre, tipo, proximo_envio, frecuencia, asunto, cuerpo,
                                   whatsapp_activo, correo_activo, correo_destinos, activo)
        VALUES ('Cobros · resumen diario', 'programado', now(), 'una_vez', '💰 Cobros: hay cosas por revisar', texto,
                false, true, destinos, true)
        RETURNING id INTO v_aviso;
        UPDATE public.cobros_config SET resumen_aviso_id = v_aviso WHERE id;
      END IF;
    END IF;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.cobros_generar(boolean) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'cobros-generar';
  PERFORM cron.schedule('cobros-generar', '7 * * * *', 'SELECT public.cobros_generar()');
END $$;
