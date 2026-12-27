import { QueryClient } from '@tanstack/react-query';
import { clearCacheWithSession } from './clearCacheWithSession';
import { useSession } from './sessionStore';

const admin = (id: string) => ({ id, email: `${id}@exemple.fr`, role: 'ADMIN' }) as never;

describe('clearCacheWithSession', () => {
  it('keeps the answers for the same admin, forgets them on sign-out or change', () => {
    const client = new QueryClient();
    const stop = clearCacheWithSession(client);
    const cached = () => client.getQueryData(['admin', 'search', 'zoe']);
    const fillCache = () => client.setQueryData(['admin', 'search', 'zoe'], 'answer');

    useSession.setState({ user: admin('a') });
    fillCache();
    useSession.setState({ user: admin('a') });
    expect(cached()).toBe('answer');

    useSession.setState({ user: admin('b') });
    expect(cached()).toBeUndefined();

    fillCache();
    useSession.setState({ user: null });
    expect(cached()).toBeUndefined();
    stop();
  });
});
