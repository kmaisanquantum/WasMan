export const WASMAN = {
  category: "Unified Security & Surveillance Platform",
  tagline: "Connecting Security. Intelligence. Operations.",
  headline: "One Platform. One Dashboard. Complete Security Visibility.",
  summary:
    "A unified platform that brings tracking, video, sensors and incident response for land, maritime and aerial security into one dashboard.",
  introduction:
    "WasMan brings together GPS tracking, CCTV, marine surveillance and more into one centralised security management platform.",
  market:
    "For security companies in Papua New Guinea, WasMan helps modernise operations with technology integration and smarter management.",
  benefits: ["Smarter Security Operations", "Greater Operational Control", "Enhanced Public Safety"],
  supportEmail: "wokman@dspng.tech",
  website: "https://dspng.tech",
  brochureUrl: "https://dspng.tech/connected-solutions/wasman",
} as const;

export type CapabilityStatus = "foundation" | "planned";

export type CoreCapability = {
  key: string;
  name: string;
  description: string;
  status: CapabilityStatus;
  statusLabel: string;
};

export const CORE_CAPABILITIES: CoreCapability[] = [
  {
    key: "fleet-tracking",
    name: "GPS Vehicle & Fleet Tracking",
    description: "Live vehicle location, journey history and geofence alerts for every tracked unit in the fleet.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "maritime-tracking",
    name: "Boat, Vessel & Maritime Tracking",
    description: "Track vessel position, movement and sea activity across coastal and open-water operations.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "coastal-surveillance",
    name: "Coastal & Sea Surveillance",
    description: "Monitor coastlines, harbours and approaches with integrated sensors, video and vessel awareness.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "cctv",
    name: "CCTV & IP Camera Integration",
    description: "Bring existing and new CCTV and IP cameras into one view with centralised control and playback.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "remote-video",
    name: "Webcams & Remote Video Monitoring",
    description: "Add low-cost webcams and remote video feeds for sites, gates and facilities that need live visibility.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "sensors",
    name: "Smart Sensors, Alarms & Access Control",
    description: "Connect intrusion sensors, alarms and access control so security events arrive in the same place.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "drones",
    name: "Drone Surveillance & Aerial Monitoring",
    description: "Integrate drone and aerial feeds for rapid inspection, patrol support and wide-area awareness.",
    status: "planned",
    statusLabel: "Planned",
  },
  {
    key: "alerts",
    name: "Real-Time Alerts & Notifications",
    description: "Route priority alerts to the right operators, supervisors and response teams as events unfold.",
    status: "foundation",
    statusLabel: "Foundation",
  },
  {
    key: "incidents",
    name: "Incident Reporting & Response Management",
    description: "Log incidents, assign response, track actions and keep a complete operational record.",
    status: "foundation",
    statusLabel: "Foundation",
  },
  {
    key: "dashboard",
    name: "Centralised Security Monitoring Dashboard",
    description: "Operate land, maritime and aerial security from a single command dashboard with shared situational awareness.",
    status: "foundation",
    statusLabel: "Foundation",
  },
];

export type ConnectivityOption = {
  key: string;
  name: string;
  category: string;
  description: string;
  statusLabel: string;
};

export const CONNECTIVITY_OPTIONS: ConnectivityOption[] = [
  {
    key: "traccar",
    name: "GPS & GNSS Tracking",
    category: "Tracking",
    description: "Location, movement and geofence data from vehicles and field assets.",
    statusLabel: "Planned",
  },
  {
    key: "maritime-tracking",
    name: "Vessel Tracking & AIS Integration",
    category: "Maritime",
    description: "Maritime position and movement data for boats and coastal operations.",
    statusLabel: "Planned",
  },
  {
    key: "coastal-surveillance",
    name: "Coastal & Sea Surveillance",
    category: "Maritime",
    description: "Integrated sensors, video and vessel awareness for coastlines, harbours and approaches.",
    statusLabel: "Planned",
  },
  {
    key: "frigate",
    name: "CCTV & IP Camera Integration",
    category: "Video",
    description: "ONVIF, RTSP and vendor integrations that bring camera feeds into one view.",
    statusLabel: "Planned",
  },
  {
    key: "remote-video",
    name: "Webcam & Remote Video Streaming",
    category: "Video",
    description: "Low-cost live video for gates, yards, facilities and remote sites.",
    statusLabel: "Planned",
  },
  {
    key: "sensors-alarms",
    name: "Sensor, Alarm & Access Control Integration",
    category: "Sensors",
    description: "Intrusion, environmental and access events consolidated in the platform.",
    statusLabel: "Planned",
  },
  {
    key: "drones",
    name: "Drone Telemetry & Video Integration",
    category: "Aerial",
    description: "Aerial feeds and flight data incorporated into surveillance operations.",
    statusLabel: "Planned",
  },
  {
    key: "geofencing",
    name: "Geofencing & Rules Engine",
    category: "Automation",
    description: "Automated alerts based on zones, schedules and movement conditions.",
    statusLabel: "Planned",
  },
  {
    key: "alerting",
    name: "Real-Time Alerting & Notifications",
    category: "Operations",
    description: "Priority routing to operators, supervisors and response teams.",
    statusLabel: "Planned",
  },
  {
    key: "incident-management",
    name: "Incident Management & Reporting",
    category: "Operations",
    description: "Structured incident records, actions and operational reporting.",
    statusLabel: "Planned",
  },
  {
    key: "central-dashboard",
    name: "Centralised Dashboard & Role-Based Access",
    category: "Operations",
    description: "One operational view with access scoped to each role and client.",
    statusLabel: "Planned",
  },
  {
    key: "guard-patrol",
    name: "Guard & Patrol Management",
    category: "Operations",
    description: "Guard tours, check-ins and patrol incidents recorded against protected sites.",
    statusLabel: "Planned",
  },
  {
    key: "external-api",
    name: "External APIs & Webhooks",
    category: "Developer",
    description: "Webhooks and a public API for customer and partner systems.",
    statusLabel: "Planned",
  },
];

