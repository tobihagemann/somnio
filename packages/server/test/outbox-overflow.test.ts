import { describe, expect, it, vi } from 'vitest';
import type { SomnioMessage } from '@somnio/protocol';
import { ConnectionOutbox, collectOutbox } from '../src/connection/outbox.ts';
import { testLogger } from './support/logger.ts';

describe('ConnectionOutbox', () => {
  it('sending past the high watermark says so once, and drops what is queued', async () => {
    const watermark = 4;
    const overflowed = vi.fn();
    const outbox = new ConnectionOutbox(watermark, overflowed);
    for (let index = 0; index < watermark; index += 1) outbox.send(`frame-${index}`);
    expect(overflowed).not.toHaveBeenCalled();
    outbox.send('one too many');
    outbox.send('and another');
    expect(overflowed).toHaveBeenCalledTimes(1);
    expect(await collectOutbox(outbox)).toEqual([]);
  });

  it('encodes a frame while it takes any, and none once it has overflowed', () => {
    const outbox = new ConnectionOutbox(1);
    const read = vi.fn();
    const message = {
      tag: 'lootGone',
      get payload() {
        read();
        return { lootId: 'a' };
      },
    } as SomnioMessage;
    outbox.sendEncoded(message, testLogger());
    expect(read).toHaveBeenCalled();
    outbox.send('one too many');
    read.mockClear();
    outbox.sendEncoded(message, testLogger());
    expect(read).not.toHaveBeenCalled();
  });

  it("recordWrite decrements inflight so steady-state senders don't overflow", () => {
    const overflowed = vi.fn();
    const outbox = new ConnectionOutbox(2, overflowed);
    outbox.send('1');
    outbox.send('2');
    outbox.recordWrite();
    outbox.send('3');
    expect(overflowed).not.toHaveBeenCalled();
    outbox.send('4');
    expect(overflowed).toHaveBeenCalled();
  });

  it('finish closes the outbox idempotently', async () => {
    const outbox = new ConnectionOutbox(1024);
    outbox.send('1');
    outbox.finish();
    outbox.finish();
    expect(await collectOutbox(outbox)).toEqual(['1']);
  });

  it('a send after finish is dropped', async () => {
    const outbox = new ConnectionOutbox(1024);
    outbox.finish();
    outbox.send('late');
    expect(await collectOutbox(outbox)).toEqual([]);
  });
});
