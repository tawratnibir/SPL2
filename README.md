# TaskCraft

**A software development planning and tracking assistance tool.**

> SPL-2 Project Proposal · Institute of Information Technology (IIT), University of Dhaka

## Overview

TaskCraft is designed to give software development teams clear, data-backed visibility into their work for effective project planning and progress tracking. It brings together user story point estimation, AI token budget calculation, requirement change impact analysis, and team-level sprint tracking in one platform.

## Motivation

- **Context-dependent story points:** Agile teams assign story points based on volume, risk, and complexity, yet the relationship between story points and actual development effort varies significantly across companies, projects, and teams.
- **Disruption from changing requirements:** Evolving requirements can disrupt ongoing work, inflate costs, and delay delivery when downstream dependencies across work items are not systematically traced.
- **AI token budgeting:** With AI-assisted software development becoming part of daily engineering workflows, token consumption is a new operational cost that teams need to estimate, monitor, and plan around.

## Planned Scope

### 1. Story Point Calculation
- Accepts a user story (`title`, `description`) and calculates team-calibrated story points.
- Displays the basis behind each estimation so developers can inspect and gauge its validity.
- Allows team members to vote and converge on the story point estimate most relevant to their team and work.

### 2. Token Calculation
- Estimates AI token requirements from assigned story points and the AI models used by developers.
- Collects actual token usage and model metadata over time to improve and personalize future estimates per team member.

### 3. Change Tracking
- Tracks requirement changes or raised concerns that shift an item's story points.
- Uses a dependency graph to identify potentially affected work items and notify responsible teams.
- Recalculates story points when downstream impact is confirmed.

### 4. Company, Team, and Project Separation with Tracking
- Organizes work across companies, teams, and projects with member assignments and progress updates.
- Computes post-sprint project velocity and surfaces key metrics including sprint velocity, planned vs. completed points, remaining work, and estimated vs. actual token usage.

## Planned Stack

- **Frontend:** React, TypeScript / JavaScript
- **Backend & ML:** Python, FastAPI / REST API, Node.js / Express.js
- **Database & Hosting:** PostgreSQL, Supabase, Vercel, Railway / Render, GitHub

## Local development

Install the backend requirements into the project virtual environment, then start the unified API from the repository root:

```bash
uv venv
uv pip install --python .venv/bin/python -r backend/requirements.txt
./backend.sh
```

Copy `backend/.env.example` to `backend/.env` for backend settings. Set `GROQ_API_KEY` for change impact analysis.

For Google sign-in, create a Google OAuth Web client ID and set `GOOGLE_CLIENT_ID` in `backend/.env`. The frontend reads this public ID from `/api/config`, so no frontend OAuth environment variable is needed. Restart the backend after changing the ID. Add the frontend origin (for local development, `http://localhost:5173`) to the OAuth client's authorized JavaScript origins. Use that exact hostname and port when opening the frontend; a different port or `127.0.0.1` must be authorized separately.

For verification and invitation email, set `SMTP_USERNAME` to the Gmail/Google Workspace sender and `SMTP_PASSWORD` to a Google App Password. The default SMTP host is `smtp.gmail.com` on port `587` with STARTTLS. Set `SMTP_FROM` if the sender address should differ and `APP_BASE_URL` to the frontend's public URL. Gmail App Passwords require 2-Step Verification on the sender account.

In another terminal, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

The frontend proxies `/api` requests to the local FastAPI server on port 8000.

### Work items, estimates, and sprints

Restart the backend after updating to apply the additive planning migrations. Existing work items, estimates, sprint commitments, and history are preserved. Existing team-decided estimates start as confirmed; a later requirement edit makes the confirmation outdated without discarding the previous value.

- Open a work item to assign teams, choose one reporting team, and select developers. Developers can also choose **Work on this item** to assign themselves.
- Assigned developers, project managers, and the item's sprint scrum master can update progress through Backlog, Ready, In progress, In review, and Done. Blocking is separate from progress. Reopening Done requires a reason.
- Confirm team-decided points on the work-item page. Zero is a valid confirmed estimate. Affected-item impact review can explicitly require reconfirmation.
- Use project Analytics to filter current totals by team or sprint, inspect pending confirmations, and create sprints. A sprint can include multiple teams and has a scrum master and written goal. Planning accepts unconfirmed items; sprint start requires current confirmations and a participating reporting team for every included item.
- Starting saves the original commitment and each item's reporting team. Later scope additions, removals, and estimate changes are recorded. Completing or cancelling a sprint moves unfinished work to the backlog or another planning sprint. Closed sprint delivery remains unchanged when an item is reopened.
- Developer names open project-scoped profiles. The viewer must share project access. Profiles expose working information, not account settings.
- Members can upload or remove a profile picture from their own profile. JPEG, PNG, and WebP images up to 5 MB are normalized to square avatars and stored in the existing SQLite database. Uploaded pictures are available to signed-in members.

Planning workflow checks use temporary SQLite databases:

```bash
.venv/bin/python -m unittest discover -s backend/tests -v
```

## Team & Supervision

- **Students:** M Hasebur Rahman Sinha (Roll: 1620), Md Tawrat Hossen Nibir (Roll: 1625)
- **Supervisor:** Dr. Kazi Muheymin-Us-Sakib

## References

1. Moufidi, I., Achour, S., & Benattou, M. (2026). *GemSP: An ensemble model for user story point estimation using Gemini embeddings.* Information, 17(1), 110. https://doi.org/10.3390/info17010110
2. Etezadi, S., Abualhaija, S., Arora, C., & Briand, L. (2026). *LLM-Driven Cost-Effective Requirements Change Impact Analysis.* ACM Transactions on Software Engineering and Methodology. https://doi.org/10.1145/384450
