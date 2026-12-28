// Use the deployment's request origin, not the former Rork forwarding header.
export function siteOriginOf(request: Request): string {
  return new URL(request.url).origin;
}
