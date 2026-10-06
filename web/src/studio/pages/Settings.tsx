import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { Monitor, Moon, Sun } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { errorText, useStudio } from '../lib/data';
import { ago } from '../lib/words';
import { InlineError, signInWith } from '../components/dialogs';
import { PageHeader } from '../components/bits';

export function Settings() {
  const { theme, setTheme } = useTheme();
  const { health, refresh } = useStudio();
  const [auth, setAuth] = useState<{ authRequired: boolean; authenticated: boolean } | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadAuth = async () => {
    try { setAuth(await api.authStatus()); } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void loadAuth(); }, []);

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Appearance</CardTitle>
            <CardDescription>Applies to Studio on this browser.</CardDescription>
          </CardHeader>
          <CardContent>
            <ToggleGroup type="single" variant="outline" value={theme} onValueChange={(v) => v && setTheme(v)} aria-label="Theme">
              <ToggleGroupItem value="light" aria-label="Light"><Sun className="size-4" /> Light</ToggleGroupItem>
              <ToggleGroupItem value="dark" aria-label="Dark"><Moon className="size-4" /> Dark</ToggleGroupItem>
              <ToggleGroupItem value="system" aria-label="Follow system"><Monitor className="size-4" /> System</ToggleGroupItem>
            </ToggleGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Access</CardTitle>
            <CardDescription>
              {!auth ? 'Checking…'
                : !auth.authRequired ? 'This server has no admin token, so it only accepts connections from this computer.'
                : auth.authenticated ? 'You are signed in on this browser.'
                : 'This server needs its admin token.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {auth?.authRequired && auth.authenticated && (
              <Button variant="outline" onClick={async () => {
                try { await api.signOut(); toast.success('Signed out'); await loadAuth(); } catch (e) { setError(errorText(e)); }
              }}>Sign out</Button>
            )}
            {auth?.authRequired && !auth.authenticated && (
              <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                if (await signInWith(token)) {
                  setToken('');
                  toast.success('Signed in');
                  await loadAuth();
                  void refresh();
                } else {
                  setError('That token was not accepted.');
                }
              }}>
                <div className="grid flex-1 gap-2">
                  <Label htmlFor="settings-token">Admin token</Label>
                  <Input id="settings-token" type="password" autoComplete="current-password" value={token} onChange={(e) => setToken(e.target.value)} />
                </div>
                <Button type="submit" disabled={!token}>Sign in</Button>
              </form>
            )}
            <InlineError>{error}</InlineError>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">About</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>NexusHub Studio — the Claude-designed interface. The original Control Room is still available at <a className="underline" href="/">/</a>.</p>
            <p className="text-muted-foreground">
              Server version {health?.version ?? '—'} · last saved {ago(health?.persistence.lastPersistAt)}
              {health?.persistence.lastPersistError ? ` · saving error: ${health.persistence.lastPersistError}` : ''}
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
