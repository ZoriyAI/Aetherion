const text = {
  RU: {
    title: 'Предметный стол', intro: 'Откройте сохранение на компьютере. Сравните, что об одном предмете узнают владелец и гость.',
    lantern: 'Посох дозорного', baton: 'Плазменный фонарь-дубинка', open: 'Открыть',
    owner: 'Вид владельца', guest: 'Вид гостя', change: 'К выбору предмета', loading: 'Открываем сохранение…',
    retry: 'Повторить', error: 'Не удалось открыть сохранение. Проверьте подключение к компьютеру.',
    busy: 'Стол выполняет другую команду. Попробуйте ещё раз.',
    boundary: 'Два учебных сохранения. Здесь можно проверить предметы и смену языка. Создание героя и бой пока недоступны.',
    language: 'English',
  },
  EN: {
    title: 'Item table', intro: 'Open a save on the computer. Compare what the owner and a guest can learn about the same item.',
    lantern: 'Watchman’s Rod', baton: 'Plasma Torch-Baton', open: 'Open',
    owner: 'Owner view', guest: 'Guest view', change: 'Choose another item', loading: 'Opening the save…',
    retry: 'Try again', error: 'Could not open the save. Check your connection to the computer.',
    busy: 'The table is handling another command. Try again.',
    boundary: 'Two sample saves. Inspect items and switch languages here. Character creation and combat are not available yet.',
    language: 'Русский',
  },
};
const el = id => document.getElementById(id);
let locale = localStorage.getItem('p2locale') === 'EN' ? 'EN' : 'RU';
let item, observer = 'p1';
function control(parent, name, handler, primary = false, verb = '') {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = primary ? 's4-choice s4-primary' : 's4-choice';
  btn.onclick = handler;
  const title = document.createElement('strong');
  title.textContent = name;
  btn.append(title);
  if (verb) {
    const action = document.createElement('b');
    action.textContent = verb;
    btn.append(action);
  }
  el(parent).append(btn);
}
function status(value) { el('output').textContent = value; }
async function render() {
  const t = text[locale];
  document.documentElement.lang = locale.toLowerCase();
  el('lang').textContent = t.language;
  el('lang').lang = locale === 'RU' ? 'en' : 'ru';
  el('title').textContent = item ? (observer === 'p1' ? t.owner : t.guest) : t.title;
  el('intro').hidden = !!item;
  el('intro').textContent = item ? '' : t.intro;
  el('boundary').textContent = t.boundary;
  el('samples').replaceChildren();
  el('actions').replaceChildren();
  status('');
  if (!item) {
    for (const key of ['lantern','baton']) {
      control('samples',t[key],() => { item = key; observer = 'p1'; render(); },key === 'lantern', t.open);
    }
    return;
  }
  el('lang').disabled = true;
  status(t.loading);
  try {
    const r = await fetch('/open/' + item + '/' + observer + '/' + locale, {
      method:'POST', headers:{ 'X-Preview':'1' }, signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) throw Error(String(r.status));
    status(await r.text());
    control('actions',observer === 'p1' ? t.guest : t.owner,() => {
      observer = observer === 'p1' ? 'p2' : 'p1';
      render();
    },true);
  } catch (e) {
    status(e.message === '429' ? t.busy : t.error);
    control('actions', t.retry, render, true);
  } finally {
    el('lang').disabled = false;
    control('actions',t.change,() => { item = undefined; render(); });
  }
}
el('lang').onclick = () => {
  locale = locale === 'RU' ? 'EN' : 'RU';
  localStorage.setItem('p2locale',locale);
  render();
};
render();
