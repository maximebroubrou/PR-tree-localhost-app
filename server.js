import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";

try {
  process.loadEnvFile();
} catch {
  // No .env file found — fall back to real environment variables.
}

const PORT = Number(process.env.PORT) || 8030;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_OWNER = process.env.GITHUB_OWNER || "";
// Only used to recognise the old repo-scoped default query still stored in
// people's browsers, so it can be upgraded to the org-wide one.
const GITHUB_REPO = process.env.GITHUB_REPO || "";
const DEFAULT_QUERY = `org:${GITHUB_OWNER} is:open is:pr`;
const LEGACY_DEFAULT_QUERY = GITHUB_REPO
  ? `repo:${GITHUB_OWNER}/${GITHUB_REPO} is:open is:pr -label:"For next sprint"`
  : "";
const DEFAULT_ASSIGNEE = process.env.GITHUB_DEFAULT_ASSIGNEE || "";
const OPEN_BROWSER = process.env.OPEN_BROWSER !== "false";

function openInBrowser(url) {
  const openCommand =
    process.platform === "darwin"
      ? `open "${url}"`
      : process.platform === "win32"
        ? `start "" "${url}"`
        : `xdg-open "${url}"`;

  exec(openCommand, (err) => {
    if (err)
      console.warn(`Could not automatically open the browser: ${err.message}`);
  });
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

const PR_FIELDS = `
  fragment PrFields on PullRequest {
    id
    number
    title
    url
    state
    isDraft
    createdAt
    headRefName
    baseRefName
    reviewDecision
    repository { nameWithOwner }
    mergeQueueEntry { id }
    author { login }
    assignees(first: 20) { nodes { login } }
    # When the PR was marked ready for review: its last ReadyForReviewEvent,
    # or its creation date if it was never a draft.
    readyEvents: timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) {
      nodes { ... on ReadyForReviewEvent { createdAt } }
    }
    reviewRequests(first: 20) {
      nodes {
        requestedReviewer {
          __typename
          ... on Team { slug name }
          ... on User { login }
        }
      }
    }
  }
`;

const SEARCH_SELECTION = `
  issueCount
  pageInfo { hasNextPage endCursor }
  nodes { ... on PullRequest { ...PrFields } }
`;

const MAX_SEARCH_PAGES = 5; // 500 PRs per search

async function githubGraphql(query, variables, { ignoreErrorPaths = [] } = {}) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "pr-tree-localhost-app",
    },
    body: JSON.stringify({ query, variables }),
  });

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    // GitHub answers with an HTML page when a query times out.
    throw new Error(
      `GitHub API error: ${response.status} ${response.statusText || "unexpected response"} (the search may have timed out, try again or narrow the query)`,
    );
  }
  // `nodes(ids:)` reports deleted/inaccessible PRs as errors next to `null`
  // entries; those are expected and just mean "forget this PR".
  const errors = (json.errors || []).filter(
    (e) => !ignoreErrorPaths.includes(e.path?.[0]),
  );

  if (!response.ok || errors.length || !json.data) {
    const message =
      errors.map((e) => e.message).join("; ") || response.statusText;
    throw new Error(`GitHub API error: ${message}`);
  }

  return json.data;
}

function normalizePr(n) {
  return {
    id: n.id,
    number: n.number,
    title: n.title,
    url: n.url,
    state: n.state,
    createdAt: n.createdAt,
    repo: n.repository.nameWithOwner,
    headRefName: n.headRefName,
    baseRefName: n.baseRefName,
    status: n.mergeQueueEntry ? "queued" : n.isDraft ? "draft" : "open",
    reviewDecision: n.reviewDecision ? n.reviewDecision.toLowerCase() : null,
    readyAt: n.readyEvents?.nodes[0]?.createdAt || n.createdAt,
    author: n.author?.login || null,
    assignees: (n.assignees?.nodes || []).map((a) => a.login),
    requestedTeams: (n.reviewRequests?.nodes || [])
      .map((r) => r.requestedReviewer)
      .filter((r) => r?.__typename === "Team")
      .map((r) => r.slug),
    teamNames: Object.fromEntries(
      (n.reviewRequests?.nodes || [])
        .map((r) => r.requestedReviewer)
        .filter((r) => r?.__typename === "Team")
        .map((r) => [r.slug, r.name]),
    ),
    requestedUsers: (n.reviewRequests?.nodes || [])
      .map((r) => r.requestedReviewer)
      .filter((r) => r?.__typename === "User")
      .map((r) => r.login),
  };
}

