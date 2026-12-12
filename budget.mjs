import {parseQuantity} from './payroll.mjs?v=18';

const STORAGE_KEY = 'mii-oklad.budget.v1';
const DEFAULT_CATEGORIES = {
  subscriptions: 'Підписки',
  required: 'Обов’язкові',
  other: 'Інші'
};
const SCHEMES = [10, 20, 30];
const MAX_CENTS = 99_999_999_999;
const SALARY_HINT = 'Вкажіть суму на руки, якщо вона відрізняється від розрахунку.';
const byId = id => document.getElementById(id);
const normalizeCategory = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk-UA');

function parseCents(raw) {
  const cents = Math.round(parseQuantity(raw) * 100);
  return cents <= MAX_CENTS ? cents : NaN;
}

function sumAmounts(items) {
  return items.reduce((total, item) => total + item.cents, 0);
}

export function budgetTotals(expenses, month, calculatedSalary = null) {
  const salary = month.salary ?? calculatedSalary;
  const income = (salary ?? 0) + sumAmounts(month.income);
  const spending = sumAmounts(expenses);
  const balance = income - spending;
  const savings = Object.fromEntries(SCHEMES.map(percent => [
    percent, Math.round(Math.max(0, balance) * percent / 100)
  ]));
  return {income, spending, balance, savings, hasIncome: salary !== null || month.income.length > 0};
}

