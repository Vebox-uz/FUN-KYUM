-- Device location is intentionally limited to an IP-derived country code.
-- Remove legacy GPS/manual coordinates and never expose them through the API.
ALTER TABLE user_devices ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT '';
ALTER TABLE user_devices DROP COLUMN IF EXISTS approximate_location;
ALTER TABLE user_devices DROP COLUMN IF EXISTS latitude;
ALTER TABLE user_devices DROP COLUMN IF EXISTS longitude;
ALTER TABLE user_devices DROP COLUMN IF EXISTS location_source;