// Groups PRs into forests keyed by the "trunk" branch each chain is based on.
// A PR is a root of its trunk group when nothing else in the result set (in
// the same repo) has a headRefName matching that PR's baseRefName; otherwise
// it nests under the PR whose head branch it targets. Branches are matched
// per repo, since an org-wide search can return e.g. two unrelated `main`s.
// When the PRs span several repos, each trunk is labelled with its repo.
export function buildForest(prs) {
  const key = (repo, branch) => `${repo}\u0000${branch}`;
  const byHead = new Map(prs.map((p) => [key(p.repo, p.headRefName), p]));
  const childrenByBase = new Map();
  for (const p of prs) {
    const k = key(p.repo, p.baseRefName);
    if (!childrenByBase.has(k)) childrenByBase.set(k, []);
    childrenByBase.get(k).push(p);
  }

  function attachChildren(p) {
    return {
      ...p,
      children: (childrenByBase.get(key(p.repo, p.headRefName)) || []).map(
        attachChildren,
      ),
    };
  }

  const multiRepo = new Set(prs.map((p) => p.repo)).size > 1;
  const roots = prs.filter((p) => !byHead.has(key(p.repo, p.baseRefName)));
  const trunks = new Map();
  for (const root of roots) {
    const k = key(root.repo, root.baseRefName);
    if (!trunks.has(k)) {
      trunks.set(k, { repo: root.repo, branch: root.baseRefName, roots: [] });
    }
    trunks.get(k).roots.push(attachChildren(root));
  }

  return [...trunks.values()].map(({ repo, branch, roots }) => ({
    trunk: multiRepo ? `${repo.split("/").pop()} · ${branch}` : branch,
    roots,
  }));
}

function requireConfig() {
  if (!GITHUB_TOKEN) {
    const err = new Error(
      "Missing GITHUB_TOKEN. Copy .env.example to .env and add a GitHub personal access token.",
    );
    err.code = "NO_TOKEN";
    throw err;
  }
  if (!GITHUB_OWNER) {
    const err = new Error("Missing GITHUB_OWNER. Set it in your .env file.");
    err.code = "NO_REPO_CONFIG";
    throw err;
  }
}

// GitHub logins are alphanumerics and dashes only; anything else could inject
// extra search syntax.
const LOGIN_RE = /^[A-Za-z0-9-]{1,39}$/;
const NODE_ID_RE = /^[A-Za-z0-9_=-]{1,100}$/;

// PRs the people in the grid created or are assigned to. Repeating a
// qualifier ORs it, and the advanced search syntax lets us OR author and
// assignee, so everyone fits in a single search.
export function buildPeopleQuery(userQuery, logins) {
  const base = (userQuery || "").trim() || DEFAULT_QUERY;
  const clauses = logins.flatMap((l) => [`author:${l}`, `assignee:${l}`]);
  return `${base} (${clauses.join(" OR ")})`;
}

const BELL_QUERY = () =>
  `org:${GITHUB_OWNER} is:open is:pr review-requested:@me`;

async function searchAllPages(
  alias,
  query,
  type,
  firstPage,
  maxPages = MAX_SEARCH_PAGES,
  selection = SEARCH_SELECTION,
) {
  const nodes = [...firstPage.nodes];
  let { hasNextPage, endCursor } = firstPage.pageInfo;
  for (let page = 1; hasNextPage && page < maxPages; page++) {
    const data = await githubGraphql(
      `query($q: String!, $after: String) {
        ${alias}: search(query: $q, type: ${type}, first: 100, after: $after) { ${selection} }
      }
      ${PR_FIELDS}`,
      { q: query, after: endCursor },
    );
    nodes.push(...data[alias].nodes);
    ({ hasNextPage, endCursor } = data[alias].pageInfo);
  }
  return nodes.filter((n) => n && n.id).map(normalizePr);
}

function validatePeople(me, colleagues) {
  const people = [...new Set([me, ...colleagues].filter(Boolean))];
  for (const login of people) {
    if (!LOGIN_RE.test(login)) throw new Error(`Invalid GitHub login: ${login}`);
  }
  return people;
}

