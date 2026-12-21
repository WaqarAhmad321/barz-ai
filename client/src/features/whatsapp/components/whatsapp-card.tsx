import type { WhatsappLinkCode, WhatsappStatus } from "@barz/shared";
import { Check, Copy, MessageCircle } from "lucide-react";
import { useState } from "react";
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
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { formatCountdown, linkCommand, secondsLeft, waMeLink } from "../lib/link-code";

export interface WhatsappCardProps {
  status: WhatsappStatus;
  code: WhatsappLinkCode | null;
  nowMs: number;
  requesting: boolean;
  unlinking: boolean;
  onRequestCode: () => void;
  onUnlink: () => void;
}

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(command).then(
      () => {
        setCopied(true);
      },
      () => {
        setCopied(false);
      },
    );
  };
  return (
    <Button variant="secondary" size="dense" onClick={copy} aria-label={`Copy "${command}"`}>
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function UnlinkButton({ pending, onConfirm }: { pending: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" disabled={pending}>
          Unlink
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unlink WhatsApp?</AlertDialogTitle>
          <AlertDialogDescription>
            The bot stops saving to your studio from this number. Your ideas and songs stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction destructive onClick={onConfirm}>
            Unlink
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CodePanel({ code, nowMs }: { code: WhatsappLinkCode; nowMs: number }) {
  const left = secondsLeft(code.expires_at, nowMs);
  const command = linkCommand(code.code);
  return (
    <div className="flex flex-col gap-3">
      <p className="type-display tracking-[0.2em] tabular-nums" aria-label={`Code ${code.code}`}>
        {code.code}
      </p>
      <p className="type-body">
        Send <code className="rounded-xs bg-raised px-1">{command}</code>
        {code.bot_number === null
          ? " to the BARZ number on WhatsApp."
          : ` to ${code.bot_number} on WhatsApp.`}
      </p>
      <p className="type-label">
        Expires in <time>{formatCountdown(left)}</time>. Waiting for your message…
      </p>
      <div className="flex flex-wrap gap-2">
        <CopyCommand command={command} />
        {code.bot_number !== null && (
          <Button variant="primary" size="dense" asChild>
            <a href={waMeLink(code.bot_number, code.code)} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden />
              Open WhatsApp
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

export function WhatsappCard({
  status,
  code,
  nowMs,
  requesting,
  unlinking,
  onRequestCode,
  onUnlink,
}: WhatsappCardProps) {
  if (status.linked) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>WhatsApp connected</CardTitle>
          <CardDescription>
            {status.phone_masked}
            {status.linked_at !== null &&
              ` · Connected on ${DATE_FORMAT.format(new Date(status.linked_at))}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="type-body text-ink-soft">
            Send &quot;help&quot; to the bot to see what it can do.
          </p>
          <div>
            <UnlinkButton pending={unlinking} onConfirm={onUnlink} />
          </div>
        </CardContent>
      </Card>
    );
  }
  const expired = code !== null && secondsLeft(code.expires_at, nowMs) === 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect WhatsApp</CardTitle>
        <CardDescription>
          Save ideas and check your songs from WhatsApp. Get a code, then send it to the bot.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {code !== null && !expired && <CodePanel code={code} nowMs={nowMs} />}
        {expired && <p className="type-body text-ink-soft">Code expired.</p>}
        {(code === null || expired) && (
          <div>
            <Button onClick={onRequestCode} disabled={requesting}>
              {expired ? "Get a new code" : "Get a code"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
