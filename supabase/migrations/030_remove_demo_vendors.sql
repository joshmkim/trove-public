-- 030_remove_demo_vendors.sql
--
-- Removes Sysco and US Foods, which were added in 028 as fake pricing-comparison
-- vendors. Suggested orders should only include the three real vendors:
-- Shoreline, Mission Total Supply, and Webstaurant.
--
-- vendor_products rows are removed via ON DELETE CASCADE on the FK.

DELETE FROM vendors WHERE name IN ('Sysco', 'US Foods');