// The grid, in one GraphQL request (plus extra pages only when a search
// returns more than 100 PRs):
//   - people: PRs that `me` and each colleague created or are assigned to
//   - anyone: the raw query, for the "You" cell when nobody is picked
export async function fetchGrid({ userQuery, me, colleagues }) {
  requireConfig();

  const people = validatePeople(me, colleagues);
  const peopleQuery = people.length ? buildPeopleQuery(userQuery, people) : null;
  const anyoneQuery = me ? null : (userQuery || "").trim() || DEFAULT_QUERY;

  const varDefs = [];
  const variables = {};
  if (peopleQuery) {
    varDefs.push("$peopleQ: String!");
    variables.peopleQ = peopleQuery;
  }
  if (anyoneQuery) {
    varDefs.push("$anyoneQ: String!");
    variables.anyoneQ = anyoneQuery;
  }

  const data = varDefs.length
    ? await githubGraphql(
        `query(${varDefs.join(", ")}) {
          ${peopleQuery ? `people: search(query: $peopleQ, type: ISSUE_ADVANCED, first: 100) { ${SEARCH_SELECTION} }` : ""}
          ${anyoneQuery ? `anyone: search(query: $anyoneQ, type: ISSUE, first: 100) { ${SEARCH_SELECTION} }` : ""}
        }
        ${PR_FIELDS}`,
        variables,
      )
    : {};

  const [peoplePrs, anyonePrs] = await Promise.all([
    peopleQuery
      ? searchAllPages("people", peopleQuery, "ISSUE_ADVANCED", data.people)
      : [],
    // Org-wide, "anyone" can match hundreds of PRs at ~5s per page: show the
    // most recent 100 and tell the user how many there are in total.
    anyoneQuery
      ? searchAllPages("anyone", anyoneQuery, "ISSUE", data.anyone, 1)
      : null,
  ]);

  // Split the combined search back into one forest per person.
  const forests = {};
  for (const login of people) {
    const lower = login.toLowerCase();
    const mine = peoplePrs.filter(
      (pr) =>
        pr.author?.toLowerCase() === lower ||
        pr.assignees.some((a) => a.toLowerCase() === lower),
    );
    forests[login] = buildForest(mine);
  }

  return {
    forests,
    anyoneForest: anyonePrs ? buildForest(anyonePrs) : null,
    anyoneTotal: anyoneQuery ? data.anyone.issueCount : null,
    queries: { people: peopleQuery, anyone: anyoneQuery },
  };
}

// The bell, fetched separately so the grid can show first:
//   - bell:       PRs where my review, or one of my teams', is requested
//   - remembered: PRs the bell showed before. A teammate's review clears the
//                 team's request, so they'd drop out of `bell`; refetching
//                 them by id keeps them until they're merged or closed.
export async function fetchBell({ me, colleagues, remembered }) {
  requireConfig();

  const people = validatePeople(me, colleagues);
  const rememberedIds = [...new Set(remembered)].filter((id) =>
    NODE_ID_RE.test(id),
  );
  const bellQuery = BELL_QUERY();

  const data = await githubGraphql(
    `query($bellQ: String!, $ids: [ID!]!) {
      viewer { login }
      bell: search(query: $bellQ, type: ISSUE, first: 100) { ${SEARCH_SELECTION} }
      remembered: nodes(ids: $ids) { ... on PullRequest { ...PrFields } }
    }
    ${PR_FIELDS}`,
    { bellQ: bellQuery, ids: rememberedIds },
    { ignoreErrorPaths: ["remembered"] },
  );

  const viewer = data.viewer.login;
  const bellPrs = await searchAllPages(
    "bell",
    bellQuery,
    "ISSUE",
    data.bell,
  );

  // Drop anything already in the grid (created by or assigned to me or a
  // colleague), whatever the search box says.
  const inGrid = new Set([viewer, ...people].map((l) => l.toLowerCase()));
  const isInGrid = (pr) =>
    (pr.author && inGrid.has(pr.author.toLowerCase())) ||
    pr.assignees.some((a) => inGrid.has(a.toLowerCase()));

  const rememberedPrs = (data.remembered || []).filter(Boolean).map(normalizePr);
  const fetchedIds = new Set(rememberedPrs.map((p) => p.id));
  const gone = rememberedIds.filter((id) => !fetchedIds.has(id));
  const bellById = new Map();
  for (const pr of [...bellPrs, ...rememberedPrs]) {
    if (pr.state !== "OPEN") {
      gone.push(pr.id);
      continue;
    }
    // Drafts aren't ready to review. They stay remembered (not `gone`), so
    // they show up once they're marked ready.
    if (isInGrid(pr) || pr.status === "draft") continue;
    bellById.set(pr.id, {
      ...pr,
      requestedFromMe: pr.requestedUsers.some(
        (u) => u.toLowerCase() === viewer.toLowerCase(),
      ),
    });
  }
  const bell = [...bellById.values()].sort((a, b) =>
    b.readyAt.localeCompare(a.readyAt),
  );

  return { viewer, bell, gone: [...new Set(gone)], query: bellQuery };
}

