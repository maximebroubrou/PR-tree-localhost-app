# PR tree visualiser

<img width="3450" height="1714" alt="image" src="https://github.com/user-attachments/assets/7f37689e-e118-48e1-8b4a-f50294f54d75" />

### And when there are feature branches:

<img width="1940" height="1264" alt="image" src="https://github.com/user-attachments/assets/f36536a2-9fba-4300-8b28-dca57ff4ecdf" />

## Auth

Create a classic GitHub Token at https://github.com/settings/tokens with most read accesses.

If this is an org with SSO, click "Configure SSO" next to the token afterwards to authorize it.

Then open .env and set: `GITHUB_TOKEN=ghp_xxxxxxxxxxxx`

## Run the project=

Setup : `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_SEARCH_QUERY`, `PORT=8030` values

Command to run it:

`cd "/PR-tree-localhost-app"`

```
node server.js
```
(or npm start) then open http://localhost:8030

## Your team at a glance

The page shows a grid of up to 6 people: you and up to 5 colleagues (pick them in the **Colleagues** dropdown). It uses 3 columns and 2 rows and fills the screen, so you don't have to scroll the page.

- **Your cell** is always first (top-left), with a blue border and a **YOU** label. It shows the person picked in the **You** dropdown.
- **Each cell's header** counts that person's open PRs and how many are approved, waiting for review, have changes requested, are drafts or are in the merge queue.
- **A long tree** scrolls inside its own cell. Hover a PR card to see its full title and branch.
- **On narrower windows** (under 1100px), the grid switches to 2 columns and the page scrolls.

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
