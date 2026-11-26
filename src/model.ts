export type Category='word'|'phrase'|'idiom'|'grammar'|'sentence'|'phrasal-verb'|'pronunciation'|'speaking';
export interface Item {id:string; english:string; persian:string; category:Category; source:string; example:string; exampleFa:string; grammar:string; phonetic:string; notes:string; favorite:boolean; createdAt:string; updatedAt:string; due:string; stability:number; difficulty:number; reps:number; state:number; deletedAt?:string}
export interface ReviewLog {id:string;itemId:string;rating:number;reviewedAt:string;mode:string;elapsed:number}
export const categories:Category[]=['word','phrase','idiom','grammar','sentence','phrasal-verb','pronunciation','speaking'];
export const labels:Record<Category,string>={word:'کلمه',phrase:'عبارت',idiom:'اصطلاح',grammar:'گرامر',sentence:'جمله کاربردی','phrasal-verb':'فعل عبارتی',pronunciation:'تلفظ',speaking:'اسپیکینگ'};
