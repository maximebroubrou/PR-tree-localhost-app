# PR tree visualiser

<img width="3450" height="1714" alt="image" src="https://github.com/user-attachments/assets/7f37689e-e118-48e1-8b4a-f50294f54d75" />

### And when there are feature branches:

<img width="1940" height="1264" alt="image" src="https://github.com/user-attachments/assets/f36536a2-9fba-4300-8b28-dca57ff4ecdf" />

## Auth

Create a classic GitHub Token at https://github.com/settings/tokens with most read accesses.

If this is an org with SSO, click "Configure SSO" next to the token afterwards to authorize it.

Then open .env and set: `GITHUB_TOKEN=ghp_xxxxxxxxxxxx`

## Run the project=

Setup : `GITHUB_OWNER` (your GitHub organization) and optionally `GITHUB_DEFAULT_ASSIGNEE` and `PORT=8030`.

The app searches every repo in the organization (default query: `org:<owner> is:open is:pr`). You can narrow it in the search box, for example by adding `repo:<owner>/<repo>`.

Command to run it:

`cd "/PR-tree-localhost-app"`

```
node server.js
```
(or npm start) then open http://localhost:8030

## Your team at a glance

The page shows a grid of up to 6 people: you and up to 5 colleagues (pick them in the **Colleagues** dropdown). It uses 3 columns and 2 rows and fills the screen, so you don't have to scroll the page.

- **Each person's cell** shows the open PRs they created *or* are assigned to.
- **Each PR card** shows its status through its icon color, plus a dashed border for drafts and a yellow one for PRs in the merge queue. Its title takes up to two lines, followed by when it was marked ready for review (`yesterday at 14:40`), the unread-mention bubble and the review status. Hover a card for its branch.
- **Your cell** is always first (top-left), with a blue border and a **YOU** label. It shows the person picked in the **You** dropdown. With nobody picked, it shows the 100 most recent PRs that match the search.
- **Each cell's header** counts that person's open PRs and how many are approved, waiting for review, have changes requested, are drafts or are in the merge queue.
- **A long tree** scrolls inside its own cell.
- **On narrower windows** (under 1100px), the grid switches to 2 columns and the page scrolls.
- **PRs from several repos** are grouped by repo: each trunk is labelled like `my-repo · main`.

The grid loads with a single request to GitHub. The bell loads alongside it, in its own request.

## Review requests (🔔)

The bell at the right of the header lists open PRs where a review is requested from you or from one of your GitHub teams, across the organization. PRs created by or assigned to you or a colleague in the grid are left out, since you already see them there.

- PRs are grouped by who the review was asked from: **Requested from you** first, then one section per team, titled with the team's name. A PR requested from two teams appears in both sections.
- Inside each section, PRs are grouped by author and repo (`by @alice · my-repo`).
- Draft PRs are hidden until they're marked ready. The newest ready PRs are listed first.
- The bell loads separately from the grid, so your cells show first. A spinner on the bell means it's still loading. A red **!** means it failed; hover it to see the error.
- When a teammate reviews a PR, GitHub removes the team's review request. The bell remembers the PRs it has shown, so the PR stays listed with its new review status (for example ✅ approved) until it's merged or closed.
- Click ✕ to hide a PR from the list.
- The bell remembers PRs in your browser, so it only knows about PRs it has seen since you first opened this version.

## Share a tree on Slack

Each person's cell (yours and each colleague's) has a **📋 Copy** button. It copies the tree as text, with each PR written as `[PR Title](link)`:

```
🌳 PR tree · @someone

🌱 main
 |── 🟢 [Parent PR](https://github.com/<owner>/<repo>/pull/1) ✅
│       |── 📝 [Child PR](https://github.com/<owner>/<repo>/pull/2) 👀
│      │      └── 🚂 [Grandchild PR](https://github.com/<owner>/<repo>/pull/3)
│      └── 🟢 [Other child](https://github.com/<owner>/<repo>/pull/4)
└── 🟢 [Another root](https://github.com/<owner>/<repo>/pull/5) 🔁
```

For the links to show up as links in Slack, turn on *Preferences → Advanced → Format messages with markup*.

## Tips

Launch it with a quick command in your terminal.

1. open `nano ~/.zshrc`

```
alias pr3="cd ~/Documents/<path-to-where-you-cloned-the-repo>/PR-tree-localhost-app && npm start"
```
and save

2. run `source ~/.zshrc`

3. run `pr3` in your terminal
