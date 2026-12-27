import { Alert, Button, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { authControllerLogin, healthControllerCheck } from '../api/generated/sdk.gen';
import type { AuthControllerLoginResponse } from '../api/generated/types.gen';
import { API_ORIGIN } from '../config';
import { UNAVAILABLE_MESSAGE } from '../lib/apiError';
import { isAdmin, type SessionUser, useSession } from '../session/sessionStore';

// The login response has no Swagger DTO for `roles` (lot 1c): read it defensively.
type LoginUser = NonNullable<AuthControllerLoginResponse['user']> & {
  roles?: unknown;
};

const toRoles = (roles: unknown): string[] | undefined =>
  Array.isArray(roles) && roles.every((r) => typeof r === 'string') ? roles : undefined;

/** The generated login response marks every field optional: require them all. */
function toSessionUser(user: LoginUser | undefined): SessionUser | null {
  if (!user?.id || !user.email || !user.role) return null;
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
    role: user.role,
    roles: toRoles(user.roles),
  };
}

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useSession((s) => s.setSession);
  const [awake, setAwake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Settles once the server answers; the sign-in waits for it. */
  const wakeUp = useRef<Promise<unknown>>(Promise.resolve());
  const mounted = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const form = useForm({ initialValues: { email: '', password: '' } });

  // Scale-to-zero backend: wake it before the user submits (60-120 s worst case).
  // /health sits outside the global /api/v1 prefix, hence the origin baseUrl.
  useEffect(() => {
    mounted.current = true;
    wakeUp.current = healthControllerCheck({ baseUrl: API_ORIGIN })
      .catch(() => undefined)
      .finally(() => {
        if (mounted.current) setAwake(true);
      });
    return () => {
      mounted.current = false;
    };
  }, []);

  // The button loses the focus while it loads: a refusal gives it to the field to correct.
  useEffect(() => {
    if (error && !submitting) passwordRef.current?.focus();
  }, [error, submitting]);

  const onSubmit = form.onSubmit(async ({ email, password }) => {
    setError(null);
    setSubmitting(true);
    try {
      await wakeUp.current;
      if (!mounted.current) return;
      const { data, response } = await authControllerLogin({
        body: { username: email.trim(), password },
      });
      if (!data) {
        setError(response?.status === 401 ? 'Identifiants incorrects.' : UNAVAILABLE_MESSAGE);
        return;
      }
      const user = toSessionUser(data.user);
      if (!data.access_token || !data.refresh_token || !user) {
        setError(UNAVAILABLE_MESSAGE);
        return;
      }
      if (!isAdmin(user)) {
        setError('Accès réservé aux administrateurs.');
        return;
      }
      setSession({ accessToken: data.access_token, refreshToken: data.refresh_token, user });
      navigate('/', { replace: true });
    } catch {
      setError(UNAVAILABLE_MESSAGE);
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <div className="app-login">
      {/* Same blue, same place as the menu: signing in unfolds the page beside it. */}
      <header className="app-login-brand">
        <div>
          <Text fw={700} fz={{ base: 20, sm: 24 }} lh={1.2}>
            FFD Connect
          </Text>
          <Text size="sm" c="rgba(255,255,255,0.8)">
            Administration
          </Text>
        </div>
        <img src="/icons/mark.png" alt="" className="app-login-mark" />
      </header>
      <main className="app-login-main">
        <form onSubmit={onSubmit} className="app-login-form">
          <Stack>
            <Title order={1}>Connexion</Title>
            {error && <Alert color="red">{error}</Alert>}
            <TextInput
              label="Email"
              type="email"
              size="md"
              autoComplete="username"
              // What was sent stays what is shown while the server wakes up.
              readOnly={submitting}
              inputMode="email"
              required
              withAsterisk={false}
              {...form.getInputProps('email')}
            />
            <PasswordInput
              label="Mot de passe"
              size="md"
              ref={passwordRef}
              autoComplete="current-password"
              readOnly={submitting}
              required
              withAsterisk={false}
              visibilityToggleButtonProps={{
                'aria-label': 'Afficher ou masquer le mot de passe',
              }}
              {...form.getInputProps('password')}
            />
            <Button type="submit" size="md" fullWidth mt="xs" loading={submitting}>
              Se connecter
            </Button>
            {/* Always there: the form does not move when the server answers. */}
            <Text size="sm" c="dimmed" mih="3rem" role="status">
              {!awake &&
                (submitting
                  ? 'Réveil du serveur, jusqu’à 2 minutes. La connexion se fera dès qu’il répond.'
                  : 'Le serveur se réveille. Vous pouvez déjà vous connecter.')}
            </Text>
          </Stack>
        </form>
      </main>
    </div>
  );
}
