import { spawn } from 'node:child_process';

export type AudioConverter = (ogg: Buffer) => Promise<Buffer>;

/**
 * Converts a Telegram voice note (OGG/Opus) to a small mono MP3 with ffmpeg, because the
 * model endpoint accepts MP3 audio but not OGG.
 */
export function ffmpegOggToMp3(ffmpegPath = 'ffmpeg', timeoutMs = 30000): AudioConverter {
  return (ogg: Buffer) =>
    new Promise((resolve, reject) => {
      const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', 'pipe:1']);
      const chunks: Buffer[] = [];
      let stderr = '';
      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(new Error('ffmpeg timed out'));
      }, timeoutMs);
      proc.stdout.on('data', (c: Buffer) => chunks.push(c));
      proc.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`Could not start ffmpeg (${ffmpegPath}): ${err.message}`));
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0 && chunks.length) resolve(Buffer.concat(chunks));
        else reject(new Error(`ffmpeg exited with ${code}: ${stderr.trim()}`));
      });
      proc.stdin.on('error', () => undefined);
      proc.stdin.end(ogg);
    });
}
