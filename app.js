'use strict';
const { dates, weekday, demand, absence, block, generate, inspect } = Planner;
const $ = (id) => document.getElementById(id),
  vals = Object.values;
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const icon = (name, n = 17) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
const btn = (text, act, ic = '', cls = '', extra = '') =>
  `<button type="button" class="${cls}" data-act="${act}" ${extra}>${ic ? icon(ic) : ''}${text}</button>`;
const ib = (act, ic, title) =>
  btn('', act, ic, 'icon', `title="${esc(title)}" aria-label="${esc(title)}"`);
const opt = (id, label, sel) =>
  `<option value="${id}" ${String(id) === String(sel) ? 'selected' : ''}>${esc(label)}</option>`;
const options = (obj, v) =>
  Object.entries(obj)
    .map(([id, label]) => opt(id, label, v))
    .join('');
const named = (obj) => Object.fromEntries(vals(obj).map((v) => [v.id, v.name]));
const field = (label, body) => `<label>${label}${body}</label>`;
const select = (name, obj, v, label = '') =>
  `<select aria-label="${esc(label || name)}" name="${name}" required>${options(obj, v)}</select>`;
const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  cal = {
    always: 'Every day, including holidays',
    daily: 'Daily except holidays',
    six: 'Mon–Sat except holidays',
  };
const timeTypes = ['Planned leave', 'Comp-off', 'Unavailable', 'Weekly off'];
const fmt = (d, keys = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { ...keys, timeZone: 'UTC' });
const monthName = () => fmt(month + '-01', { month: 'long', year: 'numeric' });
const tabs = {
  Roster: 'CalendarDays',
  Coverage: 'Gauge',
  Team: 'Users',
  Rules: 'SlidersHorizontal',
  'Time off': 'Umbrella',
};
const storeKey = 'shiftwell-v1';
let db,
  month = '2027-01',
  view = 'Roster',
  filter = {},
  section = 'Employees',
  undo = null,
  summary,
  saved = true,
  timer;
try {
  db = JSON.parse(localStorage.getItem(storeKey));
} catch {
  saved = false;
}
if (!db) {
  db = sample();
  db.months[month] = generate(db, month);
  save();
}
const byId = (table, id) => esc(db[table][id]?.name || '—');
const brand = (r) => byId('brands', r.brand),
  proc = (r) => byId('procs', r.proc);
const assigned = (e) => vals(db.rules).filter((r) => r.owners.includes(e.id));
const shortName = (e) =>
  e.name
    .split(' ')
    .map((x) => x[0])
    .slice(0, 2)
    .join('');
function avatar(e) {
  return `<span class="avatar a${Object.keys(db.people).indexOf(e.id) % 6}">${esc(shortName(e))}</span>`;
}
function person(e, subtitle) {
  return `<span class="person">${avatar(e)}<span><strong>${esc(e.name)}</strong><small>${subtitle ?? byId('pods', e.pod)}</small></span></span>`;
}
function notify(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => $('toast').classList.remove('show'), 4800);
}
function save() {
  try {
    localStorage.setItem(storeKey, JSON.stringify(db));
    saved = true;
  } catch {
    saved = false;
  }
}
function analyze() {
  const stats = { filled: 0, needed: 0, gaps: [], preferences: [], backups: 0, days: {}, off: 0 };
  for (const d of dates(month)) {
    const a = inspect(db, d, db.months[month]?.[d]);
    stats.days[d] = a;
    stats.filled += a.filled;
    stats.needed += a.needed;
    stats.gaps.push(...a.gaps);
    stats.preferences.push(...a.preferences);
    for (const [k, v] of Object.entries(a.clean))
      stats.backups += v.filter((id) => !db.rules[k].owners.includes(id)).length;
    stats.off += vals(db.people).filter((e) => e.time[d]).length;
  }
  return stats;
}
// Any edit invalidates the affected approval and strips impossible duties.
// Gaps stay visible until the planner picks a replacement or accepts a repair.
function commit(fn, message, scope = month) {
  const before = summary.gaps.length;
  undo = JSON.stringify(db);
  fn();
  for (const [m, plan] of Object.entries(db.months)) {
    if (scope !== 'all' && m !== scope) continue;
    db.final[m] = false;
    for (const d of dates(m)) plan[d] = inspect(db, d, plan[d]).clean;
  }
  save();
  closeModal();
  render();
  const delta = summary.gaps.length - before;
  notify(
    message +
      (delta
        ? ` · ${Math.abs(delta)} ${delta > 0 ? 'new' : 'resolved'} gap${Math.abs(delta) > 1 ? 's' : ''}`
        : ''),
  );
}
function nav(target, filters = {}) {
  view = target;
  filter = filters;
  closeModal();
  render();
  window.scrollTo(0, 0);
}
function changeMonth(m) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m) || +m.slice(0, 4) < 1900 || +m.slice(0, 4) > 9999) return;
  month = m;
  filter = {};
  render();
}
function render() {
  const scroll = $('scroll');
  const prior =
    scroll && scroll.dataset.page === view && scroll.dataset.period === month
      ? [scroll.scrollTop, scroll.scrollLeft]
      : null;
  summary = analyze();
  const active = !!db.months[month];
  $('header').innerHTML =
    `<div class="bar"><div class="logo"><img src="logo.svg" width="35" alt="">Shiftwell</div><nav>${Object.entries(
      tabs,
    )
      .map(([k, ic]) => btn(k, 'nav:' + k, ic, k === view ? 'active' : ''))
      .join(
        '',
      )}</nav><div class="row tools"><span class="muted">${icon(saved ? 'CheckCheck' : 'CircleAlert', 16)} ${saved ? 'Saved locally' : 'Session only'}</span>${ib('help', 'CircleHelp', 'Planner guide')}<span class="avatar user">OM</span></div></div>`;
  const header = `<div class="pagehead"><div class="row"><h1>${{ Roster: 'Monthly roster', Coverage: 'Coverage', Team: 'Team & brands', Rules: 'Coverage rules', 'Time off': 'Time off' }[view]}</h1>${['Roster', 'Coverage'].includes(view) ? `<span class="pill ${db.final[month] ? 'green' : 'gold'}">${!active ? 'Not generated' : db.final[month] ? 'Final' : 'Draft'}</span>` : ''}</div>
 <div class="row actions">${undo ? ib('undo', 'Undo2', 'Undo last change') : ''}${view !== 'Team' ? `<div class="month">${ib('prev', 'ChevronLeft', 'Previous month')}<label>${icon('CalendarDays')} ${monthName()}<input id="period" type="month" aria-label="Planning month" min="1900-01" max="9999-12" value="${month}"></label>${ib('next', 'ChevronRight', 'Next month')}</div>` : ''}
 ${view === 'Team' ? btn('Add ' + { Employees: 'employee', Brands: 'brand', Processes: 'process', Pods: 'pod' }[section], 'edit:' + mapping[section], 'Plus', 'primary') : view === 'Rules' ? btn('Add rule', 'edit:rules', 'Plus', 'primary') : view === 'Time off' ? btn('Add holiday', 'holiday', 'Plus') + btn('Add time off', 'leave', 'Plus', 'primary') : btn('Export', 'export', 'Download', '', active ? '' : 'disabled') + btn('Generate roster', 'generate', 'Sparkles', 'primary')}</div></div>`;
  $('app').innerHTML =
    header +
    (view === 'Team'
      ? team()
      : view === 'Rules'
        ? rules()
        : view === 'Time off'
          ? timeOff()
          : !active
            ? empty(
                'No roster for ' + monthName(),
                'Generate a month using your latest availability and staffing rules.',
                btn('Generate roster', 'generate', 'Sparkles', 'primary'),
              )
            : stats() + schedule());
  if (prior && $('scroll')) {
    $('scroll').scrollTop = prior[0];
    $('scroll').scrollLeft = prior[1];
  }
}
const empty = (title, text, action = '') =>
  `<div class="empty"><h2>${title}</h2><p>${text}</p>${action}</div>`;
