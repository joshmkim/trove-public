-- ─────────────────────────────────────────────────────────────────────────────
-- 025_real_vendors.sql
--
-- Replaces dummy seed vendors with Harucake's actual vendors and links each
-- vendor to the ingredients they supply.
--
-- Vendor ordering methods (from menu doc):
--   Shoreline            — All Milk          — website
--   Mission Total Supply — All Syrups        — text message (phone)
--   Webstaurant          — Hojicha Powder    — website
--
-- Skipped vendors (no system ordering needed):
--   Matcha Powder   — private vendor, skip for now
--   Espresso Beans  — already automated
--   Sparkling/Tonic/Agave — local market, weekly physical purchase
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- ── 1. Remove dummy seed vendors (and their vendor_products via CASCADE) ──────

DELETE FROM vendors
WHERE id::text LIKE 'b1111111-%' OR id::text LIKE 'd5f3b6aa-%';

-- ── 2. Insert real vendors + link ingredients ─────────────────────────────────

DO $$
DECLARE
  v_shoreline_id   UUID;
  v_mission_id     UUID;
  v_webstaurant_id UUID;
  v_ingredient_id  UUID;
BEGIN

  -- ── Shoreline ───────────────────────────────────────────────────────────────
  SELECT id INTO v_shoreline_id FROM vendors WHERE name = 'Shoreline';
  IF v_shoreline_id IS NULL THEN
    INSERT INTO vendors (name, vendor_status, contact_method, contact_value,
      reliability_score, lead_time_days, response_time_hours, advance_order_days)
    VALUES ('Shoreline', 'my_vendor', 'website', 'https://shorelinefoods.com',
      100, 2, 24, 2)
    RETURNING id INTO v_shoreline_id;
  END IF;

  FOR v_ingredient_id IN
    SELECT id FROM ingredients WHERE product_name IN ('Whole Milk', 'Oat Milk', 'Almond Milk')
  LOOP
    IF NOT EXISTS (SELECT 1 FROM vendor_products WHERE vendor_id = v_shoreline_id AND item_id = v_ingredient_id) THEN
      INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, cadence_days, next_order_date, is_primary)
      VALUES (v_shoreline_id, v_ingredient_id, NULL, 'carton', 'weekly', NULL, NULL, true);
    END IF;
  END LOOP;

  -- ── Mission Total Supply ────────────────────────────────────────────────────
  SELECT id INTO v_mission_id FROM vendors WHERE name = 'Mission Total Supply';
  IF v_mission_id IS NULL THEN
    INSERT INTO vendors (name, vendor_status, contact_method, contact_value,
      reliability_score, lead_time_days, response_time_hours, advance_order_days)
    VALUES ('Mission Total Supply', 'my_vendor', 'phone', '',
      100, 1, 4, 1)
    RETURNING id INTO v_mission_id;
  END IF;

  FOR v_ingredient_id IN
    SELECT id FROM ingredients WHERE product_name IN (
      'Vanilla Syrup', 'Banana Syrup', 'Strawberry Syrup',
      'Banana Puree', 'Banana Cream', 'Yuzu Ade Syrup',
      'Lemon Concentrate', 'Cane Sugar Syrup', 'Guava Syrup Puree'
    )
  LOOP
    IF NOT EXISTS (SELECT 1 FROM vendor_products WHERE vendor_id = v_mission_id AND item_id = v_ingredient_id) THEN
      INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, cadence_days, next_order_date, is_primary)
      VALUES (v_mission_id, v_ingredient_id, NULL, 'bottle', 'weekly', NULL, NULL, true);
    END IF;
  END LOOP;

  -- ── Webstaurant ─────────────────────────────────────────────────────────────
  SELECT id INTO v_webstaurant_id FROM vendors WHERE name = 'Webstaurant';
  IF v_webstaurant_id IS NULL THEN
    INSERT INTO vendors (name, vendor_status, contact_method, contact_value,
      reliability_score, lead_time_days, response_time_hours, advance_order_days)
    VALUES ('Webstaurant', 'my_vendor', 'website', 'https://webstaurantstore.com',
      100, 3, 48, 3)
    RETURNING id INTO v_webstaurant_id;
  END IF;

  SELECT id INTO v_ingredient_id FROM ingredients WHERE product_name = 'Hojicha Powder';
  IF v_ingredient_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM vendor_products WHERE vendor_id = v_webstaurant_id AND item_id = v_ingredient_id
  ) THEN
    INSERT INTO vendor_products (vendor_id, item_id, price_per_unit, unit, order_cadence, cadence_days, next_order_date, is_primary)
    VALUES (v_webstaurant_id, v_ingredient_id, NULL, 'bag', 'custom_days', 30, NULL, true);
  END IF;

END$$;

COMMIT;