// Manufacturer providers shown under the INTEGRATIONS navigation group. Only Hikvision is
// implemented; the rest are explicit placeholders and must never be presented as connected.
export const MANUFACTURER_PROVIDERS = [
  {
    key: "hikvision",
    name: "Hikvision",
    description:
      "Connect Hikvision IP cameras, NVRs, DVRs and supported access control through ISAPI and ONVIF, with device health, events and authenticated live streaming.",
    docsUrl: "/docs/integrations#hikvision",
    implemented: true,
    capabilities: { isapi: true, onvif: true, openapi: "requires-partner-credentials", sdk: "not-integrated", events: true, ptz: "isapi" },
  },
  {
    key: "genetec",
    name: "Genetec",
    description: "Genetec Security Center and Synergis integration. Planned; no connector is implemented.",
    docsUrl: "/docs/integrations#genetec",
    implemented: false,
  },
  {
    key: "milestone",
    name: "Milestone",
    description: "Milestone XProtect integration. Planned; no connector is implemented.",
    docsUrl: "/docs/integrations#milestone",
    implemented: false,
  },
  {
    key: "axis",
    name: "Axis",
    description: "Axis camera and access control integration. Planned; no connector is implemented.",
    docsUrl: "/docs/integrations#axis",
    implemented: false,
  },
  {
    key: "other-integrations",
    name: "Other integrations",
    description: "Other manufacturers and systems. Planned; vendor support is assessed per deployment.",
    docsUrl: "/docs/integrations",
    implemented: false,
  },
] as const;

export const INDUSTRIES = [
  "Private security companies",
  "Corporate security departments",
  "Mining and resource companies",
  "Maritime and port operators",
  "Infrastructure and facility operators",
  "Government security operations",
] as const;

export const PROBLEMS = [
  {
    title: "Fragmented security systems",
    description: "Cameras, trackers, alarms and access control usually live in separate vendor portals with no shared operational picture.",
  },
  {
    title: "Blind spots across land, sea and air",
    description: "Operations that span vehicles, vessels and sites rarely have one view that covers every security domain.",
  },
  {
    title: "Slow incident response",
    description: "Alerts that arrive late or in the wrong system delay the decision and the response.",
  },
  {
    title: "Incomplete incident records",
    description: "Disconnected logs make reporting, investigations and client updates slow and inconsistent.",
  },
] as const;

export const DELIVERY_STEPS = [
  {
    title: "Assess the operation",
    description: "Review sites, fleets, vessels, camera estates and response processes with your team.",
  },
  {
    title: "Integrate the technologies",
    description: "Connect trackers, cameras, sensors, alarms and access control into one environment.",
  },
  {
    title: "Configure monitoring and alerts",
    description: "Set up dashboards, alert rules, escalation paths and user access around your operation.",
  },
  {
    title: "Operate and improve",
    description: "Daily monitoring, incident review and refinement keep the platform aligned to operational needs.",
  },
] as const;

export const OUTCOMES = [
  {
    title: "Centralised monitoring",
    description: "Multiple security technologies are managed from one platform instead of separate vendor systems.",
  },
  {
    title: "Improved operational visibility",
    description: "A shared picture of assets, sites and activity across land, sea and air.",
  },
  {
    title: "Real-time alerts and incident awareness",
    description: "Operators see priority events as they happen and can act sooner.",
  },
  {
    title: "Integrated fleet, maritime and video monitoring",
    description: "Vehicles, vessels and camera feeds are viewed together rather than in isolation.",
  },
  {
    title: "Better coordination of personnel",
    description: "Response teams, supervisors and control room staff work from the same information.",
  },
  {
    title: "Centralised incident records",
    description: "A single history of incidents, actions and reports supports investigations and client reporting.",
  },
  {
    title: "Scalable architecture",
    description: "The platform grows from one site or fleet to a national security operation.",
  },
] as const;
