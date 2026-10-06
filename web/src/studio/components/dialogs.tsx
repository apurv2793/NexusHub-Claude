import { useEffect, useState, type ReactNode } from 'react';
import { KeyRound, TriangleAlert } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { setTokenAsker, signIn } from '@/lib/api';
import { CopyButton } from './bits';

/** "Are you sure?" for anything destructive (design principle 5). */
export function Confirm({
  trigger, title, description, confirmLabel, onConfirm, destructive = true,
}: {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
  destructive?: boolean;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div>{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => void onConfirm()}
            className={destructive ? 'bg-destructive text-white hover:bg-destructive/90' : undefined}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A freshly minted API key: shown exactly once (design principle 6). */
export function KeyOnceDialog({ apiKey, apiName, onClose }: { apiKey: string | null; apiName?: string; onClose: () => void }) {
  return (
    <Dialog open={apiKey !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="size-5" /> Your new API key{apiName ? ` for ${apiName}` : ''}</DialogTitle>
          <DialogDescription>
            Copy it now and keep it somewhere safe. NexusHub stores only a fingerprint of it, so it can't show it again.
            If it's ever lost, rotate the key to get a new one.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-md border bg-muted p-3 font-mono text-sm break-all select-all" aria-label="API key">{apiKey}</div>
        <DialogFooter className="gap-2 sm:justify-between">
          {apiKey && <CopyButton text={apiKey} label="Copy key" />}
          <Button onClick={onClose}>I've saved it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Replaces the Control Room's window.prompt: when the backend answers 401
 * (admin token set), this dialog asks for the token once.
 */
export function SignInDialog() {
  const [pending, setPending] = useState<((token: string | null) => void) | null>(null);
  const [token, setToken] = useState('');

  useEffect(() => {
    setTokenAsker(() => new Promise<string | null>((resolve) => setPending(() => resolve)));
  }, []);

  const finish = (value: string | null) => {
    pending?.(value);
    setPending(null);
    setToken('');
  };

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) finish(null); }}>
      <DialogContent>
        <form onSubmit={(e) => { e.preventDefault(); finish(token.trim() || null); }}>
          <DialogHeader>
            <DialogTitle>Sign in to NexusHub</DialogTitle>
            <DialogDescription>
              This server is protected by an admin token (NEXUSHUB_ADMIN_TOKEN in its .env). You'll stay signed in on this browser.
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-2">
            <Label htmlFor="studio-token">Admin token</Label>
            <Input id="studio-token" type="password" autoComplete="current-password" autoFocus value={token} onChange={(e) => setToken(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => finish(null)}>Cancel</Button>
            <Button type="submit" disabled={!token.trim()}>Sign in</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Settings page uses this to sign in on demand. */
export async function signInWith(token: string): Promise<boolean> {
  return signIn(token);
}

export function InlineError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
      <TriangleAlert className="size-4 mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
