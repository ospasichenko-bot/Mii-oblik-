export const leaveNames = {unpaid:'За свій рахунок',vacation:'Оплачувана відпустка',sick:'Лікарняний'};
const minutes = value => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
  const [h,m]=value.split(':').map(Number);
  return h*60+m;
};
const hours = m => Math.round(m/60*100)/100;
export function shiftHours(start,end,weekend=false){
  const begin=minutes(start), finish=minutes(end);
  if(!Number.isFinite(begin)||!Number.isFinite(finish)||finish-begin<=60) return null;
  const total=finish-begin-60;
  if(weekend)return {regular:undefined,extra:hours(total)};
  const cutoff=begin===420?960:begin===480?1020:begin+540;
  const extra=Math.max(0,finish-cutoff);
  return {regular:hours(total-extra),extra:hours(extra)};
}
export function dateRange(start,end){
  const a=new Date(start+'T00:00:00Z'),b=new Date(end+'T00:00:00Z');
  if(!Number.isFinite(+a)||!Number.isFinite(+b)||a.toISOString().slice(0,10)!==start||b.toISOString().slice(0,10)!==end||b<a||b-a>365*86400000)return [];
  const dates=[];
  for(let t=+a;t<=+b;t+=86400000)dates.push(new Date(t).toISOString().slice(0,10));
  return dates;
}