// GitHub notification reasons worth surfacing as a badge: being @mentioned,
// someone replying on a thread you're in, or a review request landing on you.
const NOTIFY_REASONS = new Set([
  "mention",
  "team_mention",
  "comment",
  "review_requested",
]);

// Reuses GitHub's own notification/read state (the same one behind
// github.com's bell icon) instead of tracking read/unread ourselves — opening
// a PR in the browser marks it read on GitHub's side, so the badge clears on
// the next refresh with no local state to keep in sync.
export async function fetchMentionNotifications() {
  requireConfig();

  const response = await fetch(
    "https://api.github.com/notifications?participating=true&per_page=100",
    {
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        "User-Agent": "pr-tree-localhost-app",
      },
    },
  );

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      `GitHub API error listing notifications: ${body.message || response.statusText}`,
    );
  }

  const threads = await response.json();

  return threads
    .filter(
      (t) => t.subject.type === "PullRequest" && NOTIFY_REASONS.has(t.reason),
    )
    .map((t) => ({
      repo: t.repository.full_name,
      number: Number(t.subject.url.split("/").pop()),
    }));
}

const MAX_MEMBER_PAGES = 5; // caps at 500 members

export async function fetchOrgMembers() {
  requireConfig();

  const members = [];
  for (let page = 1; page <= MAX_MEMBER_PAGES; page++) {
    const response = await fetch(
      `https://api.github.com/orgs/${GITHUB_OWNER}/members?per_page=100&page=${page}`,
      {
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          "User-Agent": "pr-tree-localhost-app",
        },
      },
    );

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(
        `GitHub API error listing org members: ${body.message || response.statusText}`,
      );
    }

    const batch = await response.json();
    members.push(...batch.map((m) => m.login));
    if (batch.length < 100) break;
  }

  return members.sort((a, b) => a.localeCompare(b));
}

async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) throw new Error("Request body too large.");
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

async function serveStatic(pathname, res) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.join(PUBLIC_DIR, requestedPath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const data = await fs.readFile(filePath);
  const ext = path.extname(filePath);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
  });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/api/config") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          defaultQuery: DEFAULT_QUERY,
          legacyDefaultQuery: LEGACY_DEFAULT_QUERY,
          defaultAssignee: DEFAULT_ASSIGNEE,
          owner: GITHUB_OWNER,
        }),
      );
      return;
    }

    if (url.pathname === "/api/org-members") {
      const members = await fetchOrgMembers();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ members }));
      return;
    }

    if (url.pathname === "/api/mentions") {
      const mentions = await fetchMentionNotifications();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ mentions }));
      return;
    }

    if (
      (url.pathname === "/api/grid" || url.pathname === "/api/bell") &&
      req.method === "POST"
    ) {
      const body = await readJsonBody(req);
      const params = {
        userQuery: typeof body.q === "string" ? body.q : "",
        me: typeof body.me === "string" ? body.me.trim() : "",
        colleagues: Array.isArray(body.colleagues)
          ? body.colleagues.filter((c) => typeof c === "string").slice(0, 10)
          : [],
        remembered: Array.isArray(body.remembered)
          ? body.remembered.filter((id) => typeof id === "string").slice(0, 300)
          : [],
      };
      const result =
        url.pathname === "/api/grid"
          ? await fetchGrid(params)
          : await fetchBell(params);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({ generatedAt: new Date().toISOString(), ...result }),
      );
      return;
    }

    await serveStatic(url.pathname, res);
  } catch (err) {
    if (err.code === "ENOENT") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }

    console.error(err);
    const clientErrorCodes = new Set(["NO_TOKEN", "NO_REPO_CONFIG"]);
    res.writeHead(clientErrorCodes.has(err.code) ? 400 : 500, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify({ error: err.message, code: err.code || null }));
  }
});

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  server.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log(`PR tree app running at ${url}`);
    if (OPEN_BROWSER) openInBrowser(url);
  });
}

export { server };