export function createBudget({setMonth, money}) {
  const monthField = byId('budget-month');
  const salaryField = byId('budget-salary');
  const salaryHint = byId('budget-salary-hint');
  const salarySource = byId('budget-salary-source');
  const categoryDialog = byId('budget-category-dialog');
  const categoryName = byId('budget-category-name');
  const categoryError = byId('budget-category-error');
  const entryDialog = byId('budget-entry-dialog');
  const entryName = byId('budget-entry-name');
  const entryAmount = byId('budget-entry-amount');
  const entryCategory = byId('budget-entry-category');
  const entryError = byId('budget-entry-error');
  const deleteEntry = byId('delete-budget-entry');
  const storageError = byId('budget-storage-error');
  const activate = byId('activate-budget');
  const schemeFields = [...document.querySelectorAll('[name="budget-scheme"]')];
  const format = cents => money.format(cents / 100);

  let data = {active: false, scheme: null, categories: [], expenses: [], months: {}};
  let calculatedSalary = null;
  let monthKey;
  let editing;
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored) {
      data = stored;
      data.categories ??= [];
    }
  } catch {
    storageError.hidden = false;
  }

  function month() {
    return data.months[monthKey] ??= {salary: null, income: []};
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      storageError.hidden = true;
      window.dispatchEvent(new Event('budget-changed'));
    } catch {
      storageError.hidden = false;
    }
  }

  function categories() {
    let prefs={};try{prefs=JSON.parse(localStorage.getItem('mii-oblik.preferences')||'{}');}catch{}const extra=Array.isArray(prefs.expense)?Object.fromEntries(prefs.expense.map(n=>['pref:'+n,n])):{};return {...DEFAULT_CATEGORIES,...extra,...Object.fromEntries(data.categories.map(item => [item.id, item.name]))};
  }

  function renderOverview() {
    const actual = month();
    const {income, spending, balance, savings, hasIncome} = budgetTotals(data.expenses, actual, calculatedSalary);
    if (actual.salary !== null) {
      salarySource.textContent = 'У бюджеті використовується сума, введена вручну. Очистіть поле для автоматичного розрахунку.';
    } else {
      salarySource.textContent = calculatedSalary === null
        ? 'Вкажіть оклад у калькуляторі, щоб підставити зарплату автоматично.'
        : 'З підсумку зарплати автоматично враховано ' + format(calculatedSalary) + '.';
    }
    const shown = amount => hasIncome ? format(amount) : '—';
    byId('budget-total-income').textContent = shown(income);
    byId('budget-total-expenses').textContent = format(spending);
    byId('budget-balance').textContent = shown(balance);
    byId('budget-balance').classList.toggle('budget-deficit', hasIncome && balance < 0);
  }

  function renderList(target, items, kind) {
    const categoryLabels = categories();
    const rows = items.map((item, index) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'subtle';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-label', 'Редагувати ' + item.name + ', ' + format(item.cents));
      const label = document.createElement('span');
      label.textContent = item.name;
      if (kind === 'expense') {
        const category = document.createElement('small');
        category.textContent = categoryLabels[item.category] ?? (item.category?.startsWith('pref:')?item.category.slice(5):DEFAULT_CATEGORIES.other);
        label.append(category);
      }
      const amount = document.createElement('strong');
      amount.textContent = format(item.cents);
      button.append(label, amount);
      button.addEventListener('click', () => openEntry(kind, index));
      row.append(button);
      return row;
    });
    byId(target).replaceChildren(...rows);
  }

  function render() {
    renderList('budget-expenses', data.expenses, 'expense');
    renderList('budget-income', month().income, 'income');
    byId('budget-activation').hidden = data.active;
    activate.disabled = data.expenses.length === 0;
    byId('budget-activation-hint').textContent = activate.disabled
      ? 'Додайте хоча б одну витрату, щоб активувати картку.'
      : 'Активуйте картку, щоб побачити залишок бюджету.';
    byId('budget-overview').hidden = !data.active;
    renderOverview();
    window.dispatchEvent(new Event("fixed-render"));
  }

  function openEntry(kind, index = null) {
    const expenses = kind === 'expense';
    const items = expenses ? data.expenses : month().income;
    const item = index === null ? null : items[index];
    editing = {kind, items, index};
    byId('budget-entry-title').textContent = expenses
      ? (item ? 'Редагувати витрату' : 'Нова витрата')
      : (item ? 'Редагувати надходження' : 'Нове надходження');
    byId('budget-entry-name-label').textContent = expenses ? 'Назва витрати' : 'Звідки надійшли кошти';
    entryName.value = item?.name ?? '';
    entryAmount.value = item ? String(item.cents / 100).replace('.', ',') : '';
    entryCategory.replaceChildren(...Object.entries(categories()).map(([key, label]) => {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = label;
      return option;
    }));
    if(item?.category&&!Array.from(entryCategory.options).some(o=>o.value===item.category))entryCategory.append(new Option(item.category.startsWith('pref:')?item.category.slice(5):item.category,item.category));entryCategory.value = item?.category ?? 'subscriptions';
    byId('budget-entry-category-field').hidden = !expenses;
    byId("fixed-fields").hidden=!expenses; byId("fixed-day").value=item?.day||""; byId("fixed-account").value=String(item?.account??0); deleteEntry.hidden = !item;
    entryError.hidden = true;
    entryDialog.showModal();
  }

  function finishEntry() {
    entryDialog.close();
    save();
    render();
    byId(editing.kind === 'expense' ? 'add-budget-expense' : 'add-budget-income').focus({preventScroll: true});
  }

  byId('add-budget-category').addEventListener('click', () => {
    categoryName.value = '';
    categoryError.hidden = true;
    categoryDialog.showModal();
  });
  byId('close-budget-category').addEventListener('click', () => categoryDialog.close());
  byId('budget-category-form').addEventListener('submit', event => {
    event.preventDefault();
    const name = categoryName.value.trim().replace(/\s+/g, ' ');
    const duplicate = Object.values(categories()).some(label => normalizeCategory(label) === normalizeCategory(name));
    if (!name || name.length > 48 || duplicate) {
      categoryError.textContent = duplicate ? 'Така категорія вже є.' : 'Вкажіть назву до 48 символів.';
      categoryError.hidden = false;
      categoryName.focus();
      return;
    }
    data.categories.push({id: 'custom-' + data.categories.length, name});
    save();
    categoryDialog.close();
    byId('budget-category-status').textContent = 'Категорію «' + name + '» додано.';
  });

  byId('add-budget-expense').addEventListener('click', () => openEntry('expense'));
  byId('add-budget-income').addEventListener('click', () => openEntry('income'));
  byId('close-budget-entry').addEventListener('click', () => entryDialog.close());

  byId('budget-entry-form').addEventListener('submit', event => {
    event.preventDefault();
    const name = entryName.value.trim();
    const cents = parseCents(entryAmount.value);
    if (!name || !Number.isFinite(cents) || cents <= 0) {
      entryError.textContent = !name ? 'Вкажіть назву.' : 'Вкажіть суму від 0,01 до 999 999 999,99 грн.';
      entryError.hidden = false;
      (!name ? entryName : entryAmount).focus();
      return;
    }
    const item = {name, cents};
    if (editing.kind === 'expense') {const day=Number(byId('fixed-day').value); if(!Number.isInteger(day)||day<1||day>31){entryError.textContent='Вкажіть день оплати від 1 до 31';entryError.hidden=false;return;} item.day=day;item.account=Number(byId('fixed-account').value); item.category = entryCategory.value; const old=editing.items[editing.index]; item.id=old?.id || (old?'legacy:'+old.name+':'+old.category+':'+old.cents:'fixed-'+Date.now()+'-'+Math.random().toString(36).slice(2));}
    editing.items[editing.index ?? editing.items.length] = item;
    finishEntry();
  });

  deleteEntry.addEventListener('click', () => {
    if(!confirm('Видалити запис бюджету?'))return;editing.items.splice(editing.index, 1);
    if (data.expenses.length === 0) data.active = false;
    finishEntry();
  });

  activate.addEventListener('click', () => {
    if (data.expenses.length === 0) return;
    data.active = true;
    save();
    render();

  });

  salaryField.addEventListener('input', () => {
    const raw = salaryField.value.trim();
    const cents = raw ? parseCents(raw) : null;
    const valid = cents === null || Number.isFinite(cents);
    salaryField.setAttribute('aria-invalid', String(!valid));
    salaryHint.classList.toggle('error', !valid);
    salaryHint.textContent = valid ? SALARY_HINT : 'Вкажіть суму від 0 до 999 999 999,99 грн.';
    if (!valid) return;
    month().salary = cents;
    save();
    renderOverview();
    window.dispatchEvent(new Event("fixed-render"));
  });

  for (const field of schemeFields) {
    field.addEventListener('change', () => {
      data.scheme = Number(field.value);
      save();
      renderOverview();
    });
  }

  monthField.addEventListener('change', () => {
    setMonth(monthField.value);
    monthField.value = monthKey;
  });

  return {
    setCalculatedSalary(amount) {
      calculatedSalary = amount === null ? null : Math.round(amount * 100);
      renderOverview();
    },
    setMonth(key) {
      monthKey = key;
      calculatedSalary = null;
      monthField.value = key;
      const salary = month().salary;
      salaryField.value = salary === null ? '' : String(salary / 100).replace('.', ',');
      salaryField.setAttribute('aria-invalid', 'false');
      salaryHint.classList.remove('error');
      salaryHint.textContent = SALARY_HINT;
      render();
    }
  };
}
