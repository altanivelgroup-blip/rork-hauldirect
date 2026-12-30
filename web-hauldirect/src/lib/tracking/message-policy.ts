export type MessageSource="fleet"|"request";
export function canAccessConversation(source:MessageSource, status:string, requestStatus:string, assignee:string, role:"owner"|"driver", driverId:string) {
  const eligible=source==="fleet"?["booked","en_route","in_transit","delivered"].includes(status):requestStatus==="confirmed"&&["confirmed","picked_up","in_transit","delivered"].includes(status);
  return eligible && /^[A-Za-z0-9_-]{1,128}$/.test(assignee) && assignee!=="owner" && (role==="owner"||assignee===driverId);
}
export function sameMessageAssignment(expected:unknown, current:string) {
  return typeof expected==="string" && expected===current && /^[A-Za-z0-9_-]{1,128}$/.test(current) && current!=="owner";
}
export function validMessageSend(body:unknown,nonce:unknown) {
  return typeof body==="string"&&body.trim().length>0&&body.trim().length<=2000&&typeof nonce==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(nonce);
}
