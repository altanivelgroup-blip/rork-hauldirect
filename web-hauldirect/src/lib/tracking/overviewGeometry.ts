// Geographic city-center catalog and CONUS projection reused from owned Shipper Center.
// These are planned stop estimates, never driver positions.
export interface CityPoint {
  city: string;
  state: string;
  zip: string;
  lat: number;
  lng: number;
  /** "metro" hubs are good origins for outbound loads; "secondary" cities round out the network. */
  tier: "metro" | "secondary";
}

/**
 * Nationwide corridor catalog. Coordinates are city-center approximations.
 * Curated so every metro has at least 2–3 nearby secondaries within 20–30 mi
 * for realistic backhaul matching.
 */
export const CITIES: CityPoint[] = [
  // ---- Texas triangle / Gulf ----
  { city: "Dallas", state: "TX", zip: "75201", lat: 32.7767, lng: -96.797, tier: "metro" },
  { city: "Fort Worth", state: "TX", zip: "76102", lat: 32.7555, lng: -97.3308, tier: "secondary" },
  { city: "Arlington", state: "TX", zip: "76010", lat: 32.7357, lng: -97.1081, tier: "secondary" },
  { city: "Plano", state: "TX", zip: "75024", lat: 33.0198, lng: -96.6989, tier: "secondary" },
  { city: "Houston", state: "TX", zip: "77002", lat: 29.7604, lng: -95.3698, tier: "metro" },
  { city: "Sugar Land", state: "TX", zip: "77478", lat: 29.5994, lng: -95.6144, tier: "secondary" },
  { city: "Pasadena", state: "TX", zip: "77506", lat: 29.6911, lng: -95.2091, tier: "secondary" },
  { city: "Austin", state: "TX", zip: "78701", lat: 30.2672, lng: -97.7431, tier: "metro" },
  { city: "Round Rock", state: "TX", zip: "78664", lat: 30.5083, lng: -97.6789, tier: "secondary" },
  { city: "San Antonio", state: "TX", zip: "78205", lat: 29.4241, lng: -98.4936, tier: "metro" },
  { city: "New Braunfels", state: "TX", zip: "78130", lat: 29.703, lng: -98.1245, tier: "secondary" },

  // ---- Southeast ----
  { city: "Atlanta", state: "GA", zip: "30303", lat: 33.749, lng: -84.388, tier: "metro" },
  { city: "Marietta", state: "GA", zip: "30060", lat: 33.9526, lng: -84.5499, tier: "secondary" },
  { city: "Decatur", state: "GA", zip: "30030", lat: 33.7748, lng: -84.2963, tier: "secondary" },
  { city: "Sandy Springs", state: "GA", zip: "30328", lat: 33.9304, lng: -84.3733, tier: "secondary" },
  { city: "Miami", state: "FL", zip: "33130", lat: 25.7617, lng: -80.1918, tier: "metro" },
  { city: "Hialeah", state: "FL", zip: "33010", lat: 25.8576, lng: -80.2781, tier: "secondary" },
  { city: "Fort Lauderdale", state: "FL", zip: "33301", lat: 26.1224, lng: -80.1373, tier: "secondary" },
  { city: "Orlando", state: "FL", zip: "32801", lat: 28.5383, lng: -81.3792, tier: "metro" },
  { city: "Kissimmee", state: "FL", zip: "34741", lat: 28.2919, lng: -81.4076, tier: "secondary" },
  { city: "Tampa", state: "FL", zip: "33602", lat: 27.9506, lng: -82.4572, tier: "metro" },
  { city: "St. Petersburg", state: "FL", zip: "33701", lat: 27.7676, lng: -82.6403, tier: "secondary" },
  { city: "Jacksonville", state: "FL", zip: "32202", lat: 30.3322, lng: -81.6557, tier: "metro" },
  { city: "Charlotte", state: "NC", zip: "28202", lat: 35.2271, lng: -80.8431, tier: "metro" },
  { city: "Concord", state: "NC", zip: "28025", lat: 35.4087, lng: -80.5795, tier: "secondary" },
  { city: "Gastonia", state: "NC", zip: "28052", lat: 35.2621, lng: -81.1873, tier: "secondary" },
  { city: "Nashville", state: "TN", zip: "37203", lat: 36.1627, lng: -86.7816, tier: "metro" },
  { city: "Franklin", state: "TN", zip: "37064", lat: 35.9251, lng: -86.8689, tier: "secondary" },
  { city: "Memphis", state: "TN", zip: "38103", lat: 35.1495, lng: -90.049, tier: "metro" },

  // ---- Mid-Atlantic / Northeast ----
  { city: "New York", state: "NY", zip: "10001", lat: 40.7128, lng: -74.006, tier: "metro" },
  { city: "Newark", state: "NJ", zip: "07102", lat: 40.7357, lng: -74.1724, tier: "secondary" },
  { city: "Jersey City", state: "NJ", zip: "07302", lat: 40.7178, lng: -74.0431, tier: "secondary" },
  { city: "Yonkers", state: "NY", zip: "10701", lat: 40.9312, lng: -73.8987, tier: "secondary" },
  { city: "Philadelphia", state: "PA", zip: "19103", lat: 39.9526, lng: -75.1652, tier: "metro" },
  { city: "Camden", state: "NJ", zip: "08102", lat: 39.9259, lng: -75.1196, tier: "secondary" },
  { city: "Boston", state: "MA", zip: "02108", lat: 42.3601, lng: -71.0589, tier: "metro" },
  { city: "Cambridge", state: "MA", zip: "02139", lat: 42.3736, lng: -71.1097, tier: "secondary" },
  { city: "Quincy", state: "MA", zip: "02169", lat: 42.2529, lng: -71.0023, tier: "secondary" },
  { city: "Baltimore", state: "MD", zip: "21201", lat: 39.2904, lng: -76.6122, tier: "metro" },
  { city: "Washington", state: "DC", zip: "20001", lat: 38.9072, lng: -77.0369, tier: "metro" },
  { city: "Arlington", state: "VA", zip: "22201", lat: 38.8816, lng: -77.0911, tier: "secondary" },

  // ---- Midwest ----
  { city: "Chicago", state: "IL", zip: "60601", lat: 41.8781, lng: -87.6298, tier: "metro" },
  { city: "Naperville", state: "IL", zip: "60540", lat: 41.7508, lng: -88.1535, tier: "secondary" },
  { city: "Aurora", state: "IL", zip: "60505", lat: 41.7606, lng: -88.32, tier: "secondary" },
  { city: "Detroit", state: "MI", zip: "48201", lat: 42.3314, lng: -83.0458, tier: "metro" },
  { city: "Warren", state: "MI", zip: "48089", lat: 42.5145, lng: -83.0147, tier: "secondary" },
  { city: "Cleveland", state: "OH", zip: "44113", lat: 41.4993, lng: -81.6944, tier: "metro" },
  { city: "Akron", state: "OH", zip: "44308", lat: 41.0814, lng: -81.519, tier: "secondary" },
  { city: "Columbus", state: "OH", zip: "43215", lat: 39.9612, lng: -82.9988, tier: "metro" },
  { city: "Indianapolis", state: "IN", zip: "46204", lat: 39.7684, lng: -86.1581, tier: "metro" },
  { city: "Carmel", state: "IN", zip: "46032", lat: 39.9784, lng: -86.118, tier: "secondary" },
  { city: "St. Louis", state: "MO", zip: "63101", lat: 38.627, lng: -90.1994, tier: "metro" },
  { city: "Minneapolis", state: "MN", zip: "55401", lat: 44.9778, lng: -93.265, tier: "metro" },
  { city: "St. Paul", state: "MN", zip: "55101", lat: 44.9537, lng: -93.09, tier: "secondary" },
  { city: "Kansas City", state: "MO", zip: "64106", lat: 39.0997, lng: -94.5786, tier: "metro" },
  { city: "Overland Park", state: "KS", zip: "66210", lat: 38.9822, lng: -94.6708, tier: "secondary" },

  // ---- Mountain ----
  { city: "Denver", state: "CO", zip: "80202", lat: 39.7392, lng: -104.9903, tier: "metro" },
  { city: "Aurora", state: "CO", zip: "80012", lat: 39.7294, lng: -104.8319, tier: "secondary" },
  { city: "Boulder", state: "CO", zip: "80302", lat: 40.015, lng: -105.2705, tier: "secondary" },
  { city: "Salt Lake City", state: "UT", zip: "84101", lat: 40.7608, lng: -111.891, tier: "metro" },
  { city: "West Valley City", state: "UT", zip: "84119", lat: 40.6916, lng: -112.0011, tier: "secondary" },
  { city: "Phoenix", state: "AZ", zip: "85003", lat: 33.4484, lng: -112.074, tier: "metro" },
  { city: "Mesa", state: "AZ", zip: "85201", lat: 33.4152, lng: -111.8315, tier: "secondary" },
  { city: "Tempe", state: "AZ", zip: "85281", lat: 33.4255, lng: -111.94, tier: "secondary" },
  { city: "Scottsdale", state: "AZ", zip: "85251", lat: 33.4942, lng: -111.9261, tier: "secondary" },
  { city: "Las Vegas", state: "NV", zip: "89101", lat: 36.1699, lng: -115.1398, tier: "metro" },
  { city: "Henderson", state: "NV", zip: "89015", lat: 36.0395, lng: -114.9817, tier: "secondary" },
  { city: "North Las Vegas", state: "NV", zip: "89030", lat: 36.1989, lng: -115.1175, tier: "secondary" },
  { city: "Boulder City", state: "NV", zip: "89005", lat: 35.9786, lng: -114.8317, tier: "secondary" },
  { city: "Mesquite", state: "NV", zip: "89027", lat: 36.8055, lng: -114.0672, tier: "secondary" },
  { city: "Pahrump", state: "NV", zip: "89048", lat: 36.2083, lng: -115.9839, tier: "secondary" },
  { city: "Laughlin", state: "NV", zip: "89029", lat: 35.1678, lng: -114.573, tier: "secondary" },
  // ---- Northern Nevada (Reno metro + statewide logistics hubs) ----
  { city: "Reno", state: "NV", zip: "89501", lat: 39.5296, lng: -119.8138, tier: "metro" },
  { city: "Sparks", state: "NV", zip: "89431", lat: 39.5349, lng: -119.7527, tier: "secondary" },
  { city: "Carson City", state: "NV", zip: "89701", lat: 39.1638, lng: -119.7674, tier: "secondary" },
  { city: "Fernley", state: "NV", zip: "89408", lat: 39.608, lng: -119.2518, tier: "secondary" },
  { city: "Fallon", state: "NV", zip: "89406", lat: 39.4735, lng: -118.7774, tier: "secondary" },
  { city: "Elko", state: "NV", zip: "89801", lat: 40.8324, lng: -115.7631, tier: "secondary" },
  { city: "Winnemucca", state: "NV", zip: "89445", lat: 40.973, lng: -117.7357, tier: "secondary" },
  { city: "Ely", state: "NV", zip: "89301", lat: 39.2474, lng: -114.8888, tier: "secondary" },

  // ---- West Coast / Pacific ----
  { city: "Los Angeles", state: "CA", zip: "90012", lat: 34.0522, lng: -118.2437, tier: "metro" },
  { city: "Long Beach", state: "CA", zip: "90802", lat: 33.7701, lng: -118.1937, tier: "secondary" },
  { city: "Anaheim", state: "CA", zip: "92805", lat: 33.8366, lng: -117.9143, tier: "secondary" },
  { city: "Glendale", state: "CA", zip: "91205", lat: 34.1425, lng: -118.2551, tier: "secondary" },
  { city: "San Diego", state: "CA", zip: "92101", lat: 32.7157, lng: -117.1611, tier: "metro" },
  { city: "Chula Vista", state: "CA", zip: "91910", lat: 32.6401, lng: -117.0842, tier: "secondary" },
  { city: "San Francisco", state: "CA", zip: "94102", lat: 37.7749, lng: -122.4194, tier: "metro" },
  { city: "Oakland", state: "CA", zip: "94607", lat: 37.8044, lng: -122.2712, tier: "secondary" },
  { city: "San Jose", state: "CA", zip: "95113", lat: 37.3382, lng: -121.8863, tier: "metro" },
  { city: "Sacramento", state: "CA", zip: "95814", lat: 38.5816, lng: -121.4944, tier: "metro" },
  { city: "Seattle", state: "WA", zip: "98101", lat: 47.6062, lng: -122.3321, tier: "metro" },
  { city: "Bellevue", state: "WA", zip: "98004", lat: 47.6101, lng: -122.2015, tier: "secondary" },
  { city: "Tacoma", state: "WA", zip: "98402", lat: 47.2529, lng: -122.4443, tier: "secondary" },
  { city: "Portland", state: "OR", zip: "97201", lat: 45.5152, lng: -122.6784, tier: "metro" },
  { city: "Gresham", state: "OR", zip: "97030", lat: 45.4978, lng: -122.4302, tier: "secondary" },
];


