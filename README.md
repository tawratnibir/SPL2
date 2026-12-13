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

For Google sign-in, create a Google OAuth Web client ID and set `GOOGLE_CLIENT_ID` in `backend/.env` and the same value as `VITE_GOOGLE_CLIENT_ID` in `frontend/.env`. Add the frontend origin (for local development, `http://localhost:5173`) to the OAuth client's authorized JavaScript origins.

For verification and invitation email, set `SMTP_USERNAME` to the Gmail/Google Workspace sender and `SMTP_PASSWORD` to a Google App Password. The default SMTP host is `smtp.gmail.com` on port `587` with STARTTLS. Set `SMTP_FROM` if the sender address should differ and `APP_BASE_URL` to the frontend's public URL. Gmail App Passwords require 2-Step Verification on the sender account.

In another terminal, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

The frontend proxies `/api` requests to the local FastAPI server on port 8000.

## Team & Supervision

- **Students:** M Hasebur Rahman Sinha (Roll: 1620), Md Tawrat Hossen Nibir (Roll: 1625)
- **Supervisor:** Dr. Kazi Muheymin-Us-Sakib

## References

1. Moufidi, I., Achour, S., & Benattou, M. (2026). *GemSP: An ensemble model for user story point estimation using Gemini embeddings.* Information, 17(1), 110. https://doi.org/10.3390/info17010110
2. Etezadi, S., Abualhaija, S., Arora, C., & Briand, L. (2026). *LLM-Driven Cost-Effective Requirements Change Impact Analysis.* ACM Transactions on Software Engineering and Methodology. https://doi.org/10.1145/384450
