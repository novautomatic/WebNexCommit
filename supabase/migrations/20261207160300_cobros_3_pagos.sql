-- ============================================================================
--  Cobros a clientes · parte 3 de 6: planes de cuotas, abonos y correos
--
--  cobros_planes       proyecto en cuotas (normalmente desde una cotización
--                      aceptada); sus cuotas son filas de `cobros` con plan_id.
--  pagos               dinero recibido (fecha, monto con IVA, medio).
--  pagos_aplicaciones  cómo se reparte cada pago entre cobros (abonos). Lo no
--                      repartido queda como saldo a favor del cliente.
--  cobros_correos      borradores de correo al cliente; salen solo cuando un
--                      dueño los aprueba (back de Agente-Next).
--  Bucket privado `cobros`: PDF de facturas, ruta <cobro_id>/<archivo>.
--  Idempotente.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cobros_planes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id     uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  cotizacion_id  uuid UNIQUE REFERENCES public.cotizaciones(id) ON DELETE SET NULL,
  titulo         text NOT NULL CHECK (length(trim(titulo)) > 0),
  notas          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_plan_fk;
ALTER TABLE public.cobros ADD CONSTRAINT cobros_plan_fk
  FOREIGN KEY (plan_id) REFERENCES public.cobros_planes(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS cobros_plan_idx ON public.cobros (plan_id) WHERE plan_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.pagos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id  uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  fecha       date NOT NULL,
  monto       integer NOT NULL CHECK (monto > 0),
  medio       text NOT NULL DEFAULT 'transferencia' CHECK (medio IN ('transferencia', 'efectivo', 'tarjeta', 'otro')),
  referencia  text,
  notas       text,
  creado_por  uuid REFERENCES public.equipo(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pagos_cliente_idx ON public.pagos (cliente_id, fecha DESC);

CREATE TABLE IF NOT EXISTS public.pagos_aplicaciones (
  pago_id   uuid NOT NULL REFERENCES public.pagos(id) ON DELETE CASCADE,
  cobro_id  uuid NOT NULL REFERENCES public.cobros(id) ON DELETE RESTRICT,
  monto     integer NOT NULL CHECK (monto > 0),
  PRIMARY KEY (pago_id, cobro_id)
);
CREATE INDEX IF NOT EXISTS pagos_aplicaciones_cobro_idx ON public.pagos_aplicaciones (cobro_id);

-- `cobros.pagado` = suma de sus abonos (el trigger de la parte 1 deduce el estado).
CREATE OR REPLACE FUNCTION public.cobros_recalcular_pagado()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.cobros c
     SET pagado = coalesce((SELECT sum(a.monto) FROM public.pagos_aplicaciones a WHERE a.cobro_id = c.id), 0)
   WHERE c.id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.cobro_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.cobro_id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pagos_aplicaciones_pagado ON public.pagos_aplicaciones;
CREATE TRIGGER pagos_aplicaciones_pagado AFTER INSERT OR UPDATE OR DELETE ON public.pagos_aplicaciones
  FOR EACH ROW EXECUTE FUNCTION public.cobros_recalcular_pagado();

CREATE TABLE IF NOT EXISTS public.cobros_correos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cobro_id          uuid NOT NULL REFERENCES public.cobros(id) ON DELETE CASCADE,
  tipo              text NOT NULL CHECK (tipo IN ('aviso', 'recordatorio')),
  para              text,
  asunto            text NOT NULL,
  cuerpo            text NOT NULL,
  editado           boolean NOT NULL DEFAULT false,
  adjuntar_factura  boolean NOT NULL DEFAULT true,
  estado            text NOT NULL DEFAULT 'por_aprobar'
                    CHECK (estado IN ('por_aprobar', 'enviando', 'enviado', 'error', 'descartado')),
  detalle           text,
  aprobado_por      uuid REFERENCES public.equipo(id) ON DELETE SET NULL,
  enviado_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cobro_id, tipo)
);
CREATE INDEX IF NOT EXISTS cobros_correos_estado_idx ON public.cobros_correos (estado);

-- ─── RLS: solo dueños ───────────────────────────────────────────────────────
ALTER TABLE public.cobros_planes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_aplicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cobros_correos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cobros_planes, public.pagos, public.pagos_aplicaciones, public.cobros_correos FROM anon;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cobros_planes', 'pagos', 'pagos_aplicaciones', 'cobros_correos'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_duenos', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated
                    USING (coalesce(public.es_dueno(), false)) WITH CHECK (coalesce(public.es_dueno(), false))', t || '_duenos', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cobros_planes, public.pagos, public.pagos_aplicaciones TO authenticated;
GRANT SELECT, DELETE ON public.cobros_correos TO authenticated;
GRANT UPDATE (para, asunto, cuerpo, editado, adjuntar_factura, estado) ON public.cobros_correos TO authenticated;