function stats() {
  const a = summary,
    miss = a.needed - a.filled;
  const metric = (iconName, color, label, n, sub, action) =>
    btn(
      `<span class="badge ${color}">${icon(iconName, 21)}</span><span>${label}<b>${n}</b><small>${sub}</small></span>`,
      action,
      '',
      'metric',
    );
  return `<div class="metrics">${metric('Users', 'blue', 'Employees', vals(db.people).length, vals(db.pods).length + ' pods · ' + vals(db.brands).length + ' brands', 'nav:Team')}${metric('ShieldCheck', 'green', 'Shift coverage', a.needed ? ((a.filled / a.needed) * 100).toFixed(2).replace(/\.00$/, '') + '%' : '—', a.filled + ' of ' + a.needed + ' positions filled', 'nav:Coverage')}${metric('TriangleAlert', miss ? 'red' : 'green', 'Coverage gaps', miss, miss ? 'Review missing staff' : 'All shifts covered', 'issues')}${metric('Umbrella', 'purple', 'Time off', a.off, 'Approved employee-days', 'nav:Time off')}</div>`;
}
function filterSelect(key, list, title) {
  return `<select data-filter="${key}" aria-label="${title}" class="${filter[key] ? 'selected' : ''}">${opt('', title, filter[key]) + options(named(list), filter[key])}</select>`;
}
const matches = (r) =>
  (!filter.brand || filter.brand === r.brand) && (!filter.proc || filter.proc === r.proc);
const inSearch = (name) => name.toLowerCase().includes((filter.q || '').toLowerCase());
const searchBox = (placeholder) =>
  `<div class="search">${icon('Search')}<input id="search" type="search" aria-label="${placeholder}" placeholder="${placeholder}" value="${esc(filter.q)}"></div>`;
