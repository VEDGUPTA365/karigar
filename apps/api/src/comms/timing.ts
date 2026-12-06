import { z } from 'zod';

const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const quietHours=z.object({start:time,end:time,tz:z.string().min(1)});
export const retryPolicy=z.object({max_attempts:z.number().int().min(1),backoff_minutes:z.array(z.number().int().positive()).min(1)});
interface Window { start:string;end:string;tz:string }
interface Preferences {
  opt_out_calls:boolean;call_window_start:string|null;call_window_end:string|null;timezone:string;
}
const minute=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
const inside=(point:number,start:number,end:number)=>start<end ? point>=start && point<end : point>=start || point<end;

export function nextCallTime(now:Date,prefs:Preferences,quiet:Window) {
  if (prefs.opt_out_calls) return null;
  const formatter=(tz:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const quietFormatter=formatter(quiet.tz);
  const activeFormatter=prefs.call_window_start && prefs.call_window_end ? formatter(prefs.timezone) : null;
  const quietStart=minute(quiet.start), quietEnd=minute(quiet.end);
  const nextMinute=Math.ceil(now.getTime()/60000)*60000;
  for (let offset=0; offset<=2880; offset++) {
    const date=offset===0 ? now : new Date(nextMinute+(offset-1)*60000);
    if (quietStart!==quietEnd && inside(minute(quietFormatter.format(date)),quietStart,quietEnd)) continue;
    if (activeFormatter && !inside(minute(activeFormatter.format(date)),minute(prefs.call_window_start!),minute(prefs.call_window_end!))) continue;
    return date;
  }
  return null;
}
