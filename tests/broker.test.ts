import { describe, expect, it } from 'vitest';
import { order, parseServer, PUBLIC } from '../src/net/broker';

describe('brokers', () => {
  it('reads a broker address into PeerJS options and a probe', () => {
    expect(parseServer('https://signal.example.com')).toEqual({
      name: 'own',
      options: { host: 'signal.example.com', port: 443, path: '/', secure: true, key: 'peerjs' },
      probe: 'https://signal.example.com/peerjs/id',
    });
    expect(parseServer('http://127.0.0.1:9000/')?.options).toEqual({ host: '127.0.0.1', port: 9000, path: '/', secure: false, key: 'peerjs' });
    expect(parseServer('http://127.0.0.1:9000/')?.probe).toBe('http://127.0.0.1:9000/peerjs/id');
    expect(parseServer('https://x.example/broker')?.options.path).toBe('/broker/');
    expect(parseServer('https://x.example/broker')?.probe).toBe('https://x.example/broker/peerjs/id');
  });

  it('takes a missing or bad address for no broker of our own', () => {
    expect(parseServer(undefined)).toBeNull();
    expect(parseServer('')).toBeNull();
    expect(parseServer('not a url')).toBeNull();
    expect(parseServer('ws://signal.example.com')).toBeNull();
  });

  it('tries ours first, the public one last, and the room\'s own broker ahead of both', () => {
    const own = parseServer('https://signal.example.com')!;
    expect(order(own, null).map((b) => b.name)).toEqual(['own', 'public']);
    expect(order(null, null).map((b) => b.name)).toEqual(['public']);
    expect(order(own, PUBLIC).map((b) => b.name)).toEqual(['public', 'own']);
    expect(order(own, own).map((b) => b.name)).toEqual(['own', 'public']);
  });
});
