export type FleetMessage = { id: string; text: string; sender: "owner" | "driver"; senderName: string; createdAt: string };
export type FleetConversation = { loadId: string; driverId: string; messages: FleetMessage[]; channel: "dispatch" | "notes"; };
export const MESSAGE_MAX_LENGTH=1000;
export function normalizeMessage(value: unknown): string {
  if(typeof value!=="string"||!value.trim()||value.trim().length>MESSAGE_MAX_LENGTH) throw new Error("Enter a message of 1–1000 characters.");
  return value.trim();
}
