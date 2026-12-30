-- La cuenta del socio pasa a ser opcional en el pago indirecto (sin IVA): quién
-- recibe cambia según el momento. Solo se pide al enviar el correo de cobro.
-- Correr después de 20261207180100 y 180200. Si se vuelve a correr 180100,
-- volver a correr esta. Idempotente.

ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_modalidad;
ALTER TABLE public.cobros ADD CONSTRAINT cobros_modalidad
  CHECK (modalidad IN ('directo', 'indirecto'));

ALTER TABLE public.cobros_clientes DROP CONSTRAINT IF EXISTS cobros_clientes_modalidad;
ALTER TABLE public.cobros_clientes ADD CONSTRAINT cobros_clientes_modalidad
  CHECK (modalidad IN ('directo', 'indirecto'));
