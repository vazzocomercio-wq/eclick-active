-- 113 — Produtos que cada atendimento pode oferecer (loja principal × secundárias)
--
-- store_id NULL = loja principal: tudo que já aparecia em v_saas_products,
-- menos o que só existe em loja secundária (está em store_products e não está
-- na vitrine principal). store_id preenchido = vitrine daquela loja, com o
-- preço dela. Só o atendimento usa esta view; marketing e anúncios seguem em
-- v_saas_products.
--
-- Depende de public.store_products (migration 20260794 do e-Click). Idempotente.

CREATE OR REPLACE VIEW active.v_atendimento_products AS
SELECT v.id, v.organization_id, v.ml_listing_id, v.title, v.sku, v.price, v.cost,
       v.stock_quantity, v.category, v.thumbnail_url, v.status, v.marketplace,
       v.margin_percent, v.metadata, v.created_at, v.updated_at, v.photos, v.description,
       NULL::uuid AS store_id
FROM active.v_saas_products v
WHERE NOT EXISTS (
  SELECT 1
  FROM public.store_products sp
  JOIN public.products p ON p.id = sp.product_id
  WHERE sp.product_id = v.id AND p.storefront_visible IS NOT TRUE
)
UNION ALL
SELECT v.id, v.organization_id, v.ml_listing_id, v.title, v.sku,
       COALESCE(sp.price, v.price) AS price, v.cost,
       v.stock_quantity, v.category, v.thumbnail_url, v.status, v.marketplace,
       v.margin_percent, v.metadata, v.created_at, v.updated_at, v.photos, v.description,
       sp.store_id
FROM active.v_saas_products v
JOIN public.store_products sp
  ON sp.product_id = v.id AND sp.organization_id = v.organization_id
WHERE sp.visible;

-- A view tem custo de TODAS as orgs: só o servidor lê.
REVOKE ALL ON active.v_atendimento_products FROM PUBLIC, anon, authenticated;
GRANT SELECT ON active.v_atendimento_products TO service_role;
