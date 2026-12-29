import { useEffect, useLayoutEffect, useState } from 'react';
import type { Athlete } from '../types';
import { displayName } from '../db';

export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function Photo({ athlete, size = 72, className = '' }: { athlete: Athlete; size?: number; className?: string }) {
  const url = useObjectUrl(athlete.photo);
  const initials = `${(athlete.preferredName || athlete.firstName).charAt(0)}${athlete.lastName.charAt(0)}`.toUpperCase();
  return url ? (
    <img className={`photo ${className}`} src={url} width={size} height={size} alt={displayName(athlete)} />
  ) : (
    <div className={`photo initials ${className}`} style={{ width: size, height: size, fontSize: size / 2.6 }} aria-label={displayName(athlete)}>
      {initials}
    </div>
  );
}

/** Every screen opens at its top. Without this, a new tab keeps the last one's scroll and hides its title. */
export function useTopOn(...screen: Array<string | number | boolean | null | undefined>) {
  useLayoutEffect(() => {
    if (!navigator.userAgent.includes('jsdom')) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, screen);
}

export function navigate(path: string) {
  window.location.hash = path;
}

export function useHashRoute(): string {
  const [route, setRoute] = useState(() => window.location.hash.replace(/^#/, '') || '/roster');
  useEffect(() => {
    const on = () => setRoute(window.location.hash.replace(/^#/, '') || '/roster');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/** Plays the athlete's own recording if there is one, otherwise reads the pronunciation aloud. */
export function speakName(a: Athlete) {
  if (a.pronunciationAudio) {
    const u = URL.createObjectURL(a.pronunciationAudio);
    const audio = new Audio(u);
    audio.onended = () => URL.revokeObjectURL(u);
    void audio.play();
    return;
  }
  if ('speechSynthesis' in window) {
    const text = a.pronunciation.trim() || displayName(a);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }
}

export function canSpeak(a: Athlete): boolean {
  return !!a.pronunciationAudio || (typeof window !== 'undefined' && 'speechSynthesis' in window);
}
