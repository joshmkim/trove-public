-- Wipe all order history and agent sessions for a clean slate.
-- order_items and agent_sessions cascade-delete with orders via FK.
TRUNCATE TABLE agent_sessions, order_items, orders RESTART IDENTITY CASCADE;
