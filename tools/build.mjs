// Rebuilds the site (index.html), the resume (resume.pdf) and the GitHub profile README from projects.json.
//   node tools/build.mjs            build everything that is available
//   node tools/build.mjs --check    build nothing, exit 1 if something is out of date
// Optional env: PROFILE_README = path of the profile README, CHROME = path of Chrome/Edge.
// No packages needed. Only text between the DATA markers is replaced.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const D = JSON.parse(fs.readFileSync(path.join(site, 'projects.json'), 'utf8'));
const stale = [];

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = s => esc(s).replace(/"/g, '&quot;');
const bare = u => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
const siteName = p => p.siteName || p.name;
const lower1 = s => s[0].toLowerCase() + s.slice(1);

/* ---------- check the data first ---------- */
function validate() {
  const bad = [];
  const raw = JSON.stringify(D);
  if (/[\w.+-]+@[\w-]+\.\w+/.test(raw)) bad.push('projects.json has an email address (this file is public)');
  if (/(\+91[\s-]?)?\b[6-9]\d{9}\b/.test(raw)) bad.push('projects.json has a phone number (this file is public)');
  if (!/^\d(\.\d+)?$/.test(D.education.cgpa)) bad.push('education.cgpa must look like 8.1');
  const ids = new Set();
  for (const p of D.projects) {
    if (ids.has(p.id)) bad.push('two projects have the id ' + p.id);
    ids.add(p.id);
    for (const f of ['id', 'name', 'short', 'about', 'tech', 'filters', 'links', 'chat']) if (!p[f]) bad.push(`${p.name || p.id}: "${f}" is missing`);
    for (const l of p.links || []) if (!/^https:\/\//.test(l.url)) bad.push(`${p.name}: link must start with https:// (${l.url})`);
  }
  for (const p of D.projects.slice(0, D.show.resumeFull)) if (!p.resume) bad.push(`${p.name} is in the top ${D.show.resumeFull} but has no "resume" text`);
  for (const c of D.clients) if (!ids.has(c.project)) bad.push('client project not found: ' + c.project);
  if (bad.length) { console.error('projects.json problems:\n - ' + bad.join('\n - ')); process.exit(1); }
}

/* ---------- helpers ---------- */
function block(text, name, body, open, close) {
  const a = `${open}DATA:${name}:START${close}`, b = `${open}DATA:${name}:END${close}`;
  const i = text.indexOf(a), j = text.indexOf(b);
  if (i < 0 || j < i) throw new Error(`marker ${name} not found`);
  return text.slice(0, i + a.length) + body + text.slice(j);
}
function save(file, text) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const same = old !== null && old.replace(/\r\n/g, '\n') === text.replace(/\r\n/g, '\n');
  if (same) { console.log('same     ' + path.basename(file)); return false; }
  if (check) { stale.push(file); return true; }
  fs.writeFileSync(file, text);
  console.log('updated  ' + path.basename(file));
  return true;
}

/* ---------- site ---------- */
function buildSite() {
  const file = path.join(site, 'index.html');
  let h = fs.readFileSync(file, 'utf8');
  const html = (n, body) => { h = block(h, n, '\n' + body + '\n    ', '<!--', '-->'); };
  const chips = a => a.map(t => `<span class="chip">${esc(t)}</span>`).join('');
  const btn = l => `<a class="btn${l.main ? ' main' : ''}" href="${attr(l.url)}"${/\.apk$/.test(l.url) ? '' : ' target="_blank" rel="noopener"'}>${esc(l.label)}</a>`;

  html('SKILLS', D.skills.filter(s => s.only !== 'resume').map(s => `    <div class="glass"><h3>${esc(s.group)}</h3>${chips(s.items)}</div>`).join('\n'));

  const small = 'style="color:var(--mute);font-size:.82rem;margin-bottom:8px"', body = 'style="color:var(--mute);font-size:.9rem"';
  html('EXPERIENCE', [
    ...D.experience.map(e => `    <div class="glass"><h3>${esc(e.title)}, ${esc(e.org)}</h3><p ${small}>${esc(e.dates)}, ${esc(e.mode)}</p><p ${body}>${esc(e.about)}</p></div>`),
    `    <div class="glass"><h3>Achievements</h3><p ${body}>${esc(D.achievements.map(a => a.title + (a.detail ? ', ' + a.detail : '') + '.').join(' '))}</p></div>`,
  ].join('\n'));

  html('PROJECTS', [
    ...D.projects.map(p => [
      `    <article class="glass proj" data-t="${attr(p.filters.join(' '))}">`,
      `      <h3>${esc(siteName(p))}</h3>`,
      `      <p>${esc(p.about)}</p>`,
      `      ${chips(p.tech)}`,
      ...(p.links.length ? [`      <div>${p.links.map(btn).join(' ')}</div>`] : []),
      '    </article>'].join('\n')),
    [`    <article class="glass proj" data-t="ai web">`, '      <h3>More projects</h3>',
      ...D.more.map(m => `      <p><b>${esc(m.name)}:</b> ${esc(m.about)}${m.url ? ` <a href="${attr(m.url)}" target="_blank" rel="noopener">${esc(m.linkLabel || 'Link')}</a>` : ''}</p>`),
      `      <a class="btn" href="${attr(D.links.github)}" target="_blank" rel="noopener">GitHub</a>`, '    </article>'].join('\n'),
  ].join('\n'));

  // data used by the terminal, the case study popups and the chat assistant
  const ed = D.education, names = D.projects.map(p => `${siteName(p)} (${lower1(p.short)})`);
  const ach = D.achievements.map(a => a.title + (a.detail ? ` (${a.detail})` : ''));
  const js = {
    linkedin: D.links.linkedin,
    projects: [...D.projects.map(p => `${siteName(p)}: ${p.short}`), D.more.map(m => m.name).join(', ')].map((t, i) => `${i + 1}. ${t}`).join('\n'),
    experience: D.experience.map(e => `${e.org}: ${e.title} (${e.dates})`).join('\n'),
    achievements: D.achievements.map(a => a.title).join(' | '),
    cases: Object.fromEntries(D.projects.filter(p => p.caseStudy).map(p => [siteName(p), [p.caseStudy.problem, p.caseStudy.built, p.caseStudy.result]])),
    kb: [
      { k: ['skill', 'tech', 'stack', 'language', 'know'], a: D.skills.filter(s => s.only !== 'resume').map(s => `${s.group}: ${s.items.join(', ')}.`).join(' ') },
      { k: ['project', 'built', 'work', 'portfolio'], a: `Main projects: ${names.join('; ')}. He has also built ${D.more.map(m => m.name).join(', ')}. Ask about any of them by name.` },
      ...D.projects.map(p => ({ k: p.chat.keywords, a: p.chat.answer })),
      { k: ['github', 'code', 'source'], a: `All his code is at ${bare(D.links.github)}, including ${D.projects.filter(p => p.repo).map(p => p.repo.split('/').pop()).join(', ')}.` },
      { k: ['experience', 'intern', 'training', 'tarcin', 'error make'], a: D.experience.map(e => `${e.dates}: ${e.title}, ${e.org}. ${e.about}`).join(' ') },
      { k: ['achievement', 'award', 'prize', 'won', 'hackathon', 'certif'], a: ach.join('; ') + '.' },
      { k: ['client', 'freelance', 'company', 'business'], a: `Client work: ${D.clients.map(c => c.name).join(' and ')}. Companies and training: ${D.experience.map(e => e.org).join(' and ')}.` },
    ],
  };
  h = block(h, 'JS', '\nconst DATA = ' + JSON.stringify(js, null, 1).replace(/</g, '\\u003c') + ';\n', '/*', '*/');

  // CGPA is written in a few sentences of the page
  h = h.replace(/(CGPA(?: of| is)? )\d(?:\.\d+)?/g, (_, a) => a + ed.cgpa)
       .replace(/<b data-to="[\d.]+" data-dec="\d">[\d.]+<\/b><span>CGPA/, `<b data-to="${ed.cgpa}" data-dec="${(ed.cgpa.split('.')[1] || '').length}">${ed.cgpa}</b><span>CGPA`);
  save(file, h);
}

/* ---------- profile README ---------- */
function buildReadme() {
  const file = process.env.PROFILE_README || path.resolve(site, '..', 'portfolio', 'README.md');
  if (!fs.existsSync(file)) { console.log('skipped  profile README (not on this machine)'); return; }
  let t = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const md = (n, body) => { t = block(t, n, '\n' + body + '\n', '<!-- ', ' -->'); };
  const cell = s => s.replace(/\|/g, '\\|');
  const badge = (alt, url, img) => `  <a href="${url}"><img src="https://img.shields.io/badge/${img}&logoColor=white" alt="${alt}"></a>`;
  md('LINKS', ['<p align="center">',
    badge('Portfolio', D.links.portfolio, 'Portfolio-visit-7cc4ff?style=for-the-badge&logo=googlechrome'),
    badge('LinkedIn', D.links.linkedin, 'LinkedIn-connect-0A66C2?style=for-the-badge&logo=linkedin'),
    badge('Resume', D.links.resume, 'Resume-PDF-b57cff?style=for-the-badge&logo=readthedocs'),
    '  <img src="https://img.shields.io/badge/Open_to-internships-2ea44f?style=for-the-badge" alt="Open to internships">', '</p>'].join('\n'));
  const row = (icon, name, url, what, tech) => `| ${icon} | **${url ? `[${name}](${url})` : name}** | ${cell(what)} | ${cell(tech.join(' · '))} |`;
  md('PROJECTS', ['', '| | Project | What it does | Built with |', '|:-:|---|---|---|',
    ...D.projects.filter(p => !p.client).map(p => row(p.icon || '', p.name, p.repo, p.short + (p.demo ? ` ([${lower1(p.demoLabel || 'demo')}](${p.demo}))` : ''), p.tech)),
    ...D.more.filter(m => m.short).map(m => row(m.icon || '', m.name, m.url, m.short, m.tech || [])), ''].join('\n'));
  md('ACHIEVEMENTS', ['', ...D.achievements.map(a => `- ${a.icon} **${a.title}**${a.detail ? ', ' + a.detail : ''}`), ''].join('\n'));
  md('EXPERIENCE', ['', ...D.experience.map(e => `- **${e.title}**, ${e.org} · ${e.dates} · ${lower1(e.resume).replace(/\.$/, '')}`),
    `- **Client projects**: ${D.clients.map(c => c.name).join(', ')}`, ''].join('\n'));
  t = t.replace(/<!--EDU-->[\s\S]*?<!--\/EDU-->/, `<!--EDU-->${D.education.degree}, ${D.education.college} (${D.education.years}), CGPA ${D.education.cgpa}<!--/EDU-->`);
  save(file, t);
}

/* ---------- resume ---------- */
function resumeHtml(priv) {
  const P = D.person, E = D.education, L = D.links;
  const a = (label, url) => `<a href="${attr(url)}">${esc(label)}</a>`;
  const contact = [esc(P.location), ...(priv ? [esc(priv.phone), a(priv.email, 'mailto:' + priv.email)] : []),
    a('LinkedIn', L.linkedin), a('GitHub', L.github), a('Portfolio', L.portfolio)].join(' | ');
  const row = (l, r, c = '') => `<div class="row ${c}"><span>${l}</span><span>${r}</span></div>`;
  const ul = x => `<ul>${x.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const full = D.projects.slice(0, D.show.resumeFull);
  const other = D.projects.slice(D.show.resumeFull, D.show.resumeFull + D.show.resumeOther);
  const plinks = p => [p.demo && a(p.demoLabel ? 'Download' : 'Demo', p.demo), p.repo && a('Code', p.repo)].filter(Boolean).join(' | ');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(P.name)} - Resume</title><style>
@page{size:Letter;margin:.4in .5in}
*{box-sizing:border-box;margin:0;padding:0}
body{font:10pt/1.22 Calibri,Carlito,sans-serif;color:#000}
h1,h2{font-family:Verdana,"DejaVu Sans",sans-serif}
h1{font-size:21pt;text-align:center;line-height:1.2;text-transform:uppercase}
.c{text-align:center;font-size:9.5pt}
h2{font-size:11.5pt;border-bottom:1px solid #000;margin:7pt 0 3pt}
a{color:#000}
.row{display:flex;justify-content:space-between;gap:12pt}
.i{font-style:italic}.p{margin-top:4pt;break-inside:avoid}.in{margin-left:10pt}
ul{padding-left:28pt}
</style></head><body>
<h1>${esc(P.name)}</h1>
<p class="c">${esc(P.headline)} | ${esc(E.degree)} student</p>
<p class="c">${contact}</p>
<h2>Education</h2>
<div class="in">${row(`<b>${esc(E.college)}</b>`, esc(E.years))}${row(esc(E.degree), 'CGPA: ' + esc(E.cgpa), 'i')}${priv && priv.school ? row(`<b>${esc(priv.school.name)}</b>`, esc(priv.school.years)) + row(esc(priv.school.marks), '', 'i') : ''}</div>
<h2>Technical Skills</h2>
<div class="in">${D.skills.map(s => `<p><b>${esc(s.group)}:</b> ${esc(s.items.join(', '))}</p>`).join('')}</div>
<h2>Experience</h2>
${D.experience.map(e => `<div class="p">${row(`<b>${esc(e.org)}</b>, <i>${esc(e.title)}</i>`, `<i>${esc(e.dates)}, ${esc(e.mode)}</i>`)}${ul([e.resume])}</div>`).join('\n')}
<h2>Projects</h2>
${full.map(p => `<div class="p">${row(`<b>${esc(p.resume.title)}</b>`, plinks(p))}<p><b><i>${esc(p.tech.join(', '))}</i></b></p>${ul(p.resume.bullets)}</div>`).join('\n')}
${other.length ? `<p class="p"><b>Other projects:</b> ${other.map(p => `${esc(p.name)}: ${esc(lower1(p.short))}`).join('; ')}.</p>` : ''}
<h2>Achievements &amp; Certificates</h2>
${ul(D.achievements.map(x => x.title + (x.detail ? ', ' + x.detail : '')))}
<h2>Languages</h2>
<p>${esc(P.languages.join(', '))}</p>
</body></html>
`;
}
function findChrome() {
  const list = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const c = list.find(x => x && fs.existsSync(x));
  if (!c) throw new Error('Chrome or Edge not found, needed for the resume PDF. Set CHROME to its path.');
  return c;
}
function printPdf(htmlFile, pdfFile) {
  // too long for one page? try slightly tighter line spacing, never smaller text
  const html = fs.readFileSync(htmlFile, 'utf8');
  for (const lh of ['1.22', '1.17', '1.12']) {
    fs.writeFileSync(htmlFile, html.replace('font:10pt/1.22', 'font:10pt/' + lh));
    const pages = printOnce(htmlFile, pdfFile);
    if (pages === 1) { fs.writeFileSync(htmlFile, html); console.log(`updated  ${path.basename(pdfFile)} (1 page, line spacing ${lh})`); return; }
  }
  throw new Error('resume does not fit on 1 page. Shorten the text in projects.json. Old PDF kept.');
}
function printOnce(htmlFile, pdfFile) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-')), out = path.join(tmp, 'out.pdf');
  try {
    execFileSync(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', ...(process.env.CI ? ['--no-sandbox'] : []), `--user-data-dir=${path.join(tmp, 'profile')}`,
      '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(htmlFile).href], { stdio: 'pipe', timeout: 90000 });
    const pages = (fs.readFileSync(out, 'latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    if (pages === 1) fs.copyFileSync(out, pdfFile);
    return pages;
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
}
// The PDF is printed again only when its HTML changed, so a build with no edits changes no file.
function buildResume(htmlFile, pdfFile, priv) {
  const html = resumeHtml(priv);
  const old = fs.existsSync(htmlFile) ? fs.readFileSync(htmlFile, 'utf8').replace(/\r\n/g, '\n') : null;
  if (old === html && fs.existsSync(pdfFile)) { console.log('same     ' + path.basename(pdfFile)); return; }
  if (check) { stale.push(pdfFile); return; }
  const next = htmlFile + '.new.html';
  fs.writeFileSync(next, html);
  try { printPdf(next, pdfFile); fs.copyFileSync(next, htmlFile); } finally { fs.rmSync(next, { force: true }); }
}

validate();
// The page and its resume.pdf are now built by hand (the scroll film). A page without DATA markers is left alone.
const handBuilt = !fs.readFileSync(path.join(site, 'index.html'), 'utf8').includes('DATA:');
if (handBuilt) console.log('skipped  site and resume.pdf (hand-built)');
else buildSite();
buildReadme();
if (!handBuilt) buildResume(path.join(site, 'tools', 'resume.html'), path.join(site, 'resume.pdf'), null);
// Private copy with phone and email: only on Vijay's PC, in the Resume folder that is not in any repo.
const privFile = path.resolve(site, '..', '..', 'Resume', 'private.json');
if (!process.env.CI && fs.existsSync(privFile)) {
  const dir = path.dirname(privFile);
  buildResume(path.join(dir, 'resume-auto.html'), path.join(dir, 'resume-auto.pdf'), JSON.parse(fs.readFileSync(privFile, 'utf8')));
}
if (stale.length) { console.error('out of date, run: node tools/build.mjs\n - ' + stale.join('\n - ')); process.exit(1); }
