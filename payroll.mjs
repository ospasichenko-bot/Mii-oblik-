export function workConfig(){try{const v=JSON.parse(globalThis.localStorage?.getItem('mii-oblik.work')||'null');if(v&&v.hours>0&&v.hours<=24&&v.extra>0&&v.weekend>0&&Array.isArray(v.days)&&v.days.length)return v;}catch{}return {hours:8,extra:2,weekend:2,days:[1,2,3,4,5]};}
export function monthDays(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

export function isWeekend(year, month, day) {
  const weekday = new Date(year, month, day).getDay();
  return !workConfig().days.includes(weekday);
}

export function parseQuantity(value) {
  const normalized = value.trim().replace(/[\s\u00a0\u202f]/g, '');
  return /^\d+(?:[,.]\d{0,2})?$/.test(normalized)
    ? Number(normalized.replace(',', '.'))
    : NaN;
}

export function calculate(year, month, salary, entries, trips = {}, unofficialSalary = 0) {
  let workdays = 0;
  let extra = 0;
  let weekend = 0;
  let tripPay = 0;
  for (let day = 1; day <= monthDays(year, month); day++) {
    const hours = entries[day] ?? 0;
    tripPay += trips[day] ?? 0;
    if (isWeekend(year, month, day)) {
      weekend += hours;
    } else {
      workdays++;
      extra += hours;
    }
  }
  const norm = workdays * workConfig().hours;
  const rate = norm ? salary / norm : 0;
  const roundMoney = amount => Math.round((amount + Number.EPSILON) * 100) / 100;
  const extraPay = roundMoney(extra * rate * workConfig().extra);
  const weekendPay = roundMoney(weekend * rate * workConfig().weekend);
  const total = roundMoney(salary + extraPay + weekendPay + tripPay);
  return {
    workdays, norm, rate, extra, weekend, extraPay, weekendPay, tripPay: roundMoney(tripPay),
    total, combinedBase: roundMoney(salary + unofficialSalary), combinedTotal: roundMoney(total + unofficialSalary)
  };
}
