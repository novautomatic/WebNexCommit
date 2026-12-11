-- Cobros a clientes · modalidad de pago, parte 2 de 2: texto del correo y
-- borradores. Directo: neto + IVA + total. Indirecto: solo el total (sin IVA);
-- el back pone los datos de la cuenta del socio en vez de los de la empresa.
-- Correr después de la parte 1. Idempotente. Si se vuelve a correr la parte 5
-- de cobros, volver a correr esta.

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
    || CASE WHEN c.modalidad = 'directo'
            THEN E'\n\nNeto: ' || public.cobro_pesos(c.neto) || E'\nIVA (19 %): ' || public.cobro_pesos(c.iva)
                 || E'\nTotal: ' || public.cobro_pesos(c.total)
            ELSE E'\n\nTotal: ' || public.cobro_pesos(c.total) END
    || CASE WHEN c.pagado > 0 THEN E'\nYa abonado: ' || public.cobro_pesos(c.pagado)
                                   || E'\nSaldo por pagar: ' || public.cobro_pesos(c.total - c.pagado) ELSE '' END
    || E'\nVence el: ' || to_char(c.vence_el, 'DD-MM-YYYY')
    || CASE WHEN c.factura_numero IS NOT NULL THEN E'\nFactura N° ' || c.factura_numero ELSE '' END
    || E'\n\nPuedes pagar por transferencia con los datos de abajo. Cuando lo hagas, respóndenos este correo con el comprobante.'
    || CASE WHEN p_tipo = 'recordatorio' THEN ' Si ya pagaste, ignora este mensaje y gracias.' ELSE '' END
    || E'\n\nGracias,\n' || c.firma;
END $$;
REVOKE ALL ON FUNCTION public.cobro_correo_texto(uuid, text) FROM PUBLIC, anon, authenticated;

-- Cambiar la modalidad (o el monto) rehace los borradores no editados.
CREATE OR REPLACE FUNCTION public.cobros_despues_de_guardar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
BEGIN
  IF NEW.estado IN ('pagado', 'anulado') THEN
    UPDATE public.cobros_correos SET estado = 'descartado', detalle = 'El cobro quedó ' || NEW.estado || '.', updated_at = now()
     WHERE cobro_id = NEW.id AND estado IN ('por_aprobar', 'error');
  ELSIF (NEW.total, NEW.modalidad, NEW.cuenta_id, NEW.pagado, NEW.vence_el, NEW.factura_numero, NEW.concepto)
        IS DISTINCT FROM (OLD.total, OLD.modalidad, OLD.cuenta_id, OLD.pagado, OLD.vence_el, OLD.factura_numero, OLD.concepto) THEN
    FOR r IN SELECT id, tipo FROM public.cobros_correos WHERE cobro_id = NEW.id AND estado = 'por_aprobar' AND NOT editado LOOP
      UPDATE public.cobros_correos x SET asunto = t.asunto, cuerpo = t.cuerpo, updated_at = now()
        FROM public.cobro_correo_texto(NEW.id, r.tipo) t WHERE x.id = r.id;
    END LOOP;
  END IF;
  RETURN NULL;
END $$;

-- Marcar las dos partes como aplicadas.
DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES
      ('20261207180100', 'cobros_modalidad_1'), ('20261207180200', 'cobros_modalidad_2')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
