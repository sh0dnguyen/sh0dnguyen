// Draws the README graphics from GitHub contributions. No dependencies.
// Usage: GITHUB_TOKEN=... node build.mjs <username>
//        node build.mjs <username> saved-response.json   (offline)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [user, file] = process.argv.slice(2);
if (!user) throw new Error('Usage: node build.mjs <username> [saved-response.json]');

const THEMES = {
  dark: { text: '#9198a1', line: '#e6edf3', empty: '#30363d', levels: ['#0e4429', '#006d32', '#26a641', '#39d353'], eye: '#0d1117' },
  light: { text: '#59636e', line: '#1f2328', empty: '#d1d9e0', levels: ['#9be9a8', '#40c463', '#30a14e', '#216e39'], eye: '#ffffff' },
};
const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const W = 440;
const PAD = 4;
const FONT = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
const n = (v) => +v.toFixed(2);

async function load() {
  let json;
  if (file) {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } else {
    const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
      totalContributions weeks{contributionDays{date weekday contributionCount contributionLevel}}}}}}`;
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { login: user } }),
    });
    if (!res.ok) throw new Error(`GitHub API returned ${res.status}`);
    json = await res.json();
  }
  const calendar = json.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar) throw new Error(`No contribution data: ${JSON.stringify(json.errors ?? json)}`);
  return calendar;
}

const svg = (h, label, css, body, theme) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${label}">` +
  `<style>text{font:7px ${FONT};fill:${theme.text}}${css}</style>${body}</svg>\n`;

function pacman({ weeks, totalContributions }, theme) {
  const step = (W - PAD * 2) / weeks.length;
  const x = (c) => n(PAD + step * (c + 0.5));
  const y = (r) => n(18 + step * r);
  const days = weeks.flatMap((w, c) => w.contributionDays.map((d) => ({ ...d, c })));

  // Pac-Man sweeps the rows in a zigzag, then everything comes back for the next loop.
  const END = 94;
  const span = weeks.length;
  const at = (r, c) => n(((r * span + (r % 2 ? span - 1 - c : c)) / (7 * span - 1)) * END);

  let css = '';
  let cells = '';
  days.forEach((d, i) => {
    const t = at(d.weekday, d.c);
    const level = LEVELS.indexOf(d.contributionLevel);
    css += `@keyframes c${i}{0%,${t}%{opacity:1}${n(t + 0.05)}%,97%{opacity:0}100%{opacity:1}}#c${i}{animation-name:c${i}}`;
    const size = level > 0 ? 5.5 : 1.4;
    cells += `<rect id="c${i}" class="c" x="${n(x(d.c) - size / 2)}" y="${n(y(d.weekday) - size / 2)}" width="${size}" height="${size}" rx="${level > 0 ? 1 : 0.7}" fill="${level > 0 ? theme.levels[level - 1] : theme.empty}"/>`;
  });

  // The ghost follows the same route, a few cells behind.
  const route = (name, lag) => {
    let k = '';
    for (let r = 0; r < 7; r++) {
      const [from, to] = r % 2 ? [span - 1, 0] : [0, span - 1];
      const flip = name === 'pac' && r % 2 ? ' scaleX(-1)' : '';
      const shift = (c) => n(Math.min(at(r, c) + lag, 96));
      k += `${shift(from)}%{transform:translate(${x(from)}px,${y(r)}px)${flip || ' scaleX(1)'}}`;
      k += `${shift(to)}%{transform:translate(${x(to)}px,${y(r)}px)${flip || ' scaleX(1)'}}`;
    }
    const start = `translate(${n(x(0) - lag * 6)}px,${y(0)}px) scaleX(1)`;
    return `@keyframes ${name}{${lag ? `0%{transform:${start}}` : ''}${k}100%{transform:translate(${x(span - 1)}px,${y(6)}px) scaleX(1)}}`;
  };
  css +=
    route('pac', 0) + route('ghost', 1) +
    '@keyframes top{to{transform:rotate(-35deg)}}@keyframes bottom{to{transform:rotate(35deg)}}' +
    '.c,.m{animation-duration:28s;animation-timing-function:linear;animation-iteration-count:infinite}' +
    '#pac{animation-name:pac}#ghost{animation-name:ghost}' +
    '.j{animation:top .18s linear infinite alternate}.j+.j{animation-name:bottom}' +
    '@media(prefers-reduced-motion:reduce){*{animation:none!important}}';

  const start = `transform:translate(${x(0)}px,${y(0)}px)`;
  const body =
    `<text x="0" y="8">${totalContributions} contributions, last 12 months</text>${cells}` +
    `<g id="ghost" class="m" style="${start}"><path d="M-3.6 3.6V-.4a3.6 3.6 0 0 1 7.2 0v4L2.4 2.6 1.2 3.6 0 2.6-1.2 3.6-2.4 2.6z" fill="#f85149"/>` +
    `<circle cx="-1.3" cy="-.8" r=".8" fill="${theme.eye}"/><circle cx="1.3" cy="-.8" r=".8" fill="${theme.eye}"/></g>` +
    `<g id="pac" class="m" style="${start}"><path class="j" d="M-4 0a4 4 0 0 1 8 0z" fill="#e3b341"/><path class="j" d="M-4 0a4 4 0 0 0 8 0z" fill="#e3b341"/></g>`;
  return svg(Math.ceil(y(6) + 8), `Pac-Man eating ${totalContributions} contributions from the last 12 months`, css, body, theme);
}

function activity({ weeks }, theme) {
  const days = weeks.flatMap((w) => w.contributionDays).slice(-31);
  const max = Math.max(1, ...days.map((d) => d.contributionCount));
  const total = days.reduce((sum, d) => sum + d.contributionCount, 0);
  const [left, right, top, base] = [PAD + 12, W - PAD, 20, 72];
  const pts = days.map((d, i) => [n(left + ((right - left) * i) / (days.length - 1)), n(base - ((base - top) * d.contributionCount) / max)]);
  const short = (date) => new Date(`${date}T00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toLowerCase();

  let body = `<text x="0" y="8">${total} contributions, last 31 days</text>`;
  for (const [value, py] of [[max, top], [0, base]]) {
    body += `<path d="M${left} ${py}H${right}" stroke="${theme.empty}" stroke-width=".5"/><text x="${left - 5}" y="${py + 2.5}" text-anchor="end">${value}</text>`;
  }
  body += `<path d="M${pts.map((p) => p.join(' ')).join('L')}" fill="none" stroke="${theme.line}" stroke-linejoin="round"/>`;
  days.forEach((d, i) => {
    if (d.contributionCount) body += `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="1.8" fill="${theme.levels[2]}"/>`;
  });
  [0, 10, 20, 30].forEach((i) => {
    if (days[i]) body += `<text x="${pts[i][0]}" y="84" text-anchor="${i === 0 ? 'start' : i === 30 ? 'end' : 'middle'}">${short(days[i].date)}</text>`;
  });
  return svg(90, `Daily contributions over the last 31 days, ${total} in total`, '', body, theme);
}

const calendar = await load();
mkdirSync('assets', { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  writeFileSync(`assets/pacman-${name}.svg`, pacman(calendar, theme));
  writeFileSync(`assets/activity-${name}.svg`, activity(calendar, theme));
}
console.log(`Drew ${calendar.totalContributions} contributions for ${user}`);
