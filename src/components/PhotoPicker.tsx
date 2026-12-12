import { useEffect, useRef, useState } from 'react';

const OUT = 512;

/**
 * Take or choose a photo, or choose a video and pick a frame, then crop it square.
 * Nothing is analyzed: the image is only resized and stored on this device.
 */
export function PhotoPicker({ onDone, onCancel }: { onDone: (b: Blob) => void; onCancel: () => void }) {
  const [source, setSource] = useState<HTMLImageElement | HTMLCanvasElement | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError('');
    if (f.type.startsWith('video/')) {
      setVideoUrl(URL.createObjectURL(f));
      setSource(null);
      return;
    }
    const img = new Image();
    const u = URL.createObjectURL(f);
    img.onload = () => { setSource(img); setVideoUrl(null); };
    img.onerror = () => setError('That image could not be opened. Try a JPEG or PNG.');
    img.src = u;
  }

  return (
    <div className="panel picker">
      {!source && !videoUrl && (
        <div className="stack">
          <label className="btn primary">
            Take or choose a photo
            <input type="file" accept="image/*" hidden onChange={onFile} />
          </label>
          <label className="btn">
            Pick a frame from a video
            <input type="file" accept="video/*" hidden onChange={onFile} />
          </label>
          <button className="btn ghost" onClick={onCancel}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}
      {videoUrl && !source && <FrameGrabber url={videoUrl} onFrame={(c) => setSource(c)} onCancel={onCancel} />}
      {source && <Cropper source={source} onDone={onDone} onCancel={onCancel} />}
    </div>
  );
}

function FrameGrabber({ url, onFrame, onCancel }: { url: string; onFrame: (c: HTMLCanvasElement) => void; onCancel: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [t, setT] = useState(0);

  function seek(v: number) {
    setT(v);
    if (ref.current) ref.current.currentTime = v;
  }
  function step(frames: number) {
    seek(Math.min(duration, Math.max(0, t + frames / 30)));
  }
  function grab() {
    const v = ref.current;
    if (!v) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    onFrame(c);
  }
  return (
    <div className="stack">
      <video ref={ref} src={url} playsInline muted preload="auto" className="frame-video"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)} />
      <input type="range" min={0} max={duration || 0} step={0.01} value={t} onChange={(e) => seek(Number(e.target.value))} aria-label="Position in video" />
      <div className="row">
        <button className="btn" onClick={() => step(-1)}>Back a frame</button>
        <button className="btn" onClick={() => step(1)}>Forward a frame</button>
      </div>
      <div className="row">
        <button className="btn primary" onClick={grab}>Use this frame</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function Cropper({ source, onDone, onCancel }: { source: HTMLImageElement | HTMLCanvasElement; onDone: (b: Blob) => void; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const base = Math.min(sw, sh);
  const [zoom, setZoom] = useState(1);
  const [cx, setCx] = useState(sw / 2);
  const [cy, setCy] = useState(sh / 2);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);

  const side = base / zoom;
  const clampX = (x: number) => Math.min(sw - side / 2, Math.max(side / 2, x));
  const clampY = (y: number) => Math.min(sh - side / 2, Math.max(side / 2, y));

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(source, clampX(cx) - side / 2, clampY(cy) - side / 2, side, side, 0, 0, c.width, c.height);
  });

  function down(e: React.PointerEvent) {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: clampX(cx), cy: clampY(cy) };
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    const c = canvas.current;
    if (!d || !c) return;
    const scale = side / c.getBoundingClientRect().width;
    setCx(clampX(d.cx - (e.clientX - d.x) * scale));
    setCy(clampY(d.cy - (e.clientY - d.y) * scale));
  }
  function save() {
    const out = document.createElement('canvas');
    out.width = OUT;
    out.height = OUT;
    out.getContext('2d')?.drawImage(source, clampX(cx) - side / 2, clampY(cy) - side / 2, side, side, 0, 0, OUT, OUT);
    out.toBlob((b) => b && onDone(b), 'image/jpeg', 0.85);
  }
  return (
    <div className="stack">
      <p className="hint">Drag to center the face. Use the slider to zoom.</p>
      <canvas ref={canvas} width={320} height={320} className="crop"
        onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)} />
      <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" />
      <div className="row">
        <button className="btn primary" onClick={save}>Save photo</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
