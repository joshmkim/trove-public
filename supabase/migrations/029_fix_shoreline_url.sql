-- Fix Shoreline vendor URL (was shorelinefoods.com, correct is shorelinesupplyco.com)
UPDATE vendors
SET contact_value = 'https://shorelinesupplyco.com'
WHERE name = 'Shoreline'
  AND contact_method = 'website';
