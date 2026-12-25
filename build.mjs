// Draws the README graphics from GitHub contributions.
// Pac-Man is drawn by https://github.com/abozanona/pacman-contribution-graph
// Usage: GITHUB_TOKEN=... node build.mjs <username>
//        node build.mjs <username> saved-response.json   (offline)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [user, file] = process.argv.slice(2);
if (!user) throw new Error('Usage: node build.mjs <username> [saved-response.json]');

const THEMES = {
  dark: { text: '#9a9a9a', line: '#e6e6e6', empty: '#333333', pac: '#ffffff', commit: '#3fb950' },
  light: { text: '#606060', line: '#222222', empty: '#d4d4d4', pac: '#111111', commit: '#1a7f37' },
};
// The library's colors, swapped: an empty day, quiet to busy days, then the maze walls.
// Commit days are the only color; everything else is gray and stays in the background.
const COLORS = {
  dark: { '#161b22': '#181818', '#0e4429': '#238636', '#006d32': '#2ea043', '#26a641': '#3fb950', '#39d353': '#56d364', '#ffffff': '#4a4a4a' },
  light: { '#ebedf0': '#f1f1f1', '#9be9a8': '#4ac26b', '#40c463': '#2da44e', '#30a14e': '#1a7f37', '#216e39': '#116329', '#000000': '#bdbdbd' },
};
const W = 830;
const PAD = 4;
const FONT = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
const n = (v) => +v.toFixed(2);

async function load() {
  let json;
  if (file) {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } else {
    const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
      totalContributions weeks{contributionDays{date weekday contributionCount contributionLevel color}}}}}}`;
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

// The library gets the contribution counts and nothing else: no token, no username, no network.
async function pacman(calendar, theme, name) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url !== 'https://api.github.com/graphql') throw new Error(`Blocked request to ${url}`);
    return Response.json({ data: { user: { contributionsCollection: { contributionCalendar: calendar } } } });
  };
  let game = '';
  try {
    const { ArcadeRenderer } = await import('pacman-contribution-graph');
    await new Promise((resolve, reject) => {
      new ArcadeRenderer({
        game: 'pacman',
        platform: 'github',
        username: 'me',
        gameTheme: name === 'dark' ? 'github-dark' : 'github',
        playerStyle: 'opportunistic',
        githubSettings: { accessToken: 'unused' },
        svgCallback: (out) => (game = out),
        gameOverCallback: resolve,
        gameStatsCallback: () => {},
        pointsIncreasedCallback: () => {},
      }).start().catch(reject);
    });
  } finally {
    globalThis.fetch = realFetch;
  }

  const size = game.match(/^<svg width="(\d+)" height="(\d+)"/);
  if (!size) throw new Error('Unexpected Pac-Man output');
  const [w, h] = [+size[1], +size[2]];
  const height = Math.ceil((h * W) / w);
  // Ghosts are images, so a filter turns them gray, and lightens them on dark backgrounds.
  const ghost = name === 'dark' ? '.13 .43 .04 0 .4 ' : '.21 .72 .07 0 0 ';
  const [empty] = Object.keys(COLORS[name]);
  const inner = game
    .replace(size[0], `<svg y="14" width="${W}" height="${height}" viewBox="0 0 ${w} ${h}"`)
    .replace(/<desc>.*?<\/desc>|<metadata>.*?<\/metadata>/gs, '')
    .replace(/<rect width="100%" height="100%" fill="[^"]+"\/>/, '')
    // Outline commit days so they stay marked after Pac-Man eats them.
    .replace(/(<rect id="c-\d+-\d+"[^>]*?) fill="[^"]+">(\s*<animate attributeName="fill"[^>]*?values="(#[0-9a-f]{6}))/gi, (cell, rect, animate, color) =>
      color.toLowerCase() === empty ? cell : `${rect} fill="${color}" stroke="${color}" stroke-width="2">${animate}`)
    .replace(/#[0-9a-f]{6}\b/gi, (color) => COLORS[name][color.toLowerCase()] ?? color)
    .replace(/(?<=[";])(yellow|red)(?=[";])/g, theme.pac)
    .replace('<defs>', `<defs><filter id="gray" color-interpolation-filters="sRGB"><feColorMatrix values="${ghost.repeat(3)}0 0 0 1 0"/></filter>`)
    .replace(/<image /g, '<image filter="url(#gray)" ');
  const { totalContributions: total } = calendar;
  return svg(
    height + 14,
    `Pac-Man eating ${total} contributions from the last 12 months`,
    `svg svg text{font-size:${n((7 * w) / W)}px}`,
    `<text x="0" y="8">${total} contributions, last 12 months</text>${inner}`,
    theme,
  );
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
    if (d.contributionCount) body += `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="1.8" fill="${theme.commit}"/>`;
  });
  [0, 10, 20, 30].forEach((i) => {
    if (days[i]) body += `<text x="${pts[i][0]}" y="84" text-anchor="${i === 0 ? 'start' : i === 30 ? 'end' : 'middle'}">${short(days[i].date)}</text>`;
  });
  return svg(90, `Daily contributions over the last 31 days, ${total} in total`, '', body, theme);
}

const calendar = await load();
delete process.env.GITHUB_TOKEN;
mkdirSync('assets', { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) {
  writeFileSync(`assets/pacman-${name}.svg`, await pacman(calendar, theme, name));
  writeFileSync(`assets/activity-${name}.svg`, activity(calendar, theme));
}
console.log(`Drew ${calendar.totalContributions} contributions for ${user}`);
