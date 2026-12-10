// Generates a Pidgin test voice note with Gemini TTS (REST v1beta), for `npm run sim -- --voice <file>`.
//   npx tsx scripts/make-voice-sample.ts "Abeg send Tunde 5k for food" samples/voice-pidgin.ogg
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const key = process.env.GEMINI_API_KEY!.trim();
const text = process.argv[2] ?? 'Abeg, send five thousand naira give Tunde for food.';
const out = process.argv[3] ?? 'samples/voice-pidgin.ogg';
for (const model of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts']) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } } } }),
  });
  const j = (await r.json()) as any;
  const part = j.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData);
  if (!part) { console.log(model, 'failed', r.status, JSON.stringify(j.error?.message ?? j).slice(0, 100)); continue; }
  writeFileSync('/tmp/voice.pcm', Buffer.from(part.inlineData.data, 'base64'));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '/tmp/voice.pcm', '-c:a', 'libopus', out]);
  console.log('ok via', model, '->', out); break;
}
