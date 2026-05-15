"use client";

import { useFormStatus } from "react-dom";

type FormSubmitButtonProps = {
  className: string;
  idleLabel: string;
  pendingLabel: string;
};

export function FormSubmitButton({
  className,
  idleLabel,
  pendingLabel,
}: FormSubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button
      className={`${className} ${pending ? "cursor-wait opacity-70" : ""}`}
      disabled={pending}
      type="submit"
    >
      {pending ? pendingLabel : idleLabel}
    </button>
  );
}
