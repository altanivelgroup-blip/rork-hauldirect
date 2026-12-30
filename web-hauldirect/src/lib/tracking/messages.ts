import type { Source } from "./model";
export type Conversation = {
  source: Source; id: string; key: string; reference: string; vehicle: string;
  driver: string; status: string; closed: boolean; lastMessage: string; lastAt: string; unread: boolean;
};
export type Message = {id:string;body:string;sender:"owner"|"driver";author:string;at:string;read:boolean};
export type MessageSnapshot={role:"owner"|"driver";conversations:Conversation[]};
export type MessageThread={messages:Message[];conversation:Conversation;limited:boolean};
