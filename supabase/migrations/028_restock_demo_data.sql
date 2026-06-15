-- ─────────────────────────────────────────────────────────────────────────────
-- 028_restock_demo_data.sql
--
-- Two problems this fixes:
--   1. vendor_products.price_per_unit is 0 on all rows (migration 027 only
--      updated NULL/0 rows but they were inserted as NULL from 025, then 027's
--      condition matched but may not have run after 025 on some envs).
--      Solution: unconditional UPDATE so prices are always correct.
--
--   2. Pricing Comparison widget shows nothing useful because each ingredient
--      is only stocked by one vendor (Shoreline for milk, Mission for syrups).
--      Solution: add Sysco (cheaper) and US Foods (premium) as competing
--      vendors for the top ingredients so the comparison has 2–3 rows.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- ── 1. Force-set correct prices for all existing vendor_products ──────────────

UPDATE vendor_products vp
SET price_per_unit = CASE i.product_name
  WHEN 'Whole Milk'          THEN  4.80
  WHEN 'Oat Milk'            THEN  6.20
  WHEN 'Almond Milk'         THEN  5.80
  WHEN 'Vanilla Syrup'       THEN 11.00
  WHEN 'Banana Syrup'        THEN 14.50
  WHEN 'Strawberry Syrup'    THEN 13.00
  WHEN 'Banana Puree'        THEN 12.00
  WHEN 'Banana Cream'        THEN 14.50
  WHEN 'Yuzu Ade Syrup'      THEN 16.00
  WHEN 'Lemon Concentrate'   THEN  9.50
  WHEN 'Cane Sugar Syrup'    THEN 10.00
  WHEN 'Guava Syrup Puree'   THEN 15.00
  WHEN 'Hojicha Powder'      THEN 24.50
  ELSE vp.price_per_unit
END
FROM ingredients i
WHERE vp.item_id = i.id;

-- ── 2. Give Shoreline a near-term order deadline (shows urgency badge) ────────

UPDATE vendor_products vp
SET next_order_date = (CURRENT_DATE + INTERVAL '2 days')::date
FROM vendors v
WHERE vp.vendor_id = v.id
  AND v.name = 'Shoreline';

-- ── 3. Add competing vendors for pricing comparison ───────────────────────────
--
-- Sysco  — large distributor, competitive on milk, slightly cheaper on syrups
-- US Foods — premium distributor, higher prices but faster lead time

DO $$
DECLARE
  v_sysco_id   UUID;
  v_usfoods_id UUID;
  v_ing_id     UUID;
BEGIN

  -- ── Sysco ─────────────────────────────────────────────────────────────────
  SELECT id INTO v_sysco_id FROM vendors WHERE name = 'Sysco';
  IF v_sysco_id IS NULL THEN
    INSERT INTO vendors (
      name, vendor_status, contact_method, contact_value,
      reliability_score, lead_time_days, response_time_hours, advance_order_days
    ) VALUES (
      'Sysco', 'not_onboarded', 'website', 'https://sysco.com',
      85, 3, 48, 3
    ) RETURNING id INTO v_sysco_id;
  END IF;

  -- Milk (cheaper than Shoreline → best price)
  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Whole Milk';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_sysco_id, v_ing_id, 4.45, 'carton', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Oat Milk';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_sysco_id, v_ing_id, 5.75, 'carton', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Almond Milk';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_sysco_id, v_ing_id, 5.40, 'carton', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  -- Syrups (slightly cheaper than Mission Total Supply)
  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Vanilla Syrup';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_sysco_id, v_ing_id, 10.20, 'bottle', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Banana Syrup';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_sysco_id, v_ing_id, 13.80, 'bottle', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Strawberry Syrup';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_sysco_id, v_ing_id, 12.40, 'bottle', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  -- ── US Foods ──────────────────────────────────────────────────────────────
  SELECT id INTO v_usfoods_id FROM vendors WHERE name = 'US Foods';
  IF v_usfoods_id IS NULL THEN
    INSERT INTO vendors (
      name, vendor_status, contact_method, contact_value,
      reliability_score, lead_time_days, response_time_hours, advance_order_days
    ) VALUES (
      'US Foods', 'not_onboarded', 'website', 'https://usfoods.com',
      90, 2, 24, 2
    ) RETURNING id INTO v_usfoods_id;
  END IF;

  -- Milk (premium pricing — more expensive than Shoreline)
  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Almond Milk';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_usfoods_id, v_ing_id, 6.10, 'carton', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Oat Milk';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_usfoods_id, v_ing_id, 6.80, 'carton', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Vanilla Syrup';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_usfoods_id, v_ing_id, 11.90, 'bottle', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_ing_id FROM ingredients WHERE product_name = 'Banana Syrup';
  IF v_ing_id IS NOT NULL THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, is_primary)
    VALUES (v_usfoods_id, v_ing_id, 15.20, 'bottle', 'weekly', false)
    ON CONFLICT DO NOTHING;
  END IF;

END$$;

COMMIT;
