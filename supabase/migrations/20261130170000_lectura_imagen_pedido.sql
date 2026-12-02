-- ============================================================================
-- Lectura de imágenes del pedido (Edge Function leer-imagen-pedido)
--
-- Contador de imágenes leídas por día (día de Argentina) y reserva ATÓMICA del
-- cupo, con el mismo esquema que pedido_ia_consumir. No hay caché: las
-- imágenes viajan en base64 y no se guardan.
--
-- Seguridad: RLS activado SIN políticas, permisos revocados a anon y
-- authenticated, función SECURITY DEFINER ejecutable solo por service_role.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.lectura_imagen_uso (
  dia       date PRIMARY KEY,
  imagenes  integer NOT NULL DEFAULT 0 CHECK (imagenes >= 0)
);

ALTER TABLE public.lectura_imagen_uso ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lectura_imagen_uso FROM anon, authenticated;

-- Devuelve cuántas imágenes se pueden leer (entre 0 y p_cantidad) y las descuenta.
CREATE OR REPLACE FUNCTION public.lectura_imagen_consumir(p_cantidad integer, p_tope integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dia     date := (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
  v_usado   integer;
  v_otorgar integer;
BEGIN
  IF p_cantidad IS NULL OR p_cantidad <= 0 OR p_tope IS NULL OR p_tope <= 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.lectura_imagen_uso (dia, imagenes) VALUES (v_dia, 0)
  ON CONFLICT (dia) DO NOTHING;

  SELECT imagenes INTO v_usado FROM public.lectura_imagen_uso WHERE dia = v_dia FOR UPDATE;

  v_otorgar := GREATEST(0, LEAST(p_cantidad, p_tope - v_usado));

  IF v_otorgar > 0 THEN
    UPDATE public.lectura_imagen_uso SET imagenes = imagenes + v_otorgar WHERE dia = v_dia;
  END IF;

  RETURN v_otorgar;
END;
$$;

REVOKE ALL ON FUNCTION public.lectura_imagen_consumir(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lectura_imagen_consumir(integer, integer) TO service_role;

-- Las lecturas de imágenes se registran en pedido_ia_registro (para sumar su costo al
-- pedido), pero no son interpretaciones: la vista las deja afuera del conteo.
-- La columna nueva va al final: CREATE OR REPLACE VIEW no permite reordenar las existentes.
CREATE OR REPLACE VIEW public.pedido_ia_pedidos AS
SELECT
  sesion_id,
  max(user_nombre)                                                          AS usuario,
  max(user_email)                                                           AS email,
  min(created_at)                                                           AS desde,
  count(*) FILTER (WHERE estado NOT LIKE 'lectura_imagen%')                 AS interpretaciones,
  count(*) FILTER (WHERE desde_cache)                                       AS desde_cache,
  coalesce(sum(tokens_entrada), 0)                                          AS tokens_entrada,
  coalesce(sum(tokens_salida), 0)                                           AS tokens_salida,
  round(coalesce(sum(costo_usd), 0), 4)                                     AS costo_usd,
  (max(cargada_at) IS NOT NULL)                                             AS cargada,
  max(cargada_at)                                                           AS cargada_at,
  count(*) FILTER (WHERE estado = 'lectura_imagen')                         AS imagenes_leidas
FROM public.pedido_ia_registro
WHERE sesion_id IS NOT NULL
GROUP BY sesion_id;

REVOKE ALL ON public.pedido_ia_pedidos FROM anon, authenticated;