function filters(type) {
  return `<div class="filters">${searchBox(type === 'Roster' || type === 'Employees' ? 'Find employee' : 'Find brand or process')}${filterSelect('pod', db.pods, 'All pods')}${filterSelect('brand', db.brands, 'All brands')}${filterSelect('proc', db.procs, 'All processes')}${type === 'Coverage' ? btn('Gaps only', 'gaps', 'ListFilter', filter.gaps ? 'selected' : '') : ''}${Object.values(filter).some(Boolean) ? btn('Clear', 'clear', '', 'link') : ''}</div>`;
}
function visibleRules() {
  return vals(db.rules).filter(
    (r) =>
      matches(r) &&
      (!filter.pod || db.brands[r.brand].pod === filter.pod) &&
      inSearch(db.brands[r.brand].name + ' ' + db.procs[r.proc].name) &&
      (!filter.gaps || summary.gaps.some((g) => g.r.id === r.id)),
  );
}
function visibleTeam() {
  return vals(db.people).filter(
    (e) =>
      inSearch(e.name) &&
      (!filter.pod || filter.pod === e.pod) &&
      (!(filter.brand || filter.proc) ||
        assigned(e).some(matches) ||
        vals(summary.days).some((a) => vals(a.busy[e.id] || {}).some(matches))),
  );
}
function workStatus(e, d) {
  const jobs = vals(summary.days[d].busy[e.id] || {}),
    why = absence(e, d);
  if (why) return why;
  if (jobs.length) return jobs.length === 2 ? 'Working' : jobs[0].slot;
  if (db.holidays[d]) return 'Holiday';
  return 'Available';
}
const codes = {
  Working: '✓',
  AM: 'A',
  PM: 'P',
  'Weekly off': '–',
  Holiday: 'H',
  'Planned leave': 'L',
  'Comp-off': 'C',
  Unavailable: '×',
  Available: '·',
  Gap: '!',
};
const tone = {
  Working: 'green',
  AM: 'mint',
  PM: 'mint',
  'Weekly off': 'off',
  Holiday: 'gold',
  'Planned leave': 'purple',
  'Comp-off': 'blue',
  Unavailable: 'red',
  Available: 'free',
  Gap: 'red',
};
function tile(st, label = codes[st], warn = false) {
  return `<span class="tile ${tone[st]} ${warn ? 'warn' : ''}">${label}</span>`;
}
function dayCell(e, d) {
  const st = workStatus(e, d),
    jobs = vals(summary.days[d].busy[e.id] || {});
  const warn = summary.days[d].gaps.some((g) => g.r.owners.includes(e.id));
  const details = jobs
    .map((r) => r.slot + ' ' + db.brands[r.brand].name + ' / ' + db.procs[r.proc].name)
    .join(', ');
  const title = esc(
    e.name +
      ' · ' +
      fmt(d) +
      ' · ' +
      st +
      ' ' +
      details +
      (warn ? ' · Uncovered responsibility' : ''),
  );
  return `<td><button class="cell ${jobs.length && (filter.brand || filter.proc) && !jobs.some(matches) ? 'dim' : ''}" data-act="day:${e.id}:${d}" title="${title}" aria-label="${title}">${tile(st, codes[st], warn)}</button></td>`;
}
function coverageCell(r, d) {
  const n = demand(db, r, d),
    c = summary.days[d].clean[r.id]?.length || 0;
  const title = esc(
    fmt(d) +
      ' · ' +
      db.brands[r.brand].name +
      ' · ' +
      db.procs[r.proc].name +
      ' ' +
      r.slot +
      ' · ' +
      (n ? c + '/' + n : 'Closed'),
  );
  return `<td><button class="cell" data-act="duty:${r.id}:${d}" title="${title}" aria-label="${title}">${tile(!n ? 'Weekly off' : c < n ? 'Gap' : 'Working', n ? c + '/' + n : '–')}</button></td>`;
}
function schedule() {
  const roster = view === 'Roster',
    list = roster ? visibleTeam() : visibleRules(),
    ds = dates(month);
  const legend = roster
    ? Object.keys(codes)
        .filter((k) => k !== 'Gap')
        .map((k) => `<span>${tile(k)}${k}</span>`)
        .join('')
    : '<span>Filled / required</span><span>' +
      tile('Working', '1/1') +
      ' Covered</span><span>' +
      tile('Gap', '0/1') +
      ' Gap</span><span>' +
      tile('Weekly off') +
      ' Closed</span>';
  const rows = list
    .map(
      (v) =>
        `<tr><th scope="row">${roster ? btn(person(v), 'employee:' + v.id, '', 'name') : btn(`<span><strong>${brand(v)}</strong><small>${proc(v)} · ${v.slot}</small></span>`, 'edit:rules:' + v.id, '', 'name')}</th>${ds.map((d) => (roster ? dayCell(v, d) : coverageCell(v, d))).join('')}</tr>`,
    )
    .join('');
  return `<section class="panel">${filters(view)}<div class="legends">${legend}${roster ? '<span><i class="corner"></i>Coverage gap</span>' : ''}</div>
 <div class="gridscroll" id="scroll" data-page="${view}" data-period="${month}"><table class="grid ${roster ? '' : 'cov'}"><thead><tr><th>${roster ? 'Employee' : 'Brand / process'} <span class="count">${list.length}</span></th>${ds.map((d) => `<th class="${db.holidays[d] ? 'holiday' : weekday(d) === 0 ? 'sun' : ''}" title="${esc(db.holidays[d] || fmt(d))}"><small>${days[weekday(d)]}</small>${+d.slice(8)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>${list.length ? '' : empty('No matching rows', 'Try clearing the filters.', btn('Clear filters', 'clear'))}</div>
 <div class="foot row"><span>${summary.backups} relief shifts · ${summary.preferences.length} preference exceptions</span><div class="row">${btn('Review issues', 'issues', 'Activity')}${btn(db.final[month] ? 'Reopen draft' : 'Finalize roster', 'final', 'CheckCheck', 'primary')}</div></div></section>`;
}

const mapping = { Employees: 'people', Brands: 'brands', Processes: 'procs', Pods: 'pods' };
function table(headers, rows) {
  return `<div class="wrap"><table class="list"><thead><tr>${headers.map((x) => '<th>' + x + '</th>').join('')}</tr></thead><tbody>${rows.map((row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>').join('')}</tbody></table>${!rows.length ? empty('No entries', 'Add a record or adjust your filters.') : ''}</div>`;
}
const editButton = (k, id) => ib('edit:' + k + ':' + id, 'Pencil', 'Edit record');
function team() {
  const k = mapping[section],
    employees = k === 'people';
  const rows = (employees ? visibleTeam() : vals(db[k])).map((x) => {
    let body;
    const rules = vals(db.rules);
    if (employees)
      body = [
        btn(person(x), 'employee:' + x.id, '', 'name'),
        assigned(x)
          .map((r) => brand(r) + ' · ' + proc(r) + ' ' + r.slot)
          .join('<br>') || (x.skills.length ? 'Pod relief' : 'Unassigned'),
        x.off.map((i) => days[i]).join(', ') || 'None',
        days[x.pref] || '—',
        x.slots.join(' + '),
      ];
    if (k === 'brands')
      body = [
        esc(x.name),
        byId('pods', x.pod),
        rules
          .filter((r) => r.brand === x.id)
          .map((r) => btn(proc(r) + ' · ' + r.slot, 'edit:rules:' + r.id, '', 'link'))
          .join(' ') || 'No rules',
        Array.from(new Set(rules.filter((r) => r.brand === x.id).flatMap((r) => r.owners)))
          .map((id) => byId('people', id))
          .join(', ') || 'No direct owners',
      ];
    if (k === 'pods')
      body = [
        esc(x.name),
        esc(x.lead),
        vals(db.people).filter((e) => e.pod === x.id).length,
        vals(db.brands).filter((e) => e.pod === x.id).length,
        btn('View roster', 'pod:' + x.id, 'CalendarDays'),
      ];
    if (k === 'procs')
      body = [
        esc(x.name),
        rules.filter((r) => r.proc === x.id).length,
        btn('View coverage', 'proc:' + x.id, 'Gauge'),
      ];
    return [...body, editButton(k, x.id)];
  });
  return `<section class="panel"><div class="filters">${Object.keys(mapping)
    .map((n) =>
      btn(n + ' · ' + vals(db[mapping[n]]).length, 'tab:' + n, '', n === section ? 'selected' : ''),
    )
    .join(
      '',
    )}</div>${employees ? filters(section) : ''}${table([...{ people: ['Employee / pod', 'Direct assignments', 'Weekly off', 'Preferred off', 'Availability'], brands: ['Brand', 'Pod', 'Processes', 'Direct owners'], pods: ['Pod', 'Lead', 'Employees', 'Brands', 'Schedule'], procs: ['Process', 'Rules', 'Schedule'] }[k], 'Edit'], rows)}</section>`;
}
function rules() {
  return `<section class="panel">${filters('Rules')}${table(
    ['Brand', 'Process', 'Hours', 'Calendar', 'Minimum', 'Direct owners', 'Edit'],
    visibleRules().map((r) => [
      btn(brand(r), 'brand:' + r.brand, '', 'link'),
      proc(r),
      r.slot,
      cal[r.calendar],
      r.min +
        Object.entries(r.week)
          .map(([k, v]) => '<small>' + days[k] + ' · ' + v + '</small>')
          .join('') +
        Object.entries(r.special)
          .filter(([k]) => k.startsWith(month))
          .map(([k, v]) => '<small>' + fmt(k) + ' · ' + v + '</small>')
          .join(''),
      r.owners.map((id) => byId('people', id)).join(', ') ||
        '<span class="pill red">Unassigned</span>',
      editButton('rules', r.id),
    ]),
  )}</section>`;
}
function timeOff() {
  const ds = dates(month);
  return `<div class="split"><section class="panel"><h2>Approved time off</h2>${table(
    ['Date', 'Employee', 'Type', ''],
    ds.flatMap((d) =>
      vals(db.people)
        .filter((e) => e.time[d])
        .map((e) => [
          fmt(d),
          person(e),
          tile(e.time[d]) + ' ' + e.time[d],
          editButton('time', e.id + ':' + d),
        ]),
    ),
  )}</section><section class="panel"><h2>Public holidays</h2>${table(
    ['Date', 'Holiday', ''],
    ds
      .filter((d) => db.holidays[d])
      .map((d) => [fmt(d), esc(db.holidays[d]), ib('holiday:' + d, 'Pencil', 'Edit holiday')]),
  )}<p>Always-open processes still require staff on holidays. Date overrides take priority.</p></section></div>`;
}
function closeModal() {
  if ($('modal').open) $('modal').close();
  $('modal').innerHTML = '';
}
function modal(title, html, footer = '', submit, wide = false) {
  const el = $('modal');
  el.className = wide ? 'wide' : '';
  el.innerHTML = `<form id="form"><div class="row modalhead"><h2>${title}</h2>${ib('close', 'X', 'Close')}</div><div class="body">${html}<div id="error" role="alert"></div></div>${footer ? '<div class="row modalfoot">' + footer + '</div>' : ''}</form>`;
  $('form').onsubmit = (ev) => {
    ev.preventDefault();
    if (submit) submit(Object.fromEntries(new FormData(ev.target)), new FormData(ev.target));
  };
  if (!el.open) el.showModal();
  el.querySelector('.body').scrollTop = 0;
}
const submitBtn = (label = 'Save changes', left = '') =>
  left + btn('Cancel', 'close') + `<button class="primary" type="submit">${label}</button>`;
const err = (s) => {
  $('error').textContent = s;
  $('error').scrollIntoView({ block: 'nearest' });
};
const note = (s, warn = false) => `<div class="note ${warn ? 'warning' : ''}">${s}</div>`;
const line = (a, b) => `<div class="line"><span>${a}</span>${b}</div>`;
const dutyLabel = (r) => `<strong>${brand(r)}</strong><small>${proc(r)} · ${r.slot}</small>`;
const input = (name, val = '', type = 'text', attr = 'required') =>
  `<input name="${name}" type="${type}" value="${esc(val)}" ${attr}>`;
const pair = (...items) => `<div class="pair">${items.join('')}</div>`;
const checkboxes = (key, obj, chosen) =>
  `<div class="checks">${Object.entries(obj)
    .map(
      ([id, name]) =>
        `<label><input type="checkbox" name="${key}" value="${id}" ${chosen.map(String).includes(id) ? 'checked' : ''}>${esc(name)}</label>`,
    )
    .join('')}</div>`;
function employee(id) {
  const e = db.people[id],
    ds = dates(month);
  const total = ds.filter((d) => summary.days[d].busy[id]).length;
  modal(
    esc(e.name),
    `<p>${byId('pods', e.pod)} pod · Lead ${esc(db.pods[e.pod].lead)} · ${total} workdays in ${monthName()}</p>
 <h3>Direct allocations</h3>${
   assigned(e)
     .map((r) => line(dutyLabel(r), editButton('rules', r.id)))
     .join('') || 'No direct allocations'
 }
 <h3>Relief skills</h3>${e.skills.map((k) => byId('procs', k)).join(', ') || 'None'}
 <h3>Daily plan</h3>${
   !db.months[month]
     ? 'Generate this month to see assignments.'
     : ds
         .map((d) =>
           line(
             fmt(d) +
               ' · ' +
               workStatus(e, d) +
               '<small>' +
               vals(summary.days[d].busy[id] || {})
                 .map((r) => brand(r) + ' ' + proc(r) + ' ' + r.slot)
                 .join('<br>') +
               '</small>',
             ib('day:' + id + ':' + d, 'Pencil', 'Edit date'),
           ),
         )
         .join('')
 }`,
    btn('Edit employee', 'edit:people:' + id, 'Pencil') +
      btn('Add time off', 'leave:' + id, 'Umbrella', 'primary'),
  );
}
function day(id, d) {
  const e = db.people[id],
    a = summary.days[d],
    jobs = vals(a.busy[id] || {});
  const possible = a.gaps.filter((g) => !block(db, e, g.r, d) && !a.busy[id]?.[g.r.slot]);
  const missed = a.gaps.filter((g) => g.r.owners.includes(id));
  modal(
    esc(e.name),
    `<p>${fmt(d)} · ${byId('pods', e.pod)} pod</p>${note(workStatus(e, d) + (db.holidays[d] ? ' · ' + esc(db.holidays[d]) : '') + (jobs.length && e.pref === weekday(d) ? ' · Preferred off overridden' : ''))}
 ${jobs.map((r) => line(dutyLabel(r), btn('Reassign', 'duty:' + r.id + ':' + d))).join('')}
 ${missed.length ? '<h3>Uncovered responsibilities</h3>' + missed.map(({ r }) => line(dutyLabel(r), btn('Resolve', 'duty:' + r.id + ':' + d))).join('') : ''}
 ${possible.length ? '<h3>Open shifts this person can cover</h3>' + possible.map(({ r }) => line(dutyLabel(r), btn('Assign', 'assign:' + r.id + ':' + d + ':' + id))).join('') : ''}`,
    btn('Full month', 'employee:' + id, 'CalendarDays') +
      btn(
        e.time[d] ? 'Edit time off' : 'Add time off',
        'leave:' + id + ':' + d,
        'Umbrella',
        'primary',
      ),
  );
}
function duty(k, d) {
  const r = db.rules[k],
    a = summary.days[d],
    ids = a.clean[k] || [],
    n = demand(db, r, d);
  const pool = vals(db.people).filter(
    (e) =>
      !ids.includes(e.id) &&
      (r.owners.includes(e.id) || (e.pod === db.brands[r.brand].pod && e.skills.includes(r.proc))),
  );
  const reason = (e) => {
    const other = a.busy[e.id]?.[r.slot];
    return (
      block(db, e, r, d) ||
      (other ? 'Busy at ' + db.brands[other.brand].name + ' · ' + db.procs[other.proc].name : '')
    );
  };
  pool.sort(
    (a, b) =>
      Number(!!reason(a)) - Number(!!reason(b)) ||
      Number(!r.owners.includes(a.id)) - Number(!r.owners.includes(b.id)),
  );
  modal(
    brand(r) + ' · ' + r.slot,
    `<p>${proc(r)} · ${fmt(d)} · ${cal[r.calendar]}</p>
 ${note(n ? ids.length + ' of ' + n + ' required positions filled' : 'Closed on this date', ids.length < n)}
 ${ids.map((id) => line(person(db.people[id], r.owners.includes(id) ? 'Direct allocation' : 'Pod relief'), btn('Remove', 'remove:' + k + ':' + d + ':' + id, '', 'danger'))).join('')}
 ${n ? `<h3>Eligible staff & availability</h3>${ids.length === n ? '<p>Remove an assignment to release a position.</p>' : ''}${pool.map((e) => line(person(e, (r.owners.includes(e.id) ? 'Direct' : 'Pod relief') + (e.pref === weekday(d) ? ' · Prefers off' : '')), reason(e) ? '<span class="reason">' + esc(reason(e)) + '</span>' : ids.length < n ? btn('Assign', 'assign:' + k + ':' + d + ':' + e.id, 'Plus', 'primary') : 'Available')).join('') || '<p>No other trained staff. Add an owner or qualify a pod backup.</p>'}` : ''}`,
    btn('Edit rule', 'edit:rules:' + k, 'Pencil') +
      (ids.length < n
        ? btn('Repair day', 'repair:' + d, 'RefreshCw', 'primary')
        : btn('Done', 'close', '', 'primary')),
  );
}
function issues() {
  const gaps = summary.gaps;
  modal(
    'Roster review',
    note(
      gaps.length
        ? 'Finalization blocked. ' + gaps.length + ' staffing requirements are short.'
        : 'Every required position is covered.',
      !!gaps.length,
    ) +
      gaps
        .map(({ r, d, count, n }) =>
          line(
            dutyLabel(r) + '<small>' + fmt(d) + ' · ' + count + '/' + n + ' filled</small>',
            btn('Resolve', 'duty:' + r.id + ':' + d, '', 'primary'),
          ),
        )
        .join('') +
      `<h3>Preferred days off · ${summary.preferences.length} exceptions</h3><p>These are advisory. Fixed weekly offs and approved time off are always protected.</p>` +
      summary.preferences
        .map(({ id, d }) =>
          line(person(db.people[id], fmt(d)), btn('Review', 'day:' + id + ':' + d)),
        )
        .join(''),
    gaps.length
      ? btn('Show gaps', 'showgaps') + btn('Repair affected days', 'repair', 'RefreshCw', 'primary')
      : btn('Done', 'close', '', 'primary'),
  );
}
function planDialog(repair, d) {
  const old = db.months[month] || {};
  const daysToFix = repair ? (d ? [d] : [...new Set(summary.gaps.map((g) => g.d))]) : dates(month);
  const next = generate(db, month, repair ? old : {}, daysToFix);
  let before = 0,
    after = 0,
    removed = 0,
    added = 0,
    changes = [];
  for (const date of daysToFix) {
    const a = inspect(db, date, old[date]),
      b = inspect(db, date, next[date]);
    before += a.needed - a.filled;
    after += b.needed - b.filled;
    for (const r of vals(db.rules)) {
      const from = a.clean[r.id] || [],
        to = b.clean[r.id] || [];
      const minus = from.filter((id) => !to.includes(id)),
        plus = to.filter((id) => !from.includes(id));
      removed += minus.length;
      added += plus.length;
      if ((plus.length || minus.length) && changes.length < 12)
        changes.push(
          line(
            dutyLabel(r) + '<small>' + fmt(date) + '</small>',
            '<span>' +
              minus
                .map((id) => '− ' + byId('people', id))
                .concat(plus.map((id) => '+ ' + byId('people', id)))
                .join('<br>') +
              '</span>',
          ),
        );
    }
  }
  modal(
    repair ? 'Repair coverage' : 'Generate roster',
    `<p>${monthName()} · ${daysToFix.length} day${daysToFix.length === 1 ? '' : 's'} · Entire team</p>${note(`${before} open before · ${after} after<br>${added} assignments added · ${removed} removed`, after > 0)}
 <p>${repair ? 'Only affected dates are optimized. Existing assignments are kept where possible.' : 'Rebuilds this month from current rules. Manual shift changes may be replaced. Approved time off stays in place.'}</p>${after ? '<p>Some shifts still need staff. Review eligibility and availability before finalizing.</p>' : ''}
 ${changes.length ? '<h3>Assignment changes · first ' + changes.length + '</h3>' + changes.join('') : '<p>No assignments would change.</p>'}`,
    submitBtn(repair ? 'Apply repair' : 'Generate roster'),
    () =>
      commit(
        () => {
          db.months[month] = next;
        },
        repair ? 'Repair applied' : 'Roster generated',
      ),
  );
}

function leave(id = Object.keys(db.people)[0], d = month + '-01') {
  if (!id) return notify('Add an employee first');
  const existing = db.people[id].time[d];
  modal(
    existing ? 'Edit time off' : 'Add time off',
    field('Employee', select('person', named(db.people), id)) +
      pair(field('From', input('start', d, 'date')), field('Through', input('end', d, 'date'))) +
      field('Type', select('kind', Object.fromEntries(timeTypes.map((t) => [t, t])), existing)) +
      '<div id="impact"></div>',
    submitBtn(
      'Approve time off',
      existing ? btn('Clear', 'clearleave:' + id + ':' + d, 'Trash2', 'danger') : '',
    ),
    (f) => {
      const range = dateRange(f.start, f.end);
      if (!range.length) return err('Choose 1–366 days in chronological order.');
      commit(
        () => {
          if (existing) delete db.people[id].time[d];
          for (const day of range) db.people[f.person].time[day] = f.kind;
        },
        'Time off approved',
        'all',
      );
      if (summary.gaps.some((g) => range.includes(g.d))) issues();
    },
  );
  const preview = () => {
    const f = Object.fromEntries(new FormData($('form'))),
      ds = dateRange(f.start, f.end);
    const affected = ds.flatMap((day) =>
      vals(inspect(db, day, db.months[day.slice(0, 7)]?.[day]).busy[f.person] || {}).map((r) =>
        line(dutyLabel(r), fmt(day)),
      ),
    );
    $('impact').innerHTML =
      note(
        affected.length
          ? affected.length + ' scheduled shifts will lose coverage.'
          : 'No scheduled duties will be removed.',
        affected.length > 0,
      ) +
      affected.slice(0, 10).join('') +
      '<small>Existing exceptions in this range will be replaced. Clearing time off restores eligibility. Use repair to fill vacated shifts.</small>';
  };
  $('form').oninput = (ev) => {
    const el = $('form').elements;
    if (ev.target.name === 'start' && el.start.value > el.end.value) el.end.value = el.start.value;
    preview();
  };
  preview();
}
function dateRange(a, b) {
  if (!a || !b || a > b) return [];
  const out = [];
  for (let t = Date.parse(a); t <= Date.parse(b); t += 86400000) {
    if (out.length >= 366) return [];
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}
function holiday(d) {
  modal(
    d ? 'Edit holiday' : 'Add holiday',
    field('Name', input('title', db.holidays[d])) +
      field('Date', input('date', d || month + '-01', 'date')) +
      note('Changes apply to all calendars. Date-specific staffing overrides remain in force.'),
    submitBtn('Save holiday', d ? btn('Remove', 'delholiday:' + d, 'Trash2', 'danger') : ''),
    (f) => {
      if (!f.title.trim()) return err('Enter a holiday name.');
      if (f.date !== d && db.holidays[f.date]) return err('A holiday already exists on this date.');
      commit(
        () => {
          if (d) delete db.holidays[d];
          db.holidays[f.date] = f.title.trim();
        },
        'Holiday saved',
        'all',
      );
    },
  );
}
function overrideRow(d = '', n = 1) {
  return `<div class="row override">${input('date', d, 'date', 'required aria-label="Override date"')}${input('amount', n, 'number', 'required min="0" max="99" aria-label="Override minimum"')}${ib('removeRow', 'X', 'Remove override')}</div>`;
}
function edit(k, id) {
  const x = db[k][id] || {},
    title = { people: 'employee', brands: 'brand', procs: 'process', pods: 'pod', rules: 'rule' }[
      k
    ];
  if ((k === 'people' || k === 'brands') && !vals(db.pods).length)
    return notify('Create a pod in Team first');
  if (k === 'rules' && (!vals(db.brands).length || !vals(db.procs).length))
    return notify('Create a brand and process in Team first');
  let form =
    k === 'rules' ? '' : field('Name', input('title', x.name, 'text', 'required maxlength="55"'));
  if (['people', 'brands'].includes(k)) form += field('Pod', select('pod', named(db.pods), x.pod));
  if (k === 'pods') form += field('Pod lead', input('lead', x.lead));
  if (k === 'people')
    form += `<h3>Fixed weekly offs</h3>${checkboxes('off', days, x.off || [0])}${field('Preferred off · optional', select('pref', { '-1': 'None', ...days }, x.pref ?? -1))}<h3>Available shifts</h3>${checkboxes('slots', { AM: 'AM · 09–13', PM: 'PM · 14–18' }, x.slots || ['AM', 'PM'])}<h3>Relief skills within this pod</h3>${checkboxes('skills', named(db.procs), x.skills || [])}<p>Direct owners are assigned in Rules. Relief skills authorize additional cover across the selected pod.</p>`;
  if (k === 'rules')
    form =
      pair(
        field('Brand', select('brand', named(db.brands), x.brand)),
        field('Process', select('proc', named(db.procs), x.proc)),
      ) +
      pair(
        field('Shift', select('slot', { AM: 'AM · 09–13', PM: 'PM · 14–18' }, x.slot)),
        field('Minimum staff', input('min', x.min ?? 1, 'number', 'required min="1" max="99"')),
      ) +
      field('Operating calendar', select('calendar', cal, x.calendar)) +
      `<h3>Weekday minimums</h3><small>Blank uses the default. Zero closes an operating day.</small><div class="week">${days.map((day, i) => field(day, input('w' + i, x.week?.[i], 'number', 'min="0" max="99" placeholder="–"'))).join('')}</div><h3>Date overrides</h3><small>Overrides take priority over closures. Set zero to close.</small><div id="overrides">${Object.entries(
        x.special || {},
      )
        .map(([d, n]) => overrideRow(d, n))
        .join(
          '',
        )}</div>${btn('Add date', 'addRow', 'Plus', 'link')}<h3>Direct owners</h3>${checkboxes('owners', named(db.people), x.owners || [])}<small>Each selected owner is qualified for this process. Pod relief is configured in Team.</small>`;
  modal(
    (id ? 'Edit ' : 'Add ') + title,
    form +
      note(
        'Saving revalidates generated months and reopens final rosters. Use Review issues to refill gaps.',
      ),
    submitBtn(
      'Save changes',
      id ? btn('Delete', 'delete:' + k + ':' + id, 'Trash2', 'danger') : '',
    ),
    (f, fd) => {
      const record = { id: id || 'v' + Date.now() };
      if (k !== 'rules') {
        record.name = f.title.trim();
        if (
          !record.name ||
          vals(db[k]).some((y) => y.id !== id && y.name.toLowerCase() === record.name.toLowerCase())
        )
          return err('Enter a unique name.');
      }
      if (k === 'people' || k === 'brands') record.pod = f.pod;
      if (k === 'people')
        Object.assign(record, {
          time: x.time || {},
          pref: +f.pref,
          off: fd.getAll('off').map(Number),
          slots: fd.getAll('slots'),
          skills: fd.getAll('skills'),
        });
      if (k === 'pods') {
        if (!f.lead.trim()) return err('Enter a pod lead.');
        record.lead = f.lead.trim();
      }
      if (k === 'rules') {
        if (
          vals(db.rules).some(
            (y) => y.id !== id && y.brand === f.brand && y.proc === f.proc && y.slot === f.slot,
          )
        )
          return err('This brand, process and shift already have a rule. Edit that rule instead.');
        Object.assign(record, {
          brand: f.brand,
          proc: f.proc,
          slot: f.slot,
          calendar: f.calendar,
          min: +f.min,
          owners: fd.getAll('owners'),
          week: {},
          special: {},
        });
        days.forEach((_, i) => {
          if (f['w' + i] !== '') record.week[i] = +f['w' + i];
        });
        const dates = fd.getAll('date');
        if (new Set(dates).size !== dates.length) return err('Use one override per date.');
        dates.forEach((d, i) => (record.special[d] = +fd.getAll('amount')[i]));
      }
      commit(
        () => {
          db[k][record.id] = record;
        },
        'Changes saved',
        'all',
      );
    },
    true,
  );
}
function removeRecord(k, id) {
  if (
    (k === 'pods' && [...vals(db.people), ...vals(db.brands)].some((x) => x.pod === id)) ||
    (k === 'brands' && vals(db.rules).some((r) => r.brand === id)) ||
    (k === 'procs' && vals(db.rules).some((r) => r.proc === id))
  )
    return err('This entry is in use. Reassign or remove dependent records first.');
  modal(
    'Delete this record?',
    note(
      'Related assignments will be cleared in every generated month. This will reopen final rosters.',
      true,
    ),
    submitBtn('Delete record'),
    () =>
      commit(
        () => {
          delete db[k][id];
          if (k === 'people')
            for (const r of vals(db.rules)) r.owners = r.owners.filter((i) => i !== id);
          if (k === 'procs')
            for (const e of vals(db.people)) e.skills = e.skills.filter((i) => i !== id);
        },
        'Record deleted',
        'all',
      ),
  );
}
function exportCSV(type) {
  const data = [
    type === 'coverage'
      ? ['Date', 'Brand', 'Process', 'Shift', 'Required', 'Filled', 'Missing', 'Staff']
      : ['Date', 'Employee', 'Pod', 'Status', 'AM', 'PM', 'Holiday', 'Preference exception'],
  ];
  for (const [d, a] of Object.entries(summary.days)) {
    if (type === 'coverage')
      for (const r of vals(db.rules)) {
        const staff = (a.clean[r.id] || []).map((id) => db.people[id].name),
          n = demand(db, r, d);
        data.push([
          d,
          db.brands[r.brand].name,
          db.procs[r.proc].name,
          r.slot,
          n,
          staff.length,
          n - staff.length,
          staff.join(' | '),
        ]);
      }
    else
      for (const e of vals(db.people)) {
        const job = (r) => (r ? db.brands[r.brand].name + ' / ' + db.procs[r.proc].name : '');
        data.push([
          d,
          e.name,
          db.pods[e.pod].name,
          workStatus(e, d),
          job(a.busy[e.id]?.AM),
          job(a.busy[e.id]?.PM),
          db.holidays[d] || '',
          a.preferences.some((x) => x.id === e.id) ? 'Yes' : '',
        ]);
      }
  }
  const safe = (v) =>
    '"' + (/^[\s]*[=+@-]/.test(String(v)) ? "'" : '') + String(v).replaceAll('"', '""') + '"';
  const link = document.createElement('a');
  link.download = `shiftwell-${month}-${type}-${db.final[month] ? 'final' : 'draft'}.csv`;
  link.href = URL.createObjectURL(
    new Blob(['\ufeff' + data.map((row) => row.map(safe).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  closeModal();
}
function help() {
  modal(
    'Planner guide',
    `<h3>1. Generate a month</h3><p>Choose a month and generate the roster. Each person can work one AM and one PM duty per day. A dot means available without a duty.</p><h3>2. Review exceptions</h3><p>Open Coverage gaps for missing positions. Assign a trained backup or repair affected dates. A fixed off blocks scheduling. A preferred off can be overridden for coverage.</p><h3>3. Try a change</h3><p>In January 2027, click Aanya Shah on 7 January. Add leave and check both Bloom &amp; Co duties. Repair just that day. The separate 19 January shortage needs more staff.</p><h3>4. Manage data</h3><p>Set relief skills in Team and direct owners in Rules. Brand and process filters show matching people with their other work dimmed. Totals and exports cover the company.</p>${note('This fictional workspace is saved only in this browser. Reset replaces local edits.')}`,
    btn('Reset sample', 'reset', 'RotateCcw') + btn('Got it', 'close', '', 'primary'),
  );
}
document.addEventListener('click', (ev) => {
  if (ev.target.id === 'period' && ev.target.showPicker) {
    try {
      ev.target.showPicker();
    } catch {}
  }
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const [a, x, y, z] = b.dataset.act.split(':');
  switch (a) {
    case 'nav':
      if (x === 'Team') section = 'Employees';
      nav(x);
      break;
    case 'prev':
    case 'next': {
      const dt = new Date(month + '-01T00:00:00Z');
      dt.setUTCMonth(dt.getUTCMonth() + (a === 'prev' ? -1 : 1));
      changeMonth(dt.toISOString().slice(0, 7));
      break;
    }
    case 'help':
      help();
      break;
    case 'tab':
      section = x;
      filter = {};
      render();
      break;
    case 'brand':
      nav('Coverage', { brand: x });
      break;
    case 'proc':
      nav('Coverage', { proc: x });
      break;
    case 'pod':
      nav('Roster', { pod: x });
      break;
    case 'clear':
      filter = {};
      render();
      break;
    case 'close':
      closeModal();
      break;
    case 'employee':
      employee(x);
      break;
    case 'day':
      day(x, y);
      break;
    case 'leave':
      leave(x, y);
      break;
    case 'holiday':
      holiday(x);
      break;
    case 'delholiday':
      commit(() => delete db.holidays[x], 'Holiday removed', 'all');
      break;
    case 'clearleave':
      commit(() => delete db.people[x].time[y], 'Time off cleared', 'all');
      break;
    case 'edit':
      x === 'time' ? leave(y, z) : edit(x, y);
      break;
    case 'delete':
      removeRecord(x, y);
      break;
    case 'addRow':
      $('overrides').insertAdjacentHTML('beforeend', overrideRow());
      break;
    case 'removeRow':
      b.closest('.override').remove();
      break;
    case 'issues':
      issues();
      break;
    case 'gaps':
      filter.gaps = !filter.gaps;
      render();
      break;
    case 'showgaps':
      nav('Coverage', { gaps: true });
      break;
    case 'duty':
      duty(x, y);
      break;
    case 'remove':
      commit(() => {
        const p = db.months[month][y];
        p[x] = p[x].filter((i) => i !== z);
      }, 'Shift released');
      duty(x, y);
      break;
    case 'assign': {
      const r = db.rules[x],
        p = db.months[month][y],
        e = db.people[z];
      if (
        block(db, e, r, y) ||
        summary.days[y].busy[z]?.[r.slot] ||
        (p[x]?.length || 0) >= demand(db, r, y)
      )
        return notify('Assignment is no longer available');
      commit(() => {
        (p[x] ??= []).push(z);
      }, 'Shift assigned');
      break;
    }
    case 'generate':
      planDialog(false);
      break;
    case 'repair':
      planDialog(true, x);
      break;
    case 'undo':
      if (undo) {
        db = JSON.parse(undo);
        undo = null;
        save();
        render();
        notify('Last change undone');
      }
      break;
    case 'reset':
      modal(
        'Restore sample data?',
        note('All locally saved months, rules and team edits will be replaced.', true),
        submitBtn('Restore sample'),
        () => {
          db = sample();
          month = '2027-01';
          db.months[month] = generate(db, month);
          undo = null;
          save();
          nav('Roster');
        },
      );
      break;
    case 'final':
      if (summary.gaps.length) issues();
      else {
        db.final[month] = !db.final[month];
        undo = null;
        save();
        render();
        notify(
          db.final[month] ? 'Roster finalized · future edits reopen the draft' : 'Reopened draft',
        );
      }
      break;
    case 'export':
      modal(
        'Export ' + monthName(),
        '<p>Company-wide CSV files include all rows regardless of filters.</p>' +
          line('Employee roster', btn('Download', 'csv:roster', 'Download')) +
          line('Coverage audit', btn('Download', 'csv:coverage', 'Download')),
      );
      break;
    case 'csv':
      exportCSV(x);
      break;
  }
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.id === 'period') changeMonth(el.value);
  if (el.dataset.filter) {
    filter[el.dataset.filter] = el.value;
    render();
  }
});
document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'search') return;
  const pos = ev.target.selectionStart;
  filter.q = ev.target.value;
  render();
  $('search').focus();
  $('search').setSelectionRange(pos, pos);
});
window.addEventListener('storage', (e) => {
  if (e.key === storeKey && e.newValue) {
    db = JSON.parse(e.newValue);
    undo = null;
    closeModal();
    render();
    notify('Updated from another tab');
  }
});
render();
