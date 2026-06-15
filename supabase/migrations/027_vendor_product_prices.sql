-- 027_vendor_product_prices.sql
-- Set price_per_unit for Harucake's real vendors (Shoreline, Mission Total Supply, Webstaurant).

UPDATE vendor_products vp
SET price_per_unit = CASE i.product_name
  WHEN 'Whole Milk'          THEN 4.80
  WHEN 'Oat Milk'            THEN 6.20
  WHEN 'Almond Milk'         THEN 5.80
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
WHERE vp.item_id = i.id
  AND (vp.price_per_unit IS NULL OR vp.price_per_unit = 0);
