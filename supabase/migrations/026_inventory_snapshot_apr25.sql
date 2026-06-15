-- ─────────────────────────────────────────────────────────────────────────────
-- 026_inventory_snapshot_apr25.sql
--
-- Physical inventory count taken at 6:55 PM on 2026-04-25.
-- Sets quantity_remaining and qty_balance to match counted stock.
-- qty_in / qty_out are running totals and are intentionally left untouched.
--
-- Counts:
--   Whole Milk:       5 gallons      = 640 fl oz   (128 fl oz/gallon)
--   Oat Milk:        32 cartons      = 1024 fl oz  (32 fl oz/carton)
--   Almond Milk:     16 cartons      = 512 fl oz   (32 fl oz/carton)
--   Vanilla Syrup:    4 bottles      = 3000 g      (750 ml ≈ 750 g/bottle)
--   Banana Puree:     3 bottles      = 2250 g
--   Strawberry Syrup: 4 bottles      = 3000 g
--   Banana Syrup:     2 bottles      = 1500 g
--   Agave:           14 bottles      = 504 fl oz   (36 fl oz/bottle, new)
--
-- Also corrects purchase_unit_size for syrups from 1000 to 750
-- to match actual 750 ml bottle size.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- ── Milk (unit: fl oz) ────────────────────────────────────────────────────────

UPDATE ingredients SET
  quantity_remaining = 640,
  qty_balance        = 640,
  stock_level        = 'high'
WHERE product_name = 'Whole Milk';

UPDATE ingredients SET
  quantity_remaining = 1024,
  qty_balance        = 1024,
  stock_level        = 'high'
WHERE product_name = 'Oat Milk';

UPDATE ingredients SET
  quantity_remaining = 512,
  qty_balance        = 512,
  stock_level        = 'high'
WHERE product_name = 'Almond Milk';

-- ── Syrups (unit: g; 750ml bottle ≈ 750g) ────────────────────────────────────

UPDATE ingredients SET
  quantity_remaining = 3000,
  qty_balance        = 3000,
  stock_level        = 'high',
  purchase_unit_size = 750
WHERE product_name = 'Vanilla Syrup';

UPDATE ingredients SET
  quantity_remaining = 2250,
  qty_balance        = 2250,
  stock_level        = 'high',
  purchase_unit_size = 750
WHERE product_name = 'Banana Puree';

UPDATE ingredients SET
  quantity_remaining = 3000,
  qty_balance        = 3000,
  stock_level        = 'high',
  purchase_unit_size = 750
WHERE product_name = 'Strawberry Syrup';

UPDATE ingredients SET
  quantity_remaining = 1500,
  qty_balance        = 1500,
  stock_level        = 'high',
  purchase_unit_size = 750
WHERE product_name = 'Banana Syrup';

-- ── Agave (new tracked ingredient; ordered from local market, no vendor) ──────

INSERT INTO ingredients (
  product_name, quantity_remaining, stock_level,
  qty_in, qty_out, qty_balance,
  unit, purchase_unit, purchase_unit_size, reorder_threshold
) VALUES (
  'Agave', 504, 'high', 504, 0, 504,
  'fl oz', 'bottle', 36, 72
)
ON CONFLICT (product_name) DO UPDATE SET
  quantity_remaining = 504,
  qty_balance        = 504,
  stock_level        = 'high',
  purchase_unit      = 'bottle',
  purchase_unit_size = 36,
  reorder_threshold  = 72;

COMMIT;
