const STATUS_LABEL = {
  open: 'Open',
  draft: 'Draft',
  queued: 'Merge queue',
};

// Minimal stroke-based pull-request icon, reused for every status so the only
// visual difference between states is color (+ dashed stroke for drafts).
function prIconSvg(status) {
  const dashed = status === 'draft' ? ' stroke-dasharray="2.2 2.2"' : '';
  return `
    <svg class="pr-icon ${status}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
      <circle cx="4" cy="3" r="1.8"${status === 'draft' ? ' stroke-dasharray="0"' : ''} />
      <circle cx="4" cy="13" r="1.8" />
      <circle cx="12" cy="5" r="1.8" />
      <path d="M4 4.8V11.2"${dashed} />
      <path d="M4 6.8c0 2.6 3.4 2.6 3.4 2.6H10.5" />
      <path d="M12 6.8v0" />
    </svg>
  `;
}

const REVIEW_LABEL = {
  approved: 'Approved',
  changes_requested: 'Changes requested',
  review_required: 'Review required',
};

// Small stroke-based badge showing where review sits, independent of the PR's
// own open/draft/queued status icon. Omitted entirely when GitHub has no
// review decision for the PR (e.g. no reviewers requested).
function reviewIconSvg(reviewDecision) {
  if (!reviewDecision) return '';

  const shapesByDecision = {
    approved: '<path d="M5.2 8.2l2 2 3.6-4" />',
    changes_requested: '<path d="M8 5.2v3.2" /><circle cx="8" cy="11" r="0.6" fill="currentColor" stroke="none" />',
    review_required: '',
  };
  const dashed = reviewDecision === 'review_required' ? ' stroke-dasharray="2 2"' : '';

  return `
    <span class="review-badge ${reviewDecision}" title="${escapeAttr(REVIEW_LABEL[reviewDecision] || reviewDecision)}">
      <svg class="review-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="8" cy="8" r="6.5"${dashed} />
        ${shapesByDecision[reviewDecision] || ''}
      </svg>
    </span>
  `;
}

// Unread @mentions, keyed by "owner/repo#number". Populated from GitHub's own
// notification inbox (see loadMentions) so we piggyback on its read/unread
// state rather than tracking it ourselves.
let mentionedKeys = new Set();

function isMentioned(pr) {
  return mentionedKeys.has(`${pr.repo}#${pr.number}`);
}

function mentionBadgeSvg() {
  return `
    <span class="mention-badge" title="Unread activity: mention, reply, or review request">
      <svg viewBox="0 0 16 16" fill="currentColor" stroke="none">
        <path d="M8 2C4.4 2 1.5 4.4 1.5 7.4c0 1.7.95 3.2 2.45 4.2-.1.85-.45 1.6-1 2.25a.35.35 0 0 0 .3.57c1.2-.15 2.3-.6 3.2-1.3.5.1 1 .15 1.55.15 3.6 0 6.5-2.4 6.5-5.4S11.6 2 8 2z" />
      </svg>
    </span>
  `;
}

