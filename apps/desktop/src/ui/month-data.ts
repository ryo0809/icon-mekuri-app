export type Revision={id:string;source:string;theme:string;status:string};
export type Day={day:string;image:string|null;approved:string|null};
export type Job={id:string;day:string;state:string;reason:string|null;kind:string;image:string|null;due:number};
export type Delivery={day:string;scheduled:number;status:string;reason:string|null;image:string|null;finished:number|null};
export type MonthData={plans?:Record<string,number>;revisions:Revision[];days:Day[];jobs:Job[];previous:string|null;remaining:number;localAiWithoutQuota?:boolean;cloudEditorAvailable?:boolean;
 bytes:number;capacity:number;waiting:number;reads:number;writes:number;deliveries:Delivery[]};
export const initialMonth=()=>{const date=new Date();return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');};
export function shiftMonth(month:string,steps:number) {
  const date=new Date(month+'-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+steps);
  return date.toISOString().slice(0,7);
}
export const jobLabels:Record<string,string>={queued:'生成待ち',running:'生成中',waiting:'再開待ち',failed:'失敗',ready:'比較できます'};
