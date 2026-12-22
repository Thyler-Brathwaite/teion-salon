import { Writable } from 'node:stream';

export function createLogCapture() {
  const lines = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { stream, text: () => lines.join(''), entries: () => lines.map((l) => JSON.parse(l)) };
}
