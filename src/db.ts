import Dexie,{type Table} from 'dexie'; import type {Item,ReviewLog} from './model';
export interface Setting {key:string;value:unknown;updatedAt:string} export interface SyncMetadata {key:string;value:string;updatedAt:string} export interface Tombstone {id:string;deletedAt:string;revision:number}
class LearningDB extends Dexie {items!:Table<Item,string>;reviews!:Table<ReviewLog,string>;settings!:Table<Setting,string>;sync!:Table<SyncMetadata,string>;tombstones!:Table<Tombstone,string>;constructor(){super('english-persian-pwa');this.version(1).stores({items:'id,english,persian,category,source,favorite,due,updatedAt,deletedAt',reviews:'id,itemId,reviewedAt',settings:'key',sync:'key',tombstones:'id,deletedAt'});}}
export const db=new LearningDB();
export const normalize=(s:string)=>s.normalize('NFKC').replace(/[ي]/g,'ی').replace(/[ك]/g,'ک').replace(/[ۀة]/g,'ه').replace(/[ًٌٍَُِّْـ]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase();
export async function findDuplicate(en:string,fa:string,exclude?:string){const a=normalize(en),b=normalize(fa);return db.items.filter(x=>!x.deletedAt&&x.id!==exclude&&(normalize(x.english)===a||!!b&&normalize(x.persian)===b)).first();}
const MIRROR='epwa-emergency-v1';
export async function mirror(){try{const rows=await db.items.toArray();localStorage.setItem(MIRROR,JSON.stringify(rows.slice(-250)));}catch{/* quota is best-effort; IndexedDB remains primary */}}
export async function recoverMirror(){const raw=localStorage.getItem(MIRROR);if(!raw)return 0;const rows=JSON.parse(raw) as Item[];let n=0;for(const x of rows)if(x?.id&&x.english&&!await db.items.get(x.id)){await db.items.put(x);n++;}return n;}
export async function persistStorage(){try{return await navigator.storage?.persist?.()??false}catch{return false}}
