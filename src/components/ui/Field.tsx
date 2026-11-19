import type { ComponentProps, ReactNode } from "react";

/**
 * Form fields. A text field is drawn as a blank to fill in (a line to write
 * on), and a larger one as ruled paper, because that is what they are.
 */

function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-[0.9375rem] font-medium">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="pencil mt-0.5">
          {hint}
        </p>
      ) : null}
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-[0.875rem] text-mark" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, hint: unknown, error: unknown): string | undefined {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return ids || undefined;
}

type CommonProps = { id: string; label: string; hint?: ReactNode; error?: string };

export function TextField({ id, label, hint, error, className = "", ...rest }: CommonProps & ComponentProps<"input">) {
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        name={rest.name ?? id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={`blank-line ${className}`}
        {...rest}
      />
    </FieldFrame>
  );
}

export function SelectField({
  id,
  label,
  hint,
  error,
  className = "",
  children,
  ...rest
}: CommonProps & ComponentProps<"select">) {
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        name={rest.name ?? id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={`blank-line ${className}`}
        {...rest}
      >
        {children}
      </select>
    </FieldFrame>
  );
}

export function WritingField({
  id,
  label,
  hint,
  error,
  className = "",
  rows = 4,
  ...rest
}: CommonProps & ComponentProps<"textarea">) {
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        name={rest.name ?? id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={`writing-area ${className}`}
        {...rest}
      />
    </FieldFrame>
  );
}

/** A tick box with its sentence. The whole sentence is the target, which matters on a phone. */
export function CheckField({
  id,
  children,
  hint,
  ...rest
}: { id: string; children: ReactNode; hint?: ReactNode } & Omit<ComponentProps<"input">, "type">) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        name={rest.name ?? id}
        type="checkbox"
        className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-ink)]"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...rest}
      />
      <div>
        <label htmlFor={id} className="block cursor-pointer">
          {children}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="pencil mt-0.5">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
