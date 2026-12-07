-- Cobros a clientes · parte 4 de 6: registrar pagos, deuda por cliente y bucket
-- de facturas. Idempotente.

-- Registrar un pago y repartirlo: p_aplicar = [{"cobro_id": "…", "monto": 119000}, …]
CREATE OR REPLACE FUNCTION public.cobro_pago_registrar(
  p_cliente uuid, p_fecha date, p_monto int, p_medio text, p_referencia text, p_notas text, p_aplicar jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_pago uuid;
  a      record;
  v_suma int := 0;
BEGIN
  IF NOT coalesce(public.es_dueno(), false) THEN RAISE EXCEPTION 'Solo los dueños registran pagos.'; END IF;
  IF coalesce(p_monto, 0) <= 0 THEN RAISE EXCEPTION 'El monto del pago debe ser mayor que cero.'; END IF;

  INSERT INTO public.pagos (cliente_id, fecha, monto, medio, referencia, notas, creado_por)
  VALUES (p_cliente, coalesce(p_fecha, (now() AT TIME ZONE 'America/Santiago')::date), p_monto,
          coalesce(nullif(p_medio, ''), 'transferencia'), nullif(trim(p_referencia), ''), nullif(trim(p_notas), ''),
          public.mi_equipo_id())
  RETURNING id INTO v_pago;

  FOR a IN SELECT (x->>'cobro_id')::uuid AS cobro_id, (x->>'monto')::int AS monto
             FROM jsonb_array_elements(coalesce(p_aplicar, '[]'::jsonb)) x LOOP
    CONTINUE WHEN coalesce(a.monto, 0) <= 0;
    PERFORM 1 FROM public.cobros c
     WHERE c.id = a.cobro_id AND c.cliente_id = p_cliente AND c.estado IN ('por_cobrar', 'esperando_hito')
       AND c.total - c.pagado >= a.monto;
    IF NOT FOUND THEN RAISE EXCEPTION 'Un abono es mayor que el saldo del cobro, o el cobro no es de este cliente.'; END IF;
    INSERT INTO public.pagos_aplicaciones (pago_id, cobro_id, monto) VALUES (v_pago, a.cobro_id, a.monto);
    v_suma := v_suma + a.monto;
  END LOOP;
  IF v_suma > p_monto THEN RAISE EXCEPTION 'Lo repartido (%) supera el pago (%).', v_suma, p_monto; END IF;
  RETURN v_pago;
END $$;
REVOKE ALL ON FUNCTION public.cobro_pago_registrar(uuid, date, int, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobro_pago_registrar(uuid, date, int, text, text, text, jsonb) TO authenticated;

-- Deuda por cliente (para el tablero y la marca «Con deuda» de la ficha). Corre
-- con los permisos de quien llama: a quien no es dueño le devuelve vacío.
CREATE OR REPLACE FUNCTION public.cobros_deudas()
RETURNS TABLE (cliente_id uuid, deuda int, vencida int, dias_mora int, cobros int)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.cliente_id,
         sum(c.total - c.pagado)::int,
         coalesce(sum(c.total - c.pagado) FILTER (WHERE c.vence_el < (now() AT TIME ZONE 'America/Santiago')::date), 0)::int,
         coalesce(max((now() AT TIME ZONE 'America/Santiago')::date - c.vence_el)
                  FILTER (WHERE c.vence_el < (now() AT TIME ZONE 'America/Santiago')::date), 0)::int,
         count(*)::int
    FROM public.cobros c
   WHERE c.estado = 'por_cobrar' AND c.total > c.pagado
     AND c.fecha_cobro <= (now() AT TIME ZONE 'America/Santiago')::date
   GROUP BY c.cliente_id
$$;
REVOKE ALL ON FUNCTION public.cobros_deudas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobros_deudas() TO authenticated;

-- ─── Facturas (PDF) ─────────────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cobros', 'cobros', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760, allowed_mime_types = ARRAY['application/pdf'];

DROP POLICY IF EXISTS cobros_pdf_duenos ON storage.objects;
CREATE POLICY cobros_pdf_duenos ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'cobros' AND coalesce(public.es_dueno(), false))
  WITH CHECK (bucket_id = 'cobros' AND coalesce(public.es_dueno(), false));
