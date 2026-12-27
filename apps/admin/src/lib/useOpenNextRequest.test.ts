import { nextRequestId } from './useOpenNextRequest';

const row = (id: string, day: number, userId = `user-${id}`) => ({
  id,
  submittedAt: `2026-12-0${day}T10:00:00.000Z`,
  user: { id: userId },
});

describe('nextRequestId', () => {
  it('follows the queue, without coming back to a request left for later', () => {
    const queue = [row('left', 1), row('b', 2), row('c', 3)];
    expect(nextRequestId(queue, row('b', 2), undefined)).toBe('c');
    expect(nextRequestId([row('left', 1), row('c', 3)], row('b', 2), undefined)).toBe('c');
  });

  it('starts again from the oldest at the end of the queue', () => {
    expect(nextRequestId([row('left', 1)], row('b', 2), undefined)).toBe('left');
  });

  it("never opens the admin's own request, which the API refuses", () => {
    const own = row('own', 3, 'admin');
    expect(nextRequestId([own, row('d', 4)], row('b', 2), 'admin')).toBe('d');
    expect(nextRequestId([own], row('b', 2), 'admin')).toBeNull();
  });
});
