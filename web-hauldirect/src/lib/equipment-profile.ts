// Equipment attributes are additive to existing fleetUnits records. No separate inventory.
export const EQUIPMENT_DETAIL_FIELDS = [
  "make","model","year","truckType","rearWheelSetup","fuelType","mpgEmpty","mpgLoaded","mpgTowing",
  "tankGallons","odometer","vin","plate","registrationState","registrationType","registrationExpiration",
  "inspectionExpiration","trailerType","carCapacity","notes",
] as const;
export type EquipmentDetailKey = typeof EQUIPMENT_DETAIL_FIELDS[number];
export type EquipmentDetails = Partial<Record<EquipmentDetailKey,string>>;
export function equipmentDetails(body: Record<string,unknown>, kind: "truck"|"trailer"): EquipmentDetails {
  const result: EquipmentDetails = {};
  const truckOnly = ["truckType","rearWheelSetup","fuelType","mpgEmpty","mpgLoaded","mpgTowing","tankGallons","odometer"];
  const trailerOnly = ["trailerType","carCapacity"];
  for (const key of EQUIPMENT_DETAIL_FIELDS) {
    if (kind === "truck" && trailerOnly.includes(key) || kind === "trailer" && truckOnly.includes(key)) continue;
    if (!(key in body)) continue;
    if (typeof body[key] !== "string") throw new Error("Check " + key + ".");
    let value = (body[key] as string).trim();
    if (value.length > (key === "notes" ? 1000 : 120)) throw new Error("Check " + key + ".");
    if (["vin","plate","registrationState"].includes(key)) value=value.toUpperCase();
    if(value) {
      if(key==="vin" && !/^[A-HJ-NPR-Z0-9]{17}$/.test(value)) throw new Error("VIN must contain 17 valid characters.");
      if(key==="registrationState" && !/^[A-Z]{2}$/.test(value)) throw new Error("Use the two-letter registration state.");
      if(key==="year" && (!/^\d{4}$/.test(value) || Number(value)<1900 || Number(value)>2100)) throw new Error("Check equipment year.");
      if(["mpgEmpty","mpgLoaded","mpgTowing","tankGallons","odometer","carCapacity"].includes(key) && (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value)) || Number(value)>10000000 || (["odometer","carCapacity"].includes(key) && !Number.isInteger(Number(value))))) throw new Error("Check " + key + ".");
      if(["registrationExpiration","inspectionExpiration"].includes(key) && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)) throw new Error("Use a valid expiration date.");
    }
    result[key]=value;
  }
  return result;
}
