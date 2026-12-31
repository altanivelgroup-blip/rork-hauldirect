import { createFileRoute } from "@tanstack/react-router";
import { handleTenantPilot } from "@/server/tenant-pilot-api";

// Sandbox pilot only. No link from or replacement of legacy transport dashboards.
export const Route=createFileRoute("/api/tenant/pilot")({server:{handlers:{
  GET:({request})=>handleTenantPilot(request),
  POST:({request})=>handleTenantPilot(request),
}}});
