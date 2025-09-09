// openai-ping.mjs  (ES-module)
// -------------------------------------------------
// Verifies that OPENAI_API_KEY is valid and has quota
// Usage:  node openai-ping.mjs
// -------------------------------------------------
import 'dotenv/config';
import OpenAI from 'openai';


if (!process.env.OPENAI_API_KEY) {
  console.error('❌  OPENAI_API_KEY missing from .env');
  process.exit(1);
}

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

try {
  const resp = await openai.chat.completions.create({
    model: 'gpt-4o',          // or any model you know you can access
    max_tokens: 10,
    messages: [{ role: 'user', content: 'Say hello!' }]
  });

  console.log('✅  OpenAI responded:', resp.choices[0].message.content.trim());
} catch (err) {
  console.error('❌  OpenAI error:', err.code ?? err.message);
  if (err.code === 'insufficient_quota') {
    console.error(' → Check billing, hard-limit, or use a key with credit.');
  }
}
