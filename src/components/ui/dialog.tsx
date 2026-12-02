import * as React from "react";
import { X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/tone";

const isPhone = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(max-width: 640px)").matches;

interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  closeOnOverlayClick?: boolean;
  children: React.ReactNode;
}

export function Dialog({
  open,
  onOpenChange,
  closeOnOverlayClick = true,
  children,
}: DialogProps) {
  React.useEffect(() => {
    if (!open) return;

    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // A dropdown or calendar open inside the dialog (Radix popper) takes
      // Escape for itself — closing the whole dialog would throw away a
      // half-filled form.
      if (
        event.defaultPrevented ||
        document.querySelector("[data-radix-popper-content-wrapper]")
      ) {
        return;
      }
      onOpenChange?.(false);
    };

    window.addEventListener("keydown", handleEscapeKey);

    return () => {
      window.removeEventListener("keydown", handleEscapeKey);
    };
  }, [open, onOpenChange]);

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[3px] z-[9995]"
            onClick={() => {
              if (closeOnOverlayClick) {
                onOpenChange?.(false);
              }
            }}
          />

          {/* Dialog */}
          <div
            className="dlg-wrap fixed inset-0 z-[9996] flex items-center justify-center p-4"
            onClick={() => {
              if (closeOnOverlayClick) {
                onOpenChange?.(false);
              }
            }}
          >
            <motion.div
              initial={
                isPhone()
                  ? { opacity: 1, y: "100%" }
                  : { opacity: 0, scale: 0.94, y: 14 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                isPhone()
                  ? { opacity: 1, y: "100%" }
                  : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              className="relative"
              onClick={(e) => e.stopPropagation()}
            >
              {children}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

export function DialogContent({
  className,
  children,
  onClose,
  tone = "accent",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  onClose?: () => void;
  /** Colour of the header strip and title icon (see lib/tone). */
  tone?: Tone;
}) {
  return (
    <div
      data-tone={tone}
      className={cn(
        "dlg-panel relative bg-card border border-border text-foreground rounded-lg shadow-2xl w-full max-w-lg max-h-[90vh] overflow-auto",
        className,
      )}
      {...props}
    >
      {onClose && (
        <button type="button" onClick={onClose} className="dlg-close">
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </button>
      )}
      {children}
    </div>
  );
}

export function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("dlg-header flex flex-col space-y-1.5 p-6 pb-4", className)}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  icon: Icon,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & {
  /** Icon shown in a tinted badge before the title. */
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <h2
      className={cn(
        "dlg-title text-lg font-semibold leading-none tracking-tight text-foreground",
        className,
      )}
      {...props}
    >
      {Icon && <Icon />}
      {Icon ? <span className="min-w-0">{children}</span> : children}
    </h2>
  );
}

export function DialogDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn("text-sm text-gray-600 dark:text-gray-400 mt-2", className)}
      {...props}
    />
  );
}

export function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "dlg-footer flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 p-6 pt-4",
        className,
      )}
      {...props}
    />
  );
}
