// Synthetic pilot contract; no customer/public tracking fields.
export type Phase5Message = {id:string; sender:"driver"|"dispatch"; text:string; at:string};
export type Phase5Fix = {latitude:number;longitude:number;accuracy:number;capturedAt:number;receivedAt:number};
export type Phase5Assignment = {id:string;driverId:string;reference:string;driverName:string;status:"booked"|"en_route"|"in_transit"|"delivered"};
export type Phase5Thread = {ok:true;version:1;mode:"phase5_comms_pilot";projectId:string;role:"driver"|"dispatch";observedAt:number;assignment:Phase5Assignment;messages:Phase5Message[];gps:{state:"off"|"live"|"stale"|"locked";fix:Phase5Fix|null;lease:string|null}};
export type Phase5List = {ok:true;version:1;mode:"phase5_comms_pilot";projectId:string;role:"driver"|"dispatch";assignments:Phase5Assignment[]};
export const PHASE5_GPS_TTL_MS=90_000;
