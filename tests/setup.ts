import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, vi } from 'vitest';

// Browsers store Blobs in IndexedDB directly. In tests, fake-indexeddb clones with Node's structuredClone,
// which only understands Node's Blob, so use it for the app's own Blobs (photos, audio).
globalThis.Blob = NodeBlob as unknown as typeof Blob;

// jsdom has no object URLs; the app only needs a string to put in src.
let n = 0;
URL.createObjectURL = () => `blob:test/${n++}`;
URL.revokeObjectURL = () => {};

afterEach(() => {
  vi.restoreAllMocks();
  window.location.hash = '';
});
