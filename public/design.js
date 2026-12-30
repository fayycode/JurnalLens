/** Halaman contoh design system. Daftar token dibaca langsung dari tokens.css supaya tidak pernah ketinggalan. */
const css = await (await fetch('/tokens.css')).text();
const [light] = css.split("html[data-theme='dark']");

/** Token dikelompokkan menurut komentar yang berdiri sendiri di tokens.css. */
const groups = [];
for (const line of light.split('\n')) {
  const heading = line.match(/^ {2}\/\* (.+) \*\/$/);
  if (heading) groups.push({ title: heading[1], tokens: [] });
  const token = line.match(/^ {2}--([\w-]+): (.+?);(?: \/\* (.+) \*\/)?$/);
  if (token) groups.at(-1)?.tokens.push({ name: token[1], value: token[2], note: token[3] || '' });
}
const all = groups.flatMap((group) => group.tokens);
const starting = (prefix) => all.filter((token) => token.name.startsWith(prefix));

function node(tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}
const code = (name) => node('code', '', `--${name}`);
const styled = (element, property, name) => {
  element.style.setProperty(property, `var(--${name})`);
  return element;
};

const isColor = (token) => /^(#|rgba?\(|linear-gradient)/.test(token.value);
for (const group of groups.filter((item) => item.tokens.some(isColor) && !item.title.startsWith('Bayangan'))) {
  const swatches = group.tokens
    .filter(isColor)
    .map((token) => {
      const chip = styled(node('div', 'ds-chip'), 'background', token.name);
      // Lapisan kaca hanya terlihat di atas gradien banner
      if (token.name.startsWith('glass')) chip.style.background = `linear-gradient(var(--${token.name}), var(--${token.name})), var(--hero-grad)`;
      return node('div', 'ds-swatch', chip, code(token.name), token.note);
    });
  document.getElementById('dsColors').append(node('div', 'ds-group', node('span', 'f-label', group.title), node('div', 'ds-swatches', ...swatches)));
}

for (const token of starting('text-')) {
  const sample = styled(node('span', '', 'Pencarian jurnal ilmiah', node('small', '', `${token.value}. ${token.note}`)), 'font-size', token.name);
  document.getElementById('dsType').append(node('div', 'ds-item', code(token.name), sample));
}
for (const token of starting('space-')) {
  document.getElementById('dsSpace').append(node('div', 'ds-item', code(token.name), styled(node('div', 'ds-bar'), 'width', token.name)));
}
for (const token of [...starting('radius-'), ...starting('shadow-')]) {
  const property = token.name.startsWith('radius') ? 'border-radius' : 'box-shadow';
  document.getElementById('dsShape').append(node('div', 'ds-tile', styled(node('div', 'ds-box'), property, token.name), code(token.name), token.note));
}

for (let rank = 1; rank <= 6; rank += 1) {
  const input = node('input');
  input.type = 'checkbox';
  input.checked = rank <= 2;
  document.getElementById('dsRanks').append(node('label', 'f-pill-radio', input, String(rank)));
}

document.getElementById('themeToggle').addEventListener('click', (event) => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  event.currentTarget.textContent = dark ? 'Tema terang' : 'Tema gelap';
});

const sprite = new DOMParser().parseFromString(await (await fetch('/icons.svg')).text(), 'image/svg+xml');
for (const { id } of sprite.querySelectorAll('symbol')) {
  const cell = node('div', 'ds-icon', node('code', '', id));
  cell.insertAdjacentHTML('afterbegin', `<svg class="icon icon-lg" aria-hidden="true"><use href="/icons.svg#${id}"></use></svg>`);
  document.getElementById('dsIcons').append(cell);
}