export const MAP_BOUNDS = {
  lonW: -125,
  lonE: -66,
  latN: 50,
  latS: 24,
} as const;

/** Map lat/lng to 0..1 coordinates for the existing MapCanvas (CONUS bbox). */
export function latLngToMapXY(
  lat: number,
  lng: number
): { mapX: number; mapY: number } {
  const { lonW, lonE, latN, latS } = MAP_BOUNDS;
  const mapX = Math.max(0, Math.min(1, (lng - lonW) / (lonE - lonW)));
  const mapY = Math.max(0, Math.min(1, (latN - lat) / (latN - latS)));
  return { mapX, mapY };
}

/**
 * Project a geographic point into SVG-space coordinates for a given viewBox.
 * Single source of truth for every map surface — route lines, vehicle
 * markers, corridor overlays, backhaul arcs, future congestion heatmaps.
 * Result is clamped inside the viewBox to prevent overshoot/ocean drift.
 */
export function projectGeoToMap(
  lat: number,
  lng: number,
  width: number = 1000,
  height: number = 600
): { x: number; y: number } {
  const { mapX, mapY } = latLngToMapXY(lat, lng);
  return { x: mapX * width, y: mapY * height };
}


import type { PlannedStop } from "./stadiaLiveRoad";
import type { RouteCoordinate } from "./stadiaPreviewRoute";
/** Never substitute a different city, an entire state, or a demo coordinate. */
export function plannedStopPoint(stop: PlannedStop): {point:RouteCoordinate;estimate:boolean}|undefined {
  if(stop.coordinate)return {point:stop.coordinate,estimate:false};
  const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
  const match=CITIES.find(c=>norm(c.city)===norm(stop.city)&&c.state.toUpperCase()===stop.state.trim().toUpperCase());
  return match?{point:[match.lat,match.lng],estimate:true}:undefined;
}
/** CONUS projection matches the original Shipper Center state geometry. Outside-CONUS points are not clamped to a misleading place. */
export function overviewPoint([lat,lng]:RouteCoordinate) {
  if(lat<MAP_BOUNDS.latS||lat>MAP_BOUNDS.latN||lng<MAP_BOUNDS.lonW||lng>MAP_BOUNDS.lonE)return undefined;
  return projectGeoToMap(lat,lng);
}
/** A provider's 401/403/429 raster may still be a decodable image. Check the HTTP response, not image.onload. */
export function usableTileResponse(response:Pick<Response,"ok"|"headers">) {
  return response.ok && (response.headers.get("content-type")??"").startsWith("image/");
}
