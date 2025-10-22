Requirements

Node.js 18+

A Slack workspace where you can create an app

Qlik Cloud tenant with Qlik Answers enabled (Assistant + KB)

A Qlik Answers API key (Bearer) and Assistant ID

1) Slack App Setup

Create a Slack app

Go to api.slack.com/apps
 → “Create New App” → “From scratch”.

Enable Socket Mode

Settings → Socket Mode → Enable

Create an App-Level Token with scope: connections:write
→ copy the token (starts with xapp-…)

Bot token scopes

Features → OAuth & Permissions → Scopes (Bot Token Scopes)
Add:

app_mentions:read — receive mentions

chat:write — post messages

commands — slash command support

(Optional) im:history if you plan to support DMs later

Click Install to Workspace (or Reinstall if updating scopes) → copy Bot User OAuth Token (xoxb-…)

Events (for @mentions)

Features → Event Subscriptions

Enable Events

Subscribe to bot events → add: app_mention

With Socket Mode, no Request URL is needed.

Slash command

Features → Slash Commands → Create New Command

Command: /answers

Short description: “Ask Qlik Answers from Slack”

Usage hint: “<your question>”

Request URL: leave blank when using Socket Mode (Bolt will receive via WebSocket)

Save

Invite the bot to a channel

In Slack: /invite @YourBotName in the channel you’ll test

2) Qlik Answers Setup

Ensure you have:

Assistant ID (UUID) for the assistant you want to query

Answers Base URL: https://<your-tenant>/api/v1/assistants

Answers API key (Bearer) with rights to call the assistant

3) Configure the bot (environment)

Create a .env file in the project root:

# Slack
SLACK_BOT_TOKEN=xoxb-xxxxxxxxxxxxxxxx
SLACK_SIGNING_SECRET=xxxxxxxxxxxxxxxx
SLACK_APP_TOKEN=xapp-xxxxxxxxxxxxxxxx   # for Socket Mode

# Qlik Answers
ANSWERS_BASE_URL=https://<tenant>/api/v1/assistants
ANSWERS_ASSISTANT_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
ANSWERS_API_KEY=qlik_answers_api_key_here

# Server
PORT=3000


Keep .env out of source control (see .gitignore below).

4) Install & run
# install
npm install

# start the Slack app (Socket Mode) + local health server
npm run start
# or
node app.js


You should see:

Slack Answers bot running (Socket Mode)
Local health server → http://localhost:3001/health


Sanity checks

Open http://localhost:3001/health → OK

Optional quick Answers test (bypasses Slack):
http://localhost:3001/ask?q=What%20is%20the%20returns%20policy%3F

5) Use it in Slack

In a channel where the bot is invited:
@YourBotName What’s our returns policy?

Or the slash command:
/answers What’s our returns policy?

The bot posts an “Asking…” message, then replies in the thread with the answer and a short list of sources.