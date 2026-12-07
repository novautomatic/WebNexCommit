-- ============================================================================
--  Cobros a clientes · parte 5 de 6: textos y borradores de correo
--  (la parte 6 define cobros_generar y el cron)
--
--  cobros_generar() corre cada hora (desde las 09:00 de Santiago):
--    1. crea el cobro del mes de cada mensualidad activa cuyo día llegó;
--    2. prepara el borrador «aviso» de cada cobro que llegó a su fecha (los
--       que llevan extra, recién cuando el extra está anotado);
--    3. prepara el «recordatorio» `recordar_dias` antes de vencer si sigue
--       impago y el aviso ya salió;
--    4. una vez al día, si hay algo, un resumen a los dueños por Avisos.
--  Los correos al cliente NO salen solos: un dueño los aprueba en el panel.
--  Prueba: SELECT public.cobros_generar(forzar => true);
--  Idempotente.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cobro_fecha(p_mes date, p_dia int)
RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT make_date(extract(year FROM p_mes)::int, extract(month FROM p_mes)::int,
    least(p_dia, extract(day FROM (date_trunc('month', p_mes) + interval '1 month - 1 day'))::int))
$$;

CREATE OR REPLACE FUNCTION public.cobro_pesos(p_monto int)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT '$' || replace(to_char(coalesce(p_monto, 0), 'FM999,999,999,990'), ',', '.')
$$;

-- Asunto y texto del correo al cliente (los datos de transferencia y la factura
-- los agrega el back al enviar).
CREATE OR REPLACE FUNCTION public.cobro_correo_texto(p_cobro uuid, p_tipo text, OUT asunto text, OUT cuerpo text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  meses text[] := ARRAY['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  mes text;
BEGIN
  SELECT co.*, coalesce(nullif(trim(cl.empresa), ''), cl.nombre) AS cliente, cf.firma
    INTO c FROM public.cobros co JOIN public.clientes cl ON cl.id = co.cliente_id, public.cobros_config cf
   WHERE co.id = p_cobro;
  mes := CASE WHEN c.periodo IS NOT NULL
              THEN meses[split_part(c.periodo, '-', 2)::int] || ' ' || split_part(c.periodo, '-', 1) END;
  asunto := CASE WHEN p_tipo = 'recordatorio'
                 THEN 'Recordatorio: tu pago a NexCommit vence el ' || to_char(c.vence_el, 'DD-MM-YYYY')
                 ELSE 'Cobro NexCommit · ' || c.concepto || coalesce(' · ' || mes, '') END;
  cuerpo := 'Hola, equipo de ' || c.cliente || E':\n\n'
    || CASE WHEN p_tipo = 'recordatorio'
            THEN 'Te recordamos que el pago de ' || c.concepto || ' vence el ' || to_char(c.vence_el, 'DD-MM-YYYY') || '.'
            ELSE 'Te enviamos el cobro de ' || c.concepto || coalesce(' correspondiente a ' || mes, '') || '.' END
    || E'\n\nNeto: ' || public.cobro_pesos(c.neto)
    || E'\nIVA (19 %): ' || public.cobro_pesos(c.iva)
    || E'\nTotal: ' || public.cobro_pesos(c.total)
    || CASE WHEN c.pagado > 0 THEN E'\nYa abonado: ' || public.cobro_pesos(c.pagado)
                                   || E'\nSaldo por pagar: ' || public.cobro_pesos(c.total - c.pagado) ELSE '' END
    || E'\nVence el: ' || to_char(c.vence_el, 'DD-MM-YYYY')
    || CASE WHEN c.factura_numero IS NOT NULL THEN E'\nFactura N° ' || c.factura_numero ELSE '' END
    || E'\n\nPuedes pagar por transferencia con los datos de abajo. Cuando lo hagas, respóndenos este correo con el comprobante.'
    || CASE WHEN p_tipo = 'recordatorio' THEN ' Si ya pagaste, ignora este mensaje y gracias.' ELSE '' END
    || E'\n\nGracias,\n' || c.firma;
END $$;
REVOKE ALL ON FUNCTION public.cobro_correo_texto(uuid, text) FROM PUBLIC, anon, authenticated;

-- Crea (o rehace, si no lo editó nadie y no ha salido) el borrador de un cobro.
CREATE OR REPLACE FUNCTION public.cobro_correo_preparar(p_cobro uuid, p_tipo text DEFAULT 'aviso')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t record;
  v_para text;
  v_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT coalesce(public.es_dueno(), false) THEN
    RAISE EXCEPTION 'Solo los dueños preparan correos de cobro.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cobros WHERE id = p_cobro AND estado = 'por_cobrar' AND vence_el IS NOT NULL) THEN
    RAISE EXCEPTION 'El cobro no está por cobrar (pagado, anulado o esperando hito).';
  END IF;
  SELECT * INTO t FROM public.cobro_correo_texto(p_cobro, p_tipo);
  SELECT nullif(trim(coalesce(nullif(trim(cl.correo_cobros), ''), cl.email)), '') INTO v_para
    FROM public.cobros co JOIN public.clientes cl ON cl.id = co.cliente_id WHERE co.id = p_cobro;

  INSERT INTO public.cobros_correos (cobro_id, tipo, para, asunto, cuerpo)
  VALUES (p_cobro, p_tipo, v_para, t.asunto, t.cuerpo)
  ON CONFLICT (cobro_id, tipo) DO UPDATE
     SET asunto = EXCLUDED.asunto, cuerpo = EXCLUDED.cuerpo,
         para = coalesce(cobros_correos.para, EXCLUDED.para),
         estado = 'por_aprobar', detalle = NULL, editado = false, updated_at = now()
   WHERE (cobros_correos.estado IN ('por_aprobar', 'error') AND NOT cobros_correos.editado)
      OR cobros_correos.estado = 'descartado'
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.cobro_correo_preparar(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobro_correo_preparar(uuid, text) TO authenticated;

-- Al cambiar montos/fecha/factura, se rehacen los borradores no editados; al
-- quedar pagado o anulado, se descartan los que no han salido.
CREATE OR REPLACE FUNCTION public.cobros_despues_de_guardar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
BEGIN
  IF NEW.estado IN ('pagado', 'anulado') THEN
    UPDATE public.cobros_correos SET estado = 'descartado', detalle = 'El cobro quedó ' || NEW.estado || '.', updated_at = now()
     WHERE cobro_id = NEW.id AND estado IN ('por_aprobar', 'error');
  ELSIF (NEW.neto, NEW.pagado, NEW.vence_el, NEW.factura_numero, NEW.concepto)
        IS DISTINCT FROM (OLD.neto, OLD.pagado, OLD.vence_el, OLD.factura_numero, OLD.concepto) THEN
    FOR r IN SELECT id, tipo FROM public.cobros_correos WHERE cobro_id = NEW.id AND estado = 'por_aprobar' AND NOT editado LOOP
      UPDATE public.cobros_correos x SET asunto = t.asunto, cuerpo = t.cuerpo, updated_at = now()
        FROM public.cobro_correo_texto(NEW.id, r.tipo) t WHERE x.id = r.id;
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS cobros_correos_al_cambiar ON public.cobros;
CREATE TRIGGER cobros_correos_al_cambiar AFTER UPDATE ON public.cobros
  FOR EACH ROW EXECUTE FUNCTION public.cobros_despues_de_guardar();
