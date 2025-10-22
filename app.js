// Slack + Express, ES modules
import boltPkg from '@slack/bolt';
const { App } = boltPkg;
import express from 'express';
import 'dotenv/config';

// Pull config from the environment.
// Required for local dev and for deployment.
const {
  SLACK_BOT_TOKEN,            // Bot token (xoxb-…)
  SLACK_SIGNING_SECRET,       // Verifies Slack requests
  SLACK_APP_TOKEN,            // App-level token (xapp-…) for Socket Mode
  ANSWERS_BASE_URL,           // e.g. https://<tenant>/api/v1/assistants
  ANSWERS_ASSISTANT_ID,       // Assistant UUID
  ANSWERS_API_KEY,            // Bearer token for Qlik Answers
  PORT = 3000,
} = process.env;

// Fail fast if something critical is missing
[
  'SLACK_BOT_TOKEN',
  'SLACK_SIGNING_SECRET',
  'SLACK_APP_TOKEN',
  'ANSWERS_BASE_URL',
  'ANSWERS_ASSISTANT_ID',
  'ANSWERS_API_KEY',
].forEach((k) => {
  if (!process.env[k]) throw new Error(`Missing env var: ${k}`);
});

const answersBase = ANSWERS_BASE_URL.replace(/\/$/, '');
const bearer = ANSWERS_API_KEY;

// Slack app runs in Socket Mode so we don’t need a public URL
const app = new App({
  token: SLACK_BOT_TOKEN,
  signingSecret: SLACK_SIGNING_SECRET,
  socketMode: true,
  appToken: SLACK_APP_TOKEN,
});

// Keep one Qlik Answers thread per Slack thread.
// Simple in-memory map for the demo; use Redis for persistence.
const threadMap = new Map(); // key: `${channel}:${threadTs}`

function keyFor(evt) {
  return `${evt.channel}:${evt.thread_ts || evt.ts || Date.now()}`;
}

// Create a new Answers thread unless we already have one for this Slack thread
async function getOrCreateAnswersThread(nameHint, threadKey) {
  const existing = threadMap.get(threadKey);
  if (existing) return existing;

  const res = await fetch(`${answersBase}/${ANSWERS_ASSISTANT_ID}/threads`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({ name: nameHint }),
  });
  if (!res.ok) throw new Error(await res.text());

  const data = await res.json();
  threadMap.set(threadKey, data.id);
  return data.id;
}

// Ask the Answers streaming endpoint and assemble a final message + sources.
// Slack messages are easier to manage as one post for a PoC, so we buffer.
async function askAnswersAndCollect(answersThreadId, prompt) {
  const url = `${answersBase}/${ANSWERS_ASSISTANT_ID}/threads/${answersThreadId}/actions/stream`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({
      input: { prompt, promptType: 'thread', includeText: true },
    }),
  });
  if (!res.ok) throw new Error(await res.text());

  const decoder = new TextDecoder();
  let text = '';
  let sources = [];

  // Stream can return multiple JSON objects concatenated. Split on `}{`.
  for await (const chunk of res.body) {
    const str = decoder.decode(chunk);
    const parts = str.split(/(?<=\})(?=\{)/);
    for (const p of parts) {
      const s = p.trim();
      if (!s) continue;
      try {
        const obj = JSON.parse(s);
        if (obj.output) text += obj.output;
        if (obj.sources) sources = obj.sources;
      } catch {
        // If it's plain text, keep it (ignore non-JSON sources blocks)
        if (!s.startsWith('{"sources"')) text += s;
      }
    }
  }
  return { text: text.trim(), sources };
}

// Format a Slack message with the answer and a short sources list
function renderAnswerBlocks(answer, sources) {
  const blocks = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Qlik Answers*\n${answer || '_(no text returned)_'} `,
      },
    },
  ];
  if (Array.isArray(sources) && sources.length) {
    const items = sources
      .slice(0, 5)
      .map((s, i) => `*${i + 1}.* ${s.source || s.documentTitle || s.documentId}`);
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `*Sources:* ${items.join('  ·  ')}` }],
    });
  }
  return blocks;
}

// Slash command: /answers <question>
app.command('/answers', async ({ ack, say, body }) => {
  await ack();

  const question = (body.text || '').trim() || 'Help';
  const thread_ts = body.thread_ts; // may be undefined for slash in channel
  const threadKey = `${body.channel_id}:${thread_ts || body.trigger_id}`;
  const answersThreadId = await getOrCreateAnswersThread(
    `Slack /answers: ${question}`,
    threadKey,
  );

  await say({ text: `Asking… _${question}_`, thread_ts });

  try {
    const { text, sources } = await askAnswersAndCollect(answersThreadId, question);
    await say({ text, blocks: renderAnswerBlocks(text, sources), thread_ts });
  } catch (e) {
    await say({ text: `⚠️ Error: ${e.message}`, thread_ts });
  }
});

// Mentions: "@YourBot What is the policy…"
app.event('app_mention', async ({ event, client }) => {
  const question = (event.text || '').replace(/<@[^>]+>\s*/, '').trim();
  if (!question) return;

  const threadKey = keyFor(event);
  const answersThreadId = await getOrCreateAnswersThread(
    `Slack mention: ${question}`,
    threadKey,
  );
  const thread_ts = event.thread_ts || event.ts;

  await client.chat.postMessage({
    channel: event.channel,
    thread_ts,
    text: `Asking… _${question}_`,
  });

  try {
    const { text, sources } = await askAnswersAndCollect(answersThreadId, question);
    await client.chat.postMessage({
      channel: event.channel,
      thread_ts,
      text,
      blocks: renderAnswerBlocks(text, sources),
    });
  } catch (e) {
    await client.chat.postMessage({
      channel: event.channel,
      thread_ts,
      text: `⚠️ Error: ${e.message}`,
    });
  }
});

// Start Slack app (Socket Mode)
(async () => {
  await app.start(PORT);
  console.log('Slack Answers bot running (Socket Mode)');
})();

// Small local web server for quick checks (no exposure required)
const web = express();
web.get('/health', (req, res) => res.status(200).send('OK'));
web.get('/ask', async (req, res) => {
  const q = (req.query.q || 'Hello').toString();
  try {
    const id = await getOrCreateAnswersThread('HTTP test', 'http:test');
    const { text, sources } = await askAnswersAndCollect(id, q);
    res.json({ ok: true, text, sources });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});
web.listen(3001, () =>
  console.log('Local health server → http://localhost:3001/health'),
);
