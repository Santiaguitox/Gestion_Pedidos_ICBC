-- ============================================================================
-- Registro permanente de "Desde pedido" (Edge Function interpretar-pedido)
--
-- Una fila por consulta a la función (incluidas las que salen de la caché y las
-- que fallan). Sirve para llevar el control de cuántos mails se resuelven con
-- la IA, quién lo hizo y cuánto gastó cada pedido.
--
--  - sesion_id: agrupa las interpretaciones sucesivas de UN mismo pedido (el
--    PM corrige y vuelve a interpretar). La genera el front al empezar.
--  - cargada_at: se completa en todas las filas de la sesión cuando el PM
--    carga la pieza en el editor. Un pedido "resuelto" es una sesión con
--    cargada_at no nulo.
--  - costo_usd: estimado con los precios de lista del modelo al momento de la
--    consulta (null si el modelo no tiene precio cargado en la función).
--  - No guarda el texto del pedido (datos del cliente): solo su largo. El
--    texto vive 7 días en ia_respuestas_log.
--
-- Seguridad: RLS activado sin políticas y permisos revocados a anon y
-- authenticated: solo se escribe / lee con service_role (Edge Function o
-- SQL Editor del dashboard).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pedido_ia_registro (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  sesion_id        uuid,
  user_id          uuid,
  user_nombre      text,
  user_email       text,
  modelo           text NOT NULL,
  version_prompt   text NOT NULL,
  estado           text NOT NULL,
  desde_cache      boolean NOT NULL DEFAULT false,
  tokens_entrada   integer,
  tokens_salida    integer,
  costo_usd        numeric(10,6),
  n_operaciones    integer,
  n_dudas          integer,
  n_bloqueantes    integer,
  pedido_chars     integer,
  n_fichas         integer,
  cargada_at       timestamptz
);

CREATE INDEX IF NOT EXISTS pedido_ia_registro_created_idx ON public.pedido_ia_registro (created_at DESC);
CREATE INDEX IF NOT EXISTS pedido_ia_registro_sesion_idx ON public.pedido_ia_registro (sesion_id);
CREATE INDEX IF NOT EXISTS pedido_ia_registro_user_idx ON public.pedido_ia_registro (user_id, created_at DESC);

ALTER TABLE public.pedido_ia_registro ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pedido_ia_registro FROM anon, authenticated;

-- Una fila por pedido (sesión): para mirar desde el SQL Editor.
--   select * from pedido_ia_pedidos order by desde desc;
CREATE OR REPLACE VIEW public.pedido_ia_pedidos AS
SELECT
  sesion_id,
  max(user_nombre)                              AS usuario,
  max(user_email)                               AS email,
  min(created_at)                               AS desde,
  count(*)                                      AS interpretaciones,
  count(*) FILTER (WHERE desde_cache)           AS desde_cache,
  coalesce(sum(tokens_entrada), 0)              AS tokens_entrada,
  coalesce(sum(tokens_salida), 0)               AS tokens_salida,
  round(coalesce(sum(costo_usd), 0), 4)         AS costo_usd,
  (max(cargada_at) IS NOT NULL)                 AS cargada,
  max(cargada_at)                               AS cargada_at
FROM public.pedido_ia_registro
WHERE sesion_id IS NOT NULL
GROUP BY sesion_id;

REVOKE ALL ON public.pedido_ia_pedidos FROM anon, authenticated;
