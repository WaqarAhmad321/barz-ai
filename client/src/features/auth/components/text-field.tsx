import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

interface TextFieldProps extends Omit<ComponentProps<"input">, "id"> {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  adornment?: ReactNode;
}

export function TextField({
  label,
  error,
  hint,
  adornment,
  className,
  ...inputProps
}: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint === undefined ? null : hintId, error === undefined ? null : errorId]
    .filter((value): value is string => value !== null)
    .join(" ");

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy === "" ? undefined : describedBy}
          className={cn(adornment !== undefined && "pr-11", className)}
          {...inputProps}
        />
        {adornment}
      </div>
      {hint !== undefined && (
        <p id={hintId} className="type-label">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className="type-label text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function PasswordField(props: Omit<TextFieldProps, "type" | "adornment">) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      adornment={
        <Button
          variant="ghost"
          size="icon"
          aria-pressed={visible}
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => {
            setVisible((current) => !current);
          }}
          className="absolute top-0 right-0"
        >
          <Icon aria-hidden strokeWidth={1.75} />
        </Button>
      }
    />
  );
}
