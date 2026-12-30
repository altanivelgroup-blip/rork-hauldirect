/** Stadia preview route decoding and SVG interpolation. No secrets or Firebase. */
export type RouteCoordinate = [number, number]; // latitude, longitude
export type RoutePoint = { x: number; y: number };

export function decodePolyline6(encoded: string): RouteCoordinate[] {
  if (!encoded || encoded.length > 1_500_000) throw new Error("Invalid route shape");
  let index = 0, lat = 0, lng = 0;
  const points: RouteCoordinate[] = [];
  const read = () => {
    let result = 0, shift = 0;
    while (index < encoded.length && shift <= 30) {
      const code = encoded.charCodeAt(index++) - 63;
      if (code < 0 || code > 63) throw new Error("Invalid route shape");
      result += (code & 31) * 2 ** shift;
      if (code < 32) return result % 2 ? -(Math.floor(result / 2) + 1) : Math.floor(result / 2);
      shift += 5;
    }
    throw new Error("Truncated route shape");
  };
  while (index < encoded.length) {
    lat += read();
    lng += read();
    const point: RouteCoordinate = [lat / 1e6, lng / 1e6];
    if (Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180) throw new Error("Invalid route coordinate");
    points.push(point);
  }
  if (points.length < 2) throw new Error("Route has insufficient geometry");
  return points;
}

export function readStadiaRoute(result: unknown): RouteCoordinate[] {
  const trip = (result as { trip?: { status?: number; legs?: { shape?: string }[] } } | null)?.trip;
  if (!trip || (trip.status !== undefined && trip.status !== 0) || !Array.isArray(trip.legs) || !trip.legs.length) {
    throw new Error("No route returned");
  }
  return trip.legs.flatMap((leg, index) => {
    if (typeof leg.shape !== "string") throw new Error("Missing route geometry");
    const points = decodePolyline6(leg.shape);
    return index ? points.slice(1) : points;
  });
}

export function projectRoute(points: readonly RoutePoint[]) {
  const vertices: RoutePoint[] = [];
  const cumulative: number[] = [];
  let length = 0;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error("Invalid map projection");
    const previous = vertices[vertices.length - 1];
    if (previous) {
      const delta = Math.hypot(p.x - previous.x, p.y - previous.y);
      if (!delta) continue;
      length += delta;
    }
    vertices.push(p);
    cumulative.push(length);
  }
  const path = vertices.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  return { vertices, cumulative, length, path };
}

/** One request per preview session per test corridor, including failed requests.
 * A page reload is an intentional retry. Only approved shipment-stop coordinates go to Stadia for live routing.
 */
const routeRequests = new Map<string, Promise<RouteCoordinate[]>>();
export function requestStadiaPreviewRoute(origin: RouteCoordinate, destination: RouteCoordinate): Promise<RouteCoordinate[]> {
  const id = JSON.stringify([origin, destination]);
  const previous = routeRequests.get(id);
  if (previous) return previous;
  const request = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch("https://api.stadiamaps.com/route/v1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        referrerPolicy: "strict-origin-when-cross-origin",
        credentials: "omit",
        signal: controller.signal,
        body: JSON.stringify({
          locations: [origin, destination].map(([lat, lon]) => ({ lat, lon, type: "break" })),
          costing: "truck",
          units: "miles",
          shape_format: "polyline6",
        }),
      });
      if (!response.ok) throw new Error(`Stadia routing HTTP ${response.status}`);
      return readStadiaRoute(await response.json());
    } finally {
      clearTimeout(timer);
    }
  })();
  routeRequests.set(id, request);
  return request;
}

