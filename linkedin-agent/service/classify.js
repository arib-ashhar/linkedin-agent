// Classifies a feed post via a local LLM (Ollama). Returns structured JSON
// describing whether it's a hiring post and how relevant it is to the user.
import { config, readProfile } from './config.js';

const SYSTEM = `You score LinkedIn feed posts for a job seeker.
Decide if a post is a HIRING post (advertising an open role, a team that is
hiring, or asking candidates to apply/refer). Then score how RELEVANT the role
is to the seeker based on their profile.

Rules:
- If the post is NOT about hiring, set is_hiring=false and relevance_score=0.
- relevance_score is 0-100. Consider stack, seniority, domain, and
  location/remote preferences from the profile. A perfect match is ~90-100; a
  hiring post in a totally unrelated field is ~5-20.
- Keep "reason" to one short sentence.
- Respond with ONLY a JSON object, no prose, no markdown fences.`;

function buildPrompt(profile, post) {
  return `${SYSTEM}

=== SEEKER PROFILE ===
${profile || '(no profile provided — judge hiring only, relevance is best-effort)'}

=== POST ===
Author: ${post.author ?? 'unknown'}
Text:
${(post.text ?? '').slice(0, 4000)}

=== RESPONSE FORMAT (JSON only) ===
{
  "is_hiring": true|false,
  "relevance_score": 0-100,
  "role": "the role title if any, else empty string",
  "company": "the hiring company if identifiable, else empty string",
  "reason": "one short sentence"
}`;
}

function coerce(obj) {
  return {
    is_hiring: Boolean(obj.is_hiring),
    relevance_score: Number.isFinite(obj.relevance_score) ? obj.relevance_score : 0,
    role: typeof obj.role === 'string' ? obj.role : '',
    company: typeof obj.company === 'string' ? obj.company : '',
    reason: typeof obj.reason === 'string' ? obj.reason : '',
  };
}

// Pull the first {...} block out of a string, tolerating stray prose/fences.
function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function callOllama(prompt) {
  const { baseUrl, model, timeoutMs } = config.ollama;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        format: 'json',
        options: { temperature: 0 },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    return data.response ?? '';
  } finally {
    clearTimeout(timer);
  }
}

// Classify one post. Never throws — on failure returns a status:'error' record
// so the post isn't retried forever in a hot loop.
export async function classifyPost(post) {
  const profile = readProfile();
  const prompt = buildPrompt(profile, post);

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callOllama(
        attempt === 0 ? prompt : prompt + '\n\nReturn STRICT JSON only. No explanation.'
      );
      const parsed = extractJson(raw);
      if (parsed) return { ...coerce(parsed), status: 'classified' };
    } catch (err) {
      if (attempt === 1) {
        return { is_hiring: false, relevance_score: 0, role: '', company: '',
                 reason: `classify error: ${err.message}`, status: 'error' };
      }
    }
  }
  return { is_hiring: false, relevance_score: 0, role: '', company: '',
           reason: 'unparseable LLM output', status: 'error' };
}

// `npm run test-classify` — quick smoke test against a running Ollama.
if (process.argv.includes('--selftest')) {
  const sample = {
    author: 'Jane Doe',
    text: "We're hiring a Senior Backend Engineer (Go, AWS) for our fintech team. Remote-friendly. DM me or apply at example.com/jobs",
  };
  console.log('Profile loaded:', readProfile().slice(0, 80), '...');
  console.log('Classifying sample post...');
  console.log(await classifyPost(sample));
}