// "just now", "5 min ago", "3 hours ago" (same day), "yesterday at 14:40",
// "4 days ago", then a plain date past a month.
function formatWhen(iso) {
  const date = new Date(iso);
  const now = new Date();
  const minutes = Math.floor((now - date) / 60000);
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (days === 0) {
    const hours = Math.floor(minutes / 60);
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  if (days === 1) return `yesterday at ${time}`;
  if (days < 30) return `${days} days ago`;
  return date.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

// Two-line card: icon | title (up to 2 lines) | ready time | mention | review.
// The open/draft/queued status shows through the icon and border color.
// Drafts get no ready time, since they aren't ready yet.
function renderPrCard(pr) {
  const tooltip = `${pr.title} #${pr.number}\n${pr.headRefName}\n${STATUS_LABEL[pr.status] || pr.status}`;
  const when =
    pr.status !== 'draft' && pr.readyAt
      ? `<span class="pr-when" title="Ready for review since ${escapeAttr(new Date(pr.readyAt).toLocaleString())}">${escapeHtml(formatWhen(pr.readyAt))}</span>`
      : '<span class="pr-when"></span>';
  return `
    <a class="pr-card ${pr.status}" href="${escapeAttr(pr.url)}" target="_blank" rel="noopener noreferrer" title="${escapeAttr(tooltip)}">
      ${prIconSvg(pr.status)}
      <span class="pr-title">${escapeHtml(pr.title)} <span class="pr-number">#${pr.number}</span></span>
      ${when}
      <span class="pr-badges">
        ${isMentioned(pr) ? mentionBadgeSvg() : ''}
        ${reviewIconSvg(pr.reviewDecision)}
      </span>
    </a>
  `;
}

function renderNode(pr) {
  const children = pr.children && pr.children.length
    ? `<ul class="tree">${pr.children.map((c) => `<li>${renderNode(c)}</li>`).join('')}</ul>`
    : '';
  return `${renderPrCard(pr)}${children}`;
}

function renderForest(forest) {
  if (!forest.length) {
    return '<p class="status">No open PRs match the search query.</p>';
  }

  return forest
    .map(
      (group) => `
        <div class="trunk-group">
          <div class="trunk-label">🌱 ${escapeHtml(group.trunk)}</div>
          <ul class="tree">
            ${group.roots.map((root) => `<li>${renderNode(root)}</li>`).join('')}
          </ul>
        </div>
      `
    )
    .join('');
}

// Per-person summary shown in each grid cell's header, so a person's state is
// readable even when their tree is taller than the cell.
const COUNT_ORDER = [
  ['review', 'approved'],
  ['review', 'review_required'],
  ['review', 'changes_requested'],
  ['status', 'draft'],
  ['status', 'queued'],
];

function countForest(forest) {
  const counts = { total: 0, status: {}, review: {} };
  const visit = (pr) => {
    counts.total += 1;
    counts.status[pr.status] = (counts.status[pr.status] || 0) + 1;
    if (pr.reviewDecision) {
      counts.review[pr.reviewDecision] = (counts.review[pr.reviewDecision] || 0) + 1;
    }
    (pr.children || []).forEach(visit);
  };
  (forest || []).forEach((group) => group.roots.forEach(visit));
  return counts;
}

function renderCounts(forest) {
  const counts = countForest(forest);
  const chips = COUNT_ORDER.filter(([kind, key]) => counts[kind][key]).map(([kind, key]) => {
    const icon = kind === 'review' ? reviewIconSvg(key) : prIconSvg(key);
    const label = kind === 'review' ? REVIEW_LABEL[key] : STATUS_LABEL[key];
    return `<span class="count-chip" title="${escapeAttr(label)}">${icon}${counts[kind][key]}</span>`;
  });
  return `<span class="count-total" title="Open PRs">${counts.total} PR${counts.total === 1 ? '' : 's'}</span>${chips.join('')}`;
}

// ---------------------------------------------------------------------------
// Slack export
//
// Turns a forest into a plain-text tree that pastes nicely into Slack:
//
//   🌳 PR tree · @someone
//
//   🌱 main
//    |── 🟢 [Parent PR](https://…) ✅
//   │       |── 📝 [Child PR](https://…) 👀
//   │      │      └── 🚂 [Grandchild PR](https://…)
//   │      └── 🟢 [Other child](https://…)
//   └── 🟢 [Another root](https://…) 🔁
//
// See SLACK_INDENT_* below for how indentation survives Slack's rendering.
// ---------------------------------------------------------------------------

const SLACK_STATUS_EMOJI = {
  open: '🟢',
  draft: '📝',
  queued: '🚂',
};

const SLACK_REVIEW_EMOJI = {
  approved: '✅',
  changes_requested: '🔁',
  review_required: '👀',
};

const SLACK_LEGEND = [
  ['status', 'open', '🟢 open'],
  ['status', 'draft', '📝 draft'],
  ['status', 'queued', '🚂 merge queue'],
  ['review', 'approved', '✅ approved'],
  ['review', 'changes_requested', '🔁 changes requested'],
  ['review', 'review_required', '👀 review needed'],
];

// Slack renders messages in a proportional font and trims/collapses plain and
// typographic spaces, which glued the "│" guides onto the "├─" connectors.
// Non-breaking spaces (U+00A0) are kept as-is, so we use runs of them to give
// each tree level a clear, consistent gap.
const NBSP = '\u00A0';
// "├" renders poorly in Slack's font, so mid branches use an ASCII "|" instead,
// with a leading space to line it up with the wider "└" of last branches.
const SLACK_BRANCH_MID = `${NBSP}|──${NBSP}`;
const SLACK_BRANCH_LAST = `└──${NBSP}`;
const SLACK_INDENT_PIPE = `│${NBSP.repeat(6)}`;
const SLACK_INDENT_BLANK = NBSP.repeat(8);

// Square brackets in a title would break the [text](url) markdown link.
function slackLinkText(title) {
  return String(title).replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim();
}

function slackPrLine(pr, used) {
  used.status.add(pr.status);
  if (pr.reviewDecision) used.review.add(pr.reviewDecision);

  const status = SLACK_STATUS_EMOJI[pr.status] || '⚪';
  const review = pr.reviewDecision ? ` ${SLACK_REVIEW_EMOJI[pr.reviewDecision] || ''}` : '';
  return `${status} [${slackLinkText(pr.title)}](${pr.url})${review}`.trimEnd();
}

function slackNodeLines(pr, prefix, isLast, used) {
  const branch = isLast ? SLACK_BRANCH_LAST : SLACK_BRANCH_MID;
  const lines = [`${prefix}${branch}${slackPrLine(pr, used)}`];
  const childPrefix = prefix + (isLast ? SLACK_INDENT_BLANK : SLACK_INDENT_PIPE);
  const children = pr.children || [];
  children.forEach((child, i) => {
    lines.push(...slackNodeLines(child, childPrefix, i === children.length - 1, used));
  });
  return lines;
}

function forestToSlack(forest, who) {
  const used = { status: new Set(), review: new Set() };
  const lines = [`🌳 *PR tree · ${who}*`];

  if (!forest || !forest.length) {
    lines.push('', '_No open PRs_ 🍃');
    return lines.join('\n');
  }

  forest.forEach((group) => {
    lines.push('', `🌱 \`${group.trunk}\``);
    group.roots.forEach((root, i) => {
      lines.push(...slackNodeLines(root, '', i === group.roots.length - 1, used));
    });
  });

  const legend = SLACK_LEGEND.filter(([kind, key]) => used[kind].has(key)).map(([, , label]) => label);
  if (legend.length) {
    lines.push('', `_${legend.join('  ·  ')}_`);
  }

  return lines.join('\n');
}

async function copySlackTree(button, forest, who) {
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(forestToSlack(forest, who));
    button.textContent = '✓ Copied';
    button.classList.add('copied');
  } catch (err) {
    console.warn('Could not copy to clipboard:', err);
    button.textContent = 'Copy failed';
    button.classList.add('failed');
  }
  setTimeout(() => {
    button.textContent = original;
    button.classList.remove('copied', 'failed');
  }, 1500);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function escapeAttr(str) {
  return escapeHtml(str);
}

const statusEl = document.getElementById('status');
const treeRootEl = document.getElementById('tree-root');
const metaEl = document.getElementById('meta');
const refreshBtn = document.getElementById('refresh-btn');
const queryInput = document.getElementById('query-input');
const assigneePicker = document.getElementById('assignee-picker');
const assigneeSummary = document.getElementById('assignee-summary');
const assigneeHeaderEl = document.getElementById('assignee-header');
const assigneeSearch = document.getElementById('assignee-search');
const assigneeList = document.getElementById('assignee-list');

const colleaguesPicker = document.getElementById('colleagues-picker');
const colleaguesSummary = document.getElementById('colleagues-summary');
const colleaguesSearch = document.getElementById('colleagues-search');
const colleaguesList = document.getElementById('colleagues-list');
const colleaguesRoot = document.getElementById('colleagues-root');
const copyMineBtn = document.getElementById('copy-mine-btn');
const myCountsEl = document.getElementById('my-counts');
const bellPicker = document.getElementById('bell-picker');
const bellCountEl = document.getElementById('bell-count');
const bellListEl = document.getElementById('bell-list');
const bellButtonEl = document.getElementById('bell-button');

const LS_QUERY_KEY = 'pr-tree.query';
const LS_ASSIGNEE_KEY = 'pr-tree.assignee';
const LS_COLLEAGUES_KEY = 'pr-tree.colleagues';
// Bell PRs seen so far, { [prId]: { teams: [slug], teamNames: { slug: name }, me: bool } }. GitHub clears a
// team's review request as soon as a teammate reviews, so the server refetches
// these by id to keep them listed (with their new review state) until merged.
const LS_BELL_SEEN_KEY = 'pr-tree.bell.seen';
const LS_BELL_DISMISSED_KEY = 'pr-tree.bell.dismissed';
const MAX_BELL_DISMISSED = 300;
const MAX_COLLEAGUES = 5;

let allMembers = [];
let selectedAssignee = '';
let selectedColleagues = [];

// Last successfully loaded forests, kept around for the "Copy for Slack" buttons.
let myForest = null;
const colleagueForests = new Map();

let bellSeen = {};
let bellDismissed = [];
let bellItems = [];
let gridSeq = 0;
let bellSeq = 0;

function updateAssigneeSummary() {
  assigneeSummary.textContent = selectedAssignee || 'Anyone';
  assigneeHeaderEl.textContent = selectedAssignee ? `@${selectedAssignee}` : 'Anyone';
}

function selectAssignee(login) {
  selectedAssignee = login;
  updateAssigneeSummary();
  renderAssigneeOptions(assigneeSearch.value);
  assigneePicker.open = false;
  persistState();
  load();
}

function renderAssigneeOptions(filterText = '') {
  const needle = filterText.trim().toLowerCase();
  const filtered = needle ? allMembers.filter((login) => login.toLowerCase().includes(needle)) : allMembers;

  const anyoneRow = `
    <div class="assignee-option anyone ${selectedAssignee === '' ? 'selected' : ''}" data-login="">
      Anyone
    </div>
  `;

  if (!allMembers.length) {
    assigneeList.innerHTML = `${anyoneRow}<p class="assignee-empty">No org members found.</p>`;
  } else if (!filtered.length) {
    assigneeList.innerHTML = `${anyoneRow}<p class="assignee-empty">No match.</p>`;
  } else {
    assigneeList.innerHTML =
      anyoneRow +
      filtered
        .map(
          (login) => `
            <div class="assignee-option ${login === selectedAssignee ? 'selected' : ''}" data-login="${escapeAttr(login)}">
              ${escapeHtml(login)}
            </div>
          `
        )
        .join('');
  }

  assigneeList.querySelectorAll('.assignee-option[data-login]').forEach((el) => {
    el.addEventListener('click', () => selectAssignee(el.dataset.login));
  });

  updateAssigneeSummary();
}

function updateColleaguesSummary() {
  colleaguesSummary.textContent = selectedColleagues.length
    ? selectedColleagues.join(', ')
    : 'None selected';
}

function toggleColleague(login) {
  const idx = selectedColleagues.indexOf(login);
  if (idx >= 0) {
    selectedColleagues.splice(idx, 1);
  } else {
    if (selectedColleagues.length >= MAX_COLLEAGUES) return;
    selectedColleagues.push(login);
  }
  renderColleagueOptions(colleaguesSearch.value);
  persistState();
  load();
}

function renderColleagueOptions(filterText = '') {
  const needle = filterText.trim().toLowerCase();
  const filtered = needle ? allMembers.filter((login) => login.toLowerCase().includes(needle)) : allMembers;
  const atMax = selectedColleagues.length >= MAX_COLLEAGUES;

  if (!allMembers.length) {
    colleaguesList.innerHTML = '<p class="assignee-empty">No org members found.</p>';
  } else if (!filtered.length) {
    colleaguesList.innerHTML = '<p class="assignee-empty">No match.</p>';
  } else {
    colleaguesList.innerHTML = filtered
      .map((login) => {
        const isSelected = selectedColleagues.includes(login);
        const disabled = !isSelected && atMax;
        return `
          <div class="assignee-option colleague-option ${isSelected ? 'selected' : ''} ${disabled ? 'disabled' : ''}" data-login="${escapeAttr(login)}">
            <span class="colleague-checkbox">${isSelected ? '✓' : ''}</span>
            ${escapeHtml(login)}
          </div>
        `;
      })
      .join('');
  }

  colleaguesList.querySelectorAll('.colleague-option:not(.disabled)').forEach((el) => {
    el.addEventListener('click', () => toggleColleague(el.dataset.login));
  });

  updateColleaguesSummary();
}

function persistState() {
  localStorage.setItem(LS_QUERY_KEY, queryInput.value);
  localStorage.setItem(LS_ASSIGNEE_KEY, selectedAssignee);
  localStorage.setItem(LS_COLLEAGUES_KEY, JSON.stringify(selectedColleagues));
}

async function loadOrgMembers() {
  try {
    const res = await fetch('/api/org-members');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load org members.');
    allMembers = data.members;
    renderAssigneeOptions();
    renderColleagueOptions();
  } catch (err) {
    assigneeList.innerHTML = `<p class="assignee-empty">${escapeHtml(err.message)}</p>`;
    colleaguesList.innerHTML = `<p class="assignee-empty">${escapeHtml(err.message)}</p>`;
  }
}

async function loadMentions() {
  try {
    const res = await fetch('/api/mentions');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load mentions.');
    mentionedKeys = new Set(data.mentions.map((m) => `${m.repo}#${m.number}`));
  } catch (err) {
    // Non-critical: the tree still works without mention badges (e.g. the
    // token lacks the `notifications` scope).
    console.warn('Could not load mention notifications:', err.message);
  }
}

function renderColleaguesSkeleton() {
  colleagueForests.clear();
  if (!selectedColleagues.length) {
    colleaguesRoot.innerHTML = `<p class="status grid-hint">Select up to ${MAX_COLLEAGUES} colleagues to see their PRs.</p>`;
    return;
  }

  colleaguesRoot.innerHTML = selectedColleagues
    .map(
      (login) => `
        <section class="person-cell colleague-section" data-login="${escapeAttr(login)}">
          <div class="cell-header">
            <div class="cell-title">
              <span class="person-name">@${escapeHtml(login)}</span>
            </div>
            <span class="status-counts"></span>
            <button class="copy-slack-btn" type="button" disabled title="Copy this tree as a Slack message">
              📋 Copy
            </button>
          </div>
          <div class="cell-body">
            <p class="status colleague-status">Loading…</p>
            <div class="colleague-tree"></div>
          </div>
        </section>
      `
    )
    .join('');
}

function showCellError(statusNode, message) {
  statusNode.textContent = message;
  statusNode.classList.add('error');
  statusNode.style.display = 'block';
}

function requestBody() {
  return JSON.stringify({
    q: queryInput.value.trim(),
    me: selectedAssignee,
    colleagues: selectedColleagues,
    remembered: Object.keys(bellSeen),
  });
}

async function postJson(url) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: requestBody(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

// The grid and the bell load in parallel: the grid shows as soon as its own
// request is back, the bell keeps a spinner until its slower search is done.
function load() {
  loadGrid();
  loadBell();
}

async function loadGrid() {
  const seq = ++gridSeq;

  statusEl.textContent = 'Loading…';
  statusEl.classList.remove('error');
  statusEl.style.display = 'block';
  treeRootEl.innerHTML = '';
  metaEl.textContent = '';
  myForest = null;
  copyMineBtn.disabled = true;
  myCountsEl.innerHTML = '';
  renderColleaguesSkeleton();

  try {
    const data = await postJson('/api/grid');
    if (seq !== gridSeq) return; // a newer load started meanwhile

    metaEl.textContent = `Updated ${new Date(data.generatedAt).toLocaleTimeString()}`;

    myForest = selectedAssignee ? data.forests[selectedAssignee] || [] : data.anyoneForest || [];
    const truncated =
      !selectedAssignee && data.anyoneTotal > 100
        ? `<p class="status truncated-note">Showing the 100 most recent of ${data.anyoneTotal} PRs. Pick someone in “You” or narrow the search query.</p>`
        : '';
    treeRootEl.innerHTML = truncated + renderForest(myForest);
    statusEl.style.display = 'none';
    myCountsEl.innerHTML = renderCounts(myForest);
    copyMineBtn.disabled = false;

    selectedColleagues.forEach((login) => {
      const section = colleaguesRoot.querySelector(`.colleague-section[data-login="${CSS.escape(login)}"]`);
      if (!section) return;
      const forest = data.forests[login] || [];
      section.querySelector('.colleague-tree').innerHTML = renderForest(forest);
      section.querySelector('.colleague-status').style.display = 'none';
      section.querySelector('.status-counts').innerHTML = renderCounts(forest);
      section.querySelector('.copy-slack-btn').disabled = false;
      colleagueForests.set(login, forest);
    });
  } catch (err) {
    if (seq !== gridSeq) return;
    showCellError(statusEl, err.message);
    colleaguesRoot.querySelectorAll('.colleague-status').forEach((el) => showCellError(el, err.message));
  }
}

function setBellState(state, message = '') {
  bellButtonEl.classList.toggle('loading', state === 'loading');
  bellButtonEl.classList.toggle('error', state === 'error');
  bellButtonEl.title =
    state === 'loading'
      ? 'Loading review requests…'
      : state === 'error'
        ? `Could not load review requests: ${message}`
        : 'Review requests for you and your teams, outside your grid';
}

async function loadBell() {
  const seq = ++bellSeq;
  setBellState('loading');
  bellListEl.innerHTML = '<p class="status bell-empty">Loading review requests…</p>';

  try {
    const data = await postJson('/api/bell');
    if (seq !== bellSeq) return;
    updateBell(data.bell, data.gone);
    setBellState('ok');
  } catch (err) {
    if (seq !== bellSeq) return;
    setBellState('error', err.message);
    bellCountEl.hidden = true;
    bellListEl.innerHTML = `<p class="status error">${escapeHtml(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Bell: PRs where my review, or one of my teams', is requested, minus PRs
// already in the grid.
// ---------------------------------------------------------------------------

function loadBellState() {
  try {
    const seen = JSON.parse(localStorage.getItem(LS_BELL_SEEN_KEY) || '{}');
    bellSeen = seen && typeof seen === 'object' && !Array.isArray(seen) ? seen : {};
  } catch {
    bellSeen = {};
  }
  try {
    const dismissed = JSON.parse(localStorage.getItem(LS_BELL_DISMISSED_KEY) || '[]');
    bellDismissed = Array.isArray(dismissed) ? dismissed.filter((v) => typeof v === 'string') : [];
  } catch {
    bellDismissed = [];
  }
}

function saveBellState() {
  localStorage.setItem(LS_BELL_SEEN_KEY, JSON.stringify(bellSeen));
  localStorage.setItem(LS_BELL_DISMISSED_KEY, JSON.stringify(bellDismissed.slice(-MAX_BELL_DISMISSED)));
}

function updateBell(prs, gone) {
  gone.forEach((id) => {
    delete bellSeen[id];
  });
  const goneSet = new Set(gone);
  bellDismissed = bellDismissed.filter((id) => !goneSet.has(id));

  // Remember who the review was asked from: once a teammate reviews, GitHub
  // drops the team request, but the row should still say which team it was.
  prs.forEach((pr) => {
    const prev = bellSeen[pr.id] || {};
    bellSeen[pr.id] = {
      teams: [...new Set([...(prev.teams || []), ...pr.requestedTeams])],
      teamNames: { ...(prev.teamNames || {}), ...(pr.teamNames || {}) },
      me: Boolean(prev.me || pr.requestedFromMe),
    };
  });
  saveBellState();

  const dismissed = new Set(bellDismissed);
  bellItems = prs.filter((pr) => !dismissed.has(pr.id));
  renderBell();
}

const BELL_ME = '\u0000me';
const BELL_OTHER = '\u0000other';

// Bell rows are grouped by who the review was asked from (you, then each team
// by name), then by author and repo. A PR requested from two teams shows up
// under both.
function groupBellItems(items) {
  const groups = new Map();
  const add = (key, title, pr) => {
    if (!groups.has(key)) groups.set(key, { key, title, items: [] });
    groups.get(key).items.push(pr);
  };

  items.forEach((pr) => {
    const seen = bellSeen[pr.id] || {};
    const teams = seen.teams || [];
    if (seen.me) add(BELL_ME, 'Requested from you', pr);
    teams.forEach((slug) => add(slug, (seen.teamNames || {})[slug] || slug, pr));
    if (!seen.me && !teams.length) add(BELL_OTHER, 'Other', pr);
  });

  const rank = (g) => (g.key === BELL_ME ? 0 : g.key === BELL_OTHER ? 2 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

function groupByAuthorAndRepo(items) {
  const groups = new Map();
  items.forEach((pr) => {
    const key = `${pr.author || ''}\u0000${pr.repo}`;
    if (!groups.has(key)) groups.set(key, { author: pr.author, repo: pr.repo, items: [] });
    groups.get(key).items.push(pr);
  });
  return [...groups.values()].sort(
    (a, b) => (a.author || '').localeCompare(b.author || '') || a.repo.localeCompare(b.repo)
  );
}

function renderBell() {
  bellCountEl.textContent = bellItems.length ? String(bellItems.length) : '';
  bellCountEl.hidden = !bellItems.length;

  if (!bellItems.length) {
    bellListEl.innerHTML = '<p class="status bell-empty">No review requests outside your grid 🎉</p>';
    return;
  }

  bellListEl.innerHTML = groupBellItems(bellItems)
    .map(
      (team) => `
        <section class="bell-team">
          <h3 class="bell-team-title">
            ${escapeHtml(team.title)}
            <span class="bell-team-count">${team.items.length}</span>
          </h3>
          ${groupByAuthorAndRepo(team.items)
            .map(
              (group) => `
                <div class="bell-author-group">
                  <div class="bell-author">${escapeHtml(
                    [group.author ? `by @${group.author}` : null, group.repo.split('/').pop()]
                      .filter(Boolean)
                      .join(' · ')
                  )}</div>
                  ${group.items
                    .map(
                      (pr) => `
                        <div class="bell-item" data-id="${escapeAttr(pr.id)}">
                          ${renderPrCard(pr)}
                          <button class="bell-dismiss" type="button" title="Hide this PR from the list">✕</button>
                        </div>
                      `
                    )
                    .join('')}
                </div>
              `
            )
            .join('')}
        </section>
      `
    )
    .join('');
}

bellListEl.addEventListener('click', (e) => {
  const button = e.target.closest('.bell-dismiss');
  if (!button) return;
  const id = button.closest('.bell-item')?.dataset.id;
  if (!id) return;
  bellDismissed.push(id);
  saveBellState();
  bellItems = bellItems.filter((pr) => pr.id !== id);
  renderBell();
});

document.addEventListener('click', (e) => {
  if (assigneePicker.open && !assigneePicker.contains(e.target)) {
    assigneePicker.open = false;
  }
  if (colleaguesPicker.open && !colleaguesPicker.contains(e.target)) {
    colleaguesPicker.open = false;
  }
  if (bellPicker.open && !bellPicker.contains(e.target)) {
    bellPicker.open = false;
  }
});

assigneePicker.addEventListener('toggle', () => {
  if (assigneePicker.open) {
    assigneeSearch.value = '';
    renderAssigneeOptions();
    assigneeSearch.focus();
  }
});

assigneeSearch.addEventListener('input', () => {
  renderAssigneeOptions(assigneeSearch.value);
});

colleaguesPicker.addEventListener('toggle', () => {
  if (colleaguesPicker.open) {
    colleaguesSearch.value = '';
    renderColleagueOptions();
    colleaguesSearch.focus();
  }
});

colleaguesSearch.addEventListener('input', () => {
  renderColleagueOptions(colleaguesSearch.value);
});

copyMineBtn.addEventListener('click', () => {
  if (!myForest) return;
  copySlackTree(copyMineBtn, myForest, selectedAssignee ? `@${selectedAssignee}` : 'everyone');
});

colleaguesRoot.addEventListener('click', (e) => {
  const button = e.target.closest('.copy-slack-btn');
  if (!button) return;
  const login = button.closest('.colleague-section')?.dataset.login;
  if (!login || !colleagueForests.has(login)) return;
  copySlackTree(button, colleagueForests.get(login), `@${login}`);
});

refreshBtn.addEventListener('click', async () => {
  persistState();
  await loadMentions();
  load();
});

queryInput.addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') {
    persistState();
    await loadMentions();
    load();
  }
});

async function init() {
  queryInput.value = localStorage.getItem(LS_QUERY_KEY) || '';

  const storedAssignee = localStorage.getItem(LS_ASSIGNEE_KEY);
  selectedAssignee = storedAssignee !== null ? storedAssignee : '';

  try {
    const storedColleagues = JSON.parse(localStorage.getItem(LS_COLLEAGUES_KEY) || '[]');
    if (Array.isArray(storedColleagues)) {
      selectedColleagues = storedColleagues.filter((v) => typeof v === 'string').slice(0, MAX_COLLEAGUES);
    }
  } catch {
    // Ignore malformed localStorage content.
  }

  try {
    const res = await fetch('/api/config');
    const config = await res.json();
    // Without `org:` or `repo:` scoping the search would silently run across
    // all of GitHub. The old repo-only default is upgraded to the org-wide one.
    const q = queryInput.value;
    if (
      !q ||
      (!q.includes('org:') && !q.includes('repo:')) ||
      (config.legacyDefaultQuery && q.trim() === config.legacyDefaultQuery)
    ) {
      queryInput.value = config.defaultQuery;
    }
    // Only apply the .env default assignee if the user has never picked one
    // themselves — a stored empty string means they explicitly chose "Anyone".
    if (storedAssignee === null && config.defaultAssignee) {
      selectedAssignee = config.defaultAssignee;
    }
  } catch {
    // /api/config should always succeed; if it doesn't, the /api/prs call
    // below will surface a clearer error.
  }

  loadBellState();
  updateAssigneeSummary();
  updateColleaguesSummary();
  await loadOrgMembers();
  await loadMentions();
  await load();
}

init();
