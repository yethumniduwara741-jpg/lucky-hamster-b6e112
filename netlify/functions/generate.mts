import type { Config, Context } from '@netlify/functions'
import Anthropic from '@anthropic-ai/sdk'

const anthropic = new Anthropic()

type GenerateBody = {
  topic?: string
  style?: string
  voice?: string
}

const STYLE_GUIDE: Record<string, string> = {
  'Top 10 List': 'Countdown format with 10 distinct, punchy items. Start from #10 and build anticipation toward #1.',
  'Storytelling': 'Narrative arc with setup, conflict, and payoff. First-person or close third-person voice.',
  'Educational': 'Clear explainer with a core concept, 3-4 key points, and a concrete takeaway.',
  'Motivational': 'Direct, second-person delivery. Short emphatic sentences. Builds to a call to action.',
  'Mysteries': 'Slow-burn reveal. Pose a strange fact or unsolved question early, tease, and resolve at the end.',
  'News Recap': 'Headline-first. Who/what/when/where/why in the first 10 seconds, then context and implications.',
}

const VOICE_GUIDE: Record<string, string> = {
  'Male Deep': 'Cinematic, authoritative, measured pacing. Favor short declarative sentences.',
  'Female Calm': 'Warm, articulate, soothing. Medium-length sentences, gentle transitions.',
  'Energetic': 'High-energy, punchy, exclamatory. Lots of forward momentum and rhetorical questions.',
  'ASMR Soft': 'Whispery, intimate, minimal. Very short phrases and softer vocabulary.',
}

export default async (req: Request, _context: Context) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }

  let body: GenerateBody
  try {
    body = (await req.json()) as GenerateBody
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const topic = (body.topic || '').trim()
  const style = (body.style || 'Top 10 List').trim()
  const voice = (body.voice || 'Male Deep').trim()

  if (!topic) {
    return Response.json({ error: 'Topic is required' }, { status: 400 })
  }
  if (topic.length > 300) {
    return Response.json({ error: 'Topic is too long (max 300 chars)' }, { status: 400 })
  }

  const styleHint = STYLE_GUIDE[style] || STYLE_GUIDE['Top 10 List']
  const voiceHint = VOICE_GUIDE[voice] || VOICE_GUIDE['Male Deep']

  const system = `You are a professional YouTube faceless-channel scriptwriter. You write scripts that are designed to be read aloud by an AI voiceover, paired with stock visuals and captions.

Output strict JSON only, no markdown fences, no commentary. Schema:
{
  "title": string,            // YouTube-ready, < 70 chars, hook-driven
  "hook": string,             // first 5-10 seconds, must grab attention
  "segments": [               // 5 to 8 items
    { "heading": string, "script": string, "visual": string }
  ],
  "cta": string,              // closing call-to-action line
  "description": string,      // 2-3 sentence YouTube description
  "tags": string[],           // 8-12 SEO tags, lowercase, no '#'
  "thumbnail_idea": string,   // one-line thumbnail concept
  "estimated_duration_seconds": number
}

Rules:
- The "script" fields combined should be ~250-400 words total (roughly 90-150 seconds of voiceover).
- "visual" describes what stock footage or AI image should play during that segment.
- Never mention you are an AI or that this is generated.
- Never use emojis inside the script text (they do not speak well), but the title may use at most one.`

  const user = `Topic / niche: ${topic}
Style: ${style} — ${styleHint}
Voiceover persona: ${voice} — ${voiceHint}

Write the script now. Return JSON only.`

  let raw = ''
  try {
    const message = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 2048,
      system,
      messages: [{ role: 'user', content: user }],
    })
    for (const block of message.content) {
      if (block.type === 'text') raw += block.text
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI request failed'
    return Response.json({ error: msg }, { status: 502 })
  }

  const jsonText = extractJson(raw)
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    return Response.json(
      { error: 'Model returned malformed JSON', raw: raw.slice(0, 500) },
      { status: 502 },
    )
  }

  return Response.json({
    topic,
    style,
    voice,
    script: parsed,
  })
}

function extractJson(text: string): string {
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) return trimmed
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) return fenced[1].trim()
  const first = trimmed.indexOf('{')
  const last = trimmed.lastIndexOf('}')
  if (first !== -1 && last > first) return trimmed.slice(first, last + 1)
  return trimmed
}

export const config: Config = {
  path: '/api/generate',
  method: 'POST',
}
