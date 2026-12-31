import type { Source } from "./model";
export type Conversation = {
  source: Source; id: string; driverId:string; key: string; reference: string; vehicle: string;
  driver: string; status: string; closed: boolean; lastMessage: string; lastAt: string; unread: boolean;
};
export type Message = {id:string;body:string;sender:"owner"|"driver";author:string;at:string;read:boolean};
export type MessageSnapshot={version:1;driverId:string;role:"owner"|"driver";conversations:Conversation[]};
export type MessageThread={version:1;driverId:string;role:"owner"|"driver";messages:Message[];conversation:Conversation;limited:boolean};

// The sender comes from the authenticated server role, not the selected UI tab.
export function messageRoleMatches(listing: MessageSnapshot | undefined, thread: MessageThread | undefined): boolean {
  return !!listing && !!thread && listing.role===thread.role && listing.driverId===thread.driverId;
}
export function messageIsOutgoing(message: Pick<Message,"sender">, role: MessageSnapshot["role"] | undefined): boolean {
  return role !== undefined && message.sender === role;
}
