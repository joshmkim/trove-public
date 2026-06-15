-- ─────────────────────────────────────────────────────────────────────────────
-- 017_whole_milk_carton_unit.sql
-- Rename Whole Milk purchase_unit from 'gallon' to 'carton'.
-- purchase_unit_size stays at 128 fl oz (1 gallon = 1 carton for whole milk).
-- All milk types now use 'carton' as their purchase unit for consistency.
-- ─────────────────────────────────────────────────────────────────────────────

UPDATE items
SET purchase_unit = 'carton'
WHERE product_name = 'Whole Milk';
