-- Align the integration catalogue with the WasMan capability and connectivity model.
INSERT INTO "Integration" ("id", "key", "name", "category", "description", "docsUrl", "available")
VALUES
  (gen_random_uuid()::text, 'traccar', 'GPS & GNSS Tracking', 'Tracking', 'Location, movement and geofence data from vehicles and field assets. Scoped per deployment.', '/docs/integrations#traccar', false),
  (gen_random_uuid()::text, 'maritime-tracking', 'Vessel Tracking & AIS Integration', 'Maritime', 'Maritime position and movement data for boats and coastal operations. Scoped per deployment.', '/docs/integrations#maritime-tracking', false),
  (gen_random_uuid()::text, 'coastal-surveillance', 'Coastal & Sea Surveillance', 'Maritime', 'Integrated sensors, video and vessel awareness for coastlines, harbours and approaches. Scoped per deployment.', '/docs/integrations#coastal-surveillance', false),
  (gen_random_uuid()::text, 'frigate', 'CCTV & IP Camera Integration', 'Video', 'ONVIF, RTSP and vendor integrations that bring camera feeds into one view. Scoped per deployment.', '/docs/integrations#frigate', false),
  (gen_random_uuid()::text, 'remote-video', 'Webcam & Remote Video Streaming', 'Video', 'Low-cost live video for gates, yards, facilities and remote sites. Scoped per deployment.', '/docs/integrations#remote-video', false),
  (gen_random_uuid()::text, 'sensors-alarms', 'Sensor, Alarm & Access Control Integration', 'Sensors', 'Intrusion, environmental and access events consolidated in the platform. Scoped per deployment.', '/docs/integrations#sensors-alarms', false),
  (gen_random_uuid()::text, 'drones', 'Drone Telemetry & Video Integration', 'Aerial', 'Aerial feeds and flight data incorporated into surveillance operations. Scoped per deployment.', '/docs/integrations#drones', false),
  (gen_random_uuid()::text, 'geofencing', 'Geofencing & Rules Engine', 'Automation', 'Automated alerts based on zones, schedules and movement conditions. Scoped per deployment.', '/docs/integrations#geofencing', false),
  (gen_random_uuid()::text, 'alerting', 'Real-Time Alerting & Notifications', 'Operations', 'Priority routing to operators, supervisors and response teams. Scoped per deployment.', '/docs/integrations#alerting', false),
  (gen_random_uuid()::text, 'incident-management', 'Incident Management & Reporting', 'Operations', 'Structured incident records, actions and operational reporting. Scoped per deployment.', '/docs/integrations#incident-management', false),
  (gen_random_uuid()::text, 'central-dashboard', 'Centralised Dashboard & Role-Based Access', 'Operations', 'One operational view with access scoped to each role and client. Scoped per deployment.', '/docs/integrations#central-dashboard', false),
  (gen_random_uuid()::text, 'guard-patrol', 'Guard & Patrol Management', 'Operations', 'Guard tours, check-ins and patrol incidents recorded against protected sites. Scoped per deployment.', '/docs/integrations#guard-patrol', false),
  (gen_random_uuid()::text, 'external-api', 'External APIs & Webhooks', 'Developer', 'Webhooks and a public API for customer and partner systems. Scoped per deployment.', '/docs/integrations#external-api', false)
ON CONFLICT ("key") DO UPDATE SET
  "name" = EXCLUDED."name",
  "category" = EXCLUDED."category",
  "description" = EXCLUDED."description",
  "docsUrl" = EXCLUDED."docsUrl",
  "available" = false;
