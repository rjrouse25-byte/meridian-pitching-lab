import { useRef, useState } from 'react';

/** Records a short clip of the athlete saying his own name. Stops by itself after 5 seconds. */
export function Recorder({ onDone }: { onDone: (b: Blob) => void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'error'>('idle');
  const rec = useRef<MediaRecorder | null>(null);
  const supported = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
  if (!supported) return <p className="hint">This browser cannot record audio. Type the pronunciation instead.</p>;

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setState('idle');
        if (chunks.length) onDone(new Blob(chunks, { type: r.mimeType || 'audio/mp4' }));
      };
      rec.current = r;
      r.start();
      setState('recording');
      setTimeout(() => r.state === 'recording' && r.stop(), 5000);
    } catch {
      setState('error');
    }
  }
  return (
    <span>
      {state === 'recording' ? (
        <button className="btn danger" onClick={() => rec.current?.stop()}>Stop recording</button>
      ) : (
        <button className="btn" onClick={start}>Record him saying his name</button>
      )}
      {state === 'error' && <span className="error"> Microphone access was blocked.</span>}
    </span>
  );
}
